import {
  COMPANION_CHANNEL_VERSION,
  validateChannelSelection,
  type ChannelSelection,
} from "./companion-channel.js";

/** Isolated fixture constants, not production settings or user options. */
export const BRIDGE_PROOF_HOST = "127.0.0.1" as const;
export const BRIDGE_PROOF_PATH = "/companion-channel" as const;
export const BRIDGE_PROOF_VERSION = COMPANION_CHANNEL_VERSION;
export const BRIDGE_PROOF_LIMITS = Object.freeze({
  ticketBytes: 2048,
  capabilityBytes: 32,
  capabilityMs: 30000,
  attempts: 3,
  operationMs: 30000,
  channelMs: 120000,
  modalMs: 600000,
});

export type BridgeProofMode = "marker" | "pending";
export const BRIDGE_PROOF_MODELS = Object.freeze({
  marker: "ableton-bridge-proof-marker",
  pending: "ableton-bridge-proof-pending",
});
export const BRIDGE_PROOF_REQUESTS = Object.freeze({
  marker: "ableton bridge proof marker v1",
  pending: "ableton bridge proof pending v1",
});
export const BRIDGE_PROOF_MARKER = "ableton bridge proof complete v1";
export const BRIDGE_PROOF_PENDING_DELTA = "ableton bridge proof waiting v1";

const PAIR_PREFIX = "bridge_proof_pair_";
const CONVERSATION_PREFIX = "bridge_proof_conversation_";
const NONCE_PATTERN = /^[0-9a-f]{32}$/;

/** Structural C2 descriptor contract. No Node, DOM, or companion runtime
 * import is needed to validate the explicitly passed fixture-only ticket. */
export interface BridgeProofDescriptor {
  readonly host: typeof BRIDGE_PROOF_HOST;
  readonly path: typeof BRIDGE_PROOF_PATH;
  readonly version: typeof BRIDGE_PROOF_VERSION;
  readonly port: number;
  readonly expiresAt: number;
  readonly selection: ChannelSelection;
  /** Mutable, independently owned synthetic test capability. */
  readonly capability: Uint8Array;
}

export type BridgeProofFaultCode =
  | "invalid_ticket"
  | "ticket_expired"
  | "invalid_status";

/** Fixed code only: never attach ticket text, capability, or descriptor data. */
export class BridgeProofFault extends Error {
  constructor(readonly code: BridgeProofFaultCode) {
    super(code);
    this.name = "BridgeProofFault";
  }
}

function invalidTicket(): never {
  throw new BridgeProofFault("invalid_ticket");
}

function invalidStatus(): never {
  throw new BridgeProofFault("invalid_status");
}

function exactRecord(
  value: unknown,
  keys: readonly string[],
  reject: () => never
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return reject();
  const actual = Reflect.ownKeys(value);
  if (
    actual.length !== keys.length ||
    !keys.every((key) => actual.includes(key))
  )
    return reject();
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) return reject();
  }
  return value as Record<string, unknown>;
}

/** Build only a synthetic selection. A fresh caller-generated 128-bit
 * lowercase hexadecimal nonce identifies each new pairing/conversation.
 * The account revision and epoch are fixed fixture values, never real account
 * data; freshness is supplied by the new nonce. */
export function createBridgeProofSelection(
  mode: BridgeProofMode,
  nonce: string
): ChannelSelection {
  if (
    (mode !== "marker" && mode !== "pending") ||
    typeof nonce !== "string" ||
    !NONCE_PATTERN.test(nonce)
  )
    invalidTicket();
  return Object.freeze({
    pairSessionId: PAIR_PREFIX + nonce,
    epoch: 1,
    conversationId: CONVERSATION_PREFIX + nonce,
    accountRevision: 1,
    model: BRIDGE_PROOF_MODELS[mode],
  });
}

function fixtureSelection(value: unknown): {
  selection: ChannelSelection;
  mode: BridgeProofMode;
} {
  // C1 validates exact keys and the generic binding types. Further restrict
  // this fixture to its own fixed model, account revision, epoch and IDs.
  const selection = validateChannelSelection(value);
  const nonce = selection.pairSessionId.slice(PAIR_PREFIX.length);
  if (
    !selection.pairSessionId.startsWith(PAIR_PREFIX) ||
    !NONCE_PATTERN.test(nonce) ||
    selection.conversationId !== CONVERSATION_PREFIX + nonce ||
    selection.epoch !== 1 ||
    selection.accountRevision !== 1
  )
    invalidTicket();
  const mode =
    selection.model === BRIDGE_PROOF_MODELS.marker
      ? "marker"
      : selection.model === BRIDGE_PROOF_MODELS.pending
        ? "pending"
        : invalidTicket();
  return { selection, mode };
}

/** Determine the fixed fixture behavior from the authenticated selection,
 * without accepting user-entered prompts or model names. */
export function bridgeProofModeForSelection(value: unknown): BridgeProofMode {
  try {
    return fixtureSelection(value).mode;
  } catch {
    return invalidTicket();
  }
}

