import { BRIDGE_PROOF_LIMITS } from "../../shared/companion-bridge-proof.js";

import {
  createBridgeProofRuntime,
  type BridgeProofRuntime,
} from "./runtime.js";
import {
  startBridgeProofCompanionControl,
  type BridgeProofCompanionControl,
  type BridgeProofCompanionControlOptions,
} from "./control-server.js";

declare const __BRIDGE_PROOF_COMPANION_WEBVIEW__: string;
declare const __BRIDGE_PROOF_BUILD_ID__: string;

type StopSignal = "SIGINT" | "SIGTERM";

export interface BridgeProofCompanionDependencies {
  createRuntime: () => BridgeProofRuntime;
  startControl: (
    options: BridgeProofCompanionControlOptions
  ) => Promise<BridgeProofCompanionControl>;
  onSignal: (signal: StopSignal, callback: () => void) => void;
  offSignal: (signal: StopSignal, callback: () => void) => void;
  announce: (buildId: string, url: string) => void;
  setTimeout: (
    callback: () => void,
    delay: number
  ) => ReturnType<typeof setTimeout>;
  clearTimeout: (timer: ReturnType<typeof setTimeout>) => void;
}

export interface BridgeProofCompanionOptions {
  html?: string;
  buildId?: string;
  dependencies?: BridgeProofCompanionDependencies;
}

/** Ordinary standalone Node capabilities. No OS launch, browser, storage,
 * environment credential reads or argument-derived destinations. */
export function nativeBridgeProofCompanionDependencies(): BridgeProofCompanionDependencies {
  return {
    createRuntime: () => createBridgeProofRuntime(),
    startControl: (options) => startBridgeProofCompanionControl(options),
    onSignal: (signal, callback) => {
      process.on(signal, callback);
    },
    offSignal: (signal, callback) => {
      process.off(signal, callback);
    },
    announce: (buildId, url) => {
      process.stdout.write(
        "Bridge proof build: " + buildId + "\nControl: " + url + "\n"
      );
    },
    setTimeout: (callback, delay) => setTimeout(callback, delay),
    clearTimeout: (timer) => clearTimeout(timer),
  };
}

function validControlUrl(url: string): boolean {
  const matching = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/$/.exec(url);
  return !!matching && Number(matching[1]) <= 65535;
}

/** Explicit package entry. Merely importing this module starts nothing.
 * The user opens the printed non-secret local URL manually. No ticket is
 * minted until a fixed control action; SIGINT/TERM and Stop settle resources. */
export async function runBridgeProofCompanion(
  options: BridgeProofCompanionOptions = {}
): Promise<number> {
  const deps = options.dependencies ?? nativeBridgeProofCompanionDependencies();
  const html =
    options.html ??
    (typeof __BRIDGE_PROOF_COMPANION_WEBVIEW__ === "string"
      ? __BRIDGE_PROOF_COMPANION_WEBVIEW__
      : "");
  const buildId =
    options.buildId ??
    (typeof __BRIDGE_PROOF_BUILD_ID__ === "string"
      ? __BRIDGE_PROOF_BUILD_ID__
      : "unbuilt");
  let runtime: BridgeProofRuntime | undefined;
  let control: BridgeProofCompanionControl | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let status = 0;
  let resolveStop: () => void = () => undefined;
  const settlement = new Promise<void>((resolve) => {
    resolveStop = resolve;
  });
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    resolveStop();
  };
  const signals: StopSignal[] = [];
  try {
    if (!html || !/^[A-Za-z0-9._-]{1,64}$/.test(buildId)) return 1;
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      deps.onSignal(signal, stop);
      signals.push(signal);
    }
    if (stopped) return 0;
    runtime = deps.createRuntime();
    if (stopped) return 0;
    control = await deps.startControl({
      runtime,
      html,
      buildId,
      onStop: (reason) => {
        if (reason === "listener_failed") status = 1;
        stop();
      },
    });
    if (!validControlUrl(control.url)) throw new Error("control_failed");
    if (!stopped) {
      // The only terminal output contains fixed build identity and the
      // non-secret control URL, never the transient capability or status.
      deps.announce(buildId, control.url);
      timer = deps.setTimeout(stop, BRIDGE_PROOF_LIMITS.modalMs);
      await settlement;
    }
  } catch {
    status = 1;
  } finally {
    if (timer !== undefined) {
      try {
        deps.clearTimeout(timer);
      } catch {
        status = 1;
      }
    }
    const [closedRuntime, closedControl] = await Promise.allSettled([
      (async () => await runtime?.close())(),
      (async () => await control?.close())(),
    ]);
    if (
      closedRuntime.status === "rejected" ||
      closedControl.status === "rejected" ||
      (closedRuntime.status === "fulfilled" &&
        closedRuntime.value &&
        !closedRuntime.value.evidence.cleanupComplete)
    )
      status = 1;
    for (const signal of signals) {
      try {
        deps.offSignal(signal, stop);
      } catch {
        status = 1;
      }
    }
  }
  return status;
}
