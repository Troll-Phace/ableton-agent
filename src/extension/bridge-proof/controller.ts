import {
  BRIDGE_PROOF_LIMITS,
  BRIDGE_PROOF_MARKER,
  BRIDGE_PROOF_PENDING_DELTA,
  BRIDGE_PROOF_REQUESTS,
  BridgeProofFault,
  bridgeProofModeForSelection,
  clearBridgeProofCapability,
  createBridgeProofStatus,
  decodeBridgeProofTicket,
  type BridgeProofCode,
  type BridgeProofDescriptor,
  type BridgeProofEvidence,
  type BridgeProofMode,
  type BridgeProofOutcome,
  type BridgeProofStage,
  type BridgeProofStatus,
} from "../../shared/companion-bridge-proof.js";
import {
  sameChannelBinding,
  type ChannelSelection,
} from "../../shared/companion-channel.js";

import {
  checkBridgeProofHost,
  classifyBridgeProofHostFailure,
  type BridgeProofConnection,
  type BridgeProofHostCheck,
  type BridgeProofProxy,
} from "./host-capabilities.js";

const CLEANUP_MS = 7000;
const MAX_ATTEMPTED_PAIRINGS = 64;

type ReadyHost = Extract<BridgeProofHostCheck, { ok: true }>;
type StopReason = "user" | "modal" | "timeout" | "invalid_delta";

interface Operation {
  mode: BridgeProofMode;
  abort: AbortController;
  stop?: StopReason;
  connection?: BridgeProofConnection;
  proxy?: BridgeProofProxy;
  timer?: ReturnType<typeof setTimeout>;
  settled: boolean;
  cleanupFailed?: boolean;
}

export interface BridgeProofControllerOptions {
  checkHost?: () => Promise<BridgeProofHostCheck>;
  report?: (status: BridgeProofStatus) => void;
}

function matchesSelection(
  expected: ChannelSelection,
  actual: ChannelSelection
): boolean {
  return (
    sameChannelBinding(expected, actual) && expected.model === actual.model
  );
}

/** Isolated host-side fixture state machine. It never touches SDK objects,
 * storage or credentials and performs at most one fixed request per pairing. */
