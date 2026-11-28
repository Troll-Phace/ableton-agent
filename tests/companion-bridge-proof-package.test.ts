import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, runInNewContext } from "node:vm";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { ActivationContext } from "@ableton-extensions/sdk";
import type {
  BridgeProofExtensionOptions,
  BridgeProofExtensionHandle,
} from "../src/extension/bridge-proof/index.js";
import type { ExtensionContext } from "@ableton-extensions/sdk";
import { fakeBridgeSdk } from "./fixtures/companion-bridge-proof.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, "dist", "companion-bridge-proof");
const version = "0.0.2";
const archiveName = `ableton-companion-bridge-proof-${version}.ablx`;
const sha = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const read = (file: string) => readFileSync(join(root, file));
const wsFiles = [
  "lib/buffer-util.js",
  "lib/constants.js",
  "lib/event-target.js",
  "lib/extension.js",
  "lib/limiter.js",
  "lib/permessage-deflate.js",
  "lib/receiver.js",
  "lib/sender.js",
  "lib/stream.js",
  "lib/subprotocol.js",
  "lib/validation.js",
  "lib/websocket-server.js",
  "lib/websocket.js",
  "wrapper.mjs",
].map((p) => `node_modules/ws/${p}`);
const shared = [
  ...wsFiles,
  "src/companion/channel/pairing.ts",
  "src/companion/channel/socket-endpoint.ts",
  "src/shared/companion-bridge-proof.ts",
  "src/shared/companion-channel.ts",
  "src/shared/tools.ts",
];
const hostInputs = [
  ...shared,
  "node_modules/@ableton-extensions/sdk/dist/index.mjs",
  "src/extension/bridge-proof/controller.ts",
  "src/extension/bridge-proof/host-capabilities.ts",
  "src/extension/bridge-proof/index.ts",
  "src/extension/providers/companion-channel-client.ts",
  "src/extension/providers/companion-provider.ts",
].sort();
const standaloneInputs = [
  ...shared,
  "bridge-proof-companion-entry.ts",
  "src/companion/bridge-proof/control-server.ts",
  "src/companion/bridge-proof/main.ts",
  "src/companion/bridge-proof/runtime.ts",
  "src/companion/bridge-proof/synthetic-provider.ts",
  "src/companion/channel/server.ts",
  "src/companion/channel/session.ts",
].sort();
const entrySource =
  "import { runBridgeProofCompanion } from './src/companion/bridge-proof/main.ts'; void runBridgeProofCompanion().then(code => { process.exitCode = code; }, () => { process.exitCode = 1; });";
const builtins = [
  "buffer",
  "crypto",
  "events",
  "http",
  "https",
  "net",
  "node:buffer",
  "node:crypto",
  "node:http",
  "stream",
  "tls",
  "url",
  "util",
  "zlib",
];
const sdkPackage = {
  name: "@ableton-extensions/sdk",
  version: "1.0.0-beta.1",
  license: "SEE LICENSE IN LICENSE.md",
  file: "LICENSE.md",
};
const wsPackage = {
  name: "ws",
  version: "8.21.0",
  license: "MIT",
  file: "LICENSE",
};
const hostFiles = [
  "manifest.json",
  "extension.js",
  "view.html",
  "LICENSE.txt",
  "THIRD_PARTY_NOTICES.txt",
  "bundle-inventory.json",
].sort();
const companionFiles = [
  "companion.cjs",
  "companion.cjs.sha256",
  "view.html",
  "LICENSE.txt",
  "THIRD_PARTY_NOTICES.txt",
  "bundle-inventory.json",
].sort();
interface Inventory {
  version: string;
  buildId: string;
  packageLockSha256: string;
  entrySha256: string;
  viewSha256: string;
  runtimePackages: unknown[];
  noticesSha256: string;
  externalBuiltins: string[];
  inputSha256: Record<string, string>;
  optionalNativeAccelerators: string;
}
interface BuildReport {
  version: string;
  buildId: string;
  stage: string;
  archive: string;
  archiveSha256: string;
  companion: string;
  companionSha256: string;
}
const parseJson = <T>(data: Buffer | string): T =>
  JSON.parse(data.toString()) as T;
const readInventory = (dir: string) =>
  parseJson<Inventory>(readFileSync(join(dir, "bundle-inventory.json")));
