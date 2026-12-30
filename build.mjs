import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

await Promise.all([
  build({
    entryPoints: ["src/background.ts"],
    bundle: true,
    outfile: "dist/background.js",
    platform: "browser",
    target: "chrome120",
    format: "iife",
    minify: true,
  }),
  build({
    entryPoints: ["src/content.ts"],
    bundle: true,
    outfile: "dist/content.js",
    platform: "browser",
    target: "chrome120",
    format: "iife",
    minify: true,
  }),
]);

const contentBundle = await readFile("dist/content.js", "utf8");
const normalizedBundle = contentBundle.replace(/[ \t]+$/gm, "").replace(/^ +\t/gm, "\t");
await writeFile("dist/content.js", normalizedBundle);
for (const asset of ["manifest.json", "icons", "_locales", "update.cmd"]) {
  await cp(`src/${asset}`, `dist/${asset}`, { recursive: true });
}

// Releases pass the version in; local builds use the one from package.json.
const version = process.env.VERSION || JSON.parse(await readFile("package.json", "utf8")).version;
const manifest = JSON.parse(await readFile("src/manifest.json", "utf8"));
const { manifest_version, name, ...rest } = manifest;
await writeFile("dist/manifest.json", `${JSON.stringify({ manifest_version, name, version, ...rest }, null, 2)}\n`);
