import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { Socket } from "node:net";

import {
  BRIDGE_PROOF_HOST,
  validateBridgeProofStatus,
} from "../../shared/companion-bridge-proof.js";

import type { BridgeProofRuntime } from "./runtime.js";

export const BRIDGE_PROOF_COMPANION_CSRF_HEADER = "x-bridge-proof-csrf";
export const BRIDGE_PROOF_CONTROL_BODY_BYTES = 128;
const HEADER_BYTES = 4096;
const HEADER_FIELDS = 32;
const REQUEST_MS = 5000;
const CLOSE_MS = 1000;

export type BridgeProofCompanionAction = "marker" | "pending" | "stop";

export interface BridgeProofCompanionControlOptions {
  runtime: BridgeProofRuntime;
  html: string;
  buildId: string;
  onStop: (reason?: "listener_failed") => void;
}

export interface BridgeProofCompanionControl {
  url: string;
  close(): Promise<void>;
}

/** Only the three fixed operator actions are accepted. */
export function parseBridgeProofCompanionAction(
  text: unknown
): BridgeProofCompanionAction | undefined {
  if (
    typeof text !== "string" ||
    text.length > BRIDGE_PROOF_CONTROL_BODY_BYTES ||
    !/^[ -~]+$/.test(text)
  )
    return undefined;
  try {
    const row: unknown = JSON.parse(text);
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      Object.keys(row).length !== 1 ||
      !Object.hasOwn(row, "action") ||
      JSON.stringify(row) !== text
    )
      return undefined;
    const action = (row as Record<string, unknown>).action;
    return action === "marker" || action === "pending" || action === "stop"
      ? action
      : undefined;
  } catch {
    return undefined;
  }
}

function countHeader(req: IncomingMessage, name: string): number {
  let count = 0;
  for (let index = 0; index < req.rawHeaders.length; index += 2)
    if (req.rawHeaders[index].toLowerCase() === name) count++;
  return count;
}

function validHeaders(req: IncomingMessage): boolean {
  return (
    req.rawHeaders.length % 2 === 0 &&
    req.rawHeaders.length / 2 <= HEADER_FIELDS &&
    countHeader(req, "host") === 1 &&
    countHeader(req, "origin") <= 1 &&
    countHeader(req, "content-length") <= 1 &&
    countHeader(req, "transfer-encoding") === 0
  );
}

function bodyLength(req: IncomingMessage): number | undefined {
  const raw = req.headers["content-length"];
  if (typeof raw !== "string" || !/^(0|[1-9][0-9]{0,2})$/.test(raw))
    return undefined;
  const n = Number(raw);
  return n <= BRIDGE_PROOF_CONTROL_BODY_BYTES ? n : undefined;
}

function safeTokenMatch(value: unknown, expected: string): boolean {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) return false;
  const a = Buffer.from(value, "ascii");
  const b = Buffer.from(expected, "ascii");
  try {
    return timingSafeEqual(a, b);
  } finally {
    a.fill(0);
    b.fill(0);
  }
}

/** The standalone browser only receives ticket text in response to its
 * explicit issuance action. Status, routes, errors and logs never contain it. */
