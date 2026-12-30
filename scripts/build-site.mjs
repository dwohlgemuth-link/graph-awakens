// Builds the website into _site/, always showing the version that is being released.
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const version = process.env.VERSION || JSON.parse(await readFile("package.json", "utf8")).version;

await rm("_site", { recursive: true, force: true });
await mkdir("_site/images", { recursive: true });
await build({
  entryPoints: ["site/demo.ts"],
  bundle: true,
  outfile: "_site/demo.js",
  platform: "browser",
  target: "es2022",
  format: "esm",
  minify: true,
});

const page = await readFile("site/index.html", "utf8");
if (!page.includes("%VERSION%")) throw new Error("site/index.html has no %VERSION% placeholder.");
await writeFile("_site/index.html", page.replaceAll("%VERSION%", `v${version}`));

await cp("site/demo.mp4", "_site/demo.mp4");
await cp("site/poster.jpg", "_site/images/poster.jpg");
await cp("src/icons/icon-128.png", "_site/images/icon.png");
await cp("docs/banner-en.png", "_site/images/banner.png");
for (const file of ["icon.svg", "shatter.jpg", "roar.jpg", "slam.jpg"]) {
  await cp(`docs/${file}`, `_site/images/${file}`);
}
