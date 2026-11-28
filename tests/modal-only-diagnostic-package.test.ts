import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ActivationContext } from "@ableton-extensions/sdk";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, "dist", "modal-only-diagnostic");
const version = "0.0.2";
const sdkVersion = "1.0.0-beta.1";
const archiveName = `ableton-modal-only-diagnostic-${version}.ablx`;
const hostSource = "src/extension/modal-only-diagnostic/index.ts";
const viewSource = "src/extension/modal-only-diagnostic/view.html";
const inputPaths = [
  hostSource,
  viewSource,
  "node_modules/@ableton-extensions/sdk/dist/index.mjs",
].sort();
const buildPaths = [
  ...inputPaths,
  "scripts/build-modal-only-diagnostic.ts",
  "package-lock.json",
  "LICENSE",
  "node_modules/@ableton-extensions/sdk/LICENSE.md",
  "node_modules/@ableton-extensions/sdk/package.json",
  "node_modules/@ableton-extensions/cli/package.json",
].sort();
const files = [
  "manifest.json",
  "extension.js",
  "LICENSE.txt",
  "THIRD_PARTY_NOTICES.txt",
  "bundle-inventory.json",
].sort();
const read = (p: string) => readFileSync(join(root, p));
const sha = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const json = <T>(value: Buffer | string): T =>
  JSON.parse(value.toString()) as T;
const marker = "modal-only-confirmed-v1";
interface Inventory {
  version: string;
  buildId: string;
  sdkVersion: string;
  packageLockSha256: string;
  entrySha256: string;
  viewSha256: string;
  noticesSha256: string;
  externalImports: string[];
  inputSha256: Record<string, string>;
  buildInputSha256: Record<string, string>;
}
let stage: string;
let directory: string;
let inventory: Inventory;
let owned = false;
let productionManifest: Buffer;
function checkStage(path: string) {
  const selected = resolve(root, path);
  if (
    dirname(selected) !== dist ||
    !/^stage-0\.0\.2-modal-[a-f0-9]{16}-[a-zA-Z0-9]+$/.test(
      selected.slice(dist.length + 1)
    )
  )
    throw new Error("Expected isolated modal-only stage");
  return selected;
}
beforeAll(() => {
  productionManifest = read("manifest.json");
  const selected = process.env.MODAL_ONLY_TEST_STAGE;
  if (selected) stage = checkStage(selected);
  else {
    const out = execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/build-modal-only-diagnostic.ts"],
      {
        cwd: root,
        env: { PATH: process.env.PATH ?? "" },
        encoding: "utf8",
        timeout: 30000,
      }
    );
    const report = json<{ stage: string }>(
      out.slice(out.lastIndexOf('\n{\n  "version"') + 1)
    );
    stage = checkStage(report.stage);
    owned = true;
  }
  directory = join(stage, "extension");
  inventory = json<Inventory>(
    readFileSync(join(directory, "bundle-inventory.json"))
  );
}, 40000);
afterAll(() => {
  if (owned) rmSync(stage, { recursive: true });
});