export function createBridgeProofCompanionControlHandler(
  options: BridgeProofCompanionControlOptions,
  origin: () => string,
  csrf: string,
  scriptNonce: string
): (req: IncomingMessage, res: ServerResponse) => void {
  if (
    !/^[0-9a-f]{64}$/.test(csrf) ||
    !/^[0-9a-f]{32}$/.test(scriptNonce) ||
    !/^[A-Za-z0-9._-]{1,64}$/.test(options.buildId)
  )
    throw new Error("control_failed");
  const { runtime, onStop } = options;
  let stopping = false;
  const html = options.html
    .replaceAll("__BRIDGE_PROOF_CSRF__", csrf)
    .replaceAll("__BRIDGE_PROOF_SCRIPT_NONCE__", scriptNonce)
    .replaceAll("__BRIDGE_PROOF_BUILD_ID__", options.buildId);
  const csp =
    "default-src 'none'; script-src 'nonce-" +
    scriptNonce +
    "'; style-src 'nonce-" +
    scriptNonce +
    "'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  const reply = (
    res: ServerResponse,
    status: number,
    body: object | string,
    page = false
  ): boolean => {
    if (res.destroyed || res.writableEnded) return false;
    try {
      res
        .writeHead(status, {
          "Content-Type": page
            ? "text/html; charset=utf-8"
            : "application/json",
          "Cache-Control": "no-store, max-age=0",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": csp,
          "Cross-Origin-Resource-Policy": "same-origin",
          Connection: "close",
        })
        .end(page ? (body as string) : JSON.stringify(body));
      return true;
    } catch {
      res.destroy();
      return false;
    }
  };
  const reject = (res: ServerResponse, status = 400): void => {
    reply(res, status, { code: "request_rejected" });
  };
  const invoke = async (
    action: BridgeProofCompanionAction,
    res: ServerResponse
  ): Promise<void> => {
    try {
      if (stopping) {
        reject(res, 409);
        return;
      }
      if (action === "stop") {
        stopping = true;
        const status = validateBridgeProofStatus(await runtime.close());
        let notified = false;
        const notify = (): void => {
          if (notified) return;
          notified = true;
          try {
            onStop();
          } catch {
            /* Cleanup is terminal and fixed. */
          }
        };
        res.once("finish", notify);
        res.once("close", notify);
        if (!reply(res, 200, { ok: status.evidence.cleanupComplete, status }))
          notify();
        return;
      }
      if (!runtime.canIssue) {
        reply(res, 409, {
          ok: false,
          status: validateBridgeProofStatus(runtime.snapshot()),
        });
        return;
      }
      const result = await runtime.issue(action);
      const status = validateBridgeProofStatus(result.status);
      if (!result.ok) {
        reply(res, 409, { ok: false, status });
        return;
      }
      // Only this direct manual issuance response can carry the short-lived
      // synthetic ticket. Lost handoff is not retried or exposed by polling.
      if (
        stopping ||
        runtime.closed ||
        !reply(res, 200, {
          ok: true,
          status,
          ticket: result.ticket,
          expiresAt: result.expiresAt,
        })
      )
        await runtime.stopPairing();
    } catch {
      reject(res);
      if (stopping) {
        try {
          onStop();
        } catch {
          /* No raw exception. */
        }
      }
    }
  };
  return (req, res) => {
    try {
      const expected = origin();
      if (
        !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(expected) ||
        req.socket.remoteAddress !== BRIDGE_PROOF_HOST ||
        req.socket.localAddress !== BRIDGE_PROOF_HOST ||
        !validHeaders(req) ||
        req.headers.host !== expected.slice("http://".length) ||
        (req.headers.origin !== undefined && req.headers.origin !== expected)
      ) {
        reject(res, 404);
        return;
      }
      if (req.method === "GET" && (req.url === "/" || req.url === "/status")) {
        if (
          req.headers["content-length"] !== undefined &&
          bodyLength(req) !== 0
        ) {
          reject(res);
          return;
        }
        if (req.url === "/") reply(res, 200, html, true);
        else
          reply(res, 200, {
            status: validateBridgeProofStatus(runtime.snapshot()),
            canIssue: runtime.canIssue,
            closed: runtime.closed,
          });
        return;
      }
      const length = bodyLength(req);
      if (
        req.method !== "POST" ||
        req.url !== "/action" ||
        req.headers.origin !== expected ||
        countHeader(req, "origin") !== 1 ||
        countHeader(req, "content-type") !== 1 ||
        req.headers["content-type"] !== "application/json" ||
        countHeader(req, BRIDGE_PROOF_COMPANION_CSRF_HEADER) !== 1 ||
        !safeTokenMatch(
          req.headers[BRIDGE_PROOF_COMPANION_CSRF_HEADER],
          csrf
        ) ||
        length === undefined ||
        length === 0
      ) {
        reject(res, 403);
        return;
      }
      const declared: number = length;
      let body = "";
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      function cleanup(): void {
        if (timer !== undefined) clearTimeout(timer);
        req.off("data", data);
        req.off("end", end);
        req.off("aborted", abort);
        req.off("close", abort);
        req.off("error", abort);
      }
      function abort(): void {
        if (settled) return;
        settled = true;
        body = "";
        cleanup();
        req.on("error", () => undefined);
        req.destroy();
      }
      function data(chunk: unknown): void {
        if (settled) return;
        if (
          typeof chunk !== "string" ||
          !/^[ -~]*$/.test(chunk) ||
          body.length + chunk.length > declared ||
          body.length + chunk.length > BRIDGE_PROOF_CONTROL_BODY_BYTES
        ) {
          abort();
          return;
        }
        body += chunk;
      }
      function end(): void {
        if (settled) return;
        settled = true;
        cleanup();
        const action =
          body.length === declared
            ? parseBridgeProofCompanionAction(body)
            : undefined;
        body = "";
        if (!action) {
          reject(res);
          return;
        }
        void invoke(action, res);
      }
      try {
        req.setEncoding("utf8");
        req.on("data", data);
        req.once("end", end);
        req.once("aborted", abort);
        req.once("close", abort);
        req.once("error", abort);
        timer = setTimeout(abort, REQUEST_MS);
      } catch {
        abort();
      }
    } catch {
      reject(res);
    }
  };
}

