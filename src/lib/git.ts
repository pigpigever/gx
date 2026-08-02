import { execFileSync, execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { GitContext, BranchToClean } from "../types.js";

// ── helpers ──

function git(args: string[], cwd?: string): string {
  try {
    return execFileSync("git", args, {
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
      cwd,
    }).trim();
  } catch {
    return "";
  }
}

function gitAsync(args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, {
      encoding: "utf-8" as BufferEncoding,
      maxBuffer: 10 * 1024 * 1024,
      cwd,
    }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

function gitOrThrow(args: string[], cwd?: string): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
    cwd,
  }).trim();
}

// ── Git context ──

export function getGitContext(): GitContext {
  const rootDir = gitOrThrow(["rev-parse", "--show-toplevel"]);
  const currentBranch = gitOrThrow(["branch", "--show-current"]);
  const remoteUrl = gitOrThrow(["remote", "get-url", "origin"]);

  // Parse owner/repo from remote URL
  // Supports: git@github.com:owner/repo.git / https://github.com/owner/repo.git
  const match = remoteUrl.match(/github\.com[:/](.+?)(?:\.git)?$/);
  if (!match) {
    throw new Error(`Could not parse GitHub owner/repo from remote URL: ${remoteUrl}`);
  }
  const [owner, repo] = match[1].split("/");

  return { rootDir, currentBranch, remoteUrl, owner, repo };
}

// ── Pre-flight checks ──

export function isInGitRepo(): boolean {
  return git(["rev-parse", "--git-dir"]) !== "";
}

export function hasOriginRemote(): boolean {
  return git(["remote", "get-url", "origin"]) !== "";
}

export async function branchExistsOnRemote(branch: string): Promise<boolean> {
  try {
    const result = await gitAsync(["ls-remote", "--heads", "origin", branch]);
    return result !== "";
  } catch {
    return false;
  }
}

export async function hasUnpushedCommits(branch: string): Promise<boolean> {
  try {
    const result = await gitAsync(["rev-list", "--count", `origin/${branch}..${branch}`]);
    if (result === "") return false;
    return parseInt(result, 10) > 0;
  } catch {
    return true;
  }
}

export async function hasDiff(head: string, base: string): Promise<boolean> {
  try {
    const result = await gitAsync(["diff", "--stat", `origin/${base}...origin/${head}`]);
    return result !== "";
  } catch {
    return false;
  }
}

// ── Remote branches ──

export function getRemoteBranches(): string[] {
  const output = git(["branch", "-r", "--format=%(refname:short)"]);
  if (!output) return [];
  return output
    .split("\n")
    .map((b) => b.trim())
    .filter((b) => b.startsWith("origin/"))
    .map((b) => b.replace("origin/", ""))
    .filter((b) => b && !b.includes("HEAD"));
}

// ── Merge operations ──

export async function fetchBranch(branch: string): Promise<void> {
  await gitAsync(["fetch", "origin", branch]);
}

export async function createBranch(name: string, from: string): Promise<void> {
  await gitAsync(["checkout", "-b", name, `origin/${from}`]);
}

export async function setGxMergeMetadata(
  tempBranch: string,
  sourceBranch: string,
  targetBranch: string
): Promise<void> {
  await gitAsync(["config", `branch.${tempBranch}.gx-source`, sourceBranch]);
  await gitAsync(["config", `branch.${tempBranch}.gx-target`, targetBranch]);
}

export function getGxMergeMetadata(tempBranch: string): { sourceBranch: string; targetBranch: string } | null {
  const sourceBranch = git(["config", "--get", `branch.${tempBranch}.gx-source`]);
  const targetBranch = git(["config", "--get", `branch.${tempBranch}.gx-target`]);
  if (!sourceBranch || !targetBranch) return null;
  return { sourceBranch, targetBranch };
}

export async function checkoutBranch(branch: string): Promise<void> {
  await gitAsync(["checkout", branch]);
}

export async function mergeBranch(source: string): Promise<{ hasConflicts: boolean; conflictedFiles: string[] }> {
  try {
    await gitAsync(["merge", source, "--no-edit"]);
    return { hasConflicts: false, conflictedFiles: [] };
  } catch (err) {
    // Merge conflict — extract conflicted files
    const files = getConflictedFiles();
    if (files.length === 0) throw err;
    return { hasConflicts: true, conflictedFiles: files };
  }
}

export function branchExistsLocally(branch: string): boolean {
  return git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]) !== "";
}

export async function checkoutOrCreateBranch(branch: string): Promise<void> {
  if (branchExistsLocally(branch)) {
    await gitAsync(["checkout", branch]);
  } else {
    await gitAsync(["checkout", "-b", branch, `origin/${branch}`]);
  }
}

export function isAncestor(ancestor: string, descendant: string): boolean {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", ancestor, descendant], {
      stdio: "pipe",
    });
    return true;
  } catch {
    return false;
  }
}

export async function commitMerge(): Promise<void> {
  await gitAsync(["commit", "--no-edit"]);
}

