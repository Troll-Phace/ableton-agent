/** Run in a separate Node process with VM modules enabled. This exercises the
 * actual packaged CJS entry with controlled builtin imports, never Live. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { SyntheticModule, createContext, runInContext } from "node:vm";
import type {
  ActivationContext,
  ExtensionContext,
} from "@ableton-extensions/sdk";
import type {
  BridgeProofExtensionOptions,
  BridgeProofExtensionHandle,
} from "../../src/extension/bridge-proof/index.js";
import type { BridgeProofStatus } from "../../src/shared/companion-bridge-proof.js";

const [file, scenario, buildId] = process.argv.slice(2);
const privateDetail = "synthetic failure detail MUST NOT appear in logs";
const fail = (): never => {
  throw new Error(privateDetail);
};
const imports: string[] = [];
const servers: Server[] = [];
const logLines: Array<[string, string]> = [];
const logs: Array<{
  buildId: string;
  diagnostic?: string;
  status?: BridgeProofStatus;
}> = [];
let createCalls = 0;
let modalCalls = 0;
let nonceCalls = 0;
let command: ((...args: unknown[]) => void) | undefined;
let modalUrl: string | undefined;
const modal = Promise.withResolvers<void>();
const module = {
  exports: {} as {
    activate(context: ActivationContext): void;
    registerBridgeProofFixture(
      context: ExtensionContext<"1.0.0">,
      options: BridgeProofExtensionOptions
    ): Promise<BridgeProofExtensionHandle>;
  },
};
const context = createContext({
  module,
  exports: module.exports,
  require: fail,
  fetch: fail,
  console: {
    info(prefix: string, line: string) {
      logLines.push([prefix, line]);
      assert.equal(prefix, "[ableton-bridge-proof]");
      assert(!line.includes(privateDetail));
      const row = JSON.parse(line) as (typeof logs)[number];
      assert.equal(row.buildId, buildId);
      assert.deepEqual(
        Object.keys(row).sort(),
        row.diagnostic ? ["buildId", "diagnostic"] : ["buildId", "status"]
      );
      logs.push(row);
    },
  },
  Buffer,
  AbortController,
  setTimeout,
  clearTimeout,
  queueMicrotask,
});
const wrappedCreateServer = (...args: Parameters<typeof createServer>) => {
  createCalls++;
  if (scenario === "http_create") fail();
  const server = createServer(...args);
  servers.push(server);
  if (scenario === "http_configure") server.setTimeout = fail;
  if (scenario === "bind") server.listen = fail;
  if (scenario === "address") server.address = () => null;
  return server;
};
function wrappedRandomBytes(size: number): Buffer {
  nonceCalls++;
  if (
    (scenario === "csrf" && nonceCalls === 1) ||
    (scenario === "script_nonce" && nonceCalls === 2)
  )
    fail();
  if (scenario === "handler" && nonceCalls === 1) return Buffer.alloc(1);
  return randomBytes(size);
}
runInContext(readFileSync(file, "utf8"), context, {
  async importModuleDynamically(name) {
    imports.push(name);
    assert(["node:http", "node:crypto"].includes(name));
    if (
      (scenario === "http_import" && name === "node:http") ||
      (scenario === "crypto_import" && name === "node:crypto")
    )
      fail();
    const [key, value] =
      name === "node:http"
        ? ["createServer", wrappedCreateServer]
        : ["randomBytes", wrappedRandomBytes];
    const loaded = new SyntheticModule(
      [key],
      function () {
        this.setExport(key, value);
      },
      { context }
    );
    await loaded.link(fail);
    await loaded.evaluate();
    return loaded;
  },
});
const registerCommand = (
  id: string,
  callback: (...args: unknown[]) => void
) => {
  assert.equal(id, "feasibility.p15_4c3.open");
  command = callback;
};
function countModal(url: string, width: number, height: number): void {
  modalCalls++;
  modalUrl = url;
  assert.match(url, /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/$/);
  assert.deepEqual([width, height], [540, 620]);
  assert.equal(servers.length, 1);
  assert.equal(servers[0].listening, true);
}
const waitFor = async (predicate: () => boolean) => {
  for (let i = 0; i < 500; i++) {
    if (predicate()) return;
    await delay(10);
  }
  assert.fail("Expected fixture checkpoint did not occur");
};
let handle: BridgeProofExtensionHandle | undefined;
try {
  if (scenario === "template") {
    // Only the explicit template override seam; the packaged template is intact.
    handle = await module.exports.registerBridgeProofFixture(
      {
        commands: { registerCommand },
        ui: {
          registerContextMenuAction: () =>
            Promise.resolve(() => Promise.resolve()),
          showModalDialog: fail,
        },
      } as unknown as ExtensionContext<"1.0.0">,
      { html: "invalid template" }
    );
  } else {
    module.exports.activate({
      hostApiVersion: "1.0.0",
      initializeExtensionHost: () => ({
        dataModel: {
          getRoot: () => ({ id: 1n }),
          getObjectIsOfClass: (_handle: unknown, cls: string) =>
            cls === "Application",
          withinTransaction: fail,
        },
        commands: { registerCommand },
        environment: {
          get storageDirectory() {
            return fail();
          },
        },
        resources: {},
        ui: {
          registerContextMenuAction: (
            _scope: string,
            _title: string,
            _id: string,
            callback: (unregister: () => void) => void
          ) => callback(() => undefined),
          showModalDialog: (
            url: string,
            width: number,
            height: number,
            resolve: () => void,
            reject: (error: Error) => void
          ) => {
            countModal(url, width, height);
            if (scenario === "modal_reject") reject(new Error(privateDetail));
            else void modal.promise.then(resolve);
          },
        },
      }),
    } as unknown as ActivationContext);
  }
  await waitFor(() =>
    logs.some(
      (row) =>
        row.status?.stage === "activation" && row.status.outcome === "ready"
    )
  );
  assert.deepEqual(imports, []);
  assert.equal(createCalls, 0);
  assert.equal(modalCalls, 0);
  assert.equal(logs.length, 1);
  assert(command);
  command({
    get id() {
      return fail();
    },
  });
  command(); // Existing single-reservation behavior, even during import.
  if (scenario === "success") {
    await waitFor(() =>
      logs.some((row) => row.diagnostic === "modal_call_returned")
    );
    assert.equal(modalCalls, 1);
    assert(modalUrl);
    const response = await fetch(new URL("status", modalUrl));
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    modal.resolve();
  }
  await waitFor(() => logs.some((row) => row.status?.stage === "cleanup"));
  // The two imports are concurrent: allow either completion order, but both
  // observations must precede nonce generation on the successful route.
  if (scenario !== "template")
    await waitFor(
      () =>
        logs.filter((row) =>
          /^(http|crypto)_import_(ready|failed)$/.test(row.diagnostic ?? "")
        ).length === 2
    );
  assert.equal(logLines.length, logs.length, "No log record failed validation");
  assert(!logLines.some(([, line]) => line.includes(privateDetail)));
  if (["http_configure", "bind"].includes(scenario)) {
    // Unknown teardown remains terminal and must not permit relaunch.
    await delay(20);
    command();
    await delay(20);
  }
  const diagnosticCodes = logs.flatMap((row) =>
    row.diagnostic ? [row.diagnostic] : []
  );
  const statusCodes = logs.flatMap((row) =>
    row.status ? [`${row.status.stage}/${row.status.code}`] : []
  );
  assert.equal(
    servers.every((server) => !server.listening),
    true
  );
  assert.equal(
    modalCalls,
    scenario === "success" || scenario === "modal_reject" ? 1 : 0
  );
  assert.equal(
    diagnosticCodes.filter((code) => code === "launch_started").length,
    1
  );
  // Only fixed diagnostic/status names and counters cross the child boundary.
  console.log(
    JSON.stringify({
      diagnosticCodes,
      statusCodes,
      imports,
      createCalls,
      nonceCalls,
      modalCalls,
    })
  );
} finally {
  modal.resolve();
  await handle?.dispose();
  for (const server of servers)
    if (server.listening)
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
}
