import * as crypto from "node:crypto";
import { isUtf8 } from "node:buffer";

import type { ExtensionContext } from "@ableton-extensions/sdk";
import { vi } from "vitest";

import {
  BRIDGE_PROOF_HOST,
  BRIDGE_PROOF_LIMITS,
  BRIDGE_PROOF_MARKER,
  BRIDGE_PROOF_PATH,
  BRIDGE_PROOF_VERSION,
  clearBridgeProofCapability,
  createBridgeProofSelection,
  encodeBridgeProofTicket,
  type BridgeProofDescriptor,
  type BridgeProofMode,
  type BridgeProofStatus,
} from "../../src/shared/companion-bridge-proof.js";
import type {
  ChannelSelection,
  CompanionChannelEndpoint,
} from "../../src/shared/companion-channel.js";
import type {
  CompletedTurn,
  ProviderTurnInput,
  ProviderTurnResult,
  ToolResultPayload,
} from "../../src/shared/provider.js";
import { BridgeProofController } from "../../src/extension/bridge-proof/controller.js";
import {
  checkBridgeProofHost,
  type BridgeProofConnection,
  type BridgeProofHostDependencies,
  type BridgeProofProxy,
} from "../../src/extension/bridge-proof/host-capabilities.js";

export const DUMMY_NONCE = "0123456789abcdef0123456789abcdef";
export const DUMMY_DETAIL = "synthetic detail not for evidence";
export const DUMMY_ORIGIN = "http://127.0.0.1:12345";

/** Dummy descriptor for pure codecs and fake host connections only. Never
 * connect its placeholder port to an actual listener. */
export function dummyDescriptor(
  mode: BridgeProofMode = "marker",
  now = Date.now(),
  nonce = DUMMY_NONCE
): BridgeProofDescriptor {
  return {
    host: BRIDGE_PROOF_HOST,
    path: BRIDGE_PROOF_PATH,
    version: BRIDGE_PROOF_VERSION,
    port: 12345,
    expiresAt: now + BRIDGE_PROOF_LIMITS.capabilityMs,
    selection: createBridgeProofSelection(mode, nonce),
    capability: new Uint8Array(BRIDGE_PROOF_LIMITS.capabilityBytes).fill(23),
  };
}

/** Return a local dummy ticket; clear the source buffer immediately. */
export function dummyTicket(
  mode: BridgeProofMode = "marker",
  now = Date.now(),
  nonce = DUMMY_NONCE
): string {
  const descriptor = dummyDescriptor(mode, now, nonce);
  try {
    return encodeBridgeProofTicket(descriptor, now);
  } finally {
    clearBridgeProofCapability(descriptor);
  }
}

/** Exact synthetic marker completion only. */
export function markerTurn(): CompletedTurn {
  return {
    stopReason: "end_turn",
    blocks: [{ type: "text", text: BRIDGE_PROOF_MARKER }],
    continuation: {
      type: "opaque",
      provider: "bridge-proof-fixture",
      value: {},
    },
  };
}

/** Fixed provider failure, without any live provider or real credentials. */
export function stoppedTurn(
  error: "aborted" | "stream_error",
  detail: string
): ProviderTurnResult {
  return { ok: false, err: { error, detail, hint: "synthetic test only" } };
}

/** Fake channel/proxy I/O and native local primitives only. Every operation
 * is observable; connect never opens a socket. */