const TICKET_KEYS = [
  "host",
  "path",
  "version",
  "port",
  "expiresAt",
  "selection",
  "capability",
] as const;
type TicketAddress = Omit<BridgeProofDescriptor, "capability">;

function validatedAddress(
  record: Record<string, unknown>,
  now: number
): TicketAddress {
  const { host, path, version, port, expiresAt } = record;
  if (
    !Number.isSafeInteger(now) ||
    now < 0 ||
    host !== BRIDGE_PROOF_HOST ||
    path !== BRIDGE_PROOF_PATH ||
    version !== BRIDGE_PROOF_VERSION ||
    typeof port !== "number" ||
    !Number.isSafeInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof expiresAt !== "number" ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt - now > BRIDGE_PROOF_LIMITS.capabilityMs
  )
    invalidTicket();
  // Validate selection before distinguishing expiration; both errors are fixed.
  const { selection } = fixtureSelection(record.selection);
  if (expiresAt <= now) throw new BridgeProofFault("ticket_expired");
  return { host, path, version, port, expiresAt, selection };
}

function capabilityText(capability: Uint8Array): string {
  if (
    !(capability instanceof Uint8Array) ||
    capability.byteLength !== BRIDGE_PROOF_LIMITS.capabilityBytes ||
    !capability.some((byte) => byte !== 0)
  )
    invalidTicket();
  return Array.from(capability, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function formatTicket(address: TicketAddress, capability: string): string {
  // The field order is part of the canonical manual handoff format. Every
  // accepted value is ASCII and bounded; chars therefore equal UTF-8 bytes.
  const text = JSON.stringify({
    host: address.host,
    path: address.path,
    version: address.version,
    port: address.port,
    expiresAt: address.expiresAt,
    selection: address.selection,
    capability,
  });
  if (text.length > BRIDGE_PROOF_LIMITS.ticketBytes) invalidTicket();
  return text;
}

/** Encode an existing one-use fixture descriptor for explicit manual handoff.
 * The returned text is ephemeral test capability material: do not log,
 * persist, put in a URL or automatically read/write a clipboard. This codec
 * does not mint a capability or extend its lifetime. C2 enforces one use. */
export function encodeBridgeProofTicket(
  descriptor: unknown,
  now = Date.now()
): string {
  try {
    const record = exactRecord(descriptor, TICKET_KEYS, invalidTicket);
    const address = validatedAddress(record, now);
    if (!(record.capability instanceof Uint8Array)) invalidTicket();
    return formatTicket(address, capabilityText(record.capability));
  } catch (error) {
    if (error instanceof BridgeProofFault) throw error;
    return invalidTicket();
  }
}

/** Decode a canonical bounded manual ticket into an exact C2 descriptor.
 * Copies a fresh mutable capability; callers must clear it after the one
 * pairing attempt. A copied ticket cannot restore a consumed C2 pairing. */
export function decodeBridgeProofTicket(
  ticket: unknown,
  now = Date.now()
): BridgeProofDescriptor {
  let bytes: Uint8Array | undefined;
  try {
    if (
      typeof ticket !== "string" ||
      ticket.length === 0 ||
      ticket.length > BRIDGE_PROOF_LIMITS.ticketBytes ||
      !/^[ -~]+$/.test(ticket)
    )
      invalidTicket();
    const value: unknown = JSON.parse(ticket);
    const record = exactRecord(value, TICKET_KEYS, invalidTicket);
    const address = validatedAddress(record, now);
    if (
      typeof record.capability !== "string" ||
      !/^[0-9a-f]{64}$/.test(record.capability) ||
      /^0+$/.test(record.capability)
    )
      invalidTicket();
    // Canonical equality rejects duplicated keys, unexpected spacing,
    // alternative escaping, and noncanonical selection representation.
    if (formatTicket(address, record.capability) !== ticket) invalidTicket();
    bytes = new Uint8Array(BRIDGE_PROOF_LIMITS.capabilityBytes);
    for (let i = 0; i < bytes.length; i++)
      bytes[i] = Number.parseInt(record.capability.slice(i * 2, i * 2 + 2), 16);
    // Match the C2 descriptor: the capability is accessible only explicitly,
    // and omitted from ordinary object/JSON enumeration.
    Object.defineProperty(address, "capability", {
      value: bytes,
      enumerable: false,
      writable: false,
      configurable: false,
    });
    return Object.freeze(address) as BridgeProofDescriptor;
  } catch (error) {
    bytes?.fill(0);
    if (error instanceof BridgeProofFault) throw error;
    return invalidTicket();
  }
}

/** Drop the caller-owned mutable synthetic bytes when an attempt settles.
 * This is best-effort buffer clearing, not a JS memory-erasure guarantee. */
export function clearBridgeProofCapability(
  descriptor: BridgeProofDescriptor
): void {
  descriptor.capability.fill(0);
}

export const BRIDGE_PROOF_OUTCOMES = Object.freeze([
  "idle",
  "ready",
  "running",
  "pass",
  "blocked",
  "failed",
  "cancelled",
  "closed",
] as const);
export type BridgeProofOutcome = (typeof BRIDGE_PROOF_OUTCOMES)[number];

export const BRIDGE_PROOF_STAGES = Object.freeze([
  "activation",
  "modal",
  "control",
  "host_crypto",
  "host_buffer_utf8",
  "host_timers",
  "host_cancellation",
  "host_ws",
  "ticket",
  "pairing",
  "open",
  "append_text",
  "turn",
  "completion",
  "commit",
  "final_ack",
  "pending",
  "cancel",
  "disconnect",
  "cleanup",
] as const);
export type BridgeProofStage = (typeof BRIDGE_PROOF_STAGES)[number];

export const BRIDGE_PROOF_CODES = Object.freeze([
  "not_started",
  "ready",
  "ok",
  "operator_required",
  "operation_busy",
  "awaiting_ticket",
  "ticket_issued",
  "ticket_consumed",
  "invalid_ticket",
  "ticket_expired",
  "ticket_unavailable",
  "native_unavailable",
  "permission_denied",
  "dependency_unavailable",
  "crypto_failed",
  "buffer_failed",
  "timer_failed",
  "cancellation_failed",
  "ws_failed",
  "modal_failed",
  "control_failed",
  "request_rejected",
  "pairing_failed",
  "connection_failed",
  "open_failed",
  "append_failed",
  "turn_failed",
  "unexpected_completion",
  "unexpected_delta",
  "unexpected_tool_call",
  "commit_failed",
  "final_ack_failed",
  "pending_delta",
  "cancelled",
  "disconnected",
  "timeout",
  "cleanup_failed",
  "closed",
] as const);
export type BridgeProofCode = (typeof BRIDGE_PROOF_CODES)[number];

const EVIDENCE_KEYS = [
  "capabilitiesReady",
  "ticketIssued",
  "ticketConsumed",
  "paired",
  "opened",
  "fixedTextAppended",
  "markerMatched",
  "pendingDeltaObserved",
  "assistantCommitted",
  "finalAck",
  "cancelRequested",
  "cancelObserved",
  "peerDisconnected",
  "cleanupComplete",
] as const;
export type BridgeProofEvidence = Readonly<
  Record<(typeof EVIDENCE_KEYS)[number], boolean>
>;

/** Sanitized observations only. Neither status nor evidence carries input,
 * marker content, pairing IDs, keys, ports, URLs, exception text or provider
 * data. Host finalAck means its local flush settled, not merely a server
 * commit. The companion must not infer that flag from its own append. */
export interface BridgeProofStatus {
  readonly outcome: BridgeProofOutcome;
  readonly stage: BridgeProofStage;
  readonly code: BridgeProofCode;
  readonly mode: BridgeProofMode | null;
  readonly evidence: BridgeProofEvidence;
}

const STATUS_KEYS = ["outcome", "stage", "code", "mode", "evidence"] as const;

function includes<const T extends string>(
  values: readonly T[],
  value: unknown
): value is T {
  return (
    typeof value === "string" && (values as readonly string[]).includes(value)
  );
}

/** Validate and detach the entire status projection. Unknown fields and
 * non-fixed codes are never reflected into a control or evidence surface. */
export function validateBridgeProofStatus(value: unknown): BridgeProofStatus {
  try {
    const row = exactRecord(value, STATUS_KEYS, invalidStatus);
    if (
      !includes(BRIDGE_PROOF_OUTCOMES, row.outcome) ||
      !includes(BRIDGE_PROOF_STAGES, row.stage) ||
      !includes(BRIDGE_PROOF_CODES, row.code) ||
      (row.mode !== null && row.mode !== "marker" && row.mode !== "pending")
    )
      invalidStatus();
    const raw = exactRecord(row.evidence, EVIDENCE_KEYS, invalidStatus);
    const entries = EVIDENCE_KEYS.map((key) => {
      if (typeof raw[key] !== "boolean") invalidStatus();
      return [key, raw[key]] as const;
    });
    const evidence = Object.freeze(
      Object.fromEntries(entries)
    ) as BridgeProofEvidence;
    return Object.freeze({
      outcome: row.outcome,
      stage: row.stage,
      code: row.code,
      mode: row.mode,
      evidence,
    });
  } catch {
    return invalidStatus();
  }
}

/** Construct a detached status from fixed flags, defaulting unobserved
 * evidence to false. A caller must not mark an unverified observation. */
export function createBridgeProofStatus(input: {
  outcome: BridgeProofOutcome;
  stage: BridgeProofStage;
  code: BridgeProofCode;
  mode?: BridgeProofMode | null;
  evidence?: Partial<BridgeProofEvidence>;
}): BridgeProofStatus {
  const evidence = {
    ...Object.fromEntries(EVIDENCE_KEYS.map((key) => [key, false])),
    ...input.evidence,
  };
  return validateBridgeProofStatus({
    outcome: input.outcome,
    stage: input.stage,
    code: input.code,
    mode: input.mode ?? null,
    evidence,
  });
}