function loadPackage() {
  const module = {
    exports: {} as { activate: (ctx: ActivationContext) => void },
  };
  const log = vi.fn<(prefix: string, json: string) => void>();
  const forbidden = vi.fn(() => {
    throw new Error("Forbidden fixture access");
  });
  runInNewContext(readFileSync(join(directory, "extension.js"), "utf8"), {
    module,
    exports: module.exports,
    console: { info: log },
    require: forbidden,
    fetch: forbidden,
    process: undefined,
    Buffer: undefined,
    WebSocket: forbidden,
  });
  const command = vi.fn<(...args: unknown[]) => void>();
  const registerCommand = vi.fn(
    (_id: string, callback: (...args: unknown[]) => void) => {
      command.mockImplementation(callback);
    }
  );
  const registerContextMenuAction = vi.fn(
    (
      _scope: string,
      _title: string,
      _id: string,
      registered: (unregister: () => void) => void
    ) => registered(() => undefined)
  );
  const showModalDialog =
    vi.fn<
      (
        url: string,
        width: number,
        height: number,
        resolve: (value: string) => void,
        reject: () => void
      ) => void
    >();
  const getRoot = vi.fn(() => ({ id: 1n }));
  const getObjectIsOfClass = vi.fn(
    (_handle: unknown, cls: string) => cls === "Application"
  );
  const initializeExtensionHost = vi.fn(() => ({
    dataModel: {
      getRoot,
      getObjectIsOfClass,
      withinTransaction: forbidden,
      getObjectFromHandle: forbidden,
    },
    commands: { registerCommand },
    environment: {
      get storageDirectory() {
        return forbidden();
      },
    },
    resources: { renderPreFxAudio: forbidden, importIntoProject: forbidden },
    ui: { registerContextMenuAction, showModalDialog },
  }));
  const activation = {
    hostApiVersion: "1.0.0",
    initializeExtensionHost,
  } as unknown as ActivationContext;
  const codes = () =>
    log.mock.calls.map(([prefix, line]) => {
      expect(prefix).toBe("[ableton-modal-only-proof]");
      const entry = json<{ buildId: string; code: string }>(line);
      expect(Object.keys(entry).sort()).toEqual(["buildId", "code"]);
      expect(entry.buildId).toBe(inventory.buildId);
      return entry.code;
    });
  const activate = async () => {
    module.exports.activate(activation);
    await vi.waitFor(() => expect(codes()).toEqual(["activation_ready"]));
  };
  const invoke = () =>
    command({
      get id() {
        return forbidden();
      },
    });
  const modalHtml = () => {
    const [url] = showModalDialog.mock.calls[0];
    expect(url.startsWith("data:text/html,")).toBe(true);
    return decodeURIComponent(url.slice("data:text/html,".length));
  };
  return {
    module,
    log,
    forbidden,
    command,
    registerCommand,
    registerContextMenuAction,
    showModalDialog,
    getRoot,
    getObjectIsOfClass,
    initializeExtensionHost,
    activation,
    codes,
    activate,
    invoke,
    modalHtml,
  };
}
// Model the documented bridge contract, not a permissive direct resolve.
// A bare string or malformed request must leave the modal promise pending.
const expectedEnvelope = { method: "close_and_send", params: [marker] };
function strictCloseBridge(settle: (value: string) => void) {
  return vi.fn((message: unknown): boolean => {
    if (!message || typeof message !== "object" || Array.isArray(message))
      return false;
    const row = message as Record<string, unknown>;
    if (
      Object.keys(row).sort().join(",") !== "method,params" ||
      row.method !== "close_and_send" ||
      !Array.isArray(row.params) ||
      row.params.length !== 1 ||
      typeof row.params[0] !== "string"
    )
      return false;
    settle(row.params[0]);
    return true;
  });
}

function executePage(html: string, window: object) {
  const match = /<script>([\s\S]*?)<\/script>/.exec(html);
  if (!match) throw new Error("Missing fixed inline script");
  const button = {
    disabled: false,
    addEventListener: vi.fn<(event: string, fn: () => void) => void>(),
  };
  const status = { textContent: "" };
  const forbidden = vi.fn(() => {
    throw new Error("Unexpected page network access");
  });
  const document = {
    getElementById: vi.fn((id: string) =>
      id === "confirm" ? button : id === "status" ? status : undefined
    ),
  };
  runInNewContext(match[1], {
    window,
    document,
    fetch: forbidden,
    WebSocket: forbidden,
    XMLHttpRequest: forbidden,
  });
  expect(button.addEventListener).toHaveBeenCalledExactlyOnceWith(
    "click",
    expect.any(Function)
  );
  const click = button.addEventListener.mock.calls[0][1];
  return { button, status, click, forbidden };
}

