# CLAUDE.md

gx（Git Extended）是一个 git 工作流自动化 CLI（批量 PR、安全合并、同步、清理），TypeScript ESM + commander + ora + inquirer，测试用 vitest，构建用 tsup。

## 开发入口

- 命令入口：`src/index.ts`，各命令在 `src/commands/`，共享逻辑在 `src/lib/`
- 验证：`pnpm run lint`（tsc + 测试类型 + oxlint）、`pnpm run test`、`pnpm run build`
- 涉及 IO 或 loading 的改动，**必须先读** `docs/engineering-practices.md`

## 硬性约束（违反即 review 拦截）

1. **禁止在 spinner 激活期间执行同步 IO**（`execFileSync` git/gh、同步网络、重计算）——会导致 loading 冻结
2. **git / gh 子进程调用一律异步**（用 `lib/git.ts` 的 `gitAsync` / `lib/github.ts` 的 `ghAsync`），禁止新增 `execFileSync` 调 git/gh
3. **网络类 git 操作必须批量**（一次 `ls-remote` 拉全量，内存过滤），禁止循环内逐条同步网络请求
4. **命令入口的 git 状态获取保持 async**（`getGitContext`、`analyzeStaged`、`isUserBranch` 等，调用处 `await`）
5. **spinner 生命周期必须收口**：优先 `withSpinner(text, fn)` 守卫；交互前先结束 spinner；并行共用 spinner 用 `Promise.allSettled`
6. **涉及 IO 的 bugfix 必须补回归测试**（vitest，真实 git 临时仓库，参考 `tests/git.test.ts`）

## 常用命令

```bash
pnpm run dev          # tsx 直接跑
pnpm run test         # vitest
pnpm run lint         # tsc + oxlint
pnpm run build        # tsup 构建 dist
```

## 文件布局速查

- `src/lib/git.ts` — git 子进程异步封装（唯一 git 封装层）
- `src/lib/github.ts` — gh CLI / GitHub REST 封装
- `src/lib/spinner.ts` — ora spinner 封装
- `src/commands/` — pr / merge / sync / status / cleanup / sweep / commit / config / setup
