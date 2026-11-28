import type * as Crypto from "node:crypto";
import type * as BufferModule from "node:buffer";

import type {
  ChannelSelection,
  CompanionChannelEndpoint,
  ChannelFaultCode,
} from "../../shared/companion-channel.js";
import {
  createBridgeProofStatus,
  type BridgeProofCode,
  type BridgeProofDescriptor,
  type BridgeProofStage,
  type BridgeProofStatus,
} from "../../shared/companion-bridge-proof.js";
import type { TurnProvider } from "../../shared/provider.js";
import type { SyntheticCleanupResult } from "../../companion/channel/socket-endpoint.js";

export interface BridgeProofConnection {
  selection: ChannelSelection;
  endpoint: CompanionChannelEndpoint;
  close(): Promise<SyntheticCleanupResult>;
}

export interface BridgeProofProxy extends TurnProvider {
  open(): Promise<void>;
  appendUserText(text: string): void;
  flush(): Promise<void>;
  close(): Promise<void>;
  dispose(): void;
  status(): { failure?: ChannelFaultCode };
}

export interface BridgeProofChannelFactory {
  connect(descriptor: BridgeProofDescriptor): Promise<BridgeProofConnection>;
  createProxy(
    selection: ChannelSelection,
    endpoint: CompanionChannelEndpoint
  ): BridgeProofProxy;
}

export interface BridgeProofClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(timer: ReturnType<typeof setTimeout>): void;
}

export interface BridgeProofHostDependencies {
  crypto: () => Promise<
    Pick<
      typeof Crypto,
      | "randomBytes"
      | "createHash"
      | "createHmac"
      | "hkdfSync"
      | "timingSafeEqual"
    >
  >;
  buffer: () => Promise<Pick<typeof BufferModule, "isUtf8">>;
  nativeBuffer: () => typeof Buffer | undefined;
  clock: () => BridgeProofClock;
  abortController: () => typeof AbortController | undefined;
  channel: () => Promise<BridgeProofChannelFactory>;
}

export type BridgeProofHostCheck =
  | {
      ok: true;
      status: BridgeProofStatus;
      clock: BridgeProofClock;
      AbortController: typeof AbortController;
      channel: BridgeProofChannelFactory;
    }
  | { ok: false; status: BridgeProofStatus };

/** Evaluate nothing at activation; load the actual bundled C2 client only
 * after native primitives pass. Never replace globals or patch dependencies. */
export function nativeBridgeProofHostDependencies(): BridgeProofHostDependencies {
  return {
    crypto: () => import("node:crypto"),
    buffer: () => import("node:buffer"),
    nativeBuffer: () => globalThis.Buffer,
    clock: () => {
      const schedule = globalThis.setTimeout;
      const clear = globalThis.clearTimeout;
      if (typeof schedule !== "function" || typeof clear !== "function")
        throw new Error("native_unavailable");
      return {
        now: () => Date.now(),
        setTimeout: (cb, ms) => schedule(cb, ms),
        clearTimeout: (timer) => clear(timer),
      };
    },
    abortController: () => globalThis.AbortController,
    channel: async () => {
      const { connectSyntheticCompanionChannel } =
        await import("../providers/companion-channel-client.js");
      const { CompanionProvider } =
        await import("../providers/companion-provider.js");
      if (
        typeof connectSyntheticCompanionChannel !== "function" ||
        typeof CompanionProvider !== "function"
      )
        throw new Error("dependency_unavailable");
      return {
        connect: (descriptor) => connectSyntheticCompanionChannel(descriptor),
        createProxy: (selection, endpoint) =>
          new CompanionProvider({ selection, endpoint }),
      };
    },
  };
}

/** Sanitize errors without reflecting paths, messages, inputs or capabilities. */
export function classifyBridgeProofHostFailure(
  error: unknown,
  fallback: BridgeProofCode
): BridgeProofCode {
  try {
    if (typeof error === "object" && error !== null && "code" in error) {
      switch (error.code) {
        case "ERR_ACCESS_DENIED":
        case "EACCES":
        case "EPERM":
        case "permission_denied":
          return "permission_denied";
        case "ERR_MODULE_NOT_FOUND":
        case "MODULE_NOT_FOUND":
        case "ERR_UNKNOWN_BUILTIN_MODULE":
        case "dependency_unavailable":
          return "dependency_unavailable";
        case "ETIMEDOUT":
        case "timeout":
          return "timeout";
        case "native_unavailable":
          return "native_unavailable";
        case "cleanup_failed":
          return "cleanup_failed";
      }
    }
  } catch {
    // Do not interrogate a denied or unusual exception further.
  }
  return fallback;
}

