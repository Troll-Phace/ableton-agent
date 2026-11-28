import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { Socket } from "node:net";

import {
  initialize,
  type ActivationContext,
  type ExtensionContext,
} from "@ableton-extensions/sdk";

import {
  BRIDGE_PROOF_HOST,
  BRIDGE_PROOF_LIMITS,
  createBridgeProofStatus,
  validateBridgeProofStatus,
  type BridgeProofStatus,
} from "../../shared/companion-bridge-proof.js";

import { BridgeProofController } from "./controller.js";
import { classifyBridgeProofHostFailure } from "./host-capabilities.js";

declare const __BRIDGE_PROOF_WEBVIEW__: string;
declare const __BRIDGE_PROOF_BUILD_ID__: string;

export const BRIDGE_PROOF_COMMAND = "feasibility.p15_4c3.open";
export const BRIDGE_PROOF_CSRF_HEADER = "x-bridge-proof-csrf";
export const BRIDGE_PROOF_CONTROL_BODY_BYTES = 4096;
const CONTROL_HEADER_BYTES = 4096;
const CONTROL_HEADER_LIMIT = 32;
const CONTROL_DEADLINE_MS = 5000;
const PREFIX = "[ableton-bridge-proof]";
const BUILD_ID =
  typeof __BRIDGE_PROOF_BUILD_ID__ === "string" &&
  /^[A-Za-z0-9._-]{1,64}$/.test(__BRIDGE_PROOF_BUILD_ID__)
    ? __BRIDGE_PROOF_BUILD_ID__
    : "unbuilt";

// Fixed diagnostic vocabulary, separate from the existing outcome/status contract.
// No exception, URL, nonce, request, or SDK argument enters these records.
type LaunchDiagnostic =
  | "launch_started"
  | "controller_ready"
  | "template_check_started"
  | "template_checked"
  | "imports_started"
  | "http_import_ready"
  | "http_import_failed"
  | "crypto_import_ready"
  | "crypto_import_failed"
  | "imports_ready"
  | "csrf_started"
  | "csrf_ready"
  | "script_nonce_started"
  | "script_nonce_ready"
  | "handler_create_started"
  | "handler_created"
  | "http_create_started"
  | "http_created"
  | "http_configured"
  | "bind_started"
  | "listen_call_started"
  | "listen_call_returned"
  | "bind_confirmed"
  | "address_validated"
  | "modal_setup_started"
  | "modal_call_started"
  | "modal_call_returned"
  | "listener_not_acquired"
  | "listener_close_confirmed"
  | "listener_close_unconfirmed";

function logLaunch(diagnostic: LaunchDiagnostic): void {
  try {
    console.info(PREFIX, JSON.stringify({ buildId: BUILD_ID, diagnostic }));
  } catch {
    // Diagnostics must not alter the observed operation or its failure path.
  }
}

type Context = ExtensionContext<"1.0.0">;

export type BridgeProofControlAction =
  | { action: "prepare" | "cancel" | "close" }
  | { action: "run"; ticket: string };

export interface BridgeProofModalControl {
  url: string;
  close(): Promise<void>;
}

export interface BridgeProofExtensionOptions {
  html?: string;
  createController?: () => BridgeProofController;
  startControl?: (
    controller: BridgeProofController
  ) => Promise<BridgeProofModalControl>;
  report?: (status: BridgeProofStatus) => void;
}

export interface BridgeProofExtensionHandle {
  dispose(): Promise<void>;
}

function logStatus(status: BridgeProofStatus): void {
  console.info(
    PREFIX,
    JSON.stringify({
      buildId: BUILD_ID,
      status: validateBridgeProofStatus(status),
    })
  );
}

function safeReport(
  report: (status: BridgeProofStatus) => void,
  status: BridgeProofStatus
): void {
  try {
    report(validateBridgeProofStatus(status));
  } catch {
    /* No raw error text. */
  }
}

/** Strict fixed JSON action, not a general IPC or command dispatch format. */
export function parseBridgeProofControlAction(
  text: unknown
): BridgeProofControlAction | undefined {
  if (
    typeof text !== "string" ||
    text.length > BRIDGE_PROOF_CONTROL_BODY_BYTES ||
    !/^[ -~]+$/.test(text)
  )
    return undefined;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value))
      return undefined;
    const row = value as Record<string, unknown>;
    if (JSON.stringify(row) !== text) return undefined;
    if (row.action === "run") {
      if (
        Object.keys(row).length !== 2 ||
        !Object.hasOwn(row, "ticket") ||
        typeof row.ticket !== "string" ||
        row.ticket.length === 0 ||
        row.ticket.length > BRIDGE_PROOF_LIMITS.ticketBytes
      )
        return undefined;
      return { action: "run", ticket: row.ticket };
    }
    if (
      Object.keys(row).length === 1 &&
      (row.action === "prepare" ||
        row.action === "cancel" ||
        row.action === "close")
    )
      return { action: row.action };
  } catch {
    // No parse error or request body is ever reflected.
  }
  return undefined;
}

