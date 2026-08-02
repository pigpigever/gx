import { getUniqueCommits, getLatestCommitMessage, getDiff } from "./git.js";
import { getAiConfig, callAiApi } from "./ai.js";
import { loadConfig } from "./config-store.js";
import { t } from "./i18n.js";
import type { PrTemplateConfig, PrTemplateSection } from "../types.js";

const TITLE_PREFIXES: Record<string, string> = {
  feat: "feat: ",
  fix: "fix: ",
  chore: "chore: ",
  refactor: "refactor: ",
  docs: "docs: ",
  test: "test: ",
  perf: "perf: ",
  ci: "ci: ",
  build: "build: ",
  style: "style: ",
  revert: "revert: ",
  hotfix: "hotfix: ",
  release: "release: ",
};

export function branchToTitle(branch: string): string {
  const parts = branch.split("/");
  const prefix = parts[0].toLowerCase();
  const rest = parts.slice(1).join("/");

  const titlePrefix = TITLE_PREFIXES[prefix];
  if (titlePrefix && rest) {
    return `${titlePrefix}${rest}`;
  }
  if (titlePrefix) {
    return `${titlePrefix}${branch}`;
  }
  return branch;
}

export async function getPrTitle(sourceBranch: string): Promise<string> {
  const lastMsg = await getLatestCommitMessage(sourceBranch);
  return lastMsg || branchToTitle(sourceBranch);
}

// ── Commit parsing ──

interface ParsedCommit {
  hash: string;
  type: string;
  scope: string;
  message: string;
}

function parseCommit(line: string): ParsedCommit {
  const match = line.match(/^(\S+)\s+(.+)$/);
  const hash = match?.[1] ?? "";
  const fullMsg = match?.[2] ?? line;

  const ccMatch = fullMsg.match(/^(\w+)(?:\((.+?)\))?:\s*(.+)/);
  if (ccMatch) {
    return { hash, type: ccMatch[1], scope: ccMatch[2] ?? "", message: ccMatch[3] };
  }
  return { hash, type: "other", scope: "", message: fullMsg };
}

function isFeature(type: string): boolean {
  return type === "feat" || type === "feature";
}

function isBugfix(type: string): boolean {
  return type === "fix" || type === "bugfix" || type === "hotfix";
}

const DEFAULT_TEMPLATE: Required<PrTemplateConfig> = {
  sections: ["summary", "features", "bugfixes", "other", "source"],
  includeCommitHashes: true,
};

const SECTION_TITLES: Record<PrTemplateSection, string> = {
  summary: "Summary",
  features: "Features",
  bugfixes: "Bug Fixes",
  other: "Other Changes",
  testing: "Testing",
  source: "Source",
};

