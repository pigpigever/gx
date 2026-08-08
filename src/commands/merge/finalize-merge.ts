import chalk from "chalk";
import {
  checkoutBranch,
  checkoutOrCreateBranch,
  deleteLocalBranch,
  deleteRemoteBranch,
  fetchBranch,
  isAncestor,
  mergeBranch,
  pushBranch,
} from "@/lib/git.js";
import { startSpinner, succeed, fail } from "@/lib/spinner.js";
import { t } from "@/lib/i18n.js";
import * as out from "@/lib/output.js";

async function goBackTo(branch: string, fallback: string): Promise<void> {
  try {
    await checkoutBranch(branch);
  } catch {
    try {
      await checkoutBranch(fallback);
    } catch {
      out.warning(t("merge.cannotReturn", { branch }));
    }
  }
}

async function removeTempBranch(tempBranch: string): Promise<void> {
  await deleteLocalBranch(tempBranch);
  try {
    await deleteRemoteBranch(tempBranch);
  } catch {
    // temp branch may not exist on remote — ignore
  }
}

/**
 * Directly merge the temp branch into the target branch and push it,
 * bypassing PR creation. Also cleans up the temp branch in both cases.
 */
export async function finalizeMergeToTarget(
  tempBranch: string,
  sourceBranch: string,
  targetBranch: string
): Promise<void> {
  let spinner = startSpinner(t("merge.fetching", { branch: targetBranch }));
  await fetchBranch(targetBranch);
  succeed(spinner, t("merge.fetched", { branch: targetBranch }));

  // Target already contains everything the temp branch brings — nothing to merge.
  if (await isAncestor(tempBranch, `origin/${targetBranch}`)) {
    out.blank();
    out.warning(t("merge.alreadyInTarget", { target: targetBranch }));
    out.info(t("merge.cleaningTemp", { name: tempBranch }));
    await checkoutOrCreateBranch(targetBranch);
    await removeTempBranch(tempBranch);
    await goBackTo(sourceBranch, targetBranch);
    return;
  }

  spinner = startSpinner(t("merge.mergingIntoTarget", { target: targetBranch }));
  await checkoutOrCreateBranch(targetBranch);
  // Sync the local target with the latest remote before merging the resolution in.
  await mergeBranch(`origin/${targetBranch}`);

  const result = await mergeBranch(tempBranch);
  if (result.hasConflicts) {
    fail(spinner, t("merge.intoTargetConflicts", { count: result.conflictedFiles.length, target: targetBranch }));
    out.blank();
    for (const f of result.conflictedFiles) console.log(`  ${chalk.red(f)}`);
    out.blank();
    console.log(chalk.yellow(t("merge.intoTargetResolve", { target: targetBranch })));
    return;
  }
  succeed(spinner, t("merge.mergedIntoTarget", { target: targetBranch }));

  spinner = startSpinner(t("merge.pushingTarget", { branch: targetBranch }));
  await pushBranch(targetBranch);
  succeed(spinner, t("merge.pushedTarget", { branch: targetBranch }));

  await removeTempBranch(tempBranch);

  out.blank();
  out.success(t("merge.directMergeDone", { target: targetBranch, temp: tempBranch }));
  console.log(chalk.dim(t("merge.afterDirectMerge", { target: targetBranch })));
  out.blank();

  await goBackTo(sourceBranch, targetBranch);
}