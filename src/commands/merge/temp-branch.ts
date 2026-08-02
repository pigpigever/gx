export function createTempBranchName(
  sourceBranch: string,
  targetBranch: string,
  date = new Date()
): string {
  const timestamp = date.toISOString().replace(/\D/g, "").slice(0, 12);
  return `merge/${sourceBranch.replace(/\//g, "-")}-to-${targetBranch.replace(/\//g, "-")}-${timestamp}`;
}

export function parseLegacyTempBranch(tempBranch: string): { sourceBranch: string; targetBranch: string } {
  const targetMatch = tempBranch.match(/merge\/.+-to-(.+)-\d{12}$/);
  const targetBranch = targetMatch ? targetMatch[1] : "develop";
  const targetHyphen = targetBranch.replace(/\//g, "-");
  const escaped = targetHyphen.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sourceMatch = tempBranch.match(new RegExp(`merge/(.+)-to-${escaped}-\\d{12}$`));
  const sourceBranch = sourceMatch ? sourceMatch[1].replace(/-/g, "/") : "unknown";
  return { sourceBranch, targetBranch };
}
