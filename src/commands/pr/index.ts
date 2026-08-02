import { Command } from "commander";
import { t } from "@/lib/i18n.js";
import { commandAction } from "@/commands/shared/action.js";
import { runPr } from "./run-pr.js";

export function prCommand(): Command {
  const cmd = new Command("pr")
    .description(t("pr.description"))
    .option("-b, --branch <name>", t("pr.optionBranch"))
    .option("-a, --all", t("pr.optionAll"))
    .option("-t, --targets <list>", t("pr.optionTargets"))
    .option("--title <text>", t("pr.optionTitle"))
    .option("--body <text>", t("pr.optionBody"))
    .option("--ai", t("pr.optionAi"))
    .option("--ai-profile <name>", t("pr.optionAiProfile"))
    .option("--no-ai", t("pr.optionNoAi"))
    .option("--allow-unpushed", t("pr.optionAllowUnpushed"))
    .option("--draft", t("pr.optionDraft"))
    .option("--dry-run", t("pr.optionDryRun"))
    .option("-y, --yes", t("pr.optionYes"))
    .action(commandAction(async (opts) => {
      await runPr(opts);
    }));

  return cmd;
}
