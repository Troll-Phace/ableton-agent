import {
  BRIDGE_PROOF_LIMITS,
  BRIDGE_PROOF_MARKER,
  BRIDGE_PROOF_PENDING_DELTA,
  BRIDGE_PROOF_REQUESTS,
  bridgeProofModeForSelection,
  type BridgeProofMode,
} from "../../shared/companion-bridge-proof.js";
import {
  ChannelFault,
  freezeChannelValue,
  validateChannelSelection,
  type ChannelSelection,
} from "../../shared/companion-channel.js";
import type {
  CompletedTurn,
  ProviderTurnInput,
  ProviderTurnResult,
  ToolResultPayload,
} from "../../shared/provider.js";

import type { CompanionSessionProvider } from "../channel/session.js";

export type BridgeProofSyntheticEvent =
  | "fixed_text_appended"
  | "marker_completed"
  | "pending_delta"
  | "assistant_committed"
  | "cancel_observed"
  | "timeout"
  | "rejected"
  | "disposed";

export interface BridgeProofSyntheticClock {
  setTimeout(
    callback: () => void,
    delay: number
  ): ReturnType<typeof setTimeout>;
  clearTimeout(timer: ReturnType<typeof setTimeout>): void;
}

export interface BridgeProofSyntheticProviderOptions {
  selection: ChannelSelection;
  observe?: (event: BridgeProofSyntheticEvent) => void;
  clock?: BridgeProofSyntheticClock;
}

type State =
  | "ready"
  | "appended"
  | "running"
  | "completed"
  | "committed"
  | "failed"
  | "disposed";
type PendingStop = "aborted" | "timeout" | "disposed" | "rejected";

function failure(code: PendingStop): ProviderTurnResult {
  return {
    ok: false,
    err: {
      error:
        code === "aborted" || code === "disposed" ? "aborted" : "stream_error",
      detail: code,
      hint: "The fixed synthetic fixture never retries a turn.",
    },
  };
}

/** A one-request provider with no transport, model service, tool runtime,
 * history persistence or arbitrary text processing. Only the fixed fixture
 * marker or pending delta can ever be emitted. */
export class BridgeProofSyntheticProvider implements CompanionSessionProvider {
  readonly #selection: ChannelSelection;
  readonly #mode: BridgeProofMode;
  readonly #observe?: (event: BridgeProofSyntheticEvent) => void;
  readonly #clock: BridgeProofSyntheticClock;
  #state: State = "ready";
  #turn?: CompletedTurn;
  #signal?: AbortSignal;
  #stopPending?: (code: PendingStop) => void;
  #observed = new Set<BridgeProofSyntheticEvent>();

