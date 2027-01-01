# Verification: update-reaction-requests

## Implementation Evidence

时间：2027-01-02；代码 commit：`469d2d43`（其后只有本文件与 tasks.md）。

**整套 `make check`、`make e2e`（含 `make build`、`deploy-check`）：待 GitHub（草稿 PR 上跑），本机没有跑。**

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
| 端到端 | **没有跑过**，旧用例会失败只是按代码推断 | 第一次在 GitHub 上跑 |

实现接口时的 6 次失败运行是成批发出的，没有确认严格一次一份。

### Scenario → 测试

| Scenario | 测试 | 状态 |
|---|---|---|
| 中文界面走一遍、英文界面走一遍 | `e2e/post-reactions.spec.ts`「点赞收藏的请求网址不含文章 / 走一遍」 | 第一次在 GitHub 上跑 |
| 我的页列表里取消 | `e2e/reader-data.spec.ts` 新增用例；页面请求正文另有 Vitest | 端到端第一次在 GitHub 上跑 |
| 旧网址 | `test_reactions.py::test_点赞收藏的请求网址不含文章__旧网址404且不写不删` | 通过 |
| 博客自己的日志 | `test_credential_privacy.py::test_读者操作的日志__点赞收藏的网址固定且不含文章` | 通过 |
| 内容缺了、多了或类型不对 | `test_reactions.py::test_请求内容不合要求时不保存__内容缺了多了或类型不对都是400` | 通过 |
| 文章不存在或地址太长 | 同文件 `…文章不存在或地址太长都是同样的404` | 通过 |
| 内容过大 | 同文件 `…内容过大是413` | 通过 |
| 先认人再看内容 | 同文件 `…先认人再看内容` | 通过 |

### 首屏脚本

改前 `post page scripts: 152286 bytes gzipped in 8 files`（`e2e/post-quality.spec.ts`，基线提交 `edbdd16c`）。**改后没有量**：请从 GitHub e2e 日志读同一行与 152286 比较（用例只检查上限 153600，不检查是否增加）。

### 没做的

- 截图 16 张（文章页与 /me × 中/英 × 浅/深 × 390/1280）与 320 宽无横向滚动检查：本机端到端被占，未截。临时用例在本机 `.superpowers/`，不提交。
- tasks.md 2.2、2.3 未勾，等 GitHub 端到端结果、改后字节数与截图。

### 基线自检（按 design.md 的表）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §3 分层、个人数据 | service、repository 无改动，router 只解析与调用 | 符合 |
| arch.md §3 接口约定 | problem+json、`private, no-store` 有测试；迁移方式写在 design.md；`make api-contract` 通过 | 符合 |
| arch.md §4、BR-9 | 日志用例（DEBUG、真实 uvicorn）通过 | 符合 |
| arch.md §5 | 集成测试连真实 PostgreSQL | 符合 |
| arch.md §6 首屏 ≤ 150 KB | 改后未量 | 待 GitHub |
| arch.md §7 | `ReaderRoute` 与共用中间件未改（`git diff 45640519 -- apps/api/app/core/admin.py` 为空） | 符合 |
| prod.md AC-1、AC-2、AC-5、AC-6 | 上述后端测试通过 | 符合 |
| design.md（界面） | 未改文字与样式；走查截图未做 | 待补 |
| 依赖、迁移 | 依赖清单、锁文件、alembic 相对 45640519 无改动 | 符合 |