function headerCount(req: IncomingMessage, name: string): number {
  let count = 0;
  for (let i = 0; i < req.rawHeaders.length; i += 2)
    if (req.rawHeaders[i].toLowerCase() === name) count++;
  return count;
}

function validHeaders(req: IncomingMessage): boolean {
  return (
    req.rawHeaders.length % 2 === 0 &&
    req.rawHeaders.length / 2 <= CONTROL_HEADER_LIMIT &&
    headerCount(req, "host") === 1 &&
    headerCount(req, "origin") <= 1 &&
    headerCount(req, "content-length") <= 1 &&
    headerCount(req, "transfer-encoding") === 0
  );
}

function contentLength(
  req: IncomingMessage,
  maximum: number
): number | undefined {
  const raw = req.headers["content-length"];
  if (typeof raw !== "string" || !/^(0|[1-9][0-9]{0,4})$/.test(raw))
    return undefined;
  const value = Number(raw);
  return value <= maximum ? value : undefined;
}

/** Control page is fixed local HTML, served only from the owned modal origin.
 * The anti-CSRF value and script nonce are transient page attributes, not URL
 * components; the C2 manual capability is accepted only in a bounded body. */
export function createBridgeProofControlHandler(
  controller: BridgeProofController,
  origin: () => string,
  csrf: string,
  scriptNonce: string,
  template: string
): (req: IncomingMessage, res: ServerResponse) => void {
  if (!/^[0-9a-f]{64}$/.test(csrf) || !/^[0-9a-f]{32}$/.test(scriptNonce))
    throw new Error("control_failed");
  const html = template
    .replaceAll("__BRIDGE_PROOF_CSRF__", csrf)
    .replaceAll("__BRIDGE_PROOF_SCRIPT_NONCE__", scriptNonce)
    .replaceAll("__BRIDGE_PROOF_BUILD_ID__", BUILD_ID);
  const csp =
    "default-src 'none'; script-src 'nonce-" +
    scriptNonce +
    "'; style-src 'nonce-" +
    scriptNonce +
    "'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  const send = (
    res: ServerResponse,
    status: number,
    payload: object | string,
    isHtml = false
  ): void => {
    if (res.destroyed || res.writableEnded) return;
    try {
      res
        .writeHead(status, {
          "Content-Type": isHtml
            ? "text/html; charset=utf-8"
            : "application/json",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy": csp,
          Connection: "close",
        })
        .end(isHtml ? (payload as string) : JSON.stringify(payload));
    } catch {
      res.destroy();
    }
  };
  const reject = (res: ServerResponse, status = 400): void =>
    send(res, status, { code: "request_rejected" });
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
          contentLength(req, 0) !== 0
        ) {
          reject(res);
          return;
        }
        if (req.url === "/") send(res, 200, html, true);
        else send(res, 200, controller.snapshot());
        return;
      }
      const length = contentLength(req, BRIDGE_PROOF_CONTROL_BODY_BYTES);
      if (
        req.method !== "POST" ||
        req.url !== "/action" ||
        req.headers.origin !== expected ||
        headerCount(req, "origin") !== 1 ||
        headerCount(req, BRIDGE_PROOF_CSRF_HEADER) !== 1 ||
        req.headers[BRIDGE_PROOF_CSRF_HEADER] !== csrf ||
        headerCount(req, "content-type") !== 1 ||
        req.headers["content-type"] !== "application/json" ||
        length === undefined ||
        length === 0
      ) {
        reject(res, 403);
        return;
      }
      const bodyLength: number = length;
      let body = "";
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      function cleanup(): void {
        if (timer !== undefined) clearTimeout(timer);
        req.off("data", onData);
        req.off("end", onEnd);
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
      function onData(chunk: unknown): void {
        if (settled) return;
        if (
          typeof chunk !== "string" ||
          !/^[ -~]*$/.test(chunk) ||
          body.length + chunk.length > BRIDGE_PROOF_CONTROL_BODY_BYTES ||
          body.length + chunk.length > bodyLength
        ) {
          abort();
          return;
        }
        body += chunk;
      }
      function onEnd(): void {
        if (settled) return;
        settled = true;
        cleanup();
        const action =
          body.length === bodyLength
            ? parseBridgeProofControlAction(body)
            : undefined;
        body = "";
        if (!action) {
          reject(res);
          return;
        }
        try {
          let accepted = false;
          switch (action.action) {
            case "prepare":
              if (!controller.busy && !controller.closed) {
                accepted = true;
                void controller.prepare();
              }
              break;
            case "run":
              if (controller.canRun) {
                accepted = true;
                void controller.runTicket(action.ticket);
              }
              break;
            case "cancel":
              accepted = controller.cancel();
              break;
            case "close":
              if (!controller.closed) {
                accepted = true;
                void controller.close();
              }
              break;
          }
          send(res, accepted ? 200 : 409, controller.snapshot());
        } catch {
          reject(res);
        }
      }
      try {
        req.setEncoding("utf8");
        req.on("data", onData);
        req.once("end", onEnd);
        req.once("aborted", abort);
        req.once("close", abort);
        req.once("error", abort);
        timer = setTimeout(abort, CONTROL_DEADLINE_MS);
      } catch {
        abort();
      }
    } catch {
      reject(res);
    }
  };
}

