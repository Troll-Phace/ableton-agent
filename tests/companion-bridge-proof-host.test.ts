import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BRIDGE_PROOF_LIMITS,
  BRIDGE_PROOF_MODELS,
  BRIDGE_PROOF_PENDING_DELTA,
  BRIDGE_PROOF_REQUESTS,
  createBridgeProofSelection,
} from "../src/shared/companion-bridge-proof.js";
import {
  checkBridgeProofHost,
  classifyBridgeProofHostFailure,
  type BridgeProofHostDependencies,
} from "../src/extension/bridge-proof/host-capabilities.js";
import {
  BRIDGE_PROOF_COMMAND,
  parseBridgeProofControlAction,
  registerBridgeProofFixture,
} from "../src/extension/bridge-proof/index.js";
import type { ProviderTurnResult } from "../src/shared/provider.js";
import {
  DUMMY_DETAIL,
  DUMMY_NONCE,
  DUMMY_ORIGIN,
  dummyTicket,
  fakeBridgeSdk,
  hostFixture,
  markerTurn,
  stoppedTurn,
} from "./fixtures/companion-bridge-proof.js";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("C3 lazy host-capability preflight", () => {
  it("classifies supported local primitives without opening a channel", async () => {
    const f = hostFixture();
    expect(f.dependencies.crypto).not.toHaveBeenCalled();
    expect(f.dependencies.channel).not.toHaveBeenCalled();
    const result = await checkBridgeProofHost(f.dependencies);
    expect(result).toMatchObject({
      ok: true,
      status: {
        outcome: "ready",
        stage: "ticket",
        code: "awaiting_ticket",
        evidence: { capabilitiesReady: true },
      },
    });
    expect(f.dependencies.channel).toHaveBeenCalledTimes(1);
    expect(f.connect).not.toHaveBeenCalled();
    expect(f.createProxy).not.toHaveBeenCalled();
    expect(f.dependencies.crypto.mock.invocationCallOrder[0]).toBeLessThan(
      f.dependencies.channel.mock.invocationCallOrder[0]
    );
  });

  const denied = () =>
    Promise.reject(
      Object.assign(new Error(DUMMY_DETAIL), { code: "ERR_ACCESS_DENIED" })
    );
  const missing = () =>
    Promise.reject(
      Object.assign(new Error(DUMMY_DETAIL), { code: "ERR_MODULE_NOT_FOUND" })
    );
  const failures: Array<
    [string, Partial<BridgeProofHostDependencies>, string, string]
  > = [
    [
      "crypto permission",
      { crypto: denied },
      "host_crypto",
      "permission_denied",
    ],
    [
      "native Buffer",
      { nativeBuffer: () => undefined },
      "host_buffer_utf8",
      "native_unavailable",
    ],
    [
      "UTF8 dependency",
      { buffer: missing },
      "host_buffer_utf8",
      "dependency_unavailable",
    ],
    [
      "clock",
      {
        clock: () => {
          throw new Error(DUMMY_DETAIL);
        },
      },
      "host_timers",
      "timer_failed",
    ],
    [
      "abort",
      { abortController: () => undefined },
      "host_cancellation",
      "native_unavailable",
    ],
    [
      "ws dependency",
      { channel: missing },
      "host_ws",
      "dependency_unavailable",
    ],
  ];
  it.each(failures)(
    "blocks missing or denied %s with a sanitized classification",
    async (_label, overrides, stage, code) => {
      const f = hostFixture();
      const result = await checkBridgeProofHost({
        ...f.dependencies,
        ...overrides,
      });
      expect(result).toMatchObject({
        ok: false,
        status: {
          outcome: "blocked",
          stage,
          code,
          evidence: { capabilitiesReady: false },
        },
      });
      expect(JSON.stringify(result.status)).not.toContain(DUMMY_DETAIL);
      expect(f.connect).not.toHaveBeenCalled();
      expect(f.createProxy).not.toHaveBeenCalled();
      if (stage !== "host_ws")
        expect(f.dependencies.channel).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["EACCES", "permission_denied"],
    ["EPERM", "permission_denied"],
    ["ETIMEDOUT", "timeout"],
    ["MODULE_NOT_FOUND", "dependency_unavailable"],
    ["ordinary_fixture_error", "ws_failed"],
  ])("maps %s to fixed evidence code %s", (code, expected) => {
    expect(
      classifyBridgeProofHostFailure(
        { code, message: DUMMY_DETAIL },
        "ws_failed"
      )
    ).toBe(expected);
  });
});

