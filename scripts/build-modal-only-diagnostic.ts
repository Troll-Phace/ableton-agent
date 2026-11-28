import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { packageExtension } from "@ableton-extensions/cli";
import { build } from "esbuild";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, "dist", "modal-only-diagnostic");
const version = "0.0.1";
const sdkVersion = "1.0.0-beta.1";
const sha = (value: Uint8Array | string) =>
  createHash("sha256").update(value).digest("hex");
const host = "src/extension/modal-only-diagnostic/index.ts";
const view = "src/extension/modal-only-diagnostic/view.html";
const sdkEntry = "node_modules/@ableton-extensions/sdk/dist/index.mjs";
const inputs = [host, view, sdkEntry].sort();
const read = (p: string) => readFile(join(root, p));
const lockBytes = await read("package-lock.json");
const lock = JSON.parse(lockBytes.toString("utf8")) as {
  packages: Record<
    string,
    { version: string; license: string; resolved: string; integrity: string }
  >;
};
for (const suffix of ["sdk", "cli"]) {
  const name = `@ableton-extensions/${suffix}`;
  const path = `node_modules/${name}`;
  const installed = JSON.parse(
    (await read(`${path}/package.json`)).toString("utf8")
  ) as { name: string; version: string; license: string };
  const row = lock.packages[path];
  const vendor = `vendor/ableton-extensions-${suffix}-${sdkVersion}.tgz`;
  if (
    installed.name !== name ||
    installed.version !== sdkVersion ||
    installed.license !== "SEE LICENSE IN LICENSE.md" ||
    row?.version !== sdkVersion ||
    row.license !== installed.license ||
    row.resolved !== `file:${vendor}` ||
    row.integrity !==
      `sha512-${createHash("sha512")
        .update(await read(vendor))
        .digest("base64")}`
  )
    throw new Error("Unreviewed SDK/CLI package identity");
}
const sdkLicensePath = "node_modules/@ableton-extensions/sdk/LICENSE.md";
const sdkLicense = await read(sdkLicensePath);
const license = await read("LICENSE");
if (!sdkLicense.toString().trim() || !license.toString().trim())
  throw new Error("Missing license notice");
const buildInputPaths = [
  ...inputs,
  "scripts/build-modal-only-diagnostic.ts",
  "package-lock.json",
  "LICENSE",
  sdkLicensePath,
  "node_modules/@ableton-extensions/sdk/package.json",
  "node_modules/@ableton-extensions/cli/package.json",
].sort();
const buildInputSha256 = Object.fromEntries(
  await Promise.all(
    buildInputPaths.map(async (p) => [p, sha(await read(p))] as const)
  )
);
const buildId = "modal-" + sha(JSON.stringify(buildInputSha256)).slice(0, 16);
const result = await build({
  absWorkingDir: root,
  entryPoints: [host],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  loader: { ".html": "text" },
  write: false,
  metafile: true,
  logLevel: "warning",
  outfile: "extension.js",
  define: { __MODAL_ONLY_BUILD_ID__: JSON.stringify(buildId) },
});
if (!result.metafile || result.outputFiles.length !== 1)
  throw new Error("Expected single fixture entry");
const actual = Object.keys(result.metafile.inputs)
  .map((p) => relative(root, resolve(root, p)).split(sep).join("/"))
  .sort();
if (
  JSON.stringify(actual) !== JSON.stringify(inputs) ||
  Object.values(result.metafile.outputs).some((o) => o.imports.length !== 0)
)
  throw new Error("Unexpected modal-only bundle dependency");
const entry = result.outputFiles[0].contents;
const renderedView = (await read(view))
  .toString("utf8")
  .replaceAll("__MODAL_ONLY_BUILD_ID__", buildId);
const notices = `THIRD-PARTY NOTICES — modal-only diagnostic\n\n@ableton-extensions/sdk ${sdkVersion}\n${sdkLicense.toString("utf8")}\n`;
const manifest = {
  name: "ableton-modal-only-diagnostic",
  author: "Anthony Grimaldi",
  entry: "extension.js",
  version,
  minimumApiVersion: "1.0.0",
};
const inventory = {
  version,
  buildId,
  sdkVersion,
  packageLockSha256: sha(lockBytes),
  entrySha256: sha(entry),
  viewSha256: sha(renderedView),
  noticesSha256: sha(notices),
  externalImports: [],
  inputSha256: Object.fromEntries(inputs.map((p) => [p, buildInputSha256[p]])),
  buildInputSha256,
};
await mkdir(output, { recursive: true });
const stage = await mkdtemp(join(output, `stage-${version}-${buildId}-`));
const directory = join(stage, "extension");
await mkdir(directory);
await Promise.all([
  writeFile(join(directory, "extension.js"), entry),
  writeFile(
    join(directory, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n"
  ),
  writeFile(join(directory, "LICENSE.txt"), license),
  writeFile(join(directory, "THIRD_PARTY_NOTICES.txt"), notices),
  writeFile(
    join(directory, "bundle-inventory.json"),
    JSON.stringify(inventory, null, 2) + "\n"
  ),
]);
const archive = join(stage, `ableton-modal-only-diagnostic-${version}.ablx`);
await packageExtension(directory, archive, [
  "LICENSE.txt",
  "THIRD_PARTY_NOTICES.txt",
  "bundle-inventory.json",
]);
const archiveSha256 = sha(await readFile(archive));
await writeFile(
  `${archive}.sha256`,
  `${archiveSha256}  ${manifest.name}-${version}.ablx\n`
);
console.info(
  JSON.stringify(
    {
      version,
      buildId,
      stage,
      archive,
      archiveSha256,
      entrySha256: inventory.entrySha256,
    },
    null,
    2
  )
);
