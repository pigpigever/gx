import { execFileSync } from "node:child_process";

export interface TempBranch {
  name: string;
  isLocal: boolean;
  isRemote: boolean;
}

function git(args: string[]): string {
  try {
    return execFileSync("git", args, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  } catch {
    return "";
  }
}

export function getTempBranches(): TempBranch[] {
  const local = git(["branch", "--format=%(refname:short)"])
    .split("\n")
    .filter((b) => b.startsWith("merge/") || b.startsWith("temp/"));
  const remote = git(["branch", "-r", "--format=%(refname:short)"])
    .split("\n")
    .filter((b) => b.startsWith("origin/merge/") || b.startsWith("origin/temp/"))
    .map((b) => b.replace("origin/", ""));

  const names = new Set([...local, ...remote]);
  return [...names].map((name) => ({
    name,
    isLocal: local.includes(name),
    isRemote: remote.includes(name),
  }));
}
