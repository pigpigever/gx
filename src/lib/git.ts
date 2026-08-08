import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { GitContext, BranchToClean } from "../types.js";

// ── helpers ──
// NOTE: 本项目约定所有 git 子进程调用一律异步（禁止 execFileSync），
// 避免阻塞主线程导致 ora spinner 动画冻结。详见 docs/engineering-practices.md。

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

/** 静默版异步 git：失败返回 ""，不抛错。 */
async function git(args: string[], cwd?: string): Promise<string> {
  try {
    return await gitAsync(args, cwd);
  } catch {
    return "";
  }
}

/** 失败即抛错的异步 git。 */
async function gitOrThrow(args: string[], cwd?: string): Promise<string> {
  return gitAsync(args, cwd);
}

// ── Git context ──

export async function getGitContext(): Promise<GitContext> {
  const rootDir = await gitOrThrow(["rev-parse", "--show-toplevel"]);
  const currentBranch = await gitOrThrow(["branch", "--show-current"]);
  const remoteUrl = await gitOrThrow(["remote", "get-url", "origin"]);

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

export async function isInGitRepo(): Promise<boolean> {
  return (await git(["rev-parse", "--git-dir"])) !== "";
}

export async function hasOriginRemote(): Promise<boolean> {
  return (await git(["remote", "get-url", "origin"])) !== "";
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

export async function getRemoteBranches(): Promise<string[]> {
  const output = await git(["branch", "-r", "--format=%(refname:short)"]);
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

export async function getGxMergeMetadata(tempBranch: string): Promise<{ sourceBranch: string; targetBranch: string } | null> {
  const sourceBranch = await git(["config", "--get", `branch.${tempBranch}.gx-source`]);
  const targetBranch = await git(["config", "--get", `branch.${tempBranch}.gx-target`]);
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
    const files = await getConflictedFiles();
    if (files.length === 0) throw err;
    return { hasConflicts: true, conflictedFiles: files };
  }
}

export async function branchExistsLocally(branch: string): Promise<boolean> {
  return (await git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) !== "";
}

export async function checkoutOrCreateBranch(branch: string): Promise<void> {
  if (await branchExistsLocally(branch)) {
    await gitAsync(["checkout", branch]);
  } else {
    await gitAsync(["checkout", "-b", branch, `origin/${branch}`]);
  }
}

export async function isAncestor(ancestor: string, descendant: string): Promise<boolean> {
  try {
    await gitAsync(["merge-base", "--is-ancestor", ancestor, descendant]);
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

export async function isMergeInProgress(): Promise<boolean> {
  // Check .git/MERGE_HEAD existence
  const mergeHead = await gitOrThrow(["rev-parse", "--git-path", "MERGE_HEAD"]);
  return existsSync(mergeHead);
}

export async function getConflictedFiles(): Promise<string[]> {
  const output = await git(["diff", "--name-only", "--diff-filter=U"]);
  if (!output) return [];
  return output.split("\n").filter(Boolean);
}

export async function allConflictsResolved(): Promise<boolean> {
  return (await getConflictedFiles()).length === 0;
}

export async function isOnGxMergeBranch(): Promise<boolean> {
  const branch = await git(["branch", "--show-current"]);
  return branch.startsWith("merge/");
}

export async function getMergeHead(): Promise<string> {
  const mergeHead = await gitOrThrow(["rev-parse", "--git-path", "MERGE_HEAD"]);
  return readFileSync(mergeHead, "utf-8").trim();
}

// ── Fetch ──

export async function fetchAll(): Promise<void> {
  await gitAsync(["fetch", "--all", "--prune", "--quiet"]);
}

// ── Sync ──

export async function getLatestCommit(branch: string): Promise<string> {
  return await git(["rev-parse", `origin/${branch}`]);
}

export async function getCurrentCommit(): Promise<string> {
  return await git(["rev-parse", "HEAD"]);
}

export async function isBehindRemote(localBranch: string, remoteBranch: string): Promise<boolean> {
  const behind = await git(["rev-list", "--count", `${localBranch}..origin/${remoteBranch}`]);
  if (behind === "") return false;
  return parseInt(behind, 10) > 0;
}

export async function getBehindCommits(localBranch: string, remoteBranch: string): Promise<string[]> {
  const output = await git(["log", "--oneline", `${localBranch}..origin/${remoteBranch}`]);
  if (!output) return [];
  return output.split("\n").filter(Boolean);
}

// ── Cleanup ──

export async function getMergedBranches(targets: string[]): Promise<BranchToClean[]> {
  const branches: BranchToClean[] = [];
  const localBranches = (await git(["branch", "--format=%(refname:short)"]))
    .split("\n")
    .filter(Boolean);

  // 批量获取远程分支头：只做一次 ls-remote，避免对每个已合并分支发起同步网络请求。
  const remoteHeads = new Set<string>();
  const lsRemote = await git(["ls-remote", "--heads", "origin"]);
  for (const line of lsRemote.split("\n")) {
    const match = line.match(/\trefs\/heads\/(.+)$/);
    if (match) remoteHeads.add(match[1]);
  }

  const mergedByTarget = new Map<string, Set<string>>();

  // Get all remote branches that have been merged into any target
  for (const branch of localBranches) {
    // Skip protected target branches
    if (targets.includes(branch) || branch === "main" || branch === "master") continue;

    for (const target of targets) {
      if (!mergedByTarget.has(target)) {
        const merged = (await git(["branch", "--merged", `origin/${target}`, "--format=%(refname:short)"]))
          .split("\n")
          .filter(Boolean);
        mergedByTarget.set(target, new Set(merged));
      }

      if (mergedByTarget.get(target)?.has(branch)) {
        branches.push({
          name: branch,
          mergedInto: target,
          isLocal: true,
          isRemote: remoteHeads.has(branch),
          isGxTemp: branch.startsWith("merge/"),
        });
        break; // Only record once per branch
      }
    }
  }

  return branches;
}

// ── Commit log ──

export async function getRecentCommits(branch: string, count = 5): Promise<string[]> {
  const output = await git(["log", "--oneline", `-${count}`, branch]);
  if (!output) return [];
  return output.split("\n").filter(Boolean);
}

export async function getCommitLogBetween(head: string, base: string): Promise<string[]> {
  const output = await git(["log", "--oneline", `origin/${base}..origin/${head}`]);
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

export async function isUserBranch(branch: string, targets: string[]): Promise<boolean> {
  const author = await git(["config", "user.name"]);
  if (!author) return true; // can't determine, assume yes
  // Check if branch has commits by current user relative to any target
  for (const target of targets) {
    const output = await git(["log", `${target}..${branch}`, `--author=${author}`, "--oneline"]);
    if (output) return true;
  }
  return false;
}
