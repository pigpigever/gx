import { Command } from "commander";
import { t } from "@/lib/i18n.js";
import { commandAction } from "@/commands/shared/action.js";
import { runSetupWizard } from "./wizard.js";

export function setupCommand(): Command {
  const cmd = new Command("setup")
    .description(t("setup.description"))
    .option("--skip-all", t("setup.optionSkipAll"))
    .action(commandAction(async (opts) => {
      await runSetupWizard({ skipAll: opts.skipAll });
    }));

  return cmd;
}
