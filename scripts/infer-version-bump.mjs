import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function git(args) {
  return execFileSync("git", args, {
    cwd: rootDir,
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

function latestVersionTag() {
  try {
    return git(["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*"]);
  } catch {
    return "";
  }
}

export function inferVersionBump(messages) {
  const text = messages.trim();
  if (!text) return "none";

  if (/(^|\n)BREAKING[ -]CHANGE:/i.test(text) || /^[a-z]+(?:\([^)]+\))?!:/im.test(text)) {
    return "major";
  }

  if (/^feat(?:\([^)]+\))?:/im.test(text)) {
    return "minor";
  }

  return "patch";
}

function commitsSince(ref) {
  const range = ref ? `${ref}..HEAD` : "HEAD";
  return git(["log", "--format=%B%x1e", range]);
}

function writeOutput(values) {
  if (!process.env.GITHUB_OUTPUT) return;
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`);
  appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const tag = latestVersionTag();
  const messages = commitsSince(tag);
  const bump = inferVersionBump(messages);

  writeOutput({ bump, latest_tag: tag });
  console.log(bump);
}
