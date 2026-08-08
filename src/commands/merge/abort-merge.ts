import { execFile } from "node:child_process";
import chalk from "chalk";
import {
  getGitContext,
  checkoutBranch,
  deleteLocalBranch,
  isMergeInProgress,
  isOnGxMergeBranch,
  getGxMergeMetadata,
} from "@/lib/git.js";
import { confirmAction } from "@/lib/interactor.js";
import { t } from "@/lib/i18n.js";
import * as out from "@/lib/output.js";
import { parseLegacyTempBranch } from "./temp-branch.js";

async function abortGitMerge(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    execFile("git", ["merge", "--abort"], (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

export async function abortMerge(): Promise<void> {
  if (!(await isOnGxMergeBranch())) {
    throw new Error(t("merge.nothingToAbort"));
  }

  const confirmed = await confirmAction(t("merge.abortConfirm"), false);
  if (!confirmed) {
    console.log(chalk.dim(t("general.aborted")));
    return;
  }

  const ctx = await getGitContext();
  const tempBranch = ctx.currentBranch;

  // Abort git merge if in progress
  if (await isMergeInProgress()) {
    await abortGitMerge();
  }

  // Switch back to source branch
  const metadata = (await getGxMergeMetadata(tempBranch)) ?? parseLegacyTempBranch(tempBranch);
  const sourceBranch = metadata.sourceBranch === "unknown" ? "main" : metadata.sourceBranch;

  try {
    await checkoutBranch(sourceBranch);
  } catch {
    // If source branch doesn't exist locally, go to main
    await checkoutBranch("main");
  }

  // Delete temp branch
  await deleteLocalBranch(tempBranch);

  out.success(t("merge.mergeAborted", { temp: tempBranch, branch: sourceBranch }));
  out.blank();
}