describe("C3 host controller synthetic operation", () => {
  it("requires explicit preflight and waits for final ACK before pass and close", async () => {
    const f = hostFixture();
    const ticket = dummyTicket();
    expect(await f.controller.runTicket(ticket)).toMatchObject({
      outcome: "idle",
    });
    expect(f.connect).not.toHaveBeenCalled();
    expect(await f.controller.prepare()).toMatchObject({ outcome: "ready" });
    const ackEntered = Promise.withResolvers<void>();
    const ack = Promise.withResolvers<void>();
    f.proxy.flush.mockImplementation(() => {
      ackEntered.resolve();
      return ack.promise;
    });
    const task = f.controller.runTicket(ticket);
    await ackEntered.promise;
    expect(f.controller.snapshot()).toMatchObject({
      outcome: "running",
      stage: "final_ack",
      evidence: {
        markerMatched: true,
        assistantCommitted: true,
        finalAck: false,
        cleanupComplete: false,
      },
    });
    expect(f.proxy.appendUserText).toHaveBeenCalledExactlyOnceWith(
      BRIDGE_PROOF_REQUESTS.marker
    );
    expect(f.proxy.runTurn).toHaveBeenCalledTimes(1);
    const input = f.proxy.runTurn.mock.calls[0][0];
    expect(input.tools).toEqual([]);
    expect(input.snapshot).toBeUndefined();
    expect(input.model).toBe(BRIDGE_PROOF_MODELS.marker);
    expect(f.proxy.appendAssistant).toHaveBeenCalledExactlyOnceWith(
      markerTurn()
    );
    expect(f.proxy.appendToolResults).not.toHaveBeenCalled();
    expect(f.proxy.close).not.toHaveBeenCalled();
    expect(f.capabilityCleared()).toBe(true);
    ack.resolve();
    expect(await task).toMatchObject({
      outcome: "pass",
      stage: "cleanup",
      code: "ok",
      evidence: { finalAck: true, cleanupComplete: true },
    });
    expect(f.proxy.close).toHaveBeenCalledTimes(1);
    expect(f.proxy.dispose).toHaveBeenCalledTimes(1);
    expect(f.connectionClose).toHaveBeenCalledTimes(1);
    expect(f.controller.busy).toBe(false);
    expect(await f.controller.runTicket(ticket)).toMatchObject({
      outcome: "failed",
      stage: "ticket",
      code: "ticket_unavailable",
    });
    expect(f.connect).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.report.mock.calls)).not.toContain(DUMMY_NONCE);
    await f.controller.close();
  });

  it("rejects invalid and expired dummy ticket before a connection", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    expect(await f.controller.runTicket("not a ticket")).toMatchObject({
      outcome: "failed",
      stage: "ticket",
      code: "invalid_ticket",
      evidence: { cleanupComplete: true },
    });
    expect(
      await f.controller.runTicket(
        dummyTicket("marker", Date.now() - BRIDGE_PROOF_LIMITS.capabilityMs)
      )
    ).toMatchObject({
      outcome: "failed",
      stage: "ticket",
      code: "ticket_expired",
    });
    expect(f.connect).not.toHaveBeenCalled();
    await f.controller.close();
  });

  it("blocked preflight leaves channel creation unavailable and never falls back", async () => {
    const f = hostFixture();
    f.dependencies.crypto.mockRejectedValueOnce(
      Object.assign(new Error(DUMMY_DETAIL), { code: "ERR_ACCESS_DENIED" })
    );
    expect(await f.controller.prepare()).toMatchObject({
      outcome: "blocked",
      stage: "host_crypto",
      code: "permission_denied",
    });
    expect(f.controller.canRun).toBe(false);
    expect(await f.controller.runTicket(dummyTicket())).toMatchObject({
      outcome: "blocked",
      stage: "host_crypto",
    });
    expect(f.dependencies.channel).not.toHaveBeenCalled();
    expect(f.connect).not.toHaveBeenCalled();
    expect(f.createProxy).not.toHaveBeenCalled();
    expect(await f.controller.close()).toMatchObject({
      outcome: "blocked",
      evidence: { cleanupComplete: true },
    });
  });

  it("connection denial terminates the attempt and clears dummy capability without fallback", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    f.connect.mockRejectedValueOnce(
      Object.assign(new Error(DUMMY_DETAIL), { code: "EPERM" })
    );
    const ticket = dummyTicket();
    const status = await f.controller.runTicket(ticket);
    expect(status).toMatchObject({
      outcome: "blocked",
      stage: "pairing",
      code: "permission_denied",
      evidence: { paired: false, finalAck: false, cleanupComplete: true },
    });
    expect(
      f.connect.mock.calls[0][0].capability.every((byte) => byte === 0)
    ).toBe(true);
    expect(f.createProxy).not.toHaveBeenCalled();
    expect(f.proxy.runTurn).not.toHaveBeenCalled();
    expect(JSON.stringify(status)).not.toContain(DUMMY_DETAIL);
    expect(await f.controller.runTicket(ticket)).toMatchObject({
      code: "ticket_unavailable",
    });
    expect(f.connect).toHaveBeenCalledTimes(1);
    await f.controller.close();
  });

  it.each(["unknown", "thrown"] as const)(
    "never claims cleanup or permits another Run after %s physical close",
    async (failure) => {
      const f = hostFixture();
      await f.controller.prepare();
      if (failure === "unknown")
        f.connectionClose.mockResolvedValueOnce("unknown");
      else f.connectionClose.mockRejectedValueOnce(new Error(DUMMY_DETAIL));
      const status = await f.controller.runTicket(dummyTicket());
      expect(status).toMatchObject({
        stage: "cleanup",
        code: "cleanup_failed",
        evidence: { finalAck: true, cleanupComplete: false },
      });
      expect(status.outcome).not.toBe("pass");
      expect(f.controller.canRun).toBe(false);
      expect(f.connectionClose).toHaveBeenCalledTimes(1);
      expect(await f.controller.prepare()).toEqual(status);
      expect(
        await f.controller.runTicket(
          dummyTicket("marker", Date.now(), "a".repeat(32))
        )
      ).toEqual(status);
      expect(f.connect).toHaveBeenCalledTimes(1);
      expect(await f.controller.close()).toMatchObject({
        code: "cleanup_failed",
        evidence: { cleanupComplete: false },
      });
    }
  );

  it("does not report pass on failed final ACK", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    f.proxy.flush.mockRejectedValueOnce(new Error(DUMMY_DETAIL));
    const status = await f.controller.runTicket(dummyTicket());
    expect(status).toMatchObject({
      outcome: "failed",
      stage: "final_ack",
      code: "final_ack_failed",
      evidence: {
        assistantCommitted: true,
        finalAck: false,
        cleanupComplete: true,
      },
    });
    expect(f.connectionClose).toHaveBeenCalledTimes(1);
    expect(f.proxy.close).not.toHaveBeenCalled();
    expect(f.proxy.appendToolResults).not.toHaveBeenCalled();
    expect(JSON.stringify(status)).not.toContain(DUMMY_DETAIL);
    await f.controller.close();
  });

  it("does not dispatch a second operation when the first is active", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    const entered = Promise.withResolvers<void>();
    const ack = Promise.withResolvers<void>();
    f.proxy.flush.mockImplementation(() => {
      entered.resolve();
      return ack.promise;
    });
    const active = f.controller.runTicket(dummyTicket());
    await entered.promise;
    expect(f.controller.canRun).toBe(false);
    expect(
      await f.controller.runTicket(
        dummyTicket("marker", Date.now(), "a".repeat(32))
      )
    ).toMatchObject({ outcome: "running" });
    expect(f.connect).toHaveBeenCalledTimes(1);
    ack.resolve();
    expect(await active).toMatchObject({ outcome: "pass" });
    await f.controller.close();
  });

  it("unexpected completion is not committed", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    f.proxy.runTurn.mockResolvedValueOnce({
      ok: true,
      turn: {
        ...markerTurn(),
        blocks: [{ type: "text", text: "other ordinary synthetic text" }],
      },
    });
    expect(await f.controller.runTicket(dummyTicket())).toMatchObject({
      outcome: "failed",
      stage: "completion",
      code: "unexpected_completion",
      evidence: { finalAck: false, cleanupComplete: true },
    });
    expect(f.proxy.appendAssistant).not.toHaveBeenCalled();
    expect(f.proxy.appendToolResults).not.toHaveBeenCalled();
    expect(f.proxy.flush).not.toHaveBeenCalled();
    expect(f.connectionClose).toHaveBeenCalledTimes(1);
    await f.controller.close();
  });

  it("rejects any unexpected tool block entirely instead of dispatching", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    f.proxy.runTurn.mockResolvedValueOnce({
      ok: true,
      turn: {
        ...markerTurn(),
        stopReason: "tool_use",
        blocks: [
          {
            type: "tool_call",
            call: {
              id: "unexpected_synthetic_call",
              name: "live_get_project",
              input: {},
            },
          },
        ],
      },
    });
    expect(await f.controller.runTicket(dummyTicket())).toMatchObject({
      outcome: "failed",
      stage: "completion",
      code: "unexpected_tool_call",
    });
    expect(f.proxy.appendAssistant).not.toHaveBeenCalled();
    expect(f.proxy.appendToolResults).not.toHaveBeenCalled();
    await f.controller.close();
  });

  it("expected pending delta plus explicit cancel proves cancellation without a completion", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    const entered = Promise.withResolvers<void>();
    f.proxy.runTurn.mockImplementationOnce((input) => {
      input.onDelta?.(BRIDGE_PROOF_PENDING_DELTA);
      entered.resolve();
      return new Promise((resolve) =>
        input.signal?.addEventListener(
          "abort",
          () => resolve(stoppedTurn("aborted", "aborted")),
          { once: true }
        )
      );
    });
    const task = f.controller.runTicket(dummyTicket("pending"));
    await entered.promise;
    expect(f.controller.snapshot()).toMatchObject({
      outcome: "running",
      stage: "pending",
      evidence: { pendingDeltaObserved: true, finalAck: false },
    });
    expect(f.proxy.appendUserText).toHaveBeenCalledExactlyOnceWith(
      BRIDGE_PROOF_REQUESTS.pending
    );
    expect(f.controller.cancel()).toBe(true);
    expect(f.controller.cancel()).toBe(false);
    expect(await task).toMatchObject({
      outcome: "pass",
      stage: "cancel",
      code: "cancelled",
      evidence: {
        pendingDeltaObserved: true,
        cancelRequested: true,
        cancelObserved: true,
        finalAck: false,
        cleanupComplete: true,
      },
    });
    expect(f.proxy.appendAssistant).not.toHaveBeenCalled();
    expect(f.proxy.appendToolResults).not.toHaveBeenCalled();
    expect(f.connectionClose).toHaveBeenCalledTimes(1);
    await f.controller.close();
  });

  it("peer disconnect during pending mode remains a failure, not a cancel or replay", async () => {
    const f = hostFixture();
    await f.controller.prepare();
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<ProviderTurnResult>();
    f.proxy.runTurn.mockImplementationOnce((input) => {
      input.onDelta?.(BRIDGE_PROOF_PENDING_DELTA);
      entered.resolve();
      return finish.promise;
    });
    const ticket = dummyTicket("pending");
    const task = f.controller.runTicket(ticket);
    await entered.promise;
    f.proxy.status.mockReturnValue({ failure: "disconnected" });
    finish.resolve(stoppedTurn("stream_error", "disconnected"));
    expect(await task).toMatchObject({
      outcome: "failed",
      stage: "disconnect",
      code: "disconnected",
      evidence: {
        peerDisconnected: true,
        finalAck: false,
        cleanupComplete: true,
      },
    });
    expect(await f.controller.runTicket(ticket)).toMatchObject({
      code: "ticket_unavailable",
    });
    expect(f.connect).toHaveBeenCalledTimes(1);
    expect(f.proxy.appendAssistant).not.toHaveBeenCalled();
    expect(f.connectionClose).toHaveBeenCalledTimes(1);
    await f.controller.close();
  });

  it("bounded close reports unfinished cleanup and ignores late pairing completion", async () => {
    vi.useFakeTimers();
    const f = hostFixture();
    await f.controller.prepare();
    const entered = Promise.withResolvers<void>();
    const connection =
      Promise.withResolvers<ReturnType<typeof f.makeConnection>>();
    f.connect.mockImplementationOnce(() => {
      entered.resolve();
      return connection.promise;
    });
    const task = f.controller.runTicket(dummyTicket());
    await entered.promise;
    const close = f.controller.close();
    expect(f.controller.close()).toBe(close);
    await vi.advanceTimersByTimeAsync(7000);
    const status = await close;
    expect(status).toMatchObject({
      outcome: "blocked",
      stage: "cleanup",
      code: "cleanup_failed",
      evidence: { cleanupComplete: false },
    });
    connection.resolve(
      f.makeConnection(createBridgeProofSelection("marker", DUMMY_NONCE))
    );
    expect(await task).toEqual(status);
    expect(f.controller.snapshot()).toEqual(status);
    expect(f.createProxy).not.toHaveBeenCalled();
    expect(f.connectionClose).toHaveBeenCalledTimes(1);
    expect(f.controller.canRun).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("operation timeout interrupts a pending turn without replay or commit", async () => {
    vi.useFakeTimers();
    const f = hostFixture();
    await f.controller.prepare();
    const entered = Promise.withResolvers<void>();
    f.proxy.runTurn.mockImplementationOnce((input) => {
      input.onDelta?.(BRIDGE_PROOF_PENDING_DELTA);
      entered.resolve();
      return new Promise((resolve) =>
        input.signal?.addEventListener(
          "abort",
          () => resolve(stoppedTurn("aborted", "aborted")),
          { once: true }
        )
      );
    });
    const task = f.controller.runTicket(dummyTicket("pending"));
    await entered.promise;
    await vi.advanceTimersByTimeAsync(BRIDGE_PROOF_LIMITS.operationMs);
    expect(await task).toMatchObject({
      outcome: "failed",
      code: "timeout",
      evidence: { finalAck: false, cleanupComplete: true },
    });
    expect(f.proxy.appendAssistant).not.toHaveBeenCalled();
    expect(f.proxy.runTurn).toHaveBeenCalledTimes(1);
    expect(f.connectionClose).toHaveBeenCalledTimes(1);
    await f.controller.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("C3 isolated fake SDK modal and control", () => {
  it("parses only fixed ordinary control actions and bounded ticket input", () => {
    for (const action of ["prepare", "cancel", "close"])
      expect(parseBridgeProofControlAction(JSON.stringify({ action }))).toEqual(
        { action }
      );
    const ticket = dummyTicket();
    const parsed = parseBridgeProofControlAction(
      JSON.stringify({ action: "run", ticket })
    );
    expect(parsed?.action).toBe("run");
    expect(parsed?.action === "run" && parsed.ticket === ticket).toBe(true);
    for (const value of [
      { action: "other" },
      { action: "prepare", note: "unrelated" },
      { action: "run", ticket: "" },
      {
        action: "run",
        ticket: "x".repeat(BRIDGE_PROOF_LIMITS.ticketBytes + 1),
      },
    ])
      expect(
        parseBridgeProofControlAction(JSON.stringify(value))
      ).toBeUndefined();
  });

  it("registers ordinary context menu and opens one modal, ignoring SDK selection and data APIs", async () => {
    const sdk = fakeBridgeSdk();
    const f = hostFixture();
    const controllerClose = vi.spyOn(f.controller, "close");
    const createController = vi.fn(() => f.controller);
    const close = vi.fn(() => Promise.resolve());
    const startControl = vi.fn(() =>
      Promise.resolve({ url: DUMMY_ORIGIN + "/", close })
    );
    const handle = await registerBridgeProofFixture(sdk.context, {
      createController,
      startControl,
      report: f.report,
    });
    expect(sdk.registerCommand.mock.calls[0][0]).toBe(BRIDGE_PROOF_COMMAND);
    expect(sdk.registerContextMenuAction).toHaveBeenCalledExactlyOnceWith(
      "AudioTrack",
      "Ableton bridge proof — synthetic…",
      BRIDGE_PROOF_COMMAND
    );
    expect(createController).not.toHaveBeenCalled();
    expect(f.checkHost).not.toHaveBeenCalled();
    const invoke = await sdk.command.promise;
    invoke(sdk.fakeSelection);
    invoke(sdk.fakeSelection);
    await sdk.modalOpened.promise;
    expect(sdk.showModalDialog).toHaveBeenCalledExactlyOnceWith(
      DUMMY_ORIGIN + "/",
      540,
      620
    );
    expect(startControl).toHaveBeenCalledTimes(1);
    expect(f.connect).not.toHaveBeenCalled();
    sdk.modal.resolve();
    await handle.dispose();
    expect(controllerClose).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(sdk.unregister).toHaveBeenCalledTimes(1);
    expect(sdk.forbidden).not.toHaveBeenCalled();
  });

  it("does not relaunch a settled modal after unknown channel cleanup", async () => {
    const sdk = fakeBridgeSdk();
    const f = hostFixture();
    const closeControl = vi.fn(() => Promise.resolve());
    const startControl = vi.fn(() =>
      Promise.resolve({ url: DUMMY_ORIGIN + "/", close: closeControl })
    );
    const handle = await registerBridgeProofFixture(sdk.context, {
      createController: () => f.controller,
      startControl,
      report: f.report,
    });
    try {
      const invoke = await sdk.command.promise;
      invoke(sdk.fakeSelection);
      await sdk.modalOpened.promise;
      await f.controller.prepare();
      f.connectionClose.mockResolvedValueOnce("unknown");
      const status = await f.controller.runTicket(dummyTicket());
      expect(status.evidence.cleanupComplete).toBe(false);
      const beforeModalClose = f.report.mock.calls.length;
      sdk.modal.resolve();
      await vi.waitFor(() =>
        expect(
          f.report.mock.calls
            .slice(beforeModalClose)
            .some(
              ([report]) =>
                report.code === "cleanup_failed" &&
                !report.evidence.cleanupComplete
            )
        ).toBe(true)
      );
      expect(closeControl).toHaveBeenCalledTimes(1);
      invoke(sdk.fakeSelection);
      expect(startControl).toHaveBeenCalledTimes(1);
      expect(sdk.showModalDialog).toHaveBeenCalledTimes(1);
    } finally {
      sdk.modal.resolve();
      await handle.dispose();
    }
    expect(sdk.forbidden).not.toHaveBeenCalled();
  });

  it("does not relaunch a settled modal after control listener close rejects", async () => {
    const sdk = fakeBridgeSdk();
    const f = hostFixture();
    const closeControl = vi.fn(() => Promise.reject(new Error(DUMMY_DETAIL)));
    const startControl = vi.fn(() =>
      Promise.resolve({ url: DUMMY_ORIGIN + "/", close: closeControl })
    );
    const handle = await registerBridgeProofFixture(sdk.context, {
      createController: () => f.controller,
      startControl,
      report: f.report,
    });
    try {
      const invoke = await sdk.command.promise;
      invoke(sdk.fakeSelection);
      await sdk.modalOpened.promise;
      sdk.modal.resolve();
      await vi.waitFor(() =>
        expect(
          f.report.mock.calls.some(
            ([status]) =>
              status.code === "cleanup_failed" &&
              !status.evidence.cleanupComplete
          )
        ).toBe(true)
      );
      invoke(sdk.fakeSelection);
      expect(startControl).toHaveBeenCalledTimes(1);
      expect(sdk.showModalDialog).toHaveBeenCalledTimes(1);
    } finally {
      sdk.modal.resolve();
      await handle.dispose();
    }
    expect(sdk.forbidden).not.toHaveBeenCalled();
  });

  it("bounds modal lifetime while an unsettled SDK dialog cannot be relaunched", async () => {
    vi.useFakeTimers();
    const sdk = fakeBridgeSdk();
    const f = hostFixture();
    const close = vi.fn(() => Promise.resolve());
    const startControl = vi.fn(() =>
      Promise.resolve({ url: DUMMY_ORIGIN + "/", close })
    );
    const handle = await registerBridgeProofFixture(sdk.context, {
      createController: () => f.controller,
      startControl,
      report: f.report,
    });
    const invoke = await sdk.command.promise;
    invoke(sdk.fakeSelection);
    await sdk.modalOpened.promise;
    await vi.advanceTimersByTimeAsync(BRIDGE_PROOF_LIMITS.modalMs - 1);
    expect(close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(
      f.report.mock.calls.some(
        ([status]) =>
          status.outcome === "blocked" &&
          status.stage === "modal" &&
          status.code === "timeout"
      )
    ).toBe(true);
    invoke(sdk.fakeSelection);
    expect(startControl).toHaveBeenCalledTimes(1);
    sdk.modal.resolve();
    await handle.dispose();
    expect(sdk.forbidden).not.toHaveBeenCalled();
    expect(sdk.unregister).toHaveBeenCalledTimes(1);
  });
});
