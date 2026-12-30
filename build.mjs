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
for (const asset of ["manifest.json", "icons", "_locales"]) {
  await cp(`src/${asset}`, `dist/${asset}`, { recursive: true });
}
