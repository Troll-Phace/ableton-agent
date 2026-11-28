import { randomBytes } from "node:crypto";

import {
  BRIDGE_PROOF_LIMITS,
  bridgeProofModeForSelection,
  createBridgeProofSelection,
  createBridgeProofStatus,
  encodeBridgeProofTicket,
  type BridgeProofCode,
  type BridgeProofEvidence,
  type BridgeProofMode,
  type BridgeProofOutcome,
  type BridgeProofStage,
  type BridgeProofStatus,
} from "../../shared/companion-bridge-proof.js";
import {
  ChannelFault,
  sameChannelBinding,
  type ChannelSelection,
} from "../../shared/companion-channel.js";

import {
  startSyntheticCompanionServer,
  type SyntheticCompanionServer,
  type SyntheticCompanionServerOptions,
} from "../channel/server.js";
import {
  BridgeProofSyntheticProvider,
  type BridgeProofSyntheticClock,
  type BridgeProofSyntheticEvent,
} from "./synthetic-provider.js";

const MAX_PAIRINGS = 64;
const CLEANUP_MS = 7000;
const START_MS = 5000;

export interface BridgeProofRuntimeClock extends BridgeProofSyntheticClock {
  now(): number;
}

export interface BridgeProofRuntimeDependencies {
  startServer(
    options: SyntheticCompanionServerOptions
  ): Promise<SyntheticCompanionServer>;
  nonce(): string;
  clock: BridgeProofRuntimeClock;
  report?: (status: BridgeProofStatus) => void;
}

export type BridgeProofIssueResult =
  | { ok: true; status: BridgeProofStatus; ticket: string; expiresAt: number }
  | { ok: false; status: BridgeProofStatus };

interface Terminal {
  outcome: BridgeProofOutcome;
  stage: BridgeProofStage;
  code: BridgeProofCode;
}

interface Pairing {
  mode: BridgeProofMode;
  selection: ChannelSelection;
  server?: SyntheticCompanionServer;
  start?: Promise<void>;
  closeTask?: Promise<BridgeProofStatus>;
  expiry?: ReturnType<typeof setTimeout>;
  lifetime?: ReturnType<typeof setTimeout>;
  paired: boolean;
  closing: boolean;
  cleanupUnknown?: boolean;
  failure?: Terminal;
}

/** Construct only ordinary Node dependencies; no listener is opened until
 * an explicit marker or pending action requests a synthetic ticket. */
export function nativeBridgeProofRuntimeDependencies(): BridgeProofRuntimeDependencies {
  return {
    startServer: (options) => startSyntheticCompanionServer(options),
    nonce: () => randomBytes(16).toString("hex"),
    clock: {
      now: () => Date.now(),
      setTimeout: (callback, delay) => setTimeout(callback, delay),
      clearTimeout: (timer) => clearTimeout(timer),
    },
  };
}

/** Per-process standalone fixture runtime. Exactly one current pairing, one
 * provider only after C2 authentication, no persistence or automatic repeat.
 * The ticket exists only in the direct issue result, never in status/history. */
