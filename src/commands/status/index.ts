import { Command } from "commander";
import { getGitContext, isMergeInProgress, isOnGxMergeBranch } from "@/lib/git.js";
import { listOpenPRs, isGhAuthenticated } from "@/lib/github.js";
import { startSpinner, succeed } from "@/lib/spinner.js";
import { t } from "@/lib/i18n.js";
import * as out from "@/lib/output.js";
import { commandAction } from "@/commands/shared/action.js";

export function statusCommand(): Command {
  const cmd = new Command("status")
    .description(t("status.description"))
    .action(commandAction(async () => {
      const ctx = await getGitContext();
      out.printContext(ctx.owner, ctx.repo, ctx.currentBranch);
      out.blank();

      if (!await isGhAuthenticated()) {
        out.warning(t("status.notAuth"));
      } else {
        const spinner = startSpinner(t("status.fetchingPrs"));
        const prs = await listOpenPRs(ctx.owner, ctx.repo);
        succeed(spinner, t("status.fetchedPrs", { count: prs.length }));
        for (const pr of prs) {
          if (pr.head === ctx.currentBranch) pr.author = "me";
        }
        out.printStatus(prs, await isMergeInProgress());
      }

      if (await isMergeInProgress()) {
        if (await isOnGxMergeBranch()) {
          out.warning(t("status.mergeInProgressOn", { branch: ctx.currentBranch }));
          console.log(`   ${t("status.mergeContinueHint")}`);
        } else {
          out.warning(t("status.mergeInProgressOn", { branch: ctx.currentBranch }));
        }
        out.blank();
      }
    }));

  return cmd;
}
