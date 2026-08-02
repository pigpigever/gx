import { Command } from "commander";
import chalk from "chalk";
import { getGitContext, getRemoteBranches } from "@/lib/git.js";
import {
  addTarget,
  removeTarget,
  getRepoTargets,
  setTargets,
  getConfigPath,
  setLanguage,
  loadConfig,
  saveConfig,
} from "@/lib/config-store.js";
import { promptForConfig } from "@/lib/interactor.js";
import { switchLanguage, t } from "@/lib/i18n.js";
import * as out from "@/lib/output.js";
import { listAiProfiles, runAiConfig, useAiProfile } from "./ai.js";
import type { PrTemplateSection } from "@/types.js";

const PR_TEMPLATE_SECTIONS: PrTemplateSection[] = ["summary", "features", "bugfixes", "other", "testing", "source"];

function parsePrTemplateSections(value: string): PrTemplateSection[] {
  const sections = value.split(",").map((s) => s.trim()).filter(Boolean);
  const invalid = sections.filter((section) => !PR_TEMPLATE_SECTIONS.includes(section as PrTemplateSection));
  if (invalid.length > 0) {
    throw new Error(t("config.prTemplateInvalidSections", {
      sections: invalid.join(", "),
      available: PR_TEMPLATE_SECTIONS.join(", "),
    }));
  }
  return sections as PrTemplateSection[];
}

function printPrTemplateConfig(): void {
  const template = loadConfig().pr?.template;
  const sections = template?.sections?.length ? template.sections : ["summary", "features", "bugfixes", "other", "source"];
  const includeHashes = template?.includeCommitHashes ?? true;

  console.log(chalk.bold(t("config.prTemplateHeader")));
  console.log(`  ${t("config.prTemplateSections")}: ${sections.join(", ")}`);
  console.log(`  ${t("config.prTemplateHashes")}: ${includeHashes ? t("general.yes") : t("general.no")}`);
  out.blank();
}

export function configCommand(): Command {
  const cmd = new Command("config")
    .description(t("config.description"));

  cmd
    .command("add")
    .description(t("config.addDesc"))
    .argument("<branch>", "Target branch name")
    .action(async (branch: string) => {
      try {
        const ctx = getGitContext();
        addTarget(ctx.owner, ctx.repo, branch);
        out.success(t("config.added", { branch, repo: `${ctx.owner}/${ctx.repo}` }));
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  cmd
    .command("remove")
    .description(t("config.removeDesc"))
    .argument("<branch>", "Target branch name")
    .action(async (branch: string) => {
      try {
        const ctx = getGitContext();
        removeTarget(ctx.owner, ctx.repo, branch);
        out.success(t("config.removed", { branch, repo: `${ctx.owner}/${ctx.repo}` }));
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  cmd
    .command("list")
    .description(t("config.listDesc"))
    .action(async () => {
      try {
        const ctx = getGitContext();
        const targets = getRepoTargets(ctx.owner, ctx.repo);

        out.printContext(ctx.owner, ctx.repo, ctx.currentBranch);

        if (targets.length === 0) {
          console.log(chalk.dim(`\n  ${t("config.noTargets")}`));
          console.log(chalk.dim(`  ${t("config.configPath", { path: getConfigPath() })}`));
          console.log(chalk.dim(`  ${t("config.configHint")}`));
        } else {
          console.log(chalk.bold(`\n  ${t("config.targetsHeader")}`));
          for (const branch of targets) {
            console.log(`    ${chalk.green("•")} ${branch}`);
          }
          console.log(chalk.dim(`\n  ${t("config.configPath", { path: getConfigPath() })}`));
        }
        out.blank();
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  cmd
    .command("init")
    .description(t("config.initDesc"))
    .action(async () => {
      try {
        const ctx = getGitContext();
        const remoteBranches = getRemoteBranches();

        out.printContext(ctx.owner, ctx.repo, ctx.currentBranch);
        out.blank();

        console.log(
          chalk.dim(t("config.detecting"))
        );
        out.blank();

        const selected = await promptForConfig(remoteBranches);

        if (selected.length === 0) {
          console.log(chalk.yellow(t("config.noInitTargets")));
          return;
        }

        setTargets(ctx.owner, ctx.repo, selected);
        out.blank();
        out.success(t("config.saved", { count: selected.length, repo: `${ctx.owner}/${ctx.repo}` }));
        console.log(
          chalk.dim(t("config.configPath", { path: getConfigPath() }))
        );
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  cmd
    .command("set-lang")
    .description(t("config.setLangDesc"))
    .argument("<lang>", "Language code (e.g. en)")
    .action(async (lang: string) => {
      try {
        setLanguage(lang);
        await switchLanguage(lang);
        out.success(t("config.langSet", { lang }));
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  cmd
    .command("pr-template")
    .description(t("config.prTemplateDesc"))
    .option("--sections <list>", t("config.prTemplateSectionsOption"))
    .option("--hashes", t("config.prTemplateHashesOption"))
    .option("--no-hashes", t("config.prTemplateNoHashesOption"))
    .action(async (opts, command: Command) => {
      try {
        const hasSections = typeof opts.sections === "string";
        const hasHashes = command.getOptionValueSource("hashes") !== "default";

        if (!hasSections && !hasHashes) {
          printPrTemplateConfig();
          return;
        }

        const config = loadConfig();
        const current = config.pr?.template ?? {};
        config.pr = {
          ...config.pr,
          template: {
            ...current,
            ...(hasSections ? { sections: parsePrTemplateSections(opts.sections) } : {}),
            ...(hasHashes ? { includeCommitHashes: opts.hashes } : {}),
          },
        };
        saveConfig(config);
        out.success(t("config.prTemplateSaved"));
        printPrTemplateConfig();
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  const ai = cmd
    .command("ai")
    .description(t("config.aiDesc"))
    .argument("[profile]", t("aiConfig.profileArgument"))
    .action(async (profile?: string) => {
      try {
        await runAiConfig(profile);
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  ai
    .command("list")
    .description(t("aiConfig.listDesc"))
    .action(async () => {
      try {
        await listAiProfiles();
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  ai
    .command("use")
    .description(t("aiConfig.useDesc"))
    .argument("<profile>", t("aiConfig.profileArgument"))
    .action(async (profile: string) => {
      try {
        await useAiProfile(profile);
      } catch (err: any) {
        out.error(err.message);
        process.exit(1);
      }
    });

  return cmd;
}