export function hostFixture() {
  const endpoint = {
    send: vi.fn<CompanionChannelEndpoint["send"]>(),
    subscribe: vi.fn<CompanionChannelEndpoint["subscribe"]>(() => () => {}),
    disconnect: vi.fn<CompanionChannelEndpoint["disconnect"]>(),
  } satisfies CompanionChannelEndpoint;
  const proxy = {
    open: vi.fn<BridgeProofProxy["open"]>(() => Promise.resolve()),
    appendUserText: vi.fn<BridgeProofProxy["appendUserText"]>(),
    runTurn: vi.fn<(input: ProviderTurnInput) => Promise<ProviderTurnResult>>(
      (input) => {
        input.onDelta?.(BRIDGE_PROOF_MARKER);
        return Promise.resolve({ ok: true, turn: markerTurn() });
      }
    ),
    appendAssistant: vi.fn<(turn: CompletedTurn) => void>(),
    appendToolResults: vi.fn<(results: ToolResultPayload[]) => void>(),
    flush: vi.fn<BridgeProofProxy["flush"]>(() => Promise.resolve()),
    close: vi.fn<BridgeProofProxy["close"]>(() => Promise.resolve()),
    dispose: vi.fn<BridgeProofProxy["dispose"]>(),
    status: vi.fn<BridgeProofProxy["status"]>(() => ({})),
  } satisfies BridgeProofProxy;

  const connectionClose = vi.fn<BridgeProofConnection["close"]>(() =>
    Promise.resolve("confirmed")
  );
  let receivedDescriptor: BridgeProofDescriptor | undefined;
  const makeConnection = (
    selection: ChannelSelection
  ): BridgeProofConnection => ({
    selection,
    endpoint,
    close: connectionClose,
  });
  const connect = vi.fn<
    (descriptor: BridgeProofDescriptor) => Promise<BridgeProofConnection>
  >((descriptor) => {
    receivedDescriptor = descriptor;
    return Promise.resolve(makeConnection(descriptor.selection));
  });
  const createProxy = vi.fn(() => proxy);
  const dependencies = {
    crypto: vi.fn(() => Promise.resolve(crypto)),
    buffer: vi.fn(() => Promise.resolve({ isUtf8 })),
    nativeBuffer: vi.fn((): typeof Buffer | undefined => Buffer),
    clock: vi.fn(() => ({
      now: () => Date.now(),
      setTimeout: (callback: () => void, ms: number) =>
        setTimeout(callback, ms),
      clearTimeout: (timer: ReturnType<typeof setTimeout>) =>
        clearTimeout(timer),
    })),
    abortController: vi.fn(
      (): typeof AbortController | undefined => AbortController
    ),
    channel: vi.fn(() => Promise.resolve({ connect, createProxy })),
  } satisfies BridgeProofHostDependencies;
  const report = vi.fn<(status: BridgeProofStatus) => void>();
  const checkHost = vi.fn(() => checkBridgeProofHost(dependencies));
  const controller = new BridgeProofController({ checkHost, report });
  return {
    controller,
    dependencies,
    endpoint,
    proxy,
    connect,
    createProxy,
    makeConnection,
    connectionClose,
    report,
    checkHost,
    capabilityCleared: () =>
      receivedDescriptor !== undefined &&
      receivedDescriptor.capability.every((byte) => byte === 0),
  };
}

/** Fake SDK limited to the two allowed context-menu/modal functions. Any
 * selection, song, storage, transaction or launch access is a test failure. */
export function fakeBridgeSdk() {
  const forbidden = vi.fn((name: string): never => {
    throw new Error("Unexpected fake SDK API: " + name);
  });
  const command = Promise.withResolvers<(...args: unknown[]) => void>();
  const modal = Promise.withResolvers<void>();
  const modalOpened = Promise.withResolvers<void>();
  const unregister = vi.fn(() => Promise.resolve());
  const registerCommand = vi.fn(
    (_id: string, listener: (...args: unknown[]) => void) => {
      command.resolve(listener);
    }
  );
  const registerContextMenuAction = vi.fn(() => Promise.resolve(unregister));
  const showModalDialog = vi.fn<
    (url: string, width: number, height: number) => Promise<void>
  >(() => {
    modalOpened.resolve();
    return modal.promise;
  });
  const context = {
    commands: { registerCommand },
    ui: {
      registerContextMenuAction,
      showModalDialog,
      get openExternalUrl() {
        return forbidden("launch");
      },
    },
    get application() {
      return forbidden("application");
    },
    get song() {
      return forbidden("song");
    },
    get environment() {
      return forbidden("storage");
    },
    get resources() {
      return forbidden("resources");
    },
    get withinTransaction() {
      return forbidden("transaction");
    },
    get getObjectFromHandle() {
      return forbidden("selection resolution");
    },
  } as unknown as ExtensionContext<"1.0.0">;
  const fakeSelection = {
    get id() {
      return forbidden("selection argument");
    },
  };
  return {
    context,
    command,
    modal,
    modalOpened,
    unregister,
    registerCommand,
    registerContextMenuAction,
    showModalDialog,
    forbidden,
    fakeSelection,
  };
}
