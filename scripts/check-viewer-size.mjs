// Measure the public exports a host would use, including every asynchronous JS chunk.
import { build as bundle, version as esbuild } from "esbuild";
import { build, version as vite } from "vite";
import { gzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const root = resolve(process.argv[2] ?? ".");
const baseline = process.argv[3] === "--baseline";
const require = createRequire(resolve(root, "package.json"));
const css = await readFile(require.resolve("@flash_board/react/styles.css"));
const gzip = (code) => gzipSync(code, { level: 9 }).length;
const viewer = baseline
  ? 'export {createClient} from "@flash_board/client"'
  : 'export {createViewerClient} from "@flash_board/client/viewer"';
const hooks = baseline ? "@flash_board/react" : "@flash_board/react/hooks";
const entries = {
  query: [25000, `export {useAnalyticsQuery} from "${hooks}";` + viewer],
  chart: [
    35000,
    baseline
      ? 'export {Chart} from "@flash_board/react"'
      : 'export {Chart} from "@flash_board/react/chart";' + viewer,
  ],
  embed: [5000, 'export {createDashboard} from "@flash_board/client/embed"'],
  dashboard: [null, 'export {EmbeddedDashboard} from "@flash_board/react"'],
};
const target = "es2022";
function stats(code, paths) {
  const modules = [
    ...new Set(
      paths
        .map((p) => relative(root, resolve(root, p)).replaceAll("\\", "/"))
        .filter((p) => !p.endsWith("<stdin>") && !p.endsWith("g13-entry.js")),
    ),
  ].sort();
  return {
    gzip: code.reduce((n, c) => n + gzip(c), 0),
    chunks: code.length,
    modules,
  };
}
async function measure(source) {
  const es = await bundle({
    absWorkingDir: root,
    stdin: { contents: source, resolveDir: root },
    external: ["react", "react-dom"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "esm",
    minify: true,
    target,
    metafile: true,
  });
  const input = resolve(root, "g13-entry.js");
  const rollup = await build({
    root,
    configFile: false,
    envFile: false,
    logLevel: "error",
    plugins: [
      {
        name: "viewer",
        resolveId(id) {
          if (id === input) return id;
        },
        load(id) {
          if (id === input) return source;
        },
      },
    ],
    build: {
      write: false,
      minify: "esbuild",
      target,
      rollupOptions: {
        input,
        external: (id) => /^react(?:-dom)?(\/|$)/.test(id),
        preserveEntrySignatures: "strict",
        output: { format: "es" },
      },
    },
  });
  const chunks = rollup.output.filter((c) => c.type === "chunk");
  const a = es.outputFiles.map((f) => f.contents),
    b = chunks.map((c) => c.code);
  const used = Object.values(es.metafile.outputs).flatMap((c) =>
    Object.entries(c.inputs)
      .filter(([, v]) => v.bytesInOutput > 0)
      .map(([path]) => path),
  );
  const rendered = chunks.flatMap((c) =>
    Object.entries(c.modules)
      .filter(([, m]) => m.renderedLength > 0)
      .map(([path]) => path),
  );
  return { esbuild: stats(a, used), vite: stats(b, rendered), bytes: [a, b] };
}
function assertLean(name, bundler, details, budget) {
  for (const file of details.modules)
    assert.doesNotMatch(
      file,
      /(?:client|schema|react)\/dist\/index\.js$/,
      name + " pulled in a full package entry",
    );
  assert.ok(
    details.gzip <= budget,
    `${name}/${bundler} used ${details.gzip} bytes (max ${budget})`,
  );
}

if (!baseline) {
  // Verify the gate itself against an actual authoring export, even if the
  // full client were to fit under the byte budget in a future release.
  const injected = await measure(
    entries.query[1] + ';export { createClient } from "@flash_board/client"',
  );
  for (const bundler of ["esbuild", "vite"]) {
    assert.throws(
      () => assertLean("query", bundler, injected[bundler], entries.query[0]),
      /pulled in a full package entry/,
    );
  }
}
const sizes = {};
for (const [name, [budget, source]] of Object.entries(entries)) {
  const { bytes, ...first } = await measure(source);
  const repeat = await measure(source);
  assert.deepEqual(repeat.bytes, bytes, name + " builds differ");
  for (const [bundler, details] of Object.entries(first)) {
    if (!baseline && budget !== null)
      assertLean(name, bundler, details, budget);
  }
  sizes[name] = first;
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      esbuild,
      vite,
      baseline,
      cssGzip: gzip(css),
      sizes,
    },
    null,
    2,
  ),
);
