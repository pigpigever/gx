import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  branchExistsOnRemote,
  getGxMergeMetadata,
  getMergedBranches,
  hasUnpushedCommits,
  setGxMergeMetadata,
} from "../src/lib/git.js";

const originalCwd = process.cwd();

function git(args: string[], cwd = process.cwd()): string {
  return execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}

function commitFile(name: string, content: string, message: string): void {
  writeFileSync(join(process.cwd(), name), content);
  git(["add", name]);
  git(["commit", "-m", message]);
}

describe("git helpers", () => {
  let root: string;
  let repoDir: string;
  let originDir: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "gx-git-"));
    repoDir = join(root, "repo");
    originDir = join(root, "origin.git");

    git(["init", "--bare", originDir], root);
    git(["init", repoDir], root);
    process.chdir(repoDir);
    git(["config", "user.email", "test@gx.dev"]);
    git(["config", "user.name", "GX Test"]);
    commitFile("README.md", "# test\n", "init");
    git(["branch", "-M", "main"]);
    git(["remote", "add", "origin", originDir]);
    git(["push", "-u", "origin", "main"]);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(root, { recursive: true, force: true });
  });

  it("checks remote branch existence by output, not command success", async () => {
    expect(await branchExistsOnRemote("main")).toBe(true);
    expect(await branchExistsOnRemote("missing")).toBe(false);
  });

  it("treats local-only or ahead branches as unpushed", async () => {
    git(["checkout", "-b", "feat/local"]);
    commitFile("local.txt", "local\n", "feat: local");

    expect(await hasUnpushedCommits("feat/local")).toBe(true);
  });

  it("reads and writes gx merge metadata", async () => {
    await setGxMergeMetadata("merge/feat-auth-to-main-202607231234", "feat/to-do-list", "release/2.0");

    expect(await getGxMergeMetadata("merge/feat-auth-to-main-202607231234")).toEqual({
      sourceBranch: "feat/to-do-list",
      targetBranch: "release/2.0",
    });
  });

  it("matches merged branches exactly during cleanup scans", async () => {
    git(["checkout", "-b", "fix/a"]);
    commitFile("a.txt", "a\n", "fix: a");

    git(["checkout", "main"]);
    git(["checkout", "-b", "fix/abc"]);
    commitFile("abc.txt", "abc\n", "fix: abc");

    git(["checkout", "main"]);
    git(["merge", "fix/abc", "--no-edit"]);
    git(["push", "origin", "main"]);

    const branches = await getMergedBranches(["main"]);
    const branchNames = branches.map((b) => b.name);
    expect(branchNames).toContain("fix/abc");
    expect(branchNames).not.toContain("fix/a");
    // fix/abc was never pushed to the remote, so batched ls-remote must mark it local-only
    expect(branches.find((b) => b.name === "fix/abc")?.isRemote).toBe(false);
  });

  it("marks pushed branches as remote via one batched ls-remote", async () => {
    git(["checkout", "-b", "fix/pushed"]);
    commitFile("pushed.txt", "pushed\n", "fix: pushed");
    git(["push", "-u", "origin", "fix/pushed"]);

    git(["checkout", "main"]);
    git(["merge", "fix/pushed", "--no-edit"]);
    git(["push", "origin", "main"]);

    const branches = await getMergedBranches(["main"]);
    expect(branches.find((b) => b.name === "fix/pushed")?.isRemote).toBe(true);
  });
});
