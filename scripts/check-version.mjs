import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf-8"));
const expectedTag = `v${pkg.version}`;

function git(args) {
  return execFileSync("git", args, {
    cwd: rootDir,
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

const refTag = process.env.RELEASE_TAG || (process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : "");
let tags = refTag ? [refTag] : [];

if (tags.length === 0) {
  try {
    tags = git(["tag", "--points-at", "HEAD"]).split("\n").filter(Boolean);
  } catch {
    console.error("Failed to read git tags for HEAD.");
    process.exit(1);
  }
}

if (!tags.includes(expectedTag)) {
  console.error(`Version mismatch: package.json declares ${pkg.version}, but HEAD is not tagged ${expectedTag}.`);
  console.error(tags.length > 0 ? `Tags on HEAD: ${tags.join(", ")}` : "HEAD has no tags.");
  console.error(`Run "pnpm version <patch|minor|major>" to update package.json and create ${expectedTag} together.`);
  process.exit(1);
}

console.log(`Version check passed: package.json ${pkg.version} matches ${expectedTag}.`);