let stage: string;
let owned = false;
let buildReport: BuildReport | undefined;
let productionManifest: Buffer;
let host: string;
let companion: string;
let hostInventory: Inventory;
let companionInventory: Inventory;

function validateStage(path: string): string {
  const stagePath = resolve(root, path);
  if (
    dirname(stagePath) !== dist ||
    !/^stage-0\.0\.2-c3-[0-9a-f]{16}-[A-Za-z0-9]+$/.test(
      stagePath.slice(dist.length + 1)
    )
  )
    throw new Error("Expected an isolated C3 stage");
  return stagePath;
}

// A coordinator can select an exact provisional artifact to verify; normal
// tests build a fresh, automatically cleaned isolated stage instead.
beforeAll(() => {
  productionManifest = read("manifest.json");
  const selected = process.env.BRIDGE_PROOF_TEST_STAGE;
  if (selected) stage = validateStage(selected);
  else {
    const output = execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/build-companion-bridge-proof.ts"],
      {
        cwd: root,
        env: { PATH: process.env.PATH ?? "" },
        encoding: "utf8",
        timeout: 30000,
      }
    );
    // The SDK archive helper prints its output path before the final JSON.
    const reportStart = output.lastIndexOf('\n{\n  "version"');
    buildReport = parseJson<BuildReport>(
      reportStart === -1 ? output : output.slice(reportStart + 1)
    );
    stage = validateStage(buildReport.stage);
    owned = true;
  }
  host = join(stage, "extension");
  companion = join(stage, "companion");
  hostInventory = readInventory(host);
  companionInventory = readInventory(companion);
}, 40000);
afterAll(() => {
  // Never remove a coordinator-selected artifact.
  if (owned) rmSync(stage, { recursive: true });
});

function checkInventory(
  dir: string,
  entry: string,
  inventory: Inventory,
  inputs: string[],
  packages: Array<typeof sdkPackage>
) {
  const lock = parseJson<{
    packages: Record<
      string,
      { version: string; license: string; integrity: string }
    >;
  }>(read("package-lock.json"));
  const runtimePackages = packages.map((p) => {
    const installed = parseJson<{
      name: string;
      version: string;
      license: string;
    }>(read(`node_modules/${p.name}/package.json`));
    const row = lock.packages[`node_modules/${p.name}`];
    expect(installed).toMatchObject({
      name: p.name,
      version: p.version,
      license: p.license,
    });
    expect(row).toMatchObject({ version: p.version, license: p.license });
    return {
      ...p,
      integrity: row.integrity,
      licenseSha256: sha(read(`node_modules/${p.name}/${p.file}`)),
    };
  });
  const notice =
    [
      "THIRD-PARTY NOTICES — credential-free bridge proof",
      ...packages.map(
        (p) =>
          `${p.name} ${p.version} (${p.license})\n${read(`node_modules/${p.name}/${p.file}`).toString()}`
      ),
    ].join("\n\n") + "\n";
  expect(inventory).toMatchObject({
    version,
    packageLockSha256: sha(read("package-lock.json")),
    entrySha256: sha(readFileSync(join(dir, entry))),
    viewSha256: sha(readFileSync(join(dir, "view.html"))),
    noticesSha256: sha(notice),
    runtimePackages,
    externalBuiltins: builtins,
    optionalNativeAccelerators: "disabled by documented ws build-time flags",
  });
  expect(Object.keys(inventory.inputSha256).sort()).toEqual(inputs);
  for (const path of inputs)
    expect(inventory.inputSha256[path], path).toBe(
      sha(path === "bridge-proof-companion-entry.ts" ? entrySource : read(path))
    );
  expect(readFileSync(join(dir, "THIRD_PARTY_NOTICES.txt"), "utf8")).toBe(
    notice
  );
  expect(readFileSync(join(dir, "LICENSE.txt"))).toEqual(read("LICENSE"));
}