  constructor(options: BridgeProofSyntheticProviderOptions) {
    this.#selection = validateChannelSelection(options.selection);
    this.#mode = bridgeProofModeForSelection(this.#selection);
    this.#observe = options.observe;
    this.#clock = options.clock ?? {
      setTimeout: (callback, delay) => setTimeout(callback, delay),
      clearTimeout: (timer) => clearTimeout(timer),
    };
  }

  private observe(event: BridgeProofSyntheticEvent): void {
    if (this.#observed.has(event)) return;
    this.#observed.add(event);
    try {
      this.#observe?.(event);
    } catch {
      /* Observation is not an operation. */
    }
  }

  private reject(): never {
    if (this.#state !== "disposed") {
      this.#state = "failed";
      this.#turn = undefined;
      this.#stopPending?.("rejected");
      this.observe("rejected");
    }
    throw new ChannelFault("invalid_state");
  }

  /** Accept precisely one predefined text; never retain caller text. */
  appendUserText(text: string): void {
    if (this.#state !== "ready" || text !== BRIDGE_PROOF_REQUESTS[this.#mode])
      this.reject();
    this.#state = "appended";
    this.observe("fixed_text_appended");
  }

  /** Emit fixed display-only text, then either one exact completion or a
   * cancellable pending request. No tool definitions or snapshot are allowed. */
  async runTurn(input: ProviderTurnInput): Promise<ProviderTurnResult> {
    try {
      if (
        this.#state !== "appended" ||
        !input ||
        !Array.isArray(input.tools) ||
        input.tools.length !== 0 ||
        input.snapshot !== undefined ||
        input.maxTokens !== undefined ||
        input.model !== this.#selection.model ||
        !input.signal ||
        typeof input.signal.addEventListener !== "function" ||
        typeof input.signal.removeEventListener !== "function" ||
        typeof input.signal.aborted !== "boolean" ||
        typeof input.onDelta !== "function" ||
        Object.keys(input).some(
          (key) =>
            ![
              "tools",
              "snapshot",
              "model",
              "maxTokens",
              "signal",
              "onDelta",
            ].includes(key)
        )
      )
        this.reject();
      const signal = input.signal;
      this.#signal = signal;
      if (signal.aborted) {
        this.#state = "failed";
        this.observe("cancel_observed");
        return failure("aborted");
      }
      this.#state = "running";
      if (this.#mode === "marker") {
        input.onDelta(BRIDGE_PROOF_MARKER);
        if (this.#state !== "running" || signal.aborted) {
          if (signal.aborted) this.observe("cancel_observed");
          return failure("aborted");
        }
        const turn: CompletedTurn = freezeChannelValue({
          stopReason: "end_turn",
          blocks: [{ type: "text", text: BRIDGE_PROOF_MARKER }],
          continuation: {
            type: "opaque",
            provider: "bridge-proof-fixture",
            value: {},
          },
        });
        this.#turn = turn;
        this.#state = "completed";
        this.observe("marker_completed");
        return { ok: true, turn };
      }
      const delta = input.onDelta;
      return await new Promise<ProviderTurnResult>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stop = (code: PendingStop): void => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", abort);
          if (timer !== undefined) {
            try {
              this.#clock.clearTimeout(timer);
            } catch {
              /* Terminal generation. */
            }
          }
          this.#stopPending = undefined;
          this.#signal = undefined;
          if (this.#state !== "disposed") this.#state = "failed";
          if (code === "aborted") this.observe("cancel_observed");
          if (code === "timeout") this.observe("timeout");
          if (code === "rejected") this.observe("rejected");
          resolve(failure(code));
        };
        const abort = (): void => stop("aborted");
        this.#stopPending = stop;
        try {
          signal.addEventListener("abort", abort, { once: true });
          timer = this.#clock.setTimeout(
            () => stop("timeout"),
            BRIDGE_PROOF_LIMITS.operationMs
          );
          if (signal.aborted) {
            abort();
            return;
          }
          delta(BRIDGE_PROOF_PENDING_DELTA);
          if (!settled) this.observe("pending_delta");
        } catch {
          stop("rejected");
        }
      });
    } catch {
      if (this.#state !== "disposed" && this.#state !== "failed") {
        this.#state = "failed";
        this.observe("rejected");
      }
      return failure("rejected");
    }
  }

  /** Commit only the exact marker object issued by this provider, once. */
  appendAssistant(turn: CompletedTurn): void {
    if (
      this.#state !== "completed" ||
      this.#mode !== "marker" ||
      this.#turn !== turn ||
      this.#signal?.aborted
    )
      this.reject();
    this.#turn = undefined;
    this.#signal = undefined;
    this.#state = "committed";
    this.observe("assistant_committed");
  }

  /** The fixture never offers or accepts a tool or tool result. */
  appendToolResults(results: ToolResultPayload[]): void {
    void results; // No contents are inspected or retained.
    this.reject();
  }

  /** Dispose once. Pending work settles and late completion is impossible. */
  dispose(): void {
    if (this.#state === "disposed") return;
    this.#state = "disposed";
    this.#turn = undefined;
    const signal = this.#signal;
    if (signal?.aborted) this.observe("cancel_observed");
    this.#stopPending?.(signal?.aborted ? "aborted" : "disposed");
    this.#signal = undefined;
    this.observe("disposed");
  }
}
