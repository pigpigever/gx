import chalk from "chalk";
import {
  getGitContext,
  commitMerge,
  isMergeInProgress,
  getConflictedFiles,
  isOnGxMergeBranch,
  allConflictsResolved,
  getGxMergeMetadata,
} from "@/lib/git.js";
import { startSpinner, succeed } from "@/lib/spinner.js";
import { t } from "@/lib/i18n.js";
import * as out from "@/lib/output.js";
import { parseLegacyTempBranch } from "./temp-branch.js";
import { finalizeMergeToTarget } from "./finalize-merge.js";

export async function continueMerge(): Promise<void> {
  if (!isOnGxMergeBranch()) {
    throw new Error(t("merge.notOnMergeBranch"));
  }

  if (isMergeInProgress() && !allConflictsResolved()) {
    const files = getConflictedFiles();
    throw new Error(
      t("merge.conflictsUnresolved", { count: files.length, files: files.join("\n  ") })
    );
  }

  const ctx = getGitContext();
  const tempBranch = ctx.currentBranch;

  out.blank();
  console.log(chalk.bold(t("merge.continuing")));

  if (isMergeInProgress()) {
    const s = startSpinner(t("merge.committingResolution"));
    await commitMerge();
    succeed(s, t("merge.committedResolution"));
  }

  const metadata = getGxMergeMetadata(tempBranch) ?? parseLegacyTempBranch(tempBranch);
  const { sourceBranch, targetBranch } = metadata;

  await finalizeMergeToTarget(tempBranch, sourceBranch, targetBranch);
}