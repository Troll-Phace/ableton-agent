import { describe, expect, it } from "vitest";

import {
  BRIDGE_PROOF_LIMITS,
  BRIDGE_PROOF_MODELS,
  bridgeProofModeForSelection,
  clearBridgeProofCapability,
  createBridgeProofSelection,
  createBridgeProofStatus,
  decodeBridgeProofTicket,
  encodeBridgeProofTicket,
  validateBridgeProofStatus,
} from "../src/shared/companion-bridge-proof.js";
import {
  DUMMY_DETAIL,
  DUMMY_NONCE,
  dummyDescriptor,
  dummyTicket,
} from "./fixtures/companion-bridge-proof.js";

const NOW = 1700000000000;

describe("C3 fixed synthetic manual handoff contract", () => {
  it.each(["marker", "pending"] as const)(
    "roundtrips a canonical dummy %s ticket with a detached hidden capability",
    (mode) => {
      const source = dummyDescriptor(mode, NOW);
      const ticket = encodeBridgeProofTicket(source, NOW);
      const copy = decodeBridgeProofTicket(ticket, NOW);
      try {
        const expected = {
          host: source.host,
          path: source.path,
          version: source.version,
          port: source.port,
          expiresAt: source.expiresAt,
          selection: source.selection,
        };
        expect(Object.isFrozen(copy)).toBe(true);
        expect(copy).toEqual(expected);
        expect(Object.keys(copy)).not.toContain("capability");
        expect(Object.isFrozen(copy.selection)).toBe(true);
        expect(copy.capability === source.capability).toBe(false);
        expect(
          copy.capability.every((byte, i) => byte === source.capability[i])
        ).toBe(true);
        expect(bridgeProofModeForSelection(copy.selection)).toBe(mode);
        expect(copy.selection.model).toBe(BRIDGE_PROOF_MODELS[mode]);
        expect(encodeBridgeProofTicket(copy, NOW) === ticket).toBe(true);
        clearBridgeProofCapability(copy);
        expect(copy.capability.every((byte) => byte === 0)).toBe(true);
        expect(source.capability.some((byte) => byte !== 0)).toBe(true);
      } finally {
        clearBridgeProofCapability(copy);
        clearBridgeProofCapability(source);
      }
    }
  );

  it("distinguishes an expired dummy ticket without extending its deadline", () => {
    const ticket = dummyTicket("marker", NOW);
    const copy = decodeBridgeProofTicket(
      ticket,
      NOW + BRIDGE_PROOF_LIMITS.capabilityMs - 1
    );
    try {
      expect(copy.expiresAt).toBe(NOW + BRIDGE_PROOF_LIMITS.capabilityMs);
      expect(() => decodeBridgeProofTicket(ticket, copy.expiresAt)).toThrow(
        "ticket_expired"
      );
      expect(() => encodeBridgeProofTicket(copy, copy.expiresAt)).toThrow(
        "ticket_expired"
      );
    } finally {
      clearBridgeProofCapability(copy);
    }
  });

  it.each([
    { port: 0 },
    { port: 65536 },
    { expiresAt: NOW + BRIDGE_PROOF_LIMITS.capabilityMs + 1 },
    { version: 2 },
    { path: "/different-fixture" },
    { capability: new Uint8Array(31).fill(23) },
    { capability: new Uint8Array(32) },
    { note: DUMMY_DETAIL },
  ])(
    "rejects invalid ordinary descriptor values with a fixed code",
    (change) => {
      const source = dummyDescriptor("marker", NOW);
      try {
        expect(() =>
          encodeBridgeProofTicket({ ...source, ...change }, NOW)
        ).toThrow("invalid_ticket");
      } finally {
        clearBridgeProofCapability(source);
      }
    }
  );

  it.each([
    { model: "a-different-model" },
    { accountRevision: 2 },
    { epoch: 2 },
    { conversationId: "different_synthetic_conversation" },
  ])("rejects selections outside the fixed fixture", (change) => {
    const source = dummyDescriptor("marker", NOW);
    try {
      const selection = { ...source.selection, ...change };
      expect(() => bridgeProofModeForSelection(selection)).toThrow(
        "invalid_ticket"
      );
      expect(() =>
        encodeBridgeProofTicket({ ...source, selection }, NOW)
      ).toThrow("invalid_ticket");
    } finally {
      clearBridgeProofCapability(source);
    }
  });

  it("keeps fresh synthetic binding IDs separate", () => {
    const first = createBridgeProofSelection("marker", DUMMY_NONCE);
    const second = createBridgeProofSelection("marker", "f".repeat(32));
    expect(first.pairSessionId).not.toBe(second.pairSessionId);
    expect(first.conversationId).not.toBe(second.conversationId);
    expect(() => createBridgeProofSelection("marker", "short")).toThrow(
      "invalid_ticket"
    );
  });

  it("accepts only bounded canonical ticket text", () => {
    const ticket = dummyTicket("marker", NOW);
    for (const value of [
      undefined,
      "",
      " ".repeat(BRIDGE_PROOF_LIMITS.ticketBytes + 1),
      ticket + " ",
    ]) {
      expect(() => decodeBridgeProofTicket(value, NOW)).toThrow(
        "invalid_ticket"
      );
    }
  });
});

describe("C3 sanitized evidence contract", () => {
  it("defaults unobserved evidence to false and freezes detached observations", () => {
    const recorded = { paired: true, finalAck: false };
    const status = createBridgeProofStatus({
      outcome: "running",
      stage: "final_ack",
      code: "ok",
      mode: "marker",
      evidence: recorded,
    });
    recorded.paired = false;
    recorded.finalAck = true;
    expect(status.evidence.paired).toBe(true);
    expect(status.evidence.finalAck).toBe(false);
    expect(Object.values(status.evidence).filter(Boolean)).toHaveLength(1);
    expect(Object.isFrozen(status)).toBe(true);
    expect(Object.isFrozen(status.evidence)).toBe(true);
    expect(validateBridgeProofStatus(status)).toEqual(status);
    expect(validateBridgeProofStatus(status)).not.toBe(status);
  });

  it("refuses non-fixed codes, extra detail, and non-boolean observations", () => {
    const status = createBridgeProofStatus({
      outcome: "ready",
      stage: "ticket",
      code: "awaiting_ticket",
    });
    for (const value of [
      { ...status, code: DUMMY_DETAIL },
      { ...status, detail: DUMMY_DETAIL },
      { ...status, evidence: { ...status.evidence, finalAck: "yes" } },
      { ...status, evidence: { ...status.evidence, detail: DUMMY_DETAIL } },
    ]) {
      expect(() => validateBridgeProofStatus(value)).toThrow("invalid_status");
    }
    expect(JSON.stringify(status)).not.toContain(DUMMY_DETAIL);
    expect(JSON.stringify(status)).not.toContain(DUMMY_NONCE);
  });
});