export class BridgeProofRuntime {
  readonly #deps: BridgeProofRuntimeDependencies;
  #status = createBridgeProofStatus({
    outcome: "idle",
    stage: "control",
    code: "not_started",
  });
  #current?: Pairing;
  #seen = new Set<string>();
  #closed = false;
  #closeTask?: Promise<BridgeProofStatus>;

  constructor(
    deps: BridgeProofRuntimeDependencies = nativeBridgeProofRuntimeDependencies()
  ) {
    this.#deps = deps;
  }

  get closed(): boolean {
    return this.#closed;
  }
  get canIssue(): boolean {
    return !this.#closed && !this.#current && this.#seen.size < MAX_PAIRINGS;
  }

  /** Fixed status only. C2 may destroy an unclaimed descriptor after its
   * bounded attempts; detect that without exposing or copying its bytes. */
  snapshot(): BridgeProofStatus {
    const pairing = this.#current;
    if (
      pairing &&
      pairing.server &&
      !pairing.paired &&
      !pairing.closing &&
      pairing.server.descriptor.capability.every((byte) => byte === 0)
    ) {
      const code =
        this.#deps.clock.now() >= pairing.server.descriptor.expiresAt
          ? "ticket_expired"
          : "ticket_unavailable";
      void this.finish(pairing, { outcome: "closed", stage: "ticket", code });
    }
    return this.#status;
  }

  private update(
    outcome: BridgeProofOutcome,
    stage: BridgeProofStage,
    code: BridgeProofCode,
    evidence: Partial<BridgeProofEvidence> = {},
    mode = this.#status.mode,
    reset = false
  ): BridgeProofStatus {
    this.#status = createBridgeProofStatus({
      outcome,
      stage,
      code,
      mode,
      evidence: reset ? evidence : { ...this.#status.evidence, ...evidence },
    });
    try {
      this.#deps.report?.(this.#status);
    } catch {
      /* Fixed observation only. */
    }
    return this.#status;
  }

  private clearTimer(timer?: ReturnType<typeof setTimeout>): void {
    if (timer !== undefined) this.#deps.clock.clearTimeout(timer);
  }

  private createProvider(
    pairing: Pairing,
    selection: ChannelSelection
  ): BridgeProofSyntheticProvider {
    if (
      this.#closed ||
      this.#current !== pairing ||
      pairing.closing ||
      pairing.paired ||
      !sameChannelBinding(pairing.selection, selection) ||
      selection.model !== pairing.selection.model ||
      bridgeProofModeForSelection(selection) !== pairing.mode
    )
      throw new ChannelFault("binding_mismatch");
    const provider = new BridgeProofSyntheticProvider({
      selection,
      clock: this.#deps.clock,
      observe: (event) => this.observe(pairing, event),
    });
    pairing.paired = true;
    this.clearTimer(pairing.expiry);
    pairing.expiry = undefined;
    // C2 consumes and clears its capability prior to provider creation.
    this.update(
      "running",
      "pairing",
      "ticket_consumed",
      { ticketConsumed: true, paired: true },
      pairing.mode
    );
    return provider;
  }

  private observe(pairing: Pairing, event: BridgeProofSyntheticEvent): void {
    if (this.#current !== pairing || pairing.cleanupUnknown) return;
    switch (event) {
      case "fixed_text_appended":
        if (!pairing.closing)
          this.update("running", "append_text", "ok", {
            opened: true,
            fixedTextAppended: true,
          });
        break;
      case "marker_completed":
        if (!pairing.closing)
          this.update("running", "completion", "ok", { markerMatched: true });
        break;
      case "pending_delta":
        if (!pairing.closing)
          this.update("running", "pending", "pending_delta", {
            pendingDeltaObserved: true,
          });
        break;
      case "assistant_committed":
        if (!pairing.closing)
          this.update("running", "commit", "ok", { assistantCommitted: true });
        // Never mark finalAck here: only the extension may observe that ACK.
        break;
      case "cancel_observed":
        // C2's native signal may mean cancellation or disconnection; this
        // observes the abort, not the remote user's reason or request.
        this.update("running", "cancel", "cancelled", { cancelObserved: true });
        break;
      case "timeout":
        pairing.failure = {
          outcome: "failed",
          stage: "pending",
          code: "timeout",
        };
        break;
      case "rejected":
        pairing.failure = {
          outcome: "failed",
          stage: "turn",
          code: "turn_failed",
        };
        break;
      case "disposed":
        void this.finish(
          pairing,
          pairing.failure ?? {
            outcome: "closed",
            stage: "cleanup",
            code: "closed",
          }
        );
        break;
    }
  }

  /** Explicitly issue a fresh short-lived fixture ticket. This is the only
   * method returning capability text, for immediate manual handoff. */
  async issue(mode: BridgeProofMode): Promise<BridgeProofIssueResult> {
    this.snapshot();
    if (!this.canIssue || (mode !== "marker" && mode !== "pending"))
      return { ok: false, status: this.#status };
    let selection: ChannelSelection;
    try {
      selection = createBridgeProofSelection(mode, this.#deps.nonce());
      if (this.#seen.has(selection.pairSessionId))
        throw new ChannelFault("duplicate_request");
    } catch {
      return {
        ok: false,
        status: this.update(
          "failed",
          "ticket",
          "ticket_unavailable",
          { cleanupComplete: true },
          mode,
          true
        ),
      };
    }
    this.#seen.add(selection.pairSessionId);
    const pairing: Pairing = { mode, selection, paired: false, closing: false };
    this.#current = pairing;
    // The startup settlement is tracked separately from the issue response
    // so stop/expiry can await cleanup without retaining a ticket string.
    let finishStart: () => void = () => undefined;
    pairing.start = new Promise<void>((resolve) => {
      finishStart = resolve;
    });
    let result: BridgeProofIssueResult;
    let bindStarted = false;
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    const settleStart = (): void => {
      finishStart();
      pairing.start = undefined;
    };
    this.update("running", "ticket", "not_started", {}, mode, true);
    try {
      if (this.#closed || pairing.closing)
        throw new ChannelFault("invalid_state");
      bindStarted = true;
      const bind = async (): Promise<SyntheticCompanionServer> => {
        try {
          const server = await this.#deps.startServer({
            selection,
            createProvider: (bound) => this.createProvider(pairing, bound),
          });
          pairing.server = server;
          return server;
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "cleanup_failed"
          )
            pairing.cleanupUnknown = true;
          throw error;
        } finally {
          // Even following a timed-out issue, cleanup owns a late listener.
          settleStart();
        }
      };
      const server = await Promise.race([
        bind(),
        new Promise<never>((_resolve, reject) => {
          startTimer = this.#deps.clock.setTimeout(
            () => reject(new ChannelFault("timeout")),
            START_MS
          );
        }),
      ]);
      if (startTimer !== undefined) {
        this.clearTimer(startTimer);
        startTimer = undefined;
      }
      if (
        this.#closed ||
        pairing.closing ||
        this.#current !== pairing ||
        pairing.paired
      )
        throw new ChannelFault("invalid_state");
      const descriptor = server.descriptor;
      if (
        !sameChannelBinding(selection, descriptor.selection) ||
        descriptor.selection.model !== selection.model
      )
        throw new ChannelFault("binding_mismatch");
      const now = this.#deps.clock.now();
      const ticket = encodeBridgeProofTicket(descriptor, now);
      pairing.expiry = this.#deps.clock.setTimeout(() => {
        if (this.#current === pairing && !pairing.paired)
          void this.finish(pairing, {
            outcome: "closed",
            stage: "ticket",
            code: "ticket_expired",
          });
      }, descriptor.expiresAt - now);
      pairing.lifetime = this.#deps.clock.setTimeout(() => {
        if (this.#current === pairing)
          void this.finish(pairing, {
            outcome: "failed",
            stage: "cleanup",
            code: "timeout",
          });
      }, BRIDGE_PROOF_LIMITS.channelMs);
      const status = this.update(
        "ready",
        "ticket",
        "ticket_issued",
        { ticketIssued: true },
        mode
      );
      result = { ok: true, status, ticket, expiresAt: descriptor.expiresAt };
    } catch (error) {
      result = { ok: false, status: this.#status };
      if (!pairing.closing)
        pairing.failure = {
          outcome: "blocked",
          stage: "ticket",
          code:
            error instanceof ChannelFault && error.code === "timeout"
              ? "timeout"
              : "ticket_unavailable",
        };
    } finally {
      if (!bindStarted) settleStart();
      if (startTimer !== undefined) {
        try {
          this.clearTimer(startTimer);
        } catch {
          pairing.cleanupUnknown = true;
        }
      }
    }
    if (!result.ok || pairing.closing || this.#closed) {
      const status = await this.finish(
        pairing,
        pairing.failure ?? {
          outcome: "closed",
          stage: "cleanup",
          code: "closed",
        }
      );
      return { ok: false, status };
    }
    return result;
  }

  private finish(
    pairing: Pairing,
    terminal: Terminal
  ): Promise<BridgeProofStatus> {
    if (pairing.closeTask) return pairing.closeTask;
    if (this.#current !== pairing) return Promise.resolve(this.#status);
    pairing.closing = true;
    let timersCleared = true;
    try {
      this.clearTimer(pairing.expiry);
    } catch {
      timersCleared = false;
    }
    try {
      this.clearTimer(pairing.lifetime);
    } catch {
      timersCleared = false;
    }
    pairing.expiry = pairing.lifetime = undefined;
    // Yield before closing: C2 may itself be in provider disposal.
    const closeWork = async (): Promise<boolean> => {
      await pairing.start;
      if (pairing.server) {
        pairing.server.descriptor.capability.fill(0);
        try {
          if ((await pairing.server.close()) !== "confirmed") return false;
        } catch {
          return false;
        }
      }
      return !pairing.cleanupUnknown;
    };
    pairing.closeTask = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let confirmed = false;
      try {
        confirmed = await Promise.race([
          closeWork(),
          new Promise<boolean>((resolve) => {
            timer = this.#deps.clock.setTimeout(
              () => resolve(false),
              CLEANUP_MS
            );
          }),
        ]);
      } catch {
        confirmed = false;
      } finally {
        if (timer !== undefined) {
          try {
            this.clearTimer(timer);
          } catch {
            confirmed = false;
          }
        }
      }
      if (!confirmed || !timersCleared) {
        // Do not permit replacement while cleanup remains uncertain.
        pairing.cleanupUnknown = true;
        this.#closed = true;
        return this.update("blocked", "cleanup", "cleanup_failed");
      }
      if (this.#current === pairing) this.#current = undefined;
      return this.update(
        terminal.outcome,
        terminal.stage,
        terminal.code,
        { cleanupComplete: true },
        pairing.mode
      );
    })();
    this.update("running", terminal.stage, terminal.code);
    return pairing.closeTask;
  }

  /** Close the current pairing before an explicit replacement. */
  stopPairing(): Promise<BridgeProofStatus> {
    const pairing = this.#current;
    if (!pairing) return Promise.resolve(this.#status);
    return this.finish(pairing, {
      outcome: "closed",
      stage: "cleanup",
      code: "closed",
    });
  }

  /** Terminal process shutdown. No new pairing can be issued afterward. */
  close(): Promise<BridgeProofStatus> {
    if (this.#closeTask) return this.#closeTask;
    this.#closed = true;
    this.#seen.clear();
    this.#closeTask = (async () => {
      if (this.#current) return await this.stopPairing();
      return this.update("closed", "cleanup", "closed", {
        cleanupComplete: true,
      });
    })();
    return this.#closeTask;
  }
}

export function createBridgeProofRuntime(
  deps?: BridgeProofRuntimeDependencies
): BridgeProofRuntime {
  return new BridgeProofRuntime(deps);
}
