import { execFileSync, execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PRCreateOptions, PROverview } from "../types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === "number" ? value : fallback;
}

function booleanValue(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function errorText(err: unknown): string {
  if (isRecord(err)) {
    const stderr = err.stderr;
    const message = err.message;
    if (typeof stderr === "string" && stderr) return stderr;
    if (typeof message === "string" && message) return message;
  }
  return err instanceof Error ? err.message : String(err);
}

function ghAsync(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("gh", args, {
      encoding: "utf-8",
      maxBuffer: 10 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (err) {
        (err as Error & { stderr?: string }).stderr = stderr;
        reject(err);
      } else {
        resolve(stdout.trim());
      }
    });
  });
}

// ── Auth ──

export function getAuthToken(): string | null {
  // 1. gh CLI token
  try {
    const token = execFileSync("gh", ["auth", "token"], {
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    if (token) return token;
  } catch {
    // gh not available or not logged in
  }

  // 2. GITHUB_TOKEN env var
  if (process.env.GITHUB_TOKEN) {
    return process.env.GITHUB_TOKEN;
  }

  // 3. gh hosts.yml
  const ghHostsPath = join(
    process.env.HOME || process.env.USERPROFILE || "~",
    ".config",
    "gh",
    "hosts.yml"
  );
  if (existsSync(ghHostsPath)) {
    try {
      const content = readFileSync(ghHostsPath, "utf-8");
      const match = content.match(/oauth_token:\s*(\S+)/);
      if (match) return match[1];
    } catch {
      // ignore
    }
  }

  return null;
}

export function isGhInstalled(): boolean {
  try {
    execFileSync("gh", ["--version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

export async function isGhAuthenticated(): Promise<boolean> {
  try {
    await ghAsync(["auth", "status"]);
    return true;
  } catch {
    return getAuthToken() !== null;
  }
}

// ── PR checks ──

export interface ExistingPR {
  number: number;
  url: string;
}

export async function checkExistingPR(
  owner: string,
  repo: string,
  head: string,
  base: string
): Promise<ExistingPR | null> {
  try {
    const json = await ghAsync([
      "pr", "list",
      "--head", head,
      "--base", base,
      "--state", "open",
      "--json", "number,url",
      "--limit", "1",
    ]);

    if (!json || json === "[]") return null;

    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return null;
    if (parsed.length > 0) {
      const pr = parsed[0];
      if (!isRecord(pr)) return null;
      return { number: numberValue(pr.number), url: stringValue(pr.url) };
    }
    return null;
  } catch {
    return null;
  }
}

// ── Create PR ──

export interface CreatedPR {
  url: string;
  number: number;
}

function parseGhPrError(stderr: string, head: string, base: string): string {
  const lower = stderr.toLowerCase();

  if (lower.includes("no commits between")) {
    return `errorNoCommits|${head}|${base}`;
  }
  if (
    lower.includes("head ref must be a valid ref") ||
    lower.includes("branch not found") ||
    (lower.includes("not found") && lower.includes("head"))
  ) {
    return `errorBranchNotFound|${head}`;
  }
  if (
    lower.includes("resource not accessible") ||
    lower.includes("403") ||
    lower.includes("forbidden")
  ) {
    return `errorPermissionDenied`;
  }
  if (lower.includes("rate limit")) {
    return `errorRateLimit`;
  }
  if (
    lower.includes("net::err") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound")
  ) {
    return `errorNetwork`;
  }

  // Strip the raw gh command from the error for a cleaner fallback
  const cmdMatch = stderr.match(/gh pr create\s+[\s\S]*?(?:\n|$)/);
  const cleaned = cmdMatch
    ? stderr.replace(cmdMatch[0], "").trim()
    : stderr.trim();
  return cleaned || "Unknown error";
}

export async function createPR(opts: PRCreateOptions): Promise<CreatedPR> {
  const { owner, repo, head, base, title, body, draft } = opts;

  const args = [
    "pr", "create",
    "--repo", `${owner}/${repo}`,
    "--head", head,
    "--base", base,
    "--title", title,
    "--body", body,
  ];
  if (draft) args.push("--draft");

  try {
    const output = await ghAsync(args);

    const numMatch = output.match(/\/pull\/(\d+)/);
    const number = numMatch ? parseInt(numMatch[1], 10) : 0;

    return { url: output, number };
  } catch (err) {
    const token = getAuthToken();
    if (token) {
      const result = await createPRRestAsync(opts, token);
      if (result) return result;
    }

    const raw = errorText(err);
    const parsed = parseGhPrError(raw, head, base);
    throw new Error(parsed);
  }
}

async function createPRRestAsync(opts: PRCreateOptions, token: string): Promise<CreatedPR | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${opts.owner}/${opts.repo}/pulls`, {
      method: "POST",
      headers: {
        "Authorization": `token ${token}`,
        "Accept": "application/vnd.github.v3+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: opts.title,
        body: opts.body,
        head: opts.head,
        base: opts.base,
        draft: opts.draft,
      }),
    });

    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (isRecord(data) && typeof data.html_url === "string") {
      return { url: data.html_url, number: numberValue(data.number) };
    }
    return null;
  } catch {
    return null;
  }
}

// ── List PRs ──

export async function listOpenPRs(
  owner: string,
  repo: string
): Promise<PROverview[]> {
  try {
    const json = await ghAsync([
      "pr", "list",
      "--repo", `${owner}/${repo}`,
      "--state", "open",
      "--json", "number,title,headRefName,baseRefName,state,url,author,isDraft,statusCheckRollup",
      "--limit", "50",
    ]);

    if (!json || json === "[]") return [];

    const raw: unknown = JSON.parse(json);
    if (!Array.isArray(raw)) return [];
    return raw.map(parseGhPrOverview).filter((pr): pr is PROverview => pr !== null);
  } catch {
    const token = getAuthToken();
    if (token) return await listOpenPRsRestAsync(owner, repo, token);
    return [];
  }
}

async function listOpenPRsRestAsync(
  owner: string,
  repo: string,
  token: string
): Promise<PROverview[]> {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls?state=open&per_page=50`, {
      headers: {
        "Authorization": `token ${token}`,
        "Accept": "application/vnd.github.v3+json",
      },
    });

    if (!res.ok) return [];
    const data: unknown = await res.json();
    if (!Array.isArray(data)) return [];

    return data.map(parseRestPrOverview).filter((pr): pr is PROverview => pr !== null);
  } catch {
    return [];
  }
}

function parseGhPrOverview(value: unknown): PROverview | null {
  if (!isRecord(value)) return null;
  const author = isRecord(value.author) ? stringValue(value.author.login, "unknown") : "unknown";
  return {
    number: numberValue(value.number),
    title: stringValue(value.title),
    head: stringValue(value.headRefName),
    base: stringValue(value.baseRefName),
    state: stringValue(value.state),
    url: stringValue(value.url),
    ciStatus: parseCIStatus(value.statusCheckRollup),
    author,
    draft: booleanValue(value.isDraft),
  };
}

function parseRestPrOverview(value: unknown): PROverview | null {
  if (!isRecord(value)) return null;
  const head = isRecord(value.head) ? stringValue(value.head.ref) || restLabelBranch(value.head.label) : "";
  const base = isRecord(value.base) ? stringValue(value.base.ref) : "";
  const author = isRecord(value.user) ? stringValue(value.user.login, "unknown") : "unknown";

  return {
    number: numberValue(value.number),
    title: stringValue(value.title),
    head,
    base,
    state: stringValue(value.state),
    url: stringValue(value.html_url),
    ciStatus: "unknown",
    author,
    draft: booleanValue(value.draft),
  };
}

function restLabelBranch(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.split(":")[1] ?? "";
}

function parseCIStatus(rollup: unknown): PROverview["ciStatus"] {
  if (!Array.isArray(rollup) || rollup.length === 0) return "unknown";

  const checks = rollup.filter(isRecord);
  const allPassed = checks.length > 0 && checks.every((c) => c.conclusion === "SUCCESS");
  const anyFailed = checks.some(
    (c) => c.conclusion === "FAILURE" || c.conclusion === "CANCELLED"
  );
  const anyPending = checks.some(
    (c) => c.status === "IN_PROGRESS" || c.status === "QUEUED"
  );

  if (anyFailed) return "failing";
  if (anyPending) return "pending";
  if (allPassed) return "passing";
  return "unknown";
}

// ── PR conflict check ──

export async function checkPRConflicts(owner: string, repo: string, number: number): Promise<boolean> {
  try {
    const json = await ghAsync([
      "pr", "view", String(number),
      "--repo", `${owner}/${repo}`,
      "--json", "mergeable",
    ]);
    const data: unknown = JSON.parse(json);
    return isRecord(data) && data.mergeable === "CONFLICTING";
  } catch {
    return false;
  }
}

// ── PR info for cleanup ──

export interface BranchPRInfo {
  number: number;
  title: string;
  state: string;
  url: string;
}

export async function getPRsForBranch(owner: string, repo: string, head: string): Promise<BranchPRInfo[]> {
  try {
    const json = await ghAsync([
      "pr", "list",
      "--head", head,
      "--repo", `${owner}/${repo}`,
      "--json", "number,title,state,url",
    ]);
    if (!json || json === "[]") return [];
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(parseBranchPRInfo).filter((pr): pr is BranchPRInfo => pr !== null);
  } catch {
    return [];
  }
}

function parseBranchPRInfo(value: unknown): BranchPRInfo | null {
  if (!isRecord(value)) return null;
  return {
    number: numberValue(value.number),
    title: stringValue(value.title),
    state: stringValue(value.state),
    url: stringValue(value.url),
  };
}
