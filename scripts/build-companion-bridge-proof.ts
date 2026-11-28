import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { packageExtension } from "@ableton-extensions/cli";
import { build, type Metafile } from "esbuild";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, "dist", "companion-bridge-proof");
const version = "0.0.2";
const sha = (v: Uint8Array | string) =>
  createHash("sha256").update(v).digest("hex");
const norm = (p: string) =>
  relative(root, resolve(root, p)).split(sep).join("/");
const host = "src/extension/bridge-proof/index.ts";
const companion = "bridge-proof-companion-entry.ts";
const companionEntry = `import { runBridgeProofCompanion } from './src/companion/bridge-proof/main.ts'; void runBridgeProofCompanion().then(code => { process.exitCode = code; }, () => { process.exitCode = 1; });`;
const views = [
  "src/extension/bridge-proof/view.html",
  "src/companion/bridge-proof/view.html",
] as const;
const templates = await Promise.all(
  views.map((p) => readFile(join(root, p), "utf8"))
);
const manifest = {
  name: "ableton-companion-bridge-proof",
  author: "Anthony Grimaldi",
  entry: "extension.js",
  version,
  minimumApiVersion: "1.0.0",
};
const sources = new Set([
  ...["index.ts", "controller.ts", "host-capabilities.ts"].map(
    (x) => `src/extension/bridge-proof/${x}`
  ),
  ...[
    "main.ts",
    "runtime.ts",
    "control-server.ts",
    "synthetic-provider.ts",
  ].map((x) => `src/companion/bridge-proof/${x}`),
  ...["pairing.ts", "socket-endpoint.ts", "server.ts", "session.ts"].map(
    (x) => `src/companion/channel/${x}`
  ),
  "src/extension/providers/companion-channel-client.ts",
  "src/extension/providers/companion-provider.ts",
  "src/shared/companion-bridge-proof.ts",
  "src/shared/companion-channel.ts",
  "src/shared/tools.ts",
  "src/shared/refs.ts",
  companion,
]);
const deps = [
  {
    name: "@ableton-extensions/sdk",
    version: "1.0.0-beta.0",
    license: "SEE LICENSE IN LICENSE.md",
    file: "LICENSE.md",
  },
  { name: "ws", version: "8.21.0", license: "MIT", file: "LICENSE" },
];
const builtins = new Set([
  "http",
  "https",
  "net",
  "tls",
  "stream",
  "events",
  "url",
  "crypto",
  "buffer",
  "zlib",
  "util",
  "assert",
  "node:http",
  "node:crypto",
  "node:buffer",
  "node:net",
  "node:util",
]);
const lockBytes = await readFile(join(root, "package-lock.json"));
const lock = JSON.parse(lockBytes.toString("utf8")) as {
  packages: Record<
    string,
    { version: string; license: string; integrity: string }
  >;
};
const noticesByPackage = new Map<string, string>();
const runtimePackages = [];
for (const dep of deps) {
  const installed = JSON.parse(
    await readFile(join(root, "node_modules", dep.name, "package.json"), "utf8")
  ) as { name: string; version: string; license: string };
  const entry = lock.packages[`node_modules/${dep.name}`];
  if (
    installed.name !== dep.name ||
    installed.version !== dep.version ||
    installed.license !== dep.license ||
    entry?.version !== dep.version ||
    entry.license !== dep.license ||
    typeof entry.integrity !== "string"
  )
    throw Error(`Unreviewed dependency ${dep.name}`);
  const license = await readFile(
    join(root, "node_modules", dep.name, dep.file),
    "utf8"
  );
  if (!license.trim()) throw Error("Missing license");
  noticesByPackage.set(
    dep.name,
    `${dep.name} ${dep.version} (${dep.license})\n${license}`
  );
  runtimePackages.push({
    ...dep,
    integrity: entry.integrity,
    licenseSha256: sha(license),
  });
}
const license = await readFile(join(root, "LICENSE"), "utf8");
function graph(meta: Metafile) {
  const inputs = Object.keys(meta.inputs).map(norm).sort();
  for (const p of inputs)
    if (
      !sources.has(p) &&
      !deps.some((d) => p.startsWith(`node_modules/${d.name}/`))
    )
      throw Error(`Unexpected reviewed source input: ${p}`);
  const externals = [
    ...new Set(
      Object.values(meta.outputs).flatMap((o) =>
        o.imports.filter((i) => i.external).map((i) => i.path)
      )
    ),
  ].sort();
  for (const p of externals)
    if (!builtins.has(p)) throw Error(`Unexpected runtime import: ${p}`);
  return { inputs, externals };
}
function renderView(text: string, id: string) {
  if (!text.includes("__BRIDGE_PROOF_BUILD_ID__"))
    throw Error("Absent identity placeholder");
  return text.replaceAll("__BRIDGE_PROOF_BUILD_ID__", id);
}
async function bundle(isHost: boolean, id: string) {
  const text = renderView(templates[isHost ? 0 : 1], id);
  const result = await build({
    absWorkingDir: root,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    write: false,
    metafile: true,
    logLevel: "warning",
    outfile: isHost ? "extension.js" : "companion.cjs",
    ...(isHost
      ? { entryPoints: [host] }
      : {
          stdin: {
            contents: companionEntry,
            sourcefile: companion,
            resolveDir: root,
            loader: "ts",
          },
        }),
    define: {
      __BRIDGE_PROOF_BUILD_ID__: JSON.stringify(id),
      __BRIDGE_PROOF_WEBVIEW__: JSON.stringify(isHost ? text : ""),
      __BRIDGE_PROOF_COMPANION_WEBVIEW__: JSON.stringify(isHost ? "" : text),
      "process.env.WS_NO_BUFFER_UTIL": JSON.stringify("1"),
      "process.env.WS_NO_UTF_8_VALIDATE": JSON.stringify("1"),
    },
    treeShaking: true,
  });
  if (!result.metafile || result.outputFiles.length !== 1)
    throw Error("Unexpected bundle output");
  return {
    contents: result.outputFiles[0].contents,
    graph: graph(result.metafile),
    view: text,
  };
}
const preliminary = await Promise.all([
  bundle(true, "unbuilt"),
  bundle(false, "unbuilt"),
]);
const hashes: Record<string, string> = {};
for (const p of [
  ...new Set([
    ...preliminary.flatMap((x) => x.graph.inputs),
    ...views,
    ...deps.flatMap((d) => [
      `node_modules/${d.name}/package.json`,
      `node_modules/${d.name}/${d.file}`,
    ]),
    "scripts/build-companion-bridge-proof.ts",
    "package-lock.json",
    "LICENSE",
  ]),
].sort())
  hashes[p] = sha(
    p === companion ? companionEntry : await readFile(join(root, p))
  );
