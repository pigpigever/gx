import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { GxConfig, PrTemplateSection, RepoConfig } from "../types.js";

const CONFIG_DIR = join(
  process.env.HOME || process.env.USERPROFILE || "~",
  ".config",
  "gx"
);
const CONFIG_PATH = join(CONFIG_DIR, "config.yaml");

const DEFAULT_CONFIG: GxConfig = {
  version: 1,
  repos: {},
};

let _cache: GxConfig | null = null;

const PR_TEMPLATE_SECTIONS: PrTemplateSection[] = ["summary", "features", "bugfixes", "other", "testing", "source"];

const prTemplateSectionsSchema = z.array(z.string())
  .superRefine((sections, ctx) => {
    const invalid = sections.filter((section) => !PR_TEMPLATE_SECTIONS.includes(section as PrTemplateSection));
    if (invalid.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `contains unsupported sections: ${invalid.join(", ")}`,
      });
    }
  })
  .transform((sections) => sections as PrTemplateSection[]);

const repoConfigSchema = z.object({
  targets: z.array(z.string()),
  defaultMergeTarget: z.string().optional(),
});

const aiConfigSchema = z.object({
  provider: z.string().optional(),
  model: z.string(),
  endpoint: z.string(),
  apiKey: z.string(),
});

const commitAiConfigSchema = z.object({
  provider: z.string().optional(),
  model: z.string().optional(),
  endpoint: z.string().optional(),
  apiKey: z.string().optional(),
});

const gxConfigSchema = z.object({
  version: z.number().default(DEFAULT_CONFIG.version),
  language: z.string().optional(),
  ai: aiConfigSchema.optional(),
  aiProfiles: z.record(z.string(), aiConfigSchema).optional(),
  activeAiProfile: z.string().optional(),
  pr: z.object({
    template: z.object({
      sections: prTemplateSectionsSchema.optional(),
      includeCommitHashes: z.boolean().optional(),
    }).optional(),
  }).optional(),
  commit: z.object({
    ai: commitAiConfigSchema.optional(),
  }).optional(),
  repos: z.record(z.string(), repoConfigSchema).default({}),
});

function zodErrorMessage(err: z.ZodError): string {
  return err.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "root";
      return `Invalid gx config: ${path}: ${issue.message}`;
    })
    .join("; ");
}

export function normalizeConfig(value: unknown): GxConfig {
  const result = gxConfigSchema.safeParse(value);
  if (!result.success) {
    throw new Error(zodErrorMessage(result.error));
  }
  return result.data;
}

// ── Load / Save ──

export function loadConfig(): GxConfig {
  if (!existsSync(CONFIG_PATH)) {
    return structuredClone(DEFAULT_CONFIG);
  }
  const raw = readFileSync(CONFIG_PATH, "utf-8");
  try {
    return normalizeConfig(parse(raw));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to load gx config at ${CONFIG_PATH}: ${message}`);
  }
}

export function saveConfig(config: GxConfig): void {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  }
  const yaml = stringify(normalizeConfig(config), { lineWidth: 120 });
  writeFileSync(CONFIG_PATH, yaml, { encoding: "utf-8", mode: 0o600 });
  chmodSync(CONFIG_PATH, 0o600);
  _cache = null;
}

// ── Repo targets ──

function repoKey(owner: string, repo: string): string {
  return `${owner}/${repo}`;
}

export function getRepoTargets(owner: string, repo: string): string[] {
  const config = loadConfig();
  return config.repos[repoKey(owner, repo)]?.targets ?? [];
}

export function getRepoConfig(owner: string, repo: string): RepoConfig | null {
  const config = loadConfig();
  return config.repos[repoKey(owner, repo)] ?? null;
}

export function getDefaultMergeTarget(owner: string, repo: string): string | null {
  const config = loadConfig();
  const repoConf = config.repos[repoKey(owner, repo)];
  if (repoConf?.defaultMergeTarget) return repoConf.defaultMergeTarget;
  // Fall back to first target, or commonly "develop"
  const targets = repoConf?.targets ?? [];
  if (targets.length > 0) return targets[0];
  return null;
}

export function addTarget(owner: string, repo: string, target: string): void {
  const config = loadConfig();
  const key = repoKey(owner, repo);
  if (!config.repos[key]) {
    config.repos[key] = { targets: [] };
  }
  if (!config.repos[key].targets.includes(target)) {
    config.repos[key].targets.push(target);
  }
  saveConfig(config);
}

export function removeTarget(owner: string, repo: string, target: string): void {
  const config = loadConfig();
  const key = repoKey(owner, repo);
  if (config.repos[key]) {
    config.repos[key].targets = config.repos[key].targets.filter(
      (t) => t !== target
    );
    saveConfig(config);
  }
}

export function setTargets(owner: string, repo: string, targets: string[]): void {
  const config = loadConfig();
  const key = repoKey(owner, repo);
  if (!config.repos[key]) {
    config.repos[key] = { targets: [] };
  }
  config.repos[key].targets = targets;
  saveConfig(config);
}

export function configExists(): boolean {
  return existsSync(CONFIG_PATH);
}

export function getConfigPath(): string {
  return CONFIG_PATH;
}

// ── Language ──

export function getLanguage(): string {
  const config = loadConfig();
  return config.language || "en";
}

export function setLanguage(lang: string): void {
  const config = loadConfig();
  config.language = lang;
  saveConfig(config);
}
