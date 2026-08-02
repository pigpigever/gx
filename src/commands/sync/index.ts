import { Command } from "commander";
import { t } from "@/lib/i18n.js";
import { commandAction } from "@/commands/shared/action.js";
import { runSync } from "./run-sync.js";

export function syncCommand(): Command {
  const cmd = new Command("sync")
    .description(t("sync.description"))
    .option("--from <branch>", t("sync.optionFrom"))
    .option("--rebase", t("sync.optionRebase"))
    .option("-y, --yes", t("sync.optionYes"))
    .action(commandAction(async (opts) => {
      await runSync(opts);
    }));
  return cmd;
}
