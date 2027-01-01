# Verification: update-guest-post-display

## Implementation Evidence

时间：2027-01-01。代码所在提交：`ef3e68a2`（起点 `804567f4`）。

### 在 `ef3e68a2` 上复跑的命令

| 命令 | 结果 |
|---|---|
| `uv run pytest`（test_feeds_api、test_post_detail_api、test_post_list_api、test_author_profiles、test_search_api、test_related_api、test_post_browsing_api、test_ownership、test_byline_join、unit/test_reasons_registered） | 255 passed |
| `pnpm --dir apps/web exec vitest run src/features/post-reading src/app/posts --maxWorkers=2` | 285 passed |
| `make e2e E2E_ARGS="e2e/post-images.spec.ts e2e/post-quality.spec.ts --reporter=list"` | 17 passed，4 skipped（只在截图时运行） |
| `make lint` | 通过（ruff、ruff format、ESLint、Prettier） |
| `make typecheck` | 通过（mypy 208 个文件、tsc） |
| `make api-contract` | PASSED |
| `openspec validate update-guest-post-display --strict` | valid |

Vitest 第一次不限并发时，当时 1 分钟负载约 700，`articleJsonLd.test.ts` 的工作进程启动超时（8 个文件 267 passed、1 error）；限制并发重跑后 9 个文件全部通过。

### 没有在本机运行

`make check`、`make test`、整套 e2e、`make build`、`make deploy-check`：任务书要求不在本机跑全量，由草稿 PR 上的检查来跑（tasks.md 3.2，尚未勾选）。

### 先失败后通过

| Task | 改代码前 | 改代码后 |
|---|---|---|
| 1 订阅源 | 站长「不变」测试 35 passed；加新取值后 6 failed、37 passed（别人的条目写成 curry 或 curryxu） | 45 passed |
| 2 详情接口 | 2 failed、22 passed（KeyError: guest） | 详情接口 24 passed，Vitest 202 passed。网页侧只改注释，新的网页用例没有运行期的失败阶段 |
| 3 图片与链接 | 站长整页 HTML 快照先通过；Vitest 47 failed、28 passed；e2e 里别人的文章发出 4 个外站请求 | 通过，快照没有更新过 |
| 3 锚点修正 | 3 failed、73 passed | 通过 |
| 3 大写协议与前置空格 | 记录现有行为，直接通过 | 通过 |
| 4 连表 | 「结果不变」测试先通过；`same_owner` 不存在（ImportError） | 通过 |

### 连表耗时（Task 4）

200 位作者、5000 篇已发布文章，PostgreSQL 16.16 测试容器，Apple M2 16 GB，热缓存取 5 次中位数。改前四轮，改后一轮。系统很忙：打印的 1 分钟负载改前约 190–260，改后约 390。

| 查询 | 改前（毫秒） | 改后（毫秒） | 改后连表方式 |
|---|---|---|---|
| list_published_versions | 53.5–54.1 | 23.0 | Hash Left Join |
| list_feed_entries | 1.6–1.7 | 2.0 | Nested Loop（LIMIT 20） |
| list_published 第 1 页 | 2.3–2.8 | 3.4 | Nested Loop（LIMIT 10） |
| list_published 末页 | 33.8–34.8 | 6.7 | Hash Left Join |
| list_published_addresses | 37.9–43.7 | 10.1 | Hash Left Join |
| list_published_authors | 35.7–38.2 | 4.1 | Hash Right Join |
| find_author | 1.9–2.3 | 2.3 | Hash Right Join |

两个带小 LIMIT 的查询仍是嵌套循环，中位数比改前高 0.3–0.6 毫秒；推测是负载，没有证实。三条 D5 关心的查询都低于 50 毫秒。

`list_published_versions` 的执行计划：

- 改前：`Nested Loop Left Join`，`Join Filter: (NOT (posts.user_id IS DISTINCT FROM author_profiles.user_id))`，`Rows Removed by Join Filter: 995250`；数据库执行时间四轮 40.5–61.1 毫秒。
- 改后：`Hash Left Join`，`Hash Cond: (COALESCE(posts.user_id, '') = COALESCE(author_profiles.user_id, ''))`，原条件作 `Join Filter`；数据库执行时间 4.3 毫秒。

### 首屏脚本体积

文章页脚本（gzip）：改前 152210 字节、8 个文件；改后 152210 字节、8 个文件。上限 153600，未改。

### Scenario → 测试

| Requirement / Scenario | 测试 |
|---|---|
| feeds 订阅源内容：条目字段、上限 20 篇、改地址、别的作者、没有资料、开关关闭、笔名含标记字符、改笔名后 | `test_feeds_api.py` 同名的 `test_订阅源内容__*` |
| feeds 订阅源内容：匿名文章的条目、站长不变 | `test_订阅源内容__作者名`、`test_订阅源内容__站长的条目不变` |
| 公开文章详情接口：读取与缓存、下线后、详情带署名 | `test_post_detail_api.py` 同名用例 |
| 公开文章详情接口：别人的文章带标记 | `test_公开文章详情接口__别人的文章带标记`、`__站长的响应不变` |
| 文章结构化数据：七个 Scenario | `articleJsonLd.test.ts`、`test_文章结构化数据__*` |
| 别人文章里的外部图片：外部图片、各种写法 | `guestContent.test.tsx`；e2e `post-images.spec.ts`「各种写法」（同样正文归站长时记到外站请求） |
| 别人文章里的外部图片：正文相同的两篇 | `renderArticle.test.tsx` 两种先后 |
| 别人文章里的外部图片：站长的文章不变；外部图片照常显示 | `guestContent.test.tsx` 整页快照；`post-images.spec.ts`「很宽的外部图片」 |
| 别人文章里的链接标明来历：两个 Scenario | `guestContent.test.tsx`「别人文章里的链接标明来历」 |
| design D5、D6 连表结果不变 | `test_byline_join.py`、`test_ownership.py` |

### 基线自检（对照 design.md 的 Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §2、§5 测试 | 数据库测试连真实 PostgreSQL；整套检查待 PR | 部分：全量待 PR |
| arch §3 接口 | 只加可缺省的 `guest`；`make api-contract` 通过 | 符合 |
| arch §4 | 没有新增 `dangerouslySetInnerHTML`；消毒规则 `schema` 未改 | 符合 |
| arch §6 首屏脚本 | 152210 → 152210 | 符合 |
| docs/baseline/design.md §5、§7 | 图片描述成为链接文字，描述为空时用网址；截图看过 | 符合 |
| prod BR-5、BR-7、BR-9 | 改写在消毒之后；账号编号不进响应（接口测试断言）；打开别人的文章无外站请求（e2e） | 符合 |

### 审查

每个 Task 由新上下文审查通过；Task 3 修过一轮并复审。整分支复审：没有严重问题，代码无需改动即可合并，缺的是本文件与 PR 上的全量检查。没有处理的小项：

- 新网页配旧接口时（发布版本错开），匿名保留文章的外部图片仍按站长的显示：旧接口不给 `guest`。
- 链接里只有一张没写描述、也不是网址的图片时，链接没有文字（规格要求只显示描述）。
- 清空后的无地址锚点，它的 `title`、`lang`、`dir` 不再罩住移出的内容（D12）。
- `articleJsonLd.ts` 开头的注释有一句读起来别扭。
- 没有测 DNS 预解析；编辑预览的包多了一点代码，没有跑 `write-quality.spec.ts`。

截图（别人的文章中英文界面与站长的文章，宽 390 与 1280）在工作区 `.superpowers/shots/`，不提交。