function getPrTemplate(template = loadConfig().pr?.template): Required<PrTemplateConfig> {
  return {
    sections: template?.sections?.length ? template.sections : DEFAULT_TEMPLATE.sections,
    includeCommitHashes: template?.includeCommitHashes ?? DEFAULT_TEMPLATE.includeCommitHashes,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function commitLine(commit: ParsedCommit, includeHash: boolean): string {
  return includeHash ? `- ${commit.hash.slice(0, 7)} ${commit.message}` : `- ${commit.message}`;
}

function sectionTitle(section: PrTemplateSection): string {
  switch (section) {
    case "summary": return t("formatter.summary");
    case "features": return t("formatter.features");
    case "bugfixes": return t("formatter.bugfixes");
    case "other": return t("formatter.other");
    case "testing": return t("formatter.testing");
    case "source": return t("formatter.source");
  }
}

// ── Body generation ──

export async function generateBody(
  sourceBranch: string,
  targetBranch: string,
  prTemplate?: PrTemplateConfig
): Promise<string> {
  const rawCommits = await getUniqueCommits(sourceBranch, targetBranch);
  const template = getPrTemplate(prTemplate);

  const commits = rawCommits.map(parseCommit);
  const features = commits.filter((c) => isFeature(c.type));
  const fixes = commits.filter((c) => isBugfix(c.type));
  const others = commits.filter((c) => !isFeature(c.type) && !isBugfix(c.type));

  const summaryParts: string[] = [];
  if (features.length > 0) summaryParts.push(`${t("formatter.featTag")}: ${features.map((c) => c.message).join(", ")}`);
  if (fixes.length > 0) summaryParts.push(`${t("formatter.fixTag")}: ${fixes.map((c) => c.message).join(", ")}`);
  const summary = summaryParts.join("; ") || commits[0]?.message || "";

  const sections: string[] = [];

  for (const section of template.sections) {
    if (section === "summary" && summary) {
      sections.push(`## ${sectionTitle(section)}`);
      sections.push(summary);
      sections.push("");
    }

    if (section === "features" && features.length > 0) {
      sections.push(`### ${sectionTitle(section)}`);
      for (const c of features) sections.push(commitLine(c, template.includeCommitHashes));
      sections.push("");
    }

    if (section === "bugfixes" && fixes.length > 0) {
      sections.push(`### ${sectionTitle(section)}`);
      for (const c of fixes) sections.push(commitLine(c, template.includeCommitHashes));
      sections.push("");
    }

    if (section === "other" && others.length > 0) {
      sections.push(`### ${sectionTitle(section)}`);
      for (const c of others) sections.push(commitLine(c, template.includeCommitHashes));
      sections.push("");
    }

    if (section === "source") {
      sections.push(`${sectionTitle(section)}: \`${sourceBranch}\` → \`${targetBranch}\``);
      sections.push("");
    }
  }

  return sections.join("\n").trim();
}

// ── AI generation ──

export async function generatePrContentWithAI(
  sourceBranch: string,
  targetBranch: string,
  aiConfigOverride?: ReturnType<typeof getAiConfig>,
  prTemplate?: PrTemplateConfig
): Promise<{ title: string; body: string }> {
  const aiConfig = aiConfigOverride ?? getAiConfig();
  if (!aiConfig) {
    throw new Error(t("pr.aiNoKey"));
  }

  const [diff, commits] = await Promise.all([
    getDiff(sourceBranch, targetBranch),
    getUniqueCommits(sourceBranch, targetBranch),
  ]);

  const truncatedDiff = diff.length > 8000 ? diff.slice(0, 8000) + "\n... (truncated)" : diff;
  const commitLog = commits.join("\n");
  const template = getPrTemplate(prTemplate);
  const sectionNames = template.sections.map((section) => SECTION_TITLES[section]).join(", ");

  const prompt = [
    "You are a pull request description generator for a Git workflow tool.",
    "Given the git diff and commit log below, generate a PR title and body.",
    "",
    "Requirements:",
    "- Title: conventional commit format (type(scope): description), under 72 chars",
    `- Body: use these markdown sections in this order when they have relevant content: ${sectionNames}`,
    "- Omit any body section that has no relevant content.",
    "- Categorize feat/feature commits as Features, fix/bugfix/hotfix commits as Bug Fixes, and remaining commits as Other Changes.",
    template.includeCommitHashes ? "- Include short commit hashes in commit lists." : "- Do not include commit hashes in commit lists.",
    "- Use markdown formatting",
    "- Be concise but informative",
    "",
    `Source branch: ${sourceBranch}`,
    `Target branch: ${targetBranch}`,
    "",
    "Git diff:",
    truncatedDiff || "(no diff available)",
    "",
    "Commits:",
    commitLog || "(no commits)",
    "",
    'Return ONLY JSON: {"title": "...", "body": "..."}',
  ].join("\n");

  const response = await callAiApi(aiConfig.endpoint, aiConfig.apiKey, aiConfig.model, prompt);

  // Parse JSON response
  const jsonMatch = response.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Failed to parse AI response as JSON");
  }

  const parsed: unknown = JSON.parse(jsonMatch[0]);
  if (!isRecord(parsed)) {
    throw new Error("Failed to parse AI response as a PR content object");
  }

  const parsedTitle = parsed.title;
  const parsedBody = parsed.body;
  return {
    title: typeof parsedTitle === "string" && parsedTitle.trim() ? parsedTitle : `${sourceBranch} → ${targetBranch}`,
    body: typeof parsedBody === "string" ? parsedBody : "",
  };
}