function blocked(
  stage: BridgeProofStage,
  code: BridgeProofCode
): BridgeProofHostCheck {
  return {
    ok: false,
    status: createBridgeProofStatus({ outcome: "blocked", stage, code }),
  };
}

/** Purely local capability proof using fixed dummy bytes, no channel creation,
 * ticket, SDK Song access, storage, provider, or network operation. */
export async function checkBridgeProofHost(
  deps = nativeBridgeProofHostDependencies()
): Promise<BridgeProofHostCheck> {
  let stage: BridgeProofStage = "host_crypto";
  let fallback: BridgeProofCode = "crypto_failed";
  try {
    const crypto = await deps.crypto();
    const random = crypto.randomBytes(32);
    let hash: Buffer | undefined;
    let mac: Buffer | undefined;
    let key: Uint8Array | undefined;
    try {
      hash = crypto.createHash("sha256").update("bridge-proof").digest();
      mac = crypto.createHmac("sha256", random).update("bridge-proof").digest();
      key = new Uint8Array(
        crypto.hkdfSync("sha256", random, hash, "bridge-proof", 32)
      );
      if (
        random.byteLength !== 32 ||
        hash.byteLength !== 32 ||
        mac.byteLength !== 32 ||
        key.byteLength !== 32 ||
        !crypto.timingSafeEqual(mac, mac)
      )
        return blocked(stage, fallback);
    } finally {
      random.fill(0);
      hash?.fill(0);
      mac?.fill(0);
      key?.fill(0);
    }

    stage = "host_buffer_utf8";
    fallback = "buffer_failed";
    const nativeBuffer = deps.nativeBuffer();
    if (typeof nativeBuffer !== "function")
      return blocked(stage, "native_unavailable");
    const { isUtf8 } = await deps.buffer();
    const bytes = nativeBuffer.from("bridge-proof", "utf8");
    try {
      if (
        !nativeBuffer.isBuffer(bytes) ||
        nativeBuffer.byteLength("bridge-proof", "utf8") !== bytes.length ||
        !isUtf8(bytes) ||
        nativeBuffer.concat([bytes]).toString("utf8") !== "bridge-proof"
      )
        return blocked(stage, fallback);
    } finally {
      bytes.fill(0);
    }

    stage = "host_timers";
    fallback = "timer_failed";
    const clock = deps.clock();
    if (
      typeof clock.setTimeout !== "function" ||
      typeof clock.clearTimeout !== "function" ||
      !Number.isSafeInteger(clock.now()) ||
      clock.now() < 0
    )
      return blocked(stage, fallback);
    const timer = clock.setTimeout(() => undefined, 1);
    clock.clearTimeout(timer);

    stage = "host_cancellation";
    fallback = "cancellation_failed";
    const Abort = deps.abortController();
    if (typeof Abort !== "function")
      return blocked(stage, "native_unavailable");
    const controller = new Abort();
    let observed = 0;
    const listener = (): void => {
      observed++;
    };
    controller.signal.addEventListener("abort", listener, { once: true });
    try {
      if (controller.signal.aborted) return blocked(stage, fallback);
      controller.abort();
      if (!controller.signal.aborted || observed !== 1)
        return blocked(stage, fallback);
    } finally {
      controller.signal.removeEventListener("abort", listener);
    }

    stage = "host_ws";
    fallback = "ws_failed";
    const channel = await deps.channel();
    if (
      typeof channel.connect !== "function" ||
      typeof channel.createProxy !== "function"
    )
      return blocked(stage, "dependency_unavailable");
    return {
      ok: true,
      clock,
      AbortController: Abort,
      channel,
      status: createBridgeProofStatus({
        outcome: "ready",
        stage: "ticket",
        code: "awaiting_ticket",
        evidence: { capabilitiesReady: true },
      }),
    };
  } catch (error) {
    return blocked(stage, classifyBridgeProofHostFailure(error, fallback));
  }
}
