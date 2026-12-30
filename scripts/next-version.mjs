// Decides whether a push needs a release, and which version it gets.
//   feat: ...                      -> 1.0.0 becomes 1.1.0
//   feat!: ... / BREAKING CHANGE   -> 1.0.0 becomes 2.0.0
//   anything else                  -> 1.0.0 becomes 1.0.1
// Only changes to the extension itself count, so a README edit releases nothing.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const SHIPPED = ["src", "package-lock.json"];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const parse = (version) => version.replace(/^v/, "").split(".").map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const wanted = parse(JSON.parse(readFileSync("package.json", "utf8")).version);
const latest = git("tag", "--list", "v*")
  .split("\n")
  .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
  .sort((a, b) => compare(parse(a), parse(b)))
  .at(-1);

let version = wanted;
let release = true;
let changes = [];

if (latest) {
  const current = parse(latest);
  const range = `${latest}..HEAD`;
  // Compare the files themselves, so a rewritten history releases nothing by accident.
  if (git("diff", "--name-only", latest, "HEAD", "--", ...SHIPPED)) {
    changes = git("log", "--format=%s", range, "--", ...SHIPPED).split("\n").filter(Boolean);
  }
  if (compare(wanted, current) > 0) {
    // A higher number in package.json always wins.
    version = wanted;
  } else if (changes.length === 0) {
    version = current;
    release = false;
  } else {
    const messages = git("log", "--format=%B", range, "--", ...SHIPPED);
    const [major, minor, patch] = current;
    if (/^\w+(\([^)]*\))?!:|^BREAKING CHANGE:/m.test(messages)) version = [major + 1, 0, 0];
    else if (changes.some((subject) => /^feat(\([^)]*\))?:/.test(subject))) version = [major, minor + 1, 0];
    else version = [major, minor, patch + 1];
  }
}

const next = version.join(".");
let notes = readFileSync(".github/release-notes.md", "utf8");
if (changes.length > 0) {
  notes = `### Changes / Änderungen\n\n${changes.map((subject) => `- ${subject}`).join("\n")}\n\n${notes}`;
}
if (process.env.NOTES_FILE) writeFileSync(process.env.NOTES_FILE, notes);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${next}\nrelease=${release}\n`);
console.log(release ? `Release v${next}` : `Nothing to release, latest is ${latest}`);
