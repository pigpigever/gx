import { Command } from "commander";
import { t } from "@/lib/i18n.js";
import { commandAction } from "@/commands/shared/action.js";
import { runSweep } from "./run-sweep.js";

export function sweepCommand(): Command {
  const cmd = new Command("sweep")
    .description(t("sweep.description"))
    .option("--dry-run", t("sweep.optionDryRun"))
    .option("-y, --yes", t("sweep.optionYes"))
    .option("--mine", t("sweep.optionMine"))
    .action(commandAction(async (opts) => {
      await runSweep(opts);
    }));
  return cmd;
}