const buildId = "c3-" + sha(JSON.stringify(hashes)).slice(0, 16);
const final = await Promise.all([
  bundle(true, buildId),
  bundle(false, buildId),
]);
for (const [i, x] of final.entries())
  if (JSON.stringify(x.graph) !== JSON.stringify(preliminary[i].graph))
    throw Error("Bundle graph changed between passes");
for (const [p, h] of Object.entries(hashes))
  if (
    sha(p === companion ? companionEntry : await readFile(join(root, p))) !== h
  )
    throw Error("Input changed during build");
await mkdir(output, { recursive: true });
const stage = await mkdtemp(join(output, `stage-${version}-${buildId}-`));
const hostDir = join(stage, "extension");
const companionDir = join(stage, "companion");
await mkdir(hostDir);
await mkdir(companionDir);
const rows = [];
for (const [directory, filename, x] of [
  [hostDir, "extension.js", final[0]],
  [companionDir, "companion.cjs", final[1]],
] as const) {
  await writeFile(join(directory, filename), x.contents);
  await writeFile(join(directory, "view.html"), x.view);
  await writeFile(join(directory, "LICENSE.txt"), license);
  const packages = runtimePackages.filter((d) =>
    x.graph.inputs.some((p) => p.startsWith(`node_modules/${d.name}/`))
  );
  const notices =
    [
      "THIRD-PARTY NOTICES — credential-free bridge proof",
      ...packages.map((d) => noticesByPackage.get(d.name)!),
    ].join("\n\n") + "\n";
  await writeFile(join(directory, "THIRD_PARTY_NOTICES.txt"), notices);
  const inventory = {
    version,
    buildId,
    packageLockSha256: sha(lockBytes),
    entrySha256: sha(x.contents),
    viewSha256: sha(x.view),
    runtimePackages: packages,
    noticesSha256: sha(notices),
    externalBuiltins: x.graph.externals,
    inputSha256: Object.fromEntries(x.graph.inputs.map((p) => [p, hashes[p]])),
    optionalNativeAccelerators: "disabled by documented ws build-time flags",
  };
  await writeFile(
    join(directory, "bundle-inventory.json"),
    JSON.stringify(inventory, null, 2) + "\n"
  );
  rows.push({ filename, sha256: sha(x.contents), directory });
}
await writeFile(
  join(hostDir, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n"
);
const archive = join(stage, `ableton-companion-bridge-proof-${version}.ablx`);
await packageExtension(hostDir, archive, [
  "view.html",
  "LICENSE.txt",
  "THIRD_PARTY_NOTICES.txt",
  "bundle-inventory.json",
]);
const archiveSha = sha(await readFile(archive));
await writeFile(
  `${archive}.sha256`,
  `${archiveSha}  ${archive.split(sep).pop()}\n`
);
await writeFile(
  join(companionDir, "companion.cjs.sha256"),
  `${rows[1].sha256}  companion.cjs\n`
);
console.info(
  JSON.stringify(
    {
      version,
      buildId,
      stage,
      archive,
      archiveSha256: archiveSha,
      companion: join(companionDir, "companion.cjs"),
      companionSha256: rows[1].sha256,
      graphs: final.map((x) => x.graph),
    },
    null,
    2
  )
);
