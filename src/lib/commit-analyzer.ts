import { execFile } from "node:child_process";

// ── helpers ──

function gitAsync(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { encoding: "utf-8" as BufferEncoding }, (err, stdout) => {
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

// ── Types ──

export type CommitType = "feat" | "fix" | "chore" | "docs" | "refactor" | "test" | "perf" | "ci" | "build" | "style" | "revert";

export const COMMIT_TYPES: CommitType[] = [
  "feat", "fix", "chore", "docs", "refactor", "test", "perf", "ci", "build", "style", "revert",
];

export interface StagedAnalysis {
  files: string[];
  added: number;
  modified: number;
  deleted: number;
  /** Inferred scope from file paths */
  suggestedScope: string;
  /** Inferred type */
  suggestedType: CommitType;
  /** Branch name hint (feat/xxx → feat, fix/xxx → fix) */
  branchHint: CommitType | null;
}

// ── Type inference from branch name ──

const BRANCH_TYPE_PREFIXES: Record<string, CommitType> = {
  feat: "feat",
  feature: "feat",
  fix: "fix",
  bugfix: "fix",
  hotfix: "fix",
  chore: "chore",
  refactor: "refactor",
  docs: "docs",
  test: "test",
  perf: "perf",
  ci: "ci",
  build: "build",
  style: "style",
  revert: "revert",
};

export function inferTypeFromBranch(branch: string): CommitType | null {
  const prefix = branch.split("/")[0].toLowerCase();
  return BRANCH_TYPE_PREFIXES[prefix] ?? null;
}

// ── Scope inference from file paths ──

export function inferScope(files: string[]): string {
  if (files.length === 0) return "";

  const dirs = files.map((f) => {
    const parts = f.split("/");
    if (parts.length === 1) return ""; // root file
    return parts[0]; // top-level dir
  }).filter(Boolean);

  if (dirs.length === 0) return "";

  // Most common top-level dir
  const counts = new Map<string, number>();
  for (const d of dirs) {
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }

  let best = "";
  let bestCount = 0;
  for (const [dir, count] of counts) {
    if (count > bestCount || (count === bestCount && dir < best)) {
      best = dir;
      bestCount = count;
    }
  }

  // Only suggest scope if majority of files share it
  return bestCount >= files.length * 0.5 ? best : "";
}

// ── Type inference from file content ──

export function inferTypeFromFiles(files: string[]): CommitType {
  const hasDocs = files.every((f) => f.endsWith(".md") || f.startsWith("docs/"));
  if (hasDocs) return "docs";

  const hasTests = files.some((f) => f.includes(".test.") || f.includes(".spec.") || f.startsWith("test/") || f.startsWith("tests/") || f.startsWith("__tests__/"));
  if (hasTests) return "test";

  const hasCI = files.some((f) => f.startsWith(".github/") || f.startsWith("ci/") || f === "Dockerfile");
  if (hasCI) return "ci";

  const hasConfig = files.every((f) => f.endsWith(".json") || f.endsWith(".yaml") || f.endsWith(".yml") || f.endsWith(".toml"));
  if (hasConfig) return "chore";

  return "feat"; // default
}

// ── Main analysis ──

export async function analyzeStaged(): Promise<StagedAnalysis> {
  const files = (await git(["diff", "--staged", "--name-only"]))
    .split("\n")
    .filter(Boolean);

  // Count new/modified/deleted by whether file exists in HEAD
  let newFiles = 0, modFiles = 0, delFiles = 0;
  for (const file of files) {
    const staged = await git(["diff", "--staged", "--name-only", "--diff-filter=A", "--", file]);
    const deleted = await git(["diff", "--staged", "--name-only", "--diff-filter=D", "--", file]);
    if (deleted) delFiles++;
    else if (staged) newFiles++;
    else modFiles++;
  }

  const branchHint = inferTypeFromBranch(await git(["branch", "--show-current"]));
  const fileType = inferTypeFromFiles(files);
  const suggestedScope = inferScope(files);
  const suggestedType = branchHint ?? fileType;

  return {
    files,
    added: newFiles,
    modified: modFiles,
    deleted: delFiles,
    suggestedScope,
    suggestedType,
    branchHint,
  };
}

export async function hasStagedChanges(): Promise<boolean> {
  return (await git(["diff", "--staged", "--name-only"])) !== "";
}

export async function getStagedDiff(): Promise<string> {
  return await git(["diff", "--staged"]);
}

// ── Commit ──

export async function runCommit(message: string): Promise<void> {
  await gitAsync(["commit", "-m", message]);
}