/** Start only the SDK's isolated modal IPC listener, separate from C2.
 * Node builtins are loaded lazily and failures are handled by the launcher. */
export async function startBridgeProofModalControl(
  controller: BridgeProofController,
  html: string
): Promise<BridgeProofModalControl> {
  let server: Server | undefined;
  const sockets = new Set<Socket>();
  let closeTask: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closeTask) return closeTask;
    closeTask = new Promise<void>((resolve, rejectClose) => {
      const listener = server;
      server = undefined;
      if (!listener) {
        logLaunch("listener_not_acquired");
        resolve();
        return;
      }
      let finished = false;
      let listenerConfirmed = false;
      let teardownFailed = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const check = (): void => {
        if (listenerConfirmed && !listener.listening && sockets.size === 0)
          settle(!teardownFailed);
      };
      const settle = (confirmed: boolean): void => {
        if (finished) return;
        finished = true;
        if (timer !== undefined) clearTimeout(timer);
        logLaunch(
          confirmed ? "listener_close_confirmed" : "listener_close_unconfirmed"
        );
        if (confirmed) resolve();
        else rejectClose(new Error("cleanup_failed"));
      };
      try {
        timer = setTimeout(() => {
          settle(false);
        }, 1000);
        listener.close((error) => {
          if (error) {
            teardownFailed = true;
            settle(false);
          } else {
            listenerConfirmed = true;
            check();
          }
        });
      } catch {
        teardownFailed = true;
        settle(false);
      }
      for (const socket of sockets) {
        socket.once("close", check);
        try {
          socket.destroy();
        } catch {
          teardownFailed = true;
          settle(false);
        }
      }
    });
    return closeTask;
  };
  try {
    logLaunch("template_check_started");
    if (
      !html ||
      !html.includes("__BRIDGE_PROOF_CSRF__") ||
      !html.includes("__BRIDGE_PROOF_SCRIPT_NONCE__")
    )
      throw new Error("control_failed");
    logLaunch("template_checked");
    logLaunch("imports_started");
    const [{ createServer }, { randomBytes }] = await Promise.all([
      import("node:http").then(
        (module) => {
          logLaunch("http_import_ready");
          return module;
        },
        (error: unknown) => {
          logLaunch("http_import_failed");
          throw error;
        }
      ),
      import("node:crypto").then(
        (module) => {
          logLaunch("crypto_import_ready");
          return module;
        },
        (error: unknown) => {
          logLaunch("crypto_import_failed");
          throw error;
        }
      ),
    ]);
    logLaunch("imports_ready");
    // Only the transient modal-control tokens are generated, never a C2 ticket.
    logLaunch("csrf_started");
    const csrf = randomBytes(32).toString("hex");
    logLaunch("csrf_ready");
    logLaunch("script_nonce_started");
    const scriptNonce = randomBytes(16).toString("hex");
    logLaunch("script_nonce_ready");
    let origin = "";
    logLaunch("handler_create_started");
    const handler = createBridgeProofControlHandler(
      controller,
      () => origin,
      csrf,
      scriptNonce,
      html
    );
    logLaunch("handler_created");
    logLaunch("http_create_started");
    const listener = createServer(
      {
        maxHeaderSize: CONTROL_HEADER_BYTES,
        headersTimeout: CONTROL_DEADLINE_MS,
        requestTimeout: CONTROL_DEADLINE_MS,
        keepAliveTimeout: 1000,
      },
      handler
    );
    server = listener;
    logLaunch("http_created");
    listener.maxHeadersCount = 0;
    listener.maxConnections = 4;
    listener.maxRequestsPerSocket = 1;
    listener.setTimeout(CONTROL_DEADLINE_MS, (socket) => socket.destroy());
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
        void controller.close().catch(() => undefined);
        void close().catch(() => undefined);
      }
    });
    logLaunch("http_configured");
    logLaunch("bind_started");
    await new Promise<void>((resolve, rejectListen) => {
      let settled = false;
      const finish = (error?: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        listener.off("error", failed);
        if (error) rejectListen(error);
        else resolve();
      };
      const failed = (reason: Error): void => finish(reason);
      const timer = setTimeout(
        () => finish(Object.assign(new Error("timeout"), { code: "timeout" })),
        CONTROL_DEADLINE_MS
      );
      listener.once("error", failed);
      try {
        logLaunch("listen_call_started");
        listener.listen(
          { host: BRIDGE_PROOF_HOST, port: 0, exclusive: true },
          () => {
            if (closeTask) {
              try {
                listener.close();
              } catch {
                /* Terminal listener. */
              }
              return;
            }
            finish();
          }
        );
        logLaunch("listen_call_returned");
      } catch (error) {
        finish(error instanceof Error ? error : new Error("control_failed"));
      }
    });
    logLaunch("bind_confirmed");
    const address = listener.address();
    if (
      !address ||
      typeof address === "string" ||
      address.address !== BRIDGE_PROOF_HOST
    )
      throw new Error("control_failed");
    origin = "http://" + BRIDGE_PROOF_HOST + ":" + String(address.port);
    logLaunch("address_validated");
    return { url: origin + "/", close };
  } catch (error) {
    try {
      await close();
    } catch {
      throw Object.assign(new Error("cleanup_failed"), {
        code: "cleanup_failed",
      });
    }
    const code = classifyBridgeProofHostFailure(error, "control_failed");
    throw Object.assign(new Error(code), { code });
  }
}

