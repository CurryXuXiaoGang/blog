# Verification: update-reaction-requests

## Implementation Evidence

时间：2027-01-02；代码 commit：`469d2d43`（其后只有本文件与 tasks.md）。

**整套 `make check`、`make e2e`（含 `make build`、`deploy-check`）：在 GitHub 的草稿 PR 57 上跑，提交 `19b978bd`（已合并 main 的 `d5816895`），第一次就全部通过，没有重跑；本机没有跑整套。** 结果见下面「合并 main 之后」。

### 本机在 469d2d43 上跑过的

| 命令 | 结果 |
|---|---|
| `uv run pytest`：test_reactions、test_credential_privacy、test_request_bodies、test_reader_erasure、test_review_privacy、test_author_and_reader、test_account_places、test_reader_auth、test_admin_access、unit/test_openapi | 279 passed |
| `pnpm --dir apps/web exec vitest run --maxWorkers=2 src/features/post-reactions src/app/me/page.test.tsx` | 5 files、115 passed |
| `make lint`、`make typecheck`、`make api-contract` | 退出码均为 0 |
| `openspec validate update-reaction-requests --strict` | valid |

其余后端与前端测试文件没有在本机跑。

### 先失败再通过

| 内容 | 改代码前 | 改代码后 |
|---|---|---|
| 接口（7 个测试文件） | 404 或接口清单不符 | 通过 |
| 页面 Vitest | 47 failed（组件仍调用旧函数） | 115 passed |
| D8 撤回 | 2 failed（声明长度超限得 401 而非 413） | 通过 |
| 端到端 | **没有跑过改代码前的失败**，旧用例会失败只是按代码推断 | 本机 44 passed，GitHub 整套通过 |

实现接口时的 6 次失败运行是成批发出的，没有确认严格一次一份。

### Scenario → 测试

| Scenario | 测试 | 状态 |
|---|---|---|
| 中文界面走一遍、英文界面走一遍 | `e2e/post-reactions.spec.ts`「点赞收藏的请求网址不含文章 / 走一遍」 | 本机与 GitHub 均通过 |
| 我的页列表里取消 | `e2e/reader-data.spec.ts` 新增用例；页面请求正文另有 Vitest | 本机与 GitHub 均通过 |
| 旧网址 | `test_reactions.py::test_点赞收藏的请求网址不含文章__旧网址404且不写不删` | 通过 |
| 博客自己的日志 | `test_credential_privacy.py::test_读者操作的日志__点赞收藏的网址固定且不含文章` | 通过 |
| 内容缺了、多了或类型不对 | `test_reactions.py::test_请求内容不合要求时不保存__内容缺了多了或类型不对都是400` | 通过 |
| 文章不存在或地址太长 | 同文件 `…文章不存在或地址太长都是同样的404` | 通过 |
| 内容过大 | 同文件 `…内容过大是413` | 通过 |
| 先认人再看内容 | 同文件 `…先认人再看内容` | 通过 |

### 首屏脚本

改前 152286 字节（8 个文件，gzip；main 的 `45640519` 与本分支改代码前各量一次，相同）。改后 152197 字节（8 个文件；`19b978bd`，本机与 GitHub 相同），少 89 字节，上限 153600。

### 合并 main 之后（`19b978bd`）

| 检查 | 在哪里 | 结果 |
|---|---|---|
| `make check` | GitHub | 通过：后端 2756 passed，前端 93 files、3582 passed，构建与 deploy-check 通过 |
| `make e2e` 整套 | GitHub | 通过，22 分钟 |
| security（含 gitleaks）、sdd-check | GitHub | 通过 |
| `make e2e`：post-reactions、reader-data、post-quality 与临时截图用例 | 本机 | 44 passed、4 skipped（只在 `SCREENSHOTS=1` 时跑的截图用例） |
| `make lint`、`make typecheck`、`make api-contract`、`validate --strict` | 本机 | 通过 |
| 推送前密钥扫描、提交邮箱 | 本机 | 没有发现；全部是 noreply |

### 界面走查

文章页与 /me × 中文/英文 × 浅色/深色 × 320/390/1280 宽，共 24 张，逐张看过：没有漏翻或混用，样子与原来相同；320 宽由用例断言没有横向滚动。截图只在本机 `.superpowers/shots/`，示例文章，没有真实账号；临时用例没有提交。

### 基线自检（按 design.md 的表）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §3 分层、个人数据 | service、repository 无改动，router 只解析与调用 | 符合 |
| arch.md §3 接口约定 | problem+json、`private, no-store` 有测试；迁移方式写在 design.md；`make api-contract` 通过 | 符合 |
| arch.md §4、BR-9 | 日志用例（DEBUG、真实 uvicorn）通过 | 符合 |
| arch.md §5 | 集成测试连真实 PostgreSQL | 符合 |
| arch.md §6 首屏 ≤ 150 KB | 152197 / 153600 字节，比改前少 89 | 符合 |
| arch.md §7 | `ReaderRoute` 与共用中间件未改（`git diff 45640519 -- apps/api/app/core/admin.py` 为空） | 符合 |
| prod.md AC-1、AC-2、AC-5、AC-6 | 上述后端测试通过 | 符合 |
| docs/baseline/design.md、prod.md BR-13 与 AC-7 | 未改文字与样式；中英文各有端到端用例，24 张截图已看 | 符合 |
| 依赖、迁移 | 依赖清单、锁文件、alembic 相对 45640519 无改动 | 符合 |