/** Bind only the explicit standalone fixture's control page on an ephemeral
 * 127.0.0.1 port. No browser launch, redirects, discovery or persistence. */
export async function startBridgeProofCompanionControl(
  options: BridgeProofCompanionControlOptions
): Promise<BridgeProofCompanionControl> {
  let server: Server | undefined;
  const sockets = new Set<Socket>();
  let closeTask: Promise<void> | undefined;
  function close(): Promise<void> {
    if (closeTask) return closeTask;
    closeTask = new Promise<void>((resolve, rejectClose) => {
      const listener = server;
      server = undefined;
      if (!listener) {
        resolve();
        return;
      }
      let done = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settle = (confirmed: boolean): void => {
        if (done) return;
        done = true;
        if (timer !== undefined) clearTimeout(timer);
        if (confirmed) resolve();
        else rejectClose(new Error("cleanup_failed"));
      };
      try {
        timer = setTimeout(() => {
          for (const socket of sockets) socket.destroy();
          settle(!listener.listening && sockets.size === 0);
        }, CLOSE_MS);
        listener.close((error) => settle(!error || !listener.listening));
      } catch {
        settle(!listener.listening && sockets.size === 0);
      }
      for (const socket of sockets) socket.destroy();
    });
    return closeTask;
  }
  try {
    if (
      !options.html ||
      !options.html.includes("__BRIDGE_PROOF_CSRF__") ||
      !options.html.includes("__BRIDGE_PROOF_SCRIPT_NONCE__")
    )
      throw new Error("control_failed");
    const csrf = randomBytes(32).toString("hex");
    const scriptNonce = randomBytes(16).toString("hex");
    let origin = "";
    const listener = createServer(
      {
        maxHeaderSize: HEADER_BYTES,
        headersTimeout: REQUEST_MS,
        requestTimeout: REQUEST_MS,
        keepAliveTimeout: CLOSE_MS,
      },
      createBridgeProofCompanionControlHandler(
        options,
        () => origin,
        csrf,
        scriptNonce
      )
    );
    server = listener;
    listener.maxHeadersCount = 0;
    listener.maxConnections = 4;
    listener.maxRequestsPerSocket = 1;
    listener.setTimeout(REQUEST_MS, (socket) => socket.destroy());
    listener.on("connection", (socket) => {
      sockets.add(socket);
      socket.on("error", () => undefined);
      socket.once("close", () => sockets.delete(socket));
      if (closeTask) socket.destroy();
    });
    listener.on("upgrade", (_request, socket) => socket.destroy());
    listener.on("clientError", (_error, socket) => socket.destroy());
    listener.on("error", () => {
      if (origin) {
        void options.runtime.close().catch(() => undefined);
        void close().catch(() => undefined);
        try {
          options.onStop("listener_failed");
        } catch {
          /* Terminal fixture. */
        }
      }
    });
    await new Promise<void>((resolve, rejectListen) => {
      let settled = false;
      const finish = (failed: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        listener.off("error", error);
        if (failed) rejectListen(new Error("control_failed"));
        else resolve();
      };
      const error = (): void => finish(true);
      const timer = setTimeout(error, REQUEST_MS);
      listener.once("error", error);
      try {
        listener.listen(
          { host: BRIDGE_PROOF_HOST, port: 0, exclusive: true },
          () => {
            if (closeTask) {
              try {
                listener.close();
              } catch {
                /* Already terminal. */
              }
              return;
            }
            finish(false);
          }
        );
      } catch {
        finish(true);
      }
    });
    const address = listener.address();
    if (
      !address ||
      typeof address === "string" ||
      address.address !== BRIDGE_PROOF_HOST
    )
      throw new Error("control_failed");
    origin = "http://" + BRIDGE_PROOF_HOST + ":" + String(address.port);
    return { url: origin + "/", close };
  } catch {
    await close();
    throw new Error("control_failed");
  }
}