export class BridgeProofController {
  readonly #checkHost: () => Promise<BridgeProofHostCheck>;
  readonly #report?: (status: BridgeProofStatus) => void;
  #status = createBridgeProofStatus({
    outcome: "idle",
    stage: "activation",
    code: "not_started",
  });
  #ready?: ReadyHost;
  #busy = false;
  #closed = false;
  #ignoreLate = false;
  #task?: Promise<BridgeProofStatus>;
  #closeTask?: Promise<BridgeProofStatus>;
  #active?: Operation;
  #attempted = new Set<string>();

  constructor(options: BridgeProofControllerOptions = {}) {
    this.#checkHost = options.checkHost ?? (() => checkBridgeProofHost());
    this.#report = options.report;
  }

  get busy(): boolean {
    return this.#busy;
  }
  get closed(): boolean {
    return this.#closed;
  }
  get canRun(): boolean {
    return !!this.#ready && !this.#busy && !this.#closed;
  }
  get canCancel(): boolean {
    return !!this.#active && !this.#active.settled && !this.#active.stop;
  }

  /** Only a detached immutable fixed-schema status is exposed to the UI. */
  snapshot(): BridgeProofStatus {
    return this.#status;
  }

  private publish(status: BridgeProofStatus): BridgeProofStatus {
    if (this.#ignoreLate) return this.#status;
    this.#status = status;
    try {
      this.#report?.(status);
    } catch {
      /* Reporting is not an operation. */
    }
    return status;
  }

  private update(
    outcome: BridgeProofOutcome,
    stage: BridgeProofStage,
    code: BridgeProofCode,
    evidence: Partial<BridgeProofEvidence> = {},
    mode = this.#status.mode,
    reset = false
  ): BridgeProofStatus {
    return this.publish(
      createBridgeProofStatus({
        outcome,
        stage,
        code,
        mode,
        evidence: reset ? evidence : { ...this.#status.evidence, ...evidence },
      })
    );
  }

  private launch(
    work: () => Promise<BridgeProofStatus>
  ): Promise<BridgeProofStatus> {
    this.#busy = true;
    const task = (async () => {
      try {
        return await work();
      } catch (error) {
        this.#closed = true;
        this.#ready = undefined;
        return this.update(
          "blocked",
          "cleanup",
          classifyBridgeProofHostFailure(error, "cleanup_failed")
        );
      } finally {
        this.#busy = false;
        this.#task = undefined;
      }
    })();
    this.#task = task;
    return task;
  }

  /** Explicit host preflight. No C2 socket is opened by these checks. */
  prepare(): Promise<BridgeProofStatus> {
    if (this.#busy || this.#closed) return Promise.resolve(this.#status);
    this.#ready = undefined;
    return this.launch(async () => {
      this.update("running", "host_crypto", "not_started", {}, null, true);
      try {
        const checked = await this.#checkHost();
        if (this.#closed) return this.#status;
        if (checked.ok) this.#ready = checked;
        return this.publish(checked.status);
      } catch (error) {
        return this.update(
          "blocked",
          "host_crypto",
          classifyBridgeProofHostFailure(error, "native_unavailable")
        );
      }
    });
  }

  private interrupt(operation: Operation, reason: StopReason): void {
    if (operation.settled || operation.stop) return;
    operation.stop = reason;
    if (reason === "user")
      this.update("running", "cancel", "cancelled", { cancelRequested: true });
    try {
      operation.abort.abort();
    } catch {
      operation.cleanupFailed = true;
    }
    try {
      operation.proxy?.dispose();
    } catch {
      operation.cleanupFailed = true;
    }
  }

  /** Explicit cancel only; no late completion can be committed afterward. */
  cancel(): boolean {
    const operation = this.#active;
    if (!operation || !this.canCancel) return false;
    this.interrupt(operation, "user");
    return true;
  }

  /** Accept the pasted ticket for one attempt only. Do not retain its text. */
  runTicket(ticket: unknown): Promise<BridgeProofStatus> {
    if (!this.canRun) return Promise.resolve(this.#status);
    const ready = this.#ready;
    if (!ready) return Promise.resolve(this.#status);
    return this.launch(async () => {
      this.update(
        "running",
        "ticket",
        "not_started",
        { capabilitiesReady: true },
        null,
        true
      );
      let descriptor: BridgeProofDescriptor;
      try {
        descriptor = decodeBridgeProofTicket(ticket, ready.clock.now());
      } catch (error) {
        return this.update(
          "failed",
          "ticket",
          error instanceof BridgeProofFault && error.code === "ticket_expired"
            ? "ticket_expired"
            : "invalid_ticket",
          { cleanupComplete: true }
        );
      } finally {
        ticket = undefined;
      }
      const mode = bridgeProofModeForSelection(descriptor.selection);
      const id = descriptor.selection.pairSessionId;
      if (
        this.#attempted.has(id) ||
        this.#attempted.size >= MAX_ATTEMPTED_PAIRINGS
      ) {
        clearBridgeProofCapability(descriptor);
        return this.update(
          "failed",
          "ticket",
          "ticket_unavailable",
          { cleanupComplete: true },
          mode
        );
      }
      this.#attempted.add(id);
      return await this.run(ready, descriptor, mode);
    });
  }

  private async run(
    ready: ReadyHost,
    descriptor: BridgeProofDescriptor,
    mode: BridgeProofMode
  ): Promise<BridgeProofStatus> {
    let operation: Operation | undefined;
    let outcome: BridgeProofOutcome = "failed";
    let stage: BridgeProofStage = "pairing";
    let code: BridgeProofCode = "pairing_failed";
    let fallback: BridgeProofCode = "pairing_failed";
    let markerDeltas = 0;
    let pendingDelta = false;
    let cleanupComplete = true;

    const active = (): Operation => {
      if (!operation || operation.stop || this.#closed)
        throw new Error("fixture_stopped");
      return operation;
    };

    try {
      const current: Operation = {
        mode,
        abort: new ready.AbortController(),
        settled: false,
      };
      operation = current;
      this.#active = current;
      current.timer = ready.clock.setTimeout(
        () => this.interrupt(current, "timeout"),
        BRIDGE_PROOF_LIMITS.operationMs
      );
      this.update("running", "pairing", "not_started", {}, mode);
      active();
      try {
        current.connection = await ready.channel.connect(descriptor);
      } finally {
        clearBridgeProofCapability(descriptor);
      }
      active();
      if (!matchesSelection(descriptor.selection, current.connection.selection))
        throw new Error("fixture_binding");
      this.update("running", "open", "ticket_consumed", {
        ticketConsumed: true,
        paired: true,
      });
      stage = "open";
      fallback = "open_failed";
      current.proxy = ready.channel.createProxy(
        current.connection.selection,
        current.connection.endpoint
      );
      const proxy = current.proxy;
      await proxy.open();
      active();
      stage = "append_text";
      fallback = "append_failed";
      this.update("running", stage, "ok", { opened: true });
      proxy.appendUserText(BRIDGE_PROOF_REQUESTS[mode]);
      active();
      stage = "turn";
      fallback = "turn_failed";
      this.update("running", stage, "ok", { fixedTextAppended: true });
      const result = await proxy.runTurn({
        tools: [],
        model: descriptor.selection.model,
        signal: current.abort.signal,
        onDelta: (text) => {
          if (
            current.stop ||
            current.settled ||
            this.#active !== current ||
            this.#closed
          )
            return;
          const valid =
            mode === "marker"
              ? text === BRIDGE_PROOF_MARKER && ++markerDeltas === 1
              : text === BRIDGE_PROOF_PENDING_DELTA && !pendingDelta;
          if (!valid) {
            this.interrupt(current, "invalid_delta");
            return;
          }
          if (mode === "pending") {
            pendingDelta = true;
            this.update("running", "pending", "pending_delta", {
              pendingDeltaObserved: true,
            });
          }
        },
      });

      if (
        !result.ok &&
        result.err.error === "aborted" &&
        current.stop &&
        (current.stop === "user" || current.stop === "modal")
      ) {
        this.update("running", "cancel", "cancelled", { cancelObserved: true });
        stage = current.stop === "modal" ? "disconnect" : "cancel";
        code = current.stop === "modal" ? "closed" : "cancelled";
        outcome =
          current.stop === "user" && mode === "pending" && pendingDelta
            ? "pass"
            : current.stop === "modal"
              ? "closed"
              : "cancelled";
      } else {
        active();
        if (!result.ok) {
          if (result.err.detail === "disconnected") {
            stage = "disconnect";
            fallback = "disconnected";
            this.update("running", stage, fallback, { peerDisconnected: true });
          } else if (result.err.detail === "timeout") fallback = "timeout";
          throw new Error("fixture_turn");
        }
        stage = "completion";
        fallback = "unexpected_completion";
        const { turn } = result;
        if (turn.blocks.some((block) => block.type === "tool_call")) {
          fallback = "unexpected_tool_call";
          throw new Error("fixture_tools");
        }
        if (
          mode !== "marker" ||
          turn.stopReason !== "end_turn" ||
          turn.blocks.length !== 1 ||
          turn.blocks[0]?.type !== "text" ||
          turn.blocks[0].text !== BRIDGE_PROOF_MARKER
        )
          throw new Error("fixture_completion");
        this.update("running", stage, "ok", { markerMatched: true });
        active();
        stage = "commit";
        fallback = "commit_failed";
        proxy.appendAssistant(turn);
        this.update("running", "final_ack", "ok", { assistantCommitted: true });
        stage = "final_ack";
        fallback = "final_ack_failed";
        await proxy.flush();
        active();
        this.update("running", stage, "ok", { finalAck: true });
        // A final ACK is no longer cancellable; explicitly close the channel.
        current.settled = true;
        stage = "disconnect";
        fallback = "cleanup_failed";
        await proxy.close();
        outcome = "pass";
        stage = "cleanup";
        code = "ok";
      }
    } catch (error) {
      if (classifyBridgeProofHostFailure(error, fallback) === "cleanup_failed")
        cleanupComplete = false;
      const reason = operation?.stop;
      if (reason === "invalid_delta") {
        outcome = "failed";
        stage = "turn";
        code = "unexpected_delta";
      } else if (reason === "timeout") {
        outcome = "failed";
        code = "timeout";
      } else if (reason === "user" || reason === "modal" || this.#closed) {
        outcome = reason === "user" ? "cancelled" : "closed";
        stage = reason === "user" ? "cancel" : "disconnect";
        code = reason === "user" ? "cancelled" : "closed";
      } else {
        code = classifyBridgeProofHostFailure(error, fallback);
        outcome =
          stage === "pairing" ||
          code === "permission_denied" ||
          code === "dependency_unavailable"
            ? "blocked"
            : "failed";
      }
      if (operation?.proxy?.status().failure === "disconnected")
        this.update("running", stage, code, { peerDisconnected: true });
    } finally {
      clearBridgeProofCapability(descriptor);
      if (operation) {
        operation.settled = true;
        if (operation.timer !== undefined) {
          try {
            ready.clock.clearTimeout(operation.timer);
          } catch {
            cleanupComplete = false;
          }
        }
        try {
          operation.proxy?.dispose();
        } catch {
          cleanupComplete = false;
        }
        try {
          if (
            operation.connection &&
            (await operation.connection.close()) !== "confirmed"
          )
            cleanupComplete = false;
        } catch {
          cleanupComplete = false;
        }
        if (operation.cleanupFailed) cleanupComplete = false;
        if (this.#active === operation) this.#active = undefined;
      }
    }
    if (!cleanupComplete) {
      this.#closed = true;
      this.#ready = undefined;
      return this.update("blocked", "cleanup", "cleanup_failed");
    }
    return this.update(outcome, stage, code, { cleanupComplete: true }, mode);
  }

  /** Cancel active work and invalidate this modal. Bound waiting even when
   * an injected dependency never settles; late work cannot revive the UI. */
  close(): Promise<BridgeProofStatus> {
    if (this.#closeTask) return this.#closeTask;
    this.#closed = true;
    this.#attempted.clear();
    if (this.#active) {
      if (this.#active.settled) {
        try {
          this.#active.proxy?.dispose();
        } catch {
          this.#active.cleanupFailed = true;
        }
      } else {
        this.interrupt(this.#active, "modal");
      }
    }
    this.#closeTask = (async () => {
      const task = this.#task;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        if (task) {
          const finished = await Promise.race([
            (async () => {
              await task;
              return true;
            })(),
            new Promise<boolean>((resolve) => {
              timer = setTimeout(() => resolve(false), CLEANUP_MS);
            }),
          ]);
          if (!finished) {
            const status = this.update("blocked", "cleanup", "cleanup_failed");
            this.#ignoreLate = true;
            return status;
          }
        }
        const current = this.#status;
        if (
          current.outcome === "idle" ||
          current.outcome === "ready" ||
          current.outcome === "running"
        )
          return this.update("closed", "cleanup", "closed", {
            cleanupComplete: true,
          });
        if (
          !current.evidence.cleanupComplete &&
          current.stage.startsWith("host_")
        )
          return this.update(current.outcome, current.stage, current.code, {
            cleanupComplete: true,
          });
        return current;
      } catch {
        const status = this.update("blocked", "cleanup", "cleanup_failed");
        this.#ignoreLate = true;
        return status;
      } finally {
        if (timer !== undefined) {
          try {
            clearTimeout(timer);
          } catch {
            /* Already terminal. */
          }
        }
        this.#ready = undefined;
      }
    })();
    return this.#closeTask;
  }
}
