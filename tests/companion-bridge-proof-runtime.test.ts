import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BRIDGE_PROOF_LIMITS,
  BRIDGE_PROOF_MARKER,
  BRIDGE_PROOF_MODELS,
  BRIDGE_PROOF_PENDING_DELTA,
  BRIDGE_PROOF_REQUESTS,
  bridgeProofModeForSelection,
  clearBridgeProofCapability,
  createBridgeProofSelection,
  decodeBridgeProofTicket,
  type BridgeProofMode,
  type BridgeProofStatus,
} from "../src/shared/companion-bridge-proof.js";
import type { ProviderTurnInput } from "../src/shared/provider.js";
import {
  BRIDGE_PROOF_COMPANION_CSRF_HEADER,
  BRIDGE_PROOF_CONTROL_BODY_BYTES,
  parseBridgeProofCompanionAction,
  startBridgeProofCompanionControl,
  type BridgeProofCompanionControlOptions,
} from "../src/companion/bridge-proof/control-server.js";
import { runBridgeProofCompanion } from "../src/companion/bridge-proof/main.js";
import { createBridgeProofRuntime } from "../src/companion/bridge-proof/runtime.js";
import { BridgeProofSyntheticProvider } from "../src/companion/bridge-proof/synthetic-provider.js";
import type {
  SyntheticCompanionServer,
  SyntheticCompanionServerOptions,
} from "../src/companion/channel/server.js";
import type { CompanionSessionProvider } from "../src/companion/channel/session.js";
import {
  DUMMY_NONCE,
  dummyDescriptor,
} from "./fixtures/companion-bridge-proof.js";

afterEach(() => vi.useRealTimers());

const clock = {
  now: () => Date.now(),
  setTimeout: (callback: () => void, delay: number) =>
    setTimeout(callback, delay),
  clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
};

function providerFixture(mode: BridgeProofMode) {
  const selection = createBridgeProofSelection(mode, DUMMY_NONCE);
  const events = vi.fn();
  const signal = new AbortController();
  const onDelta = vi.fn();
  const provider = new BridgeProofSyntheticProvider({
    selection,
    observe: events,
    clock,
  });
  const input: ProviderTurnInput = {
    tools: [],
    model: selection.model,
    signal: signal.signal,
    onDelta,
  };
  return { provider, input, events, signal, onDelta };
}

/** A socket-free runtime seam; only the ordinary authenticated-provider
 * callback is simulated, never the C2 handshake itself. */
function runtimeFixture() {
  let counter = 0;
  const pairings: Array<{
    server: SyntheticCompanionServer;
    pair: () => CompanionSessionProvider;
    close: ReturnType<typeof vi.fn<SyntheticCompanionServer["close"]>>;
  }> = [];
  const startServer = vi.fn(
    async (options: SyntheticCompanionServerOptions) => {
      const descriptor = {
        ...dummyDescriptor(bridgeProofModeForSelection(options.selection)),
        selection: options.selection,
      };
      let provider: CompanionSessionProvider | undefined;
      const close = vi.fn<SyntheticCompanionServer["close"]>(async () => {
        provider?.dispose();
        await Promise.resolve();
        return "confirmed";
      });
      const server: SyntheticCompanionServer = { descriptor, close };
      pairings.push({
        server,
        close,
        pair: () => {
          // The normal C2 path consumes the capability before invoking the factory.
          clearBridgeProofCapability(descriptor);
          provider = options.createProvider(options.selection);
          return provider;
        },
      });
      await Promise.resolve();
      return server;
    }
  );
  const report = vi.fn<(status: BridgeProofStatus) => void>();
  const runtime = createBridgeProofRuntime({
    clock,
    startServer,
    report,
    nonce: () => (++counter).toString(16).padStart(32, "0"),
  });
  return { runtime, startServer, report, pairings };
}

