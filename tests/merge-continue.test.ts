import { describe, it, expect } from "vitest";
import { createTempBranchName, parseLegacyTempBranch } from "../src/commands/merge/temp-branch.js";

describe("parseTempBranch — target extraction", () => {
  it("feat → main", () => {
    expect(parseLegacyTempBranch("merge/feat-auth-to-main-202607231234")).toEqual({
      sourceBranch: "feat/auth", targetBranch: "main",
    });
  });

  it("feat → develop", () => {
    expect(parseLegacyTempBranch("merge/feat-login-to-develop-202607231234")).toEqual({
      sourceBranch: "feat/login", targetBranch: "develop",
    });
  });

  it("nested source branch", () => {
    expect(parseLegacyTempBranch("merge/feat-auth-login-to-main-202607231234")).toEqual({
      sourceBranch: "feat/auth/login", targetBranch: "main",
    });
  });

  it("release target with dots", () => {
    expect(parseLegacyTempBranch("merge/fix-typo-to-release-2.0-202607231234")).toEqual({
      sourceBranch: "fix/typo", targetBranch: "release-2.0",
    });
  });

  it("source branch with hyphens (no 'to')", () => {
    expect(parseLegacyTempBranch("merge/chore-bump-deps-to-main-202607231234")).toEqual({
      sourceBranch: "chore/bump/deps", targetBranch: "main",
    });
  });

  it("real-world timestamp", () => {
    expect(parseLegacyTempBranch("merge/feat-deploy-to-prod-202601010000")).toEqual({
      sourceBranch: "feat/deploy", targetBranch: "prod",
    });
  });

  it("falls back to 'develop' for malformed branch", () => {
    expect(parseLegacyTempBranch("not-a-merge-branch").targetBranch).toBe("develop");
  });

  it("falls back to 'unknown' source when pattern does not match", () => {
    expect(parseLegacyTempBranch("merge-unknown-to-main-202607231234").sourceBranch).toBe("unknown");
  });
});

describe("createTempBranchName", () => {
  it("creates stable readable temp branch names", () => {
    const date = new Date("2026-07-23T12:34:56.000Z");
    expect(createTempBranchName("feat/auth", "release/2.0", date)).toBe(
      "merge/feat-auth-to-release-2.0-202607231234"
    );
  });
});

describe("parseTempBranch — known limitation", () => {
  // The encoding `merge/${source}-to-${target}-${timestamp}` uses `-` both
  // as path separator (replacing `/`) and as literal chars in branch names.
  // When source or target contains "to", the regex may split at the wrong
  // `-to-` boundary. This is a pre-existing design limitation.

  it("source containing 'to' — target still extracted correctly", () => {
    // Source is feat/to-do-list, encoded as feat-to-do-list
    // The regex extracts target=main correctly, but source becomes
    // feat/to/do/list because all hyphens are converted to slashes.
    const result = parseLegacyTempBranch("merge/feat-to-do-list-to-main-202607231234");
    expect(result.targetBranch).toBe("main");
  });

  it("target containing 'to' — still extracts a target", () => {
    // Target is my-to-do-list, encoded as my-to-do-list
    const result = parseLegacyTempBranch("merge/fix-login-to-my-to-do-list-202607231234");
    // Due to ambiguity, the regex may pick the wrong split point.
    // At minimum, it should not crash and should return a non-empty string.
    expect(result.targetBranch.length).toBeGreaterThan(0);
    expect(result.sourceBranch.length).toBeGreaterThan(0);
  });
});