function loadHost() {
  const module = {
    exports: {} as {
      activate: (context: ActivationContext) => void;
      registerBridgeProofFixture: (
        context: ExtensionContext<"1.0.0">,
        options?: BridgeProofExtensionOptions
      ) => Promise<BridgeProofExtensionHandle>;
    },
  };
  const nativeRequire = createRequire(import.meta.url);
  const require = vi.fn((name: string): unknown => {
    if (!builtins.includes(name))
      throw new Error("Unexpected fixture dependency");
    return nativeRequire(name) as unknown;
  });
  const log = vi.fn();
  const fetch = vi.fn(() => {
    throw new Error("No fixture network operation here");
  });
  runInNewContext(
    readFileSync(join(host, "extension.js"), "utf8"),
    {
      module,
      exports: module.exports,
      require,
      console: { info: log },
      Buffer,
      AbortController,
      setTimeout,
      clearTimeout,
      queueMicrotask,
      process: {
        env: {},
        versions: { node: process.versions.node },
        nextTick: process.nextTick.bind(process),
      },
      fetch,
    },
    { importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER }
  );
  return { entry: module.exports, require, log, fetch };
}

describe("C3 independent isolated fixture package", () => {
  it("archives exactly the distinct manifest and reviewed assets without modifying production manifest", () => {
    expect(readdirSync(host).sort()).toEqual(hostFiles);
    expect(readdirSync(companion).sort()).toEqual(companionFiles);
    expect(parseJson(readFileSync(join(host, "manifest.json")))).toEqual({
      name: "ableton-companion-bridge-proof",
      author: "Anthony Grimaldi",
      entry: "extension.js",
      version,
      minimumApiVersion: "1.0.0",
    });
    expect(read("manifest.json")).toEqual(productionManifest);
    const archive = join(stage, archiveName);
    expect(
      execFileSync("unzip", ["-Z1", archive], { encoding: "utf8" })
        .trim()
        .split("\n")
        .sort()
    ).toEqual(hostFiles);
    for (const file of hostFiles)
      expect(execFileSync("unzip", ["-p", archive, file])).toEqual(
        readFileSync(join(host, file))
      );
    const archiveSha = sha(readFileSync(archive));
    const standaloneSha = sha(readFileSync(join(companion, "companion.cjs")));
    expect(readFileSync(`${archive}.sha256`, "utf8")).toBe(
      `${archiveSha}  ${archiveName}\n`
    );
    expect(readFileSync(join(companion, "companion.cjs.sha256"), "utf8")).toBe(
      `${standaloneSha}  companion.cjs\n`
    );
    if (buildReport)
      expect(buildReport).toMatchObject({
        version,
        stage,
        archive,
        archiveSha256: archiveSha,
        companion: join(companion, "companion.cjs"),
        companionSha256: standaloneSha,
        buildId: hostInventory.buildId,
      });
  });

  it("matches exact independently expected host and standalone dependency graphs and notices", () => {
    checkInventory(host, "extension.js", hostInventory, hostInputs, [
      sdkPackage,
      wsPackage,
    ]);
    checkInventory(
      companion,
      "companion.cjs",
      companionInventory,
      standaloneInputs,
      [wsPackage]
    );
  });

  it("derives common build identity from the complete reviewed source, template, dependency and licensing inputs", () => {
    const paths = [
      ...new Set([
        ...hostInputs,
        ...standaloneInputs,
        "src/extension/bridge-proof/view.html",
        "src/companion/bridge-proof/view.html",
        "node_modules/@ableton-extensions/sdk/package.json",
        "node_modules/@ableton-extensions/sdk/LICENSE.md",
        "node_modules/ws/package.json",
        "node_modules/ws/LICENSE",
        "scripts/build-companion-bridge-proof.ts",
        "package-lock.json",
        "LICENSE",
      ]),
    ].sort();
    const hashes = Object.fromEntries(
      paths.map((p) => [
        p,
        sha(p === "bridge-proof-companion-entry.ts" ? entrySource : read(p)),
      ])
    );
    const id = "c3-" + sha(JSON.stringify(hashes)).slice(0, 16);
    expect(hostInventory.buildId).toBe(id);
    expect(companionInventory.buildId).toBe(id);
    expect(stage).toContain(`stage-${version}-${id}-`);
    for (const [directory, template, entry] of [
      [host, "src/extension/bridge-proof/view.html", "extension.js"],
      [companion, "src/companion/bridge-proof/view.html", "companion.cjs"],
    ]) {
      const expected = read(template)
        .toString()
        .replaceAll("__BRIDGE_PROOF_BUILD_ID__", id);
      expect(readFileSync(join(directory, "view.html"), "utf8")).toBe(expected);
      expect(readFileSync(join(directory, entry), "utf8")).toContain(id);
    }
  });

  it("loads and activates the packaged SDK entry without importing C2 or opening a listener", async () => {
    const f = loadHost();
    expect(f.require).not.toHaveBeenCalled();
    expect(typeof f.entry.activate).toBe("function");
    const registerCommand = vi.fn();
    const registerContextMenuAction = vi.fn(
      (
        _scope: string,
        _title: string,
        _command: string,
        callback: (unregister: () => void) => void
      ) => callback(() => undefined)
    );
    const forbidden = vi.fn(() => {
      throw new Error("Unexpected actual API access");
    });
    const initializeExtensionHost = vi.fn(() => ({
      dataModel: {
        getRoot: () => ({ id: 1n }),
        getObjectIsOfClass: (_handle: unknown, cls: string) =>
          cls === "Application",
        withinTransaction: forbidden,
      },
      commands: { registerCommand },
      environment: {
        get storageDirectory() {
          return forbidden();
        },
      },
      resources: {},
      ui: { registerContextMenuAction, showModalDialog: forbidden },
    }));
    f.entry.activate({
      hostApiVersion: "1.0.0",
      initializeExtensionHost,
    } as unknown as ActivationContext);
    await vi.waitFor(() => expect(f.log).toHaveBeenCalled());
    expect(initializeExtensionHost).toHaveBeenCalledExactlyOnceWith({
      apiVersion: "1.0.0",
    });
    expect(registerCommand).toHaveBeenCalledExactlyOnceWith(
      "feasibility.p15_4c3.open",
      expect.any(Function)
    );
    expect(registerContextMenuAction).toHaveBeenCalledExactlyOnceWith(
      "AudioTrack",
      "Ableton bridge proof — synthetic…",
      "feasibility.p15_4c3.open",
      expect.any(Function)
    );
    expect(f.log.mock.calls[0][0]).toBe("[ableton-bridge-proof]");
    expect(parseJson(f.log.mock.calls[0][1] as string)).toMatchObject({
      buildId: hostInventory.buildId,
      status: { outcome: "ready", stage: "activation" },
    });
    expect(f.require).not.toHaveBeenCalled();
    expect(f.fetch).not.toHaveBeenCalled();
    expect(forbidden).not.toHaveBeenCalled();
  });

  const controlStart = [
    "launch_started",
    "controller_ready",
    "template_check_started",
  ];
  const importStart = [...controlStart, "template_checked", "imports_started"];
  const postImports = [
    "imports_ready",
    "csrf_started",
    "csrf_ready",
    "script_nonce_started",
    "script_nonce_ready",
    "handler_create_started",
    "handler_created",
    "http_create_started",
    "http_created",
    "http_configured",
    "bind_started",
    "listen_call_started",
    "listen_call_returned",
    "bind_confirmed",
    "address_validated",
    "modal_setup_started",
    "modal_call_started",
    "modal_call_returned",
  ];
  it.each([
    [
      "template",
      controlStart,
      "listener_not_acquired",
      "control/control_failed",
    ],
    [
      "http_import",
      importStart,
      "listener_not_acquired",
      "control/control_failed",
    ],
    [
      "crypto_import",
      importStart,
      "listener_not_acquired",
      "control/control_failed",
    ],
    [
      "csrf",
      [...importStart, ...postImports.slice(0, 2)],
      "listener_not_acquired",
      "control/control_failed",
    ],
    [
      "script_nonce",
      [...importStart, ...postImports.slice(0, 4)],
      "listener_not_acquired",
      "control/control_failed",
    ],
    [
      "handler",
      [...importStart, ...postImports.slice(0, 6)],
      "listener_not_acquired",
      "control/control_failed",
    ],
    [
      "http_create",
      [...importStart, ...postImports.slice(0, 8)],
      "listener_not_acquired",
      "control/control_failed",
    ],
    [
      "http_configure",
      [...importStart, ...postImports.slice(0, 9)],
      "listener_close_unconfirmed",
      "control/cleanup_failed",
    ],
    [
      "bind",
      [...importStart, ...postImports.slice(0, 12)],
      "listener_close_unconfirmed",
      "control/cleanup_failed",
    ],
    [
      "address",
      [...importStart, ...postImports.slice(0, 14)],
      "listener_close_confirmed",
      "control/control_failed",
    ],
    [
      "modal_reject",
      [...importStart, ...postImports],
      "listener_close_confirmed",
      "modal/modal_failed",
    ],
    [
      "success",
      [...importStart, ...postImports],
      "listener_close_confirmed",
      "cleanup/closed",
    ],
  ] as const)(
    "diagnoses the actual packaged control startup: %s",
    (scenario, expected, cleanupCode, failureCode) => {
      const output = execFileSync(
        process.execPath,
        [
          "--experimental-vm-modules",
          "--disable-warning=ExperimentalWarning",
          "--import",
          "tsx",
          "tests/fixtures/companion-bridge-proof-launch.ts",
          join(host, "extension.js"),
          scenario,
          hostInventory.buildId,
        ],
        {
          cwd: root,
          env: { PATH: process.env.PATH ?? "" },
          encoding: "utf8",
          timeout: 10000,
        }
      );
      const result = parseJson<{
        diagnosticCodes: string[];
        statusCodes: string[];
        imports: string[];
        createCalls: number;
        nonceCalls: number;
        modalCalls: number;
      }>(output);
      expect(
        result.diagnosticCodes.filter(
          (code) => !/^(http|crypto)_import_(ready|failed)$/.test(code)
        )
      ).toEqual([...expected, cleanupCode]);
      const importObservations = result.diagnosticCodes.filter((code) =>
        /^(http|crypto)_import_(ready|failed)$/.test(code)
      );
      expect(importObservations.sort()).toEqual(
        scenario === "template"
          ? []
          : [
              scenario === "crypto_import"
                ? "crypto_import_failed"
                : "crypto_import_ready",
              scenario === "http_import"
                ? "http_import_failed"
                : "http_import_ready",
            ]
      );
      expect(result.imports).toEqual(
        scenario === "template" ? [] : ["node:http", "node:crypto"]
      );
      expect(result.statusCodes).toContain(failureCode);
      expect(result.statusCodes[0]).toBe("activation/ready");
      expect(result.createCalls).toBe(
        expected.includes("http_create_started") ? 1 : 0
      );
      expect(result.nonceCalls).toBe(
        expected.includes("script_nonce_started")
          ? 2
          : expected.includes("csrf_started")
            ? 1
            : 0
      );
      expect(result.modalCalls).toBe(
        expected.includes("modal_call_started") ? 1 : 0
      );
    },
    15000
  );

  it("opens and closes the normal packaged modal control with the default Node loader", async () => {
    const f = loadHost();
    const sdk = fakeBridgeSdk();
    const handle = await f.entry.registerBridgeProofFixture(sdk.context);
    try {
      expect(f.log).toHaveBeenCalledTimes(1);
      (await sdk.command.promise)(sdk.fakeSelection);
      await sdk.modalOpened.promise;
      const url = sdk.showModalDialog.mock.calls[0][0];
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/$/);
      const response = await fetch(new URL("status", url));
      expect(response.ok).toBe(true);
      await response.arrayBuffer();
      sdk.modal.resolve();
      await handle.dispose();
      await expect(fetch(new URL("status", url))).rejects.toThrow();
      const rows = f.log.mock.calls.map(([, line]) =>
        parseJson<{ buildId: string; diagnostic?: string }>(line as string)
      );
      expect(rows.every((row) => row.buildId === hostInventory.buildId)).toBe(
        true
      );
      expect(
        rows
          .flatMap((row) => (row.diagnostic ? [row.diagnostic] : []))
          .filter((code) => !/^(http|crypto)_import_(ready|failed)$/.test(code))
      ).toEqual([...importStart, ...postImports, "listener_close_confirmed"]);
      expect(
        f.log.mock.calls.every(([, line]) => !(line as string).includes(url))
      ).toBe(true);
      expect(sdk.forbidden).not.toHaveBeenCalled();
      expect(f.require).not.toHaveBeenCalled();
      expect(f.fetch).not.toHaveBeenCalled();
    } finally {
      sdk.modal.resolve();
      await handle.dispose();
    }
  });

  it("loads bundled C2 dependencies only when the fake modal explicitly prepares capabilities", async () => {
    const f = loadHost();
    const sdk = fakeBridgeSdk();
    const close = vi.fn(() => Promise.resolve());
    const controllerReady =
      Promise.withResolvers<
        Parameters<NonNullable<BridgeProofExtensionOptions["startControl"]>>[0]
      >();
    const handle = await f.entry.registerBridgeProofFixture(sdk.context, {
      startControl: (controller) => {
        controllerReady.resolve(controller);
        return Promise.resolve({ url: "http://127.0.0.1:12345/", close });
      },
    });
    try {
      expect(f.require).not.toHaveBeenCalled();
      const command = await sdk.command.promise;
      command(sdk.fakeSelection);
      const controller = await controllerReady.promise;
      await sdk.modalOpened.promise;
      expect(f.require).not.toHaveBeenCalled();
      const status = await controller.prepare();
      expect(
        status,
        `${status.stage}/${status.code}; imports: ${f.require.mock.calls.map(([name]) => name).join(",")}`
      ).toMatchObject({
        outcome: "ready",
        evidence: { capabilitiesReady: true },
      });
      expect(f.require.mock.calls.map(([name]) => name)).toEqual(
        expect.arrayContaining([
          "node:crypto",
          "node:buffer",
          "http",
          "https",
          "net",
          "tls",
        ])
      );
      expect(f.fetch).not.toHaveBeenCalled();
      expect(sdk.forbidden).not.toHaveBeenCalled();
    } finally {
      sdk.modal.resolve();
      await handle.dispose();
    }
    expect(close).toHaveBeenCalledTimes(1);
    expect(sdk.unregister).toHaveBeenCalledTimes(1);
  });

  it("proves packaged marker ACK, pending cancellation and peer closure over the ordinary synthetic fixture", async () => {
    const child = spawn(process.execPath, [join(companion, "companion.cjs")], {
      cwd: companion,
      env: {},
      stdio: ["ignore", "pipe", "pipe"],
    });
    const done = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolveDone, rejectDone) => {
      child.once("error", rejectDone);
      child.once("exit", (code, signal) => resolveDone({ code, signal }));
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    const f = loadHost();
    const sdk = fakeBridgeSdk();
    const controllerReady =
      Promise.withResolvers<
        Parameters<NonNullable<BridgeProofExtensionOptions["startControl"]>>[0]
      >();
    const closeControl = vi.fn(() => Promise.resolve());
    let handle: BridgeProofExtensionHandle | undefined;
    try {
      const url = await vi.waitFor(
        () => {
          const match =
            /^Bridge proof build: (c3-[0-9a-f]{16})\nControl: (http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/)\n$/.exec(
              stdout
            );
          if (!match) throw new Error("Standalone control did not start");
          expect(match[1]).toBe(companionInventory.buildId);
          return match[2];
        },
        { timeout: 4000 }
      );
      const origin = new URL(url).origin;
      const page = await fetch(url);
      expect(page.ok).toBe(true);
      const csrf =
        /<meta name="bridge-proof-csrf" content="([a-f0-9]{64})"\s*\/>/.exec(
          await page.text()
        )?.[1];
      if (!csrf) throw new Error("Missing synthetic control page token");
      const post = async (action: "marker" | "pending" | "stop") => {
        const response = await fetch(new URL("action", url), {
          method: "POST",
          headers: {
            origin,
            "content-type": "application/json",
            "x-bridge-proof-csrf": csrf,
          },
          body: JSON.stringify({ action }),
        });
        if (!response.ok) throw new Error("Synthetic fixture action failed");
        return (await response.json()) as {
          ok: boolean;
          ticket?: unknown;
          status: unknown;
        };
      };
      const readStatus = async () => {
        const response = await fetch(new URL("status", url));
        if (!response.ok) throw new Error("Synthetic fixture status failed");
        return await response.json();
      };
      handle = await f.entry.registerBridgeProofFixture(sdk.context, {
        startControl: (controller) => {
          controllerReady.resolve(controller);
          return Promise.resolve({
            url: "http://127.0.0.1:12345/",
            close: closeControl,
          });
        },
      });
      (await sdk.command.promise)(sdk.fakeSelection);
      const controller = await controllerReady.promise;
      await sdk.modalOpened.promise;
      expect(await controller.prepare()).toMatchObject({ outcome: "ready" });
      // Only the fixture's ordinary fixed actions; ticket text is kept only
      // long enough to hand it to the packaged controller, never logged.
      const run = async (mode: "marker" | "pending") => {
        const issued = await post(mode);
        if (!issued.ok || typeof issued.ticket !== "string")
          throw new Error("Synthetic fixture handoff failed");
        const task = controller.runTicket(issued.ticket);
        issued.ticket = undefined;
        return { task };
      };
      const marker = await run("marker");
      expect(await marker.task).toMatchObject({
        outcome: "pass",
        evidence: {
          markerMatched: true,
          assistantCommitted: true,
          finalAck: true,
          cleanupComplete: true,
        },
      });
      await vi.waitFor(async () =>
        expect(await readStatus()).toMatchObject({
          canIssue: true,
          status: {
            outcome: "closed",
            evidence: {
              assistantCommitted: true,
              finalAck: false,
              cleanupComplete: true,
            },
          },
        })
      );
      const pending = await run("pending");
      await vi.waitFor(() =>
        expect(controller.snapshot()).toMatchObject({
          stage: "pending",
          evidence: { pendingDeltaObserved: true },
        })
      );
      expect(controller.cancel()).toBe(true);
      expect(await pending.task).toMatchObject({
        outcome: "pass",
        code: "cancelled",
        evidence: {
          cancelRequested: true,
          cancelObserved: true,
          finalAck: false,
          cleanupComplete: true,
        },
      });
      await vi.waitFor(async () =>
        expect(await readStatus()).toMatchObject({
          canIssue: true,
          status: {
            outcome: "closed",
            evidence: {
              pendingDeltaObserved: true,
              cancelObserved: true,
              cleanupComplete: true,
            },
          },
        })
      );
      const closing = await run("pending");
      await vi.waitFor(() =>
        expect(controller.snapshot()).toMatchObject({
          stage: "pending",
          evidence: { pendingDeltaObserved: true },
        })
      );
      const stopped = await post("stop");
      expect(stopped.status).toMatchObject({
        outcome: "closed",
        evidence: { cleanupComplete: true },
      });
      expect(await closing.task).toMatchObject({
        outcome: "failed",
        stage: "disconnect",
        code: "disconnected",
        evidence: {
          peerDisconnected: true,
          finalAck: false,
          cleanupComplete: true,
        },
      });
      expect(await done).toEqual({ code: 0, signal: null });
      expect(stderr).toBe("");
      expect(sdk.forbidden).not.toHaveBeenCalled();
      expect(f.fetch).not.toHaveBeenCalled();
    } finally {
      sdk.modal.resolve();
      await handle?.dispose();
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGTERM");
      await done;
    }
    expect(closeControl).toHaveBeenCalledTimes(1);
  }, 25000);

  it("launches only the standalone package control page and closes on SIGTERM without issuing a ticket", async () => {
    const child = spawn(process.execPath, [join(companion, "companion.cjs")], {
      cwd: companion,
      env: {},
      stdio: ["ignore", "pipe", "pipe"],
    });
    const done = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolveDone, rejectDone) => {
      child.once("error", rejectDone);
      child.once("exit", (code, signal) => resolveDone({ code, signal }));
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    try {
      const url = await vi.waitFor(
        () => {
          const match =
            /^Bridge proof build: (c3-[0-9a-f]{16})\nControl: (http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/)\n$/.exec(
              stdout
            );
          if (!match) throw new Error("Standalone control did not start");
          expect(match[1]).toBe(companionInventory.buildId);
          return match[2];
        },
        { timeout: 4000 }
      );
      const status = await fetch(new URL("status", url));
      expect(status.ok).toBe(true);
      expect(await status.json()).toMatchObject({
        canIssue: true,
        closed: false,
        status: { outcome: "idle", evidence: { ticketIssued: false } },
      });
      expect(child.kill("SIGTERM")).toBe(true);
      expect(await done).toEqual({ code: 0, signal: null });
      expect(stderr).toBe("");
    } finally {
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGTERM");
      await done;
    }
  }, 10000);
});