/** Register an ordinary SDK context-menu action. Ignore every SDK argument
 * and never access application/song/environment/storage. The modal promise is
 * observed only in a detached task so the command never awaits the dialog. */
export async function registerBridgeProofFixture(
  ctx: Context,
  options: BridgeProofExtensionOptions = {}
): Promise<BridgeProofExtensionHandle> {
  const report = options.report ?? logStatus;
  const html =
    options.html ??
    (typeof __BRIDGE_PROOF_WEBVIEW__ === "string"
      ? __BRIDGE_PROOF_WEBVIEW__
      : "");
  let reserved = false;
  let disposed = false;
  let cleanupUnknown = false;
  let controller: BridgeProofController | undefined;
  let control: BridgeProofModalControl | undefined;
  let launchTask: Promise<void> | undefined;
  let interruptModal: (() => void) | undefined;

  const launch = (): void => {
    if (reserved || disposed || cleanupUnknown) return;
    reserved = true;
    launchTask = (async () => {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let modalStarted = false;
      let modalSettled = false;
      let launchCleaned = false;
      let timedOut = false;
      let failed = false;
      try {
        logLaunch("launch_started");
        const instance =
          options.createController?.() ?? new BridgeProofController({ report });
        controller = instance;
        logLaunch("controller_ready");
        const ipc = await (options.startControl
          ? options.startControl(instance)
          : startBridgeProofModalControl(instance, html));
        control = ipc;
        if (disposed) return;
        logLaunch("modal_setup_started");
        if (
          typeof setTimeout !== "function" ||
          typeof clearTimeout !== "function"
        )
          throw Object.assign(new Error("native_unavailable"), {
            code: "native_unavailable",
          });
        let resolveLimit: () => void = () => undefined;
        const limit = new Promise<void>((resolve) => {
          resolveLimit = resolve;
        });
        interruptModal = resolveLimit;
        deadline = setTimeout(() => {
          timedOut = true;
          resolveLimit();
        }, BRIDGE_PROOF_LIMITS.modalMs);
        modalStarted = true;
        logLaunch("modal_call_started");
        const modal = ctx.ui.showModalDialog(ipc.url, 540, 620);
        logLaunch("modal_call_returned");
        const observe = async (): Promise<void> => {
          try {
            await modal;
          } catch {
            failed = true;
            if (!cleanupUnknown)
              safeReport(
                report,
                createBridgeProofStatus({
                  outcome: "blocked",
                  stage: "modal",
                  code: "modal_failed",
                })
              );
          } finally {
            modalSettled = true;
            if (launchCleaned && !cleanupUnknown && (timedOut || disposed))
              reserved = false;
          }
        };
        const settled = observe();
        await Promise.race([settled, limit]);
      } catch (error) {
        failed = true;
        modalSettled = true;
        if (
          classifyBridgeProofHostFailure(error, "control_failed") ===
          "cleanup_failed"
        )
          cleanupUnknown = true;
        safeReport(
          report,
          createBridgeProofStatus({
            outcome: "blocked",
            stage: modalStarted ? "modal" : "control",
            code: classifyBridgeProofHostFailure(
              error,
              modalStarted ? "modal_failed" : "control_failed"
            ),
          })
        );
      } finally {
        if (deadline !== undefined) clearTimeout(deadline);
        interruptModal = undefined;
        const [controlClosing, controllerClosing] = await Promise.allSettled([
          (async () => {
            await control?.close();
          })(),
          (async () => await controller?.close())(),
        ]);
        if (
          controlClosing.status === "rejected" ||
          controllerClosing.status === "rejected" ||
          (controllerClosing.value !== undefined &&
            !controllerClosing.value.evidence.cleanupComplete)
        ) {
          cleanupUnknown = true;
          failed = true;
          safeReport(
            report,
            createBridgeProofStatus({
              outcome: "blocked",
              stage: "cleanup",
              code: "cleanup_failed",
            })
          );
        }
        if (
          controllerClosing.status === "fulfilled" &&
          controllerClosing.value &&
          !failed &&
          !timedOut
        )
          safeReport(report, controllerClosing.value);
        if (timedOut && !cleanupUnknown)
          safeReport(
            report,
            createBridgeProofStatus({
              outcome: "blocked",
              stage: "modal",
              code: "timeout",
            })
          );
        control = undefined;
        controller = undefined;
        // A timed-out modal has no listener left, but SDK offers no close API.
        // Do not allow a second modal until the first actually settles.
        launchCleaned = true;
        if (!cleanupUnknown && (!modalStarted || modalSettled || disposed))
          reserved = false;
        launchTask = undefined;
      }
    })();
  };
  ctx.commands.registerCommand(BRIDGE_PROOF_COMMAND, launch);
  let unregister: () => Promise<void>;
  try {
    unregister = await ctx.ui.registerContextMenuAction(
      "AudioTrack",
      "Ableton bridge proof — synthetic…",
      BRIDGE_PROOF_COMMAND
    );
  } catch (error) {
    disposed = true;
    throw error;
  }
  safeReport(
    report,
    createBridgeProofStatus({
      outcome: "ready",
      stage: "activation",
      code: "ready",
    })
  );
  let disposeTask: Promise<void> | undefined;
  return {
    dispose() {
      if (disposeTask) return disposeTask;
      disposed = true;
      interruptModal?.();
      disposeTask = (async () => {
        // The detached launch is the sole owner of modal cleanup.
        try {
          await launchTask;
        } catch {
          /* The detached launch is terminal. */
        }
        try {
          await unregister();
        } catch {
          safeReport(
            report,
            createBridgeProofStatus({
              outcome: "blocked",
              stage: "cleanup",
              code: "cleanup_failed",
            })
          );
        }
      })();
      return disposeTask;
    },
  };
}

/** Package entry: normal SDK activation with no C2 import, ticket or Song read.
 * All fixture failures are represented with fixed status codes. */
export function activate(activation: ActivationContext): void {
  try {
    const context = initialize(activation, "1.0.0");
    void (async () => {
      try {
        await registerBridgeProofFixture(context);
      } catch (error) {
        logStatus(
          createBridgeProofStatus({
            outcome: "blocked",
            stage: "activation",
            code: classifyBridgeProofHostFailure(error, "modal_failed"),
          })
        );
      }
    })();
  } catch (error) {
    logStatus(
      createBridgeProofStatus({
        outcome: "blocked",
        stage: "activation",
        code: classifyBridgeProofHostFailure(error, "modal_failed"),
      })
    );
  }
}
