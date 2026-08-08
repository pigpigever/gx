# Engineering Practices — gx

> 本文档是 gx 项目的 **harness 工程实践**：定义对 coding 的硬性约束，用于防止 loading 卡住、保证 CLI 交互质量。任何 feature / bugfix 涉及本文档约束范围时，**先出方案对齐，再动代码**，并在完成后通过文档与回归测试沉淀。

## 背景

gx 使用 `ora` spinner 展示进度（`src/lib/spinner.ts`）。spinner 动画依赖主线程事件循环上的 `setInterval` 回调。

**当主线程被同步任务占用时（`execFileSync` 运行 git/gh 命令、同步网络 IO、重计算），事件循环被阻塞，spinner 动画冻结，表现为「loading 卡住无法转动」。**

2026-08 排查确认的卡点（均已修复）：

| 位置 | 原因 |
|------|------|
| `gx cleanup` scanning spinner | `getMergedBranches()` 全同步，且对每个已合并分支执行一次**同步网络调用** `git ls-remote --heads origin <branch>` |
| `gx sweep` scanning spinner | `getTempBranches()` 同步执行 `git branch`（大仓库慢） |
| `gx merge` mergingIntoTarget spinner | `checkoutOrCreateBranch()` 内部 `branchExistsLocally()` 同步 `rev-parse` |
| `gx pr` preflight spinner（潜在） | `isGhAuthenticated()` 的 catch 分支调用同步 `gh auth token` |

## 编码约束（硬性规则）

### C1. 禁止在 spinner 激活期间执行同步 IO
- spinner 激活（`startSpinner` 之后、`succeed/fail` 之前）期间，禁止：
  - `execFileSync` / `spawnSync`
  - 同步网络 IO（`ls-remote`、`fetch` 等任何访问远程的命令）
  - 重计算或大文件同步读取
- 违反时会直接导致 spinner 冻结，review 时必须拦截。

### C2. git / gh 子进程调用一律异步
- 所有 git 调用必须使用异步封装（`lib/git.ts` 的 `gitAsync`/`git`/`gitOrThrow`，`lib/github.ts` 的 `ghAsync`）。
- **禁止新增 `execFileSync` 调用 git / gh。**
- 同步变体（`execFileSync`）只允许用于：本地纯文件操作、不访问远程且已知毫秒级完成的命令；即便如此也优先异步。

### C3. 网络类 git 操作必须批量，禁止循环内逐条同步请求
- 需要判断"分支是否在远程"时，优先**一次** `git ls-remote --heads origin` 拉全量，在内存中构建 `Set` 判断（参考 `getMergedBranches` 的实现）。
- 禁止在循环中对每个分支单独发起 `ls-remote` / 网络请求。

### C4. 命令入口的 git 状态获取也走异步
- `getGitContext()`、`analyzeStaged()` / `getStagedDiff()`、`isUserBranch()` 等必须保持 async，调用处 `await`。
- 即使某段同步调用不在 spinner 激活期，也优先异步，避免命令整体无响应。

### C5. spinner 生命周期必须收口
- 新增 spinner 时优先使用统一守卫模式（`withSpinner(text, fn)`：成功 `succeed`，异常 `fail` 并 rethrow），保证任何路径都结束 spinner。
- 禁止在交互（inquirer）进行中让 spinner 保持激活；交互前先结束 spinner。
- 并行任务共用一个 spinner 时，用 `Promise.allSettled` 后再统一结束，避免多个 Promise 互相覆盖 spinner 文本造成状态混乱。

### C6. 涉及 IO 的 bugfix 必须补回归测试
- 修改 git/gh 调用语义时，在 `tests/` 下补 vitest 回归测试（真实 git 临时仓库即可，参考 `tests/git.test.ts`）。
- 涉及 spinner 守卫的改动，mock spinner 断言「成功/异常路径均正确结束」。

## 方案对齐流程（feature / bugfix）

1. 明确问题与根因（可附最小复现 trace）
2. 提出方案：改动点、涉及文件、对上述约束的符合性
3. 与用户对齐后再实施
4. 实施后：lint + test + build 全绿
5. 文档沉淀：更新本文档（如有新约束/新卡点），必要时更新 `CHANGELOG.md` 与根目录 `CLAUDE.md`

## 验证方式

```bash
pnpm run lint          # tsc + 测试类型 + oxlint
pnpm run test          # vitest
pnpm run build         # tsup
```

手动验证 loading 不冻结：

```bash
# 在有多已合并分支的仓库（可先 git push 多个分支再合并）：
gx cleanup --dry-run   # scanning spinner 应持续转动而非冻结
gx sweep --dry-run     # scanning spinner 应持续转动
```
