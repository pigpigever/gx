import { Command } from "commander";
import { t } from "@/lib/i18n.js";
import { commandAction } from "@/commands/shared/action.js";
import { runCleanup } from "./run-cleanup.js";

export function cleanupCommand(): Command {
  const cmd = new Command("cleanup")
    .description(t("cleanup.description"))
    .option("--dry-run", t("cleanup.optionDryRun"))
    .option("-y, --yes", t("cleanup.optionYes"))
    .option("--mine", t("cleanup.optionMine"))
    .action(commandAction(async (opts) => {
      await runCleanup(opts);
    }));
  return cmd;
}
