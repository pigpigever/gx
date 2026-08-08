import { execFile } from "node:child_process";

export interface TempBranch {
  name: string;
  isLocal: boolean;
  isRemote: boolean;
}

function gitAsync(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, {
      encoding: "utf-8" as BufferEncoding,
      maxBuffer: 10 * 1024 * 1024,
    }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

async function git(args: string[]): Promise<string> {
  try {
    return await gitAsync(args);
  } catch {
    return "";
  }
}

export async function getTempBranches(): Promise<TempBranch[]> {
  const local = (await git(["branch", "--format=%(refname:short)"]))
    .split("\n")
    .filter((b) => b.startsWith("merge/") || b.startsWith("temp/"));
  const remote = (await git(["branch", "-r", "--format=%(refname:short)"]))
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