export async function pushBranch(branch: string, setUpstream = true): Promise<void> {
  const args = setUpstream ? ["push", "-u", "origin", branch] : ["push", "origin", branch];
  await gitAsync(args);
}

export async function deleteLocalBranch(branch: string): Promise<void> {
  await gitAsync(["branch", "-D", branch]);
}

export async function deleteRemoteBranch(branch: string): Promise<void> {
  await gitAsync(["push", "origin", "--delete", branch]);
}

// ── Merge state detection (using git native state, no extra files) ──

export function isMergeInProgress(): boolean {
  // Check .git/MERGE_HEAD existence
  const mergeHead = gitOrThrow(["rev-parse", "--git-path", "MERGE_HEAD"]);
  return existsSync(mergeHead);
}

export function getConflictedFiles(): string[] {
  const output = git(["diff", "--name-only", "--diff-filter=U"]);
  if (!output) return [];
  return output.split("\n").filter(Boolean);
}

export function allConflictsResolved(): boolean {
  return getConflictedFiles().length === 0;
}

export function isOnGxMergeBranch(): boolean {
  const branch = git(["branch", "--show-current"]);
  return branch.startsWith("merge/");
}

export function getMergeHead(): string {
  const mergeHead = gitOrThrow(["rev-parse", "--git-path", "MERGE_HEAD"]);
  return readFileSync(mergeHead, "utf-8").trim();
}

// ── Fetch ──

export async function fetchAll(): Promise<void> {
  await gitAsync(["fetch", "--all", "--prune", "--quiet"]);
}

// ── Sync ──

export function getLatestCommit(branch: string): string {
  return git(["rev-parse", `origin/${branch}`]);
}

export function getCurrentCommit(): string {
  return git(["rev-parse", "HEAD"]);
}

export function isBehindRemote(localBranch: string, remoteBranch: string): boolean {
  const behind = git(["rev-list", "--count", `${localBranch}..origin/${remoteBranch}`]);
  if (behind === "") return false;
  return parseInt(behind, 10) > 0;
}

export function getBehindCommits(localBranch: string, remoteBranch: string): string[] {
  const output = git(["log", "--oneline", `${localBranch}..origin/${remoteBranch}`]);
  if (!output) return [];
  return output.split("\n").filter(Boolean);
}

// ── Cleanup ──

export function getMergedBranches(targets: string[]): BranchToClean[] {
  const branches: BranchToClean[] = [];
  const localBranches = git(["branch", "--format=%(refname:short)"])
    .split("\n")
    .filter(Boolean);
  const mergedByTarget = new Map<string, Set<string>>();

  // Get all remote branches that have been merged into any target
  for (const branch of localBranches) {
    // Skip protected target branches
    if (targets.includes(branch) || branch === "main" || branch === "master") continue;

    for (const target of targets) {
      if (!mergedByTarget.has(target)) {
        const merged = git(["branch", "--merged", `origin/${target}`, "--format=%(refname:short)"])
          .split("\n")
          .filter(Boolean);
        mergedByTarget.set(target, new Set(merged));
      }

      if (mergedByTarget.get(target)?.has(branch)) {
        const onRemote = git(["ls-remote", "--heads", "origin", branch]) !== "";
        branches.push({
          name: branch,
          mergedInto: target,
          isLocal: true,
          isRemote: onRemote,
          isGxTemp: branch.startsWith("merge/"),
        });
        break; // Only record once per branch
      }
    }
  }

  return branches;
}

// ── Commit log ──

export function getRecentCommits(branch: string, count = 5): string[] {
  const output = git(["log", "--oneline", `-${count}`, branch]);
  if (!output) return [];
  return output.split("\n").filter(Boolean);
}

export function getCommitLogBetween(head: string, base: string): string[] {
  const output = git(["log", "--oneline", `origin/${base}..origin/${head}`]);
  if (!output) return [];
  return output.split("\n").filter(Boolean);
}

export async function getUniqueCommits(source: string, target: string): Promise<string[]> {
  // Use origin/${target} instead of local ${target} because after fetchAll()
  // the remote tracking branch is up-to-date, while the local branch may be
  // stale. Comparing against a stale local target would include commits from
  // other branches that were already merged into the remote target.
  try {
    const output = await gitAsync(["log", "--oneline", "--no-merges", `origin/${target}..${source}`]);
    if (!output) return [];
    return output.split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

export async function getLatestCommitMessage(branch: string): Promise<string | null> {
  try {
    const output = await gitAsync(["log", "-1", "--format=%s", branch]);
    return output || null;
  } catch {
    return null;
  }
}

export async function getDiff(source: string, target: string): Promise<string> {
  try {
    return await gitAsync(["diff", `origin/${target}...${source}`]);
  } catch {
    return "";
  }
}

export function isUserBranch(branch: string, targets: string[]): boolean {
  const author = git(["config", "user.name"]);
  if (!author) return true; // can't determine, assume yes
  // Check if branch has commits by current user relative to any target
  for (const target of targets) {
    const output = git(["log", `${target}..${branch}`, `--author=${author}`, "--oneline"]);
    if (output) return true;
  }
  return false;
}