describe("C3 standalone fixed synthetic provider", () => {
  it("emits the exact marker and commits its exact completed turn once", async () => {
    const f = providerFixture("marker");
    f.provider.appendUserText(BRIDGE_PROOF_REQUESTS.marker);
    const result = await f.provider.runTurn(f.input);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("fixed marker did not complete");
    expect(f.onDelta).toHaveBeenCalledExactlyOnceWith(BRIDGE_PROOF_MARKER);
    expect(result.turn).toMatchObject({
      stopReason: "end_turn",
      blocks: [{ type: "text", text: BRIDGE_PROOF_MARKER }],
    });
    f.provider.appendAssistant(result.turn);
    f.provider.dispose();
    f.provider.dispose();
    expect(f.events.mock.calls.flat()).toEqual([
      "fixed_text_appended",
      "marker_completed",
      "assistant_committed",
      "disposed",
    ]);
  });

  it("does not emit a second turn after committing the marker", async () => {
    const f = providerFixture("marker");
    f.provider.appendUserText(BRIDGE_PROOF_REQUESTS.marker);
    const result = await f.provider.runTurn(f.input);
    if (!result.ok) throw new Error("fixed marker did not complete");
    f.provider.appendAssistant(result.turn);
    expect(await f.provider.runTurn(f.input)).toMatchObject({ ok: false });
    expect(f.onDelta).toHaveBeenCalledTimes(1);
    f.provider.dispose();
  });

  it("only accepts its selected fixed request text", async () => {
    const f = providerFixture("pending");
    expect(() =>
      f.provider.appendUserText(BRIDGE_PROOF_REQUESTS.marker)
    ).toThrow();
    expect(await f.provider.runTurn(f.input)).toMatchObject({ ok: false });
    expect(f.onDelta).not.toHaveBeenCalled();
    f.provider.dispose();
  });

  it.each([
    [
      "tool definition",
      {
        tools: [
          { name: "synthetic_echo", input_schema: { type: "object" as const } },
        ],
      },
    ],
    ["snapshot", { snapshot: "ordinary synthetic snapshot" }],
    ["model override", { model: BRIDGE_PROOF_MODELS.pending }],
    ["max tokens", { maxTokens: 32 }],
  ] satisfies Array<[string, Partial<ProviderTurnInput>]>)(
    "does not accept an ordinary %s option outside its fixed lane",
    async (_label, override) => {
      const f = providerFixture("marker");
      f.provider.appendUserText(BRIDGE_PROOF_REQUESTS.marker);
      expect(
        await f.provider.runTurn({ ...f.input, ...override })
      ).toMatchObject({ ok: false });
      expect(f.onDelta).not.toHaveBeenCalled();
      f.provider.dispose();
    }
  );

  it("observes pending cancellation without a completion or residual timer", async () => {
    vi.useFakeTimers();
    const f = providerFixture("pending");
    f.provider.appendUserText(BRIDGE_PROOF_REQUESTS.pending);
    const turn = f.provider.runTurn(f.input);
    expect(f.onDelta).toHaveBeenCalledExactlyOnceWith(
      BRIDGE_PROOF_PENDING_DELTA
    );
    f.signal.abort();
    expect(await turn).toMatchObject({ ok: false, err: { error: "aborted" } });
    f.provider.dispose();
    expect(f.events.mock.calls.flat()).toEqual([
      "fixed_text_appended",
      "pending_delta",
      "cancel_observed",
      "disposed",
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds a pending request when no cancel arrives", async () => {
    vi.useFakeTimers();
    const f = providerFixture("pending");
    f.provider.appendUserText(BRIDGE_PROOF_REQUESTS.pending);
    const turn = f.provider.runTurn(f.input);
    await vi.advanceTimersByTimeAsync(BRIDGE_PROOF_LIMITS.operationMs);
    expect(await turn).toMatchObject({ ok: false, err: { detail: "timeout" } });
    f.provider.dispose();
    expect(f.events.mock.calls.flat()).toEqual([
      "fixed_text_appended",
      "pending_delta",
      "timeout",
      "disposed",
    ]);
    expect(f.onDelta).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("settles pending work on disposal without claiming explicit cancellation", async () => {
    vi.useFakeTimers();
    const f = providerFixture("pending");
    f.provider.appendUserText(BRIDGE_PROOF_REQUESTS.pending);
    const turn = f.provider.runTurn(f.input);
    f.provider.dispose();
    expect(await turn).toMatchObject({
      ok: false,
      err: { detail: "disposed" },
    });
    expect(f.events.mock.calls.flat()).toEqual([
      "fixed_text_appended",
      "pending_delta",
      "disposed",
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("C3 pairing runtime with socket-free server seam", () => {
  it("issues only explicitly, expires the pairing, and permits only explicit replacement", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    expect(f.startServer).not.toHaveBeenCalled();
    expect(f.runtime.snapshot().outcome).toBe("idle");
    const first = await f.runtime.issue("marker");
    if (!first.ok) throw new Error("dummy issuance failed");
    expect(first.expiresAt - Date.now()).toBe(BRIDGE_PROOF_LIMITS.capabilityMs);
    expect(f.runtime.canIssue).toBe(false);
    expect((await f.runtime.issue("pending")).ok).toBe(false);
    expect(f.startServer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(BRIDGE_PROOF_LIMITS.capabilityMs);
    expect(f.pairings[0].close).toHaveBeenCalledTimes(1);
    expect(
      f.pairings[0].server.descriptor.capability.every((byte) => byte === 0)
    ).toBe(true);
    expect(f.runtime.snapshot()).toMatchObject({
      outcome: "closed",
      code: "ticket_expired",
      evidence: { cleanupComplete: true },
    });
    expect(f.runtime.canIssue).toBe(true);
    expect(f.startServer).toHaveBeenCalledTimes(1);
    const second = await f.runtime.issue("pending");
    if (!second.ok) throw new Error("dummy replacement failed");
    expect(first.ticket === second.ticket).toBe(false);
    expect(f.startServer).toHaveBeenCalledTimes(2);
    expect(f.runtime.snapshot()).toMatchObject({
      mode: "pending",
      evidence: { ticketIssued: true, cleanupComplete: false },
    });
    expect(JSON.stringify(f.report.mock.calls).includes(second.ticket)).toBe(
      false
    );
    await f.runtime.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("records synthetic marker commitment but not host-only final ACK", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    const issued = await f.runtime.issue("marker");
    if (!issued.ok) throw new Error("dummy issuance failed");
    const descriptor = decodeBridgeProofTicket(issued.ticket, Date.now());
    expect(descriptor.selection.model).toBe(BRIDGE_PROOF_MODELS.marker);
    clearBridgeProofCapability(descriptor);
    const provider = f.pairings[0].pair();
    provider.appendUserText(BRIDGE_PROOF_REQUESTS.marker);
    const onDelta = vi.fn();
    const result = await provider.runTurn({
      tools: [],
      model: BRIDGE_PROOF_MODELS.marker,
      signal: new AbortController().signal,
      onDelta,
    });
    if (!result.ok) throw new Error("fixed marker did not complete");
    provider.appendAssistant(result.turn);
    expect(onDelta).toHaveBeenCalledExactlyOnceWith(BRIDGE_PROOF_MARKER);
    expect(f.runtime.snapshot()).toMatchObject({
      evidence: {
        ticketConsumed: true,
        paired: true,
        fixedTextAppended: true,
        markerMatched: true,
        assistantCommitted: true,
        finalAck: false,
      },
    });
    provider.dispose();
    await f.runtime.stopPairing();
    expect(f.runtime.snapshot()).toMatchObject({
      outcome: "closed",
      evidence: { cleanupComplete: true, finalAck: false },
    });
    expect(f.pairings[0].close).toHaveBeenCalledTimes(1);
    expect(f.runtime.canIssue).toBe(true);
    await f.runtime.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels a pending synthetic turn and closes the pairing without issuing a replacement", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    expect((await f.runtime.issue("pending")).ok).toBe(true);
    const provider = f.pairings[0].pair();
    const signal = new AbortController();
    const onDelta = vi.fn();
    provider.appendUserText(BRIDGE_PROOF_REQUESTS.pending);
    const turn = provider.runTurn({
      tools: [],
      model: BRIDGE_PROOF_MODELS.pending,
      signal: signal.signal,
      onDelta,
    });
    expect(onDelta).toHaveBeenCalledExactlyOnceWith(BRIDGE_PROOF_PENDING_DELTA);
    expect(f.runtime.snapshot()).toMatchObject({
      stage: "pending",
      evidence: { pendingDeltaObserved: true },
    });
    signal.abort();
    expect(await turn).toMatchObject({ ok: false });
    provider.dispose();
    await f.runtime.stopPairing();
    expect(f.runtime.snapshot()).toMatchObject({
      outcome: "closed",
      evidence: {
        cancelObserved: true,
        assistantCommitted: false,
        finalAck: false,
        cleanupComplete: true,
      },
    });
    expect(f.startServer).toHaveBeenCalledTimes(1);
    await f.runtime.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("terminal process close is idempotent and clears the active pairing", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    expect((await f.runtime.issue("marker")).ok).toBe(true);
    const close = f.runtime.close();
    expect(f.runtime.close()).toBe(close);
    expect(await close).toMatchObject({
      outcome: "closed",
      evidence: { cleanupComplete: true },
    });
    expect(f.runtime.closed).toBe(true);
    expect(f.runtime.canIssue).toBe(false);
    expect((await f.runtime.issue("pending")).ok).toBe(false);
    expect(f.startServer).toHaveBeenCalledTimes(1);
    expect(f.pairings[0].close).toHaveBeenCalledTimes(1);
    expect(
      f.pairings[0].server.descriptor.capability.every((byte) => byte === 0)
    ).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not issue a ticket when the listener startup fails", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    f.startServer.mockRejectedValueOnce(
      new Error("ordinary fake listener failure")
    );
    expect(await f.runtime.issue("marker")).toMatchObject({
      ok: false,
      status: {
        outcome: "blocked",
        code: "ticket_unavailable",
        evidence: { cleanupComplete: true },
      },
    });
    expect(f.startServer).toHaveBeenCalledTimes(1);
    expect(f.runtime.canIssue).toBe(true);
    expect(JSON.stringify(f.report.mock.calls)).not.toContain(
      "ordinary fake listener failure"
    );
    await f.runtime.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not permit replacement when closing the listener fails", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    expect((await f.runtime.issue("marker")).ok).toBe(true);
    f.pairings[0].close.mockRejectedValueOnce(
      new Error("ordinary fake close failure")
    );
    expect(await f.runtime.stopPairing()).toMatchObject({
      outcome: "blocked",
      code: "cleanup_failed",
      evidence: { cleanupComplete: false },
    });
    expect(f.runtime.canIssue).toBe(false);
    expect((await f.runtime.issue("pending")).ok).toBe(false);
    expect(f.startServer).toHaveBeenCalledTimes(1);
    await f.runtime.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("records unknown physical close without allowing replacement or reporting completion", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    expect((await f.runtime.issue("marker")).ok).toBe(true);
    f.pairings[0].close.mockResolvedValueOnce("unknown");
    const status = await f.runtime.stopPairing();
    expect(status).toMatchObject({
      outcome: "blocked",
      stage: "cleanup",
      code: "cleanup_failed",
      evidence: { cleanupComplete: false },
    });
    expect(f.runtime.canIssue).toBe(false);
    expect((await f.runtime.issue("pending")).ok).toBe(false);
    expect(f.startServer).toHaveBeenCalledTimes(1);
    expect(await f.runtime.close()).toEqual(status);
    expect(f.pairings[0].close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("records unknown after bounded close deadline even if a delayed fake close later settles", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    expect((await f.runtime.issue("marker")).ok).toBe(true);
    const delayed = Promise.withResolvers<"confirmed" | "unknown">();
    f.pairings[0].close.mockReturnValueOnce(delayed.promise);
    const stopping = f.runtime.stopPairing();
    await vi.advanceTimersByTimeAsync(7000);
    const status = await stopping;
    expect(status).toMatchObject({
      outcome: "blocked",
      stage: "cleanup",
      code: "cleanup_failed",
      evidence: { cleanupComplete: false },
    });
    expect(f.runtime.canIssue).toBe(false);
    delayed.resolve("confirmed");
    await vi.advanceTimersByTimeAsync(0);
    expect(f.runtime.snapshot()).toEqual(status);
    expect((await f.runtime.issue("pending")).ok).toBe(false);
    expect(f.startServer).toHaveBeenCalledTimes(1);
    await f.runtime.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds channel lifetime after an ordinary pairing without a turn", async () => {
    vi.useFakeTimers();
    const f = runtimeFixture();
    expect((await f.runtime.issue("marker")).ok).toBe(true);
    f.pairings[0].pair();
    await vi.advanceTimersByTimeAsync(BRIDGE_PROOF_LIMITS.capabilityMs);
    expect(f.pairings[0].close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(
      BRIDGE_PROOF_LIMITS.channelMs - BRIDGE_PROOF_LIMITS.capabilityMs
    );
    expect(f.runtime.snapshot()).toMatchObject({
      outcome: "failed",
      code: "timeout",
      evidence: { cleanupComplete: true },
    });
    expect(f.pairings[0].close).toHaveBeenCalledTimes(1);
    expect(f.startServer).toHaveBeenCalledTimes(1);
    await f.runtime.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("C3 companion control and lifecycle", () => {
  it("parses only the three fixed actions within the ordinary body limit", () => {
    for (const action of ["marker", "pending", "stop"])
      expect(parseBridgeProofCompanionAction(JSON.stringify({ action }))).toBe(
        action
      );
    expect(
      parseBridgeProofCompanionAction(JSON.stringify({ action: "other" }))
    ).toBeUndefined();
    expect(
      parseBridgeProofCompanionAction(
        JSON.stringify({ action: "marker", note: "ordinary text" })
      )
    ).toBeUndefined();
    expect(
      parseBridgeProofCompanionAction(
        "x".repeat(BRIDGE_PROOF_CONTROL_BODY_BYTES + 1)
      )
    ).toBeUndefined();
  });

  it("runs the ordinary control page lifecycle with a fake pairing listener", async () => {
    const f = runtimeFixture();
    const onStop = vi.fn();
    const control = await startBridgeProofCompanionControl({
      runtime: f.runtime,
      html: '<main data-csrf="__BRIDGE_PROOF_CSRF__" data-nonce="__BRIDGE_PROOF_SCRIPT_NONCE__">__BRIDGE_PROOF_BUILD_ID__</main>',
      buildId: "test-build",
      onStop,
    });
    try {
      const page = await fetch(control.url);
      expect(page.status).toBe(200);
      expect(page.headers.get("cache-control")).toContain("no-store");
      const html = await page.text();
      const csrf = /data-csrf="([a-f0-9]{64})"/.exec(html)?.[1];
      if (!csrf) throw new Error("missing fixture control token");
      expect(html).toContain("test-build");
      const initial = await fetch(new URL("status", control.url));
      expect(await initial.json()).toMatchObject({
        canIssue: true,
        closed: false,
        status: { outcome: "idle" },
      });
      expect(f.startServer).not.toHaveBeenCalled();
      const post = (action: string) =>
        fetch(new URL("action", control.url), {
          method: "POST",
          headers: {
            origin: new URL(control.url).origin,
            "content-type": "application/json",
            [BRIDGE_PROOF_COMPANION_CSRF_HEADER]: csrf,
          },
          body: JSON.stringify({ action }),
        });
      const marker = await post("marker");
      expect(marker.status).toBe(200);
      const markerBody: unknown = await marker.json();
      expect(markerBody).toMatchObject({
        ok: true,
        status: { code: "ticket_issued" },
      });
      const status = await fetch(new URL("status", control.url));
      const statusBody = await status.text();
      expect(statusBody.includes('"ticket":')).toBe(false);
      expect(f.startServer).toHaveBeenCalledTimes(1);
      const competing = await post("pending");
      expect(competing.status).toBe(409);
      await competing.text();
      const stopped = await post("stop");
      expect(stopped.status).toBe(200);
      expect(await stopped.json()).toMatchObject({
        ok: true,
        status: { outcome: "closed", evidence: { cleanupComplete: true } },
      });
      await vi.waitFor(() => expect(onStop).toHaveBeenCalledTimes(1));
      expect(f.startServer).toHaveBeenCalledTimes(1);
    } finally {
      await f.runtime.close();
      await control.close();
    }
  });

  it.each(["SIGINT", "SIGTERM", "stop", "lifetime"] as const)(
    "settles the companion entry on %s with no automatic pairing",
    async (reason) => {
      vi.useFakeTimers();
      const f = runtimeFixture();
      const ready = Promise.withResolvers<void>();
      const signals = new Map<string, () => void>();
      const announce = vi.fn(() => ready.resolve());
      const close = vi.fn(() => Promise.resolve());
      let controlOptions: BridgeProofCompanionControlOptions | undefined;
      const task = runBridgeProofCompanion({
        html: "fixture",
        buildId: "test-build",
        dependencies: {
          createRuntime: () => f.runtime,
          startControl: (options) => {
            controlOptions = options;
            return Promise.resolve({ url: "http://127.0.0.1:12345/", close });
          },
          onSignal: (signal, callback) => {
            signals.set(signal, callback);
          },
          offSignal: (signal) => {
            signals.delete(signal);
          },
          announce,
          setTimeout: clock.setTimeout,
          clearTimeout: clock.clearTimeout,
        },
      });
      await ready.promise;
      expect(announce).toHaveBeenCalledExactlyOnceWith(
        "test-build",
        "http://127.0.0.1:12345/"
      );
      expect(f.startServer).not.toHaveBeenCalled();
      if (reason === "lifetime")
        await vi.advanceTimersByTimeAsync(BRIDGE_PROOF_LIMITS.modalMs);
      else if (reason === "stop") controlOptions?.onStop();
      else signals.get(reason)?.();
      expect(await task).toBe(0);
      expect(close).toHaveBeenCalledTimes(1);
      expect(f.runtime.closed).toBe(true);
      expect(signals.size).toBe(0);
      expect(f.startServer).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    }
  );
});