describe("isolated modal-only diagnostic exact package", () => {
  it("archives only the distinct entry, manifest and review metadata with independently matching hashes", () => {
    const archive = join(stage, archiveName);
    expect(readdirSync(directory).sort()).toEqual(files);
    expect(
      execFileSync("unzip", ["-Z1", archive], { encoding: "utf8" })
        .trim()
        .split("\n")
        .sort()
    ).toEqual(files);
    for (const file of files)
      expect(execFileSync("unzip", ["-p", archive, file])).toEqual(
        readFileSync(join(directory, file))
      );
    expect(json(readFileSync(join(directory, "manifest.json")))).toEqual({
      name: "ableton-modal-only-diagnostic",
      author: "Anthony Grimaldi",
      entry: "extension.js",
      version,
      minimumApiVersion: "1.0.0",
    });
    expect(read("manifest.json")).toEqual(productionManifest);
    expect(readFileSync(`${archive}.sha256`, "utf8")).toBe(
      `${sha(readFileSync(archive))}  ${archiveName}\n`
    );
    expect(inventory).toMatchObject({
      version,
      sdkVersion,
      externalImports: [],
      entrySha256: sha(readFileSync(join(directory, "extension.js"))),
      packageLockSha256: sha(read("package-lock.json")),
    });
    expect(Object.keys(inventory.inputSha256).sort()).toEqual(inputPaths);
    expect(Object.keys(inventory.buildInputSha256).sort()).toEqual(buildPaths);
    const hashes = Object.fromEntries(buildPaths.map((p) => [p, sha(read(p))]));
    expect(inventory.buildInputSha256).toEqual(hashes);
    expect(inventory.inputSha256).toEqual(
      Object.fromEntries(inputPaths.map((p) => [p, hashes[p]]))
    );
    expect(inventory.buildId).toBe(
      "modal-" + sha(JSON.stringify(hashes)).slice(0, 16)
    );
    expect(stage).toContain(`stage-${version}-${inventory.buildId}-`);
    expect(inventory.viewSha256).toBe(
      sha(
        read(viewSource)
          .toString()
          .replaceAll("__MODAL_ONLY_BUILD_ID__", inventory.buildId)
      )
    );
    expect(readFileSync(join(directory, "LICENSE.txt"))).toEqual(
      read("LICENSE")
    );
    expect(inventory.noticesSha256).toBe(
      sha(readFileSync(join(directory, "THIRD_PARTY_NOTICES.txt")))
    );
  });
  it("activates only the distinct command and never opens a modal or accesses selection/Set/network at activation", async () => {
    const f = loadPackage();
    await f.activate();
    expect(f.initializeExtensionHost).toHaveBeenCalledExactlyOnceWith({
      apiVersion: "1.0.0",
    });
    expect(f.registerCommand).toHaveBeenCalledExactlyOnceWith(
      "feasibility.p15_4modal.open",
      expect.any(Function)
    );
    expect(f.registerContextMenuAction).toHaveBeenCalledExactlyOnceWith(
      "AudioTrack",
      "Ableton modal-only proof…",
      "feasibility.p15_4modal.open",
      expect.any(Function)
    );
    expect(f.getRoot).toHaveBeenCalledTimes(1);
    expect(f.getObjectIsOfClass).toHaveBeenCalledTimes(1);
    expect(f.showModalDialog).not.toHaveBeenCalled();
    expect(f.forbidden).not.toHaveBeenCalled();
  });
  it("opens the exact original inline HTML and matches its returned marker; concurrent commands cannot reenter", async () => {
    const f = loadPackage();
    await f.activate();
    f.invoke();
    f.invoke();
    expect(f.showModalDialog).toHaveBeenCalledTimes(1);
    const [, width, height, resolve] = f.showModalDialog.mock.calls[0];
    expect([width, height]).toEqual([420, 260]);
    const html = f.modalHtml();
    expect(html).toBe(
      read(viewSource)
        .toString()
        .replaceAll("__MODAL_ONLY_BUILD_ID__", inventory.buildId)
    );
    expect(sha(html)).toBe(inventory.viewSha256);
    expect(html).toContain("Close and confirm");
    expect(html).toContain("connect-src 'none'");
    expect(f.codes()).toEqual([
      "activation_ready",
      "command_started",
      "modal_call_returned",
    ]);
    const bridge = strictCloseBridge(resolve);
    const page = executePage(html, {
      webkit: { messageHandlers: { live: { postMessage: bridge } } },
    });
    page.click();
    page.click();
    expect(bridge).toHaveBeenCalledExactlyOnceWith(expectedEnvelope);
    expect(page.button.disabled).toBe(true);
    expect(page.forbidden).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(f.codes()).toEqual([
        "activation_ready",
        "command_started",
        "modal_call_returned",
        "modal_marker_matched",
      ])
    );
    expect(f.forbidden).not.toHaveBeenCalled();
    expect(JSON.stringify(f.log.mock.calls)).not.toContain("data:text/html");
  });
  it.each(["unexpected synthetic value", "", marker + "\n"])(
    "does not accept a different modal return or echo it",
    async (value) => {
      const f = loadPackage();
      await f.activate();
      f.invoke();
      f.showModalDialog.mock.calls[0][3](value);
      await vi.waitFor(() =>
        expect(f.codes()).toEqual([
          "activation_ready",
          "command_started",
          "modal_call_returned",
          "modal_marker_mismatch",
        ])
      );
      if (value) expect(JSON.stringify(f.log.mock.calls)).not.toContain(value);
      expect(f.forbidden).not.toHaveBeenCalled();
    }
  );
  it("reports modal rejection as failure and permits a later explicit command only after settlement", async () => {
    const f = loadPackage();
    await f.activate();
    f.invoke();
    f.showModalDialog.mock.calls[0][4]();
    await vi.waitFor(() =>
      expect(f.codes()).toEqual([
        "activation_ready",
        "command_started",
        "modal_call_returned",
        "modal_failed",
      ])
    );
    f.invoke();
    expect(f.showModalDialog).toHaveBeenCalledTimes(2);
    f.showModalDialog.mock.calls[1][3](marker);
    await vi.waitFor(() =>
      expect(f.codes().at(-1)).toBe("modal_marker_matched")
    );
    expect(f.forbidden).not.toHaveBeenCalled();
  });
  it("does not dispatch the command if context-menu registration fails", async () => {
    const f = loadPackage();
    f.registerContextMenuAction.mockImplementation(() => {
      throw new Error("synthetic registration detail");
    });
    f.module.exports.activate(f.activation);
    await vi.waitFor(() => expect(f.codes()).toEqual(["activation_failed"]));
    f.invoke();
    expect(f.showModalDialog).not.toHaveBeenCalled();
    expect(JSON.stringify(f.log.mock.calls)).not.toContain(
      "synthetic registration detail"
    );
  });
  it("reports activation failure without logging the thrown object", () => {
    const f = loadPackage();
    f.initializeExtensionHost.mockImplementation(() => {
      throw new Error("synthetic activation detail");
    });
    f.module.exports.activate(f.activation);
    expect(f.codes()).toEqual(["activation_failed"]);
    expect(f.registerCommand).not.toHaveBeenCalled();
    expect(f.showModalDialog).not.toHaveBeenCalled();
    expect(JSON.stringify(f.log.mock.calls)).not.toContain(
      "synthetic activation detail"
    );
  });
  it("the same packaged page uses the documented Windows bridge for exactly the fixed marker", async () => {
    const f = loadPackage();
    await f.activate();
    f.invoke();
    const [, , , settle] = f.showModalDialog.mock.calls[0];
    const bridge = strictCloseBridge(settle);
    const page = executePage(f.modalHtml(), {
      chrome: { webview: { postMessage: bridge } },
    });
    page.click();
    page.click();
    expect(bridge).toHaveBeenCalledExactlyOnceWith(expectedEnvelope);
    expect(page.forbidden).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(f.codes().at(-1)).toBe("modal_marker_matched")
    );
  });
  it("rejects the historical bare marker and malformed requests, then resolves the actual bundled page's documented envelope", async () => {
    const f = loadPackage();
    await f.activate();
    f.invoke();
    const [, , , settle] = f.showModalDialog.mock.calls[0];
    const bridge = strictCloseBridge(settle);
    // The previous page sent this bare value directly. None of these invalid
    // packets may settle the simulated modal, even if they contain the marker.
    for (const invalid of [
      marker,
      JSON.stringify(expectedEnvelope),
      { method: "close_and_send" },
      { method: "other", params: [marker] },
      { method: "close_and_send", params: [] },
      { method: "close_and_send", params: [marker, marker] },
      { method: "close_and_send", params: [1] },
      { ...expectedEnvelope, extra: true },
    ]) {
      expect(bridge(invalid)).toBe(false);
    }
    await Promise.resolve();
    expect(f.codes()).toEqual([
      "activation_ready",
      "command_started",
      "modal_call_returned",
    ]);
    bridge.mockClear();
    const page = executePage(f.modalHtml(), {
      webkit: { messageHandlers: { live: { postMessage: bridge } } },
    });
    page.click();
    page.click();
    expect(bridge).toHaveBeenCalledExactlyOnceWith(expectedEnvelope);
    expect(bridge.mock.results[0].value).toBe(true);
    await vi.waitFor(() =>
      expect(f.codes()).toEqual([
        "activation_ready",
        "command_started",
        "modal_call_returned",
        "modal_marker_matched",
      ])
    );
    expect(f.forbidden).not.toHaveBeenCalled();
    expect(page.forbidden).not.toHaveBeenCalled();
  });
  it("a well-formed envelope carrying a different string still fails the host's exact comparison", async () => {
    const f = loadPackage();
    await f.activate();
    f.invoke();
    const bridge = strictCloseBridge(f.showModalDialog.mock.calls[0][3]);
    expect(bridge({ method: "close_and_send", params: [marker + "!"] })).toBe(
      true
    );
    await vi.waitFor(() =>
      expect(f.codes().at(-1)).toBe("modal_marker_mismatch")
    );
  });
  it("missing or throwing page bridge fails visibly without retry or fallback", async () => {
    const f = loadPackage();
    await f.activate();
    f.invoke();
    const html = f.modalHtml();
    const missing = executePage(html, {});
    missing.click();
    missing.click();
    expect(missing.status.textContent).toBe("Close action unavailable.");
    const fail = vi.fn(() => {
      throw new Error("synthetic page detail");
    });
    const unused = vi.fn();
    const page = executePage(html, {
      webkit: { messageHandlers: { live: { postMessage: fail } } },
      chrome: { webview: { postMessage: unused } },
    });
    page.click();
    page.click();
    expect(fail).toHaveBeenCalledExactlyOnceWith(expectedEnvelope);
    expect(unused).not.toHaveBeenCalled();
    expect(page.status.textContent).toBe("Close action unavailable.");
    expect(page.forbidden).not.toHaveBeenCalled();
    expect(missing.forbidden).not.toHaveBeenCalled();
    expect(f.codes()).toEqual([
      "activation_ready",
      "command_started",
      "modal_call_returned",
    ]);
    f.showModalDialog.mock.calls[0][4]();
    await vi.waitFor(() => expect(f.codes().at(-1)).toBe("modal_failed"));
  });
});
