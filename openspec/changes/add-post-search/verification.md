# Verification: add-post-search

## Implementation Evidence

### 全量检查与完整 e2e

2026-12-31，提交 `392f4fa`，开发机，排共享锁跑。之后的提交只改本 change 的文档。

| 命令 | 结果 | 对照 main |
|---|---|---|
| `make check` | 退出码 0；后端 1385 passed，Vitest 1946 passed（62 个文件），deploy-check 通过 131、失败 0 | 后端 1024，Vitest 1839 |
| `make e2e E2E_ARGS=--shard=1/2` | 退出码 0；258 passed，4 skipped | 两片合计 507 passed、10 skipped；main 是 500 passed、10 skipped |
| `make e2e E2E_ARGS=--shard=2/2` | 退出码 0；249 passed，6 skipped | 同上 |

- 三条命令各跑一次就通过。更早在改写前的提交上起过一次 `make check`，因为要改写历史，中途停掉了，不计。
- 第 1 片里的脚本体积检查：文章页 146,460 字节，8 个文件。
- 推送前改写过历史：握手测试里写死的示例 `Sec-WebSocket-Key` 改成运行时生成，避免密钥扫描报警。改写前后只有 `test_search_privacy.py` 一个文件不同。
- 本机没有装 gitleaks，CI 的密钥扫描没有在本地跑过。推送以后 GitHub 的完整检查仍是合并前必须过的。

### 基线自查

按 design.md 的 Baseline Compliance 表：偏离一处（design 基线 §5 文章卡片的标题样式，协调者定）；prod §3 能力地图的改动需批准；加依赖由协调者定。独立的基线核对留给 verify，写在下面的 Baseline Compliance。

时间：2026-12-31。耗时与镜像在 `5400658` 上量；那以后 `apps/api/app` 改了日志过滤（`core/logging.py`），又在 `c4db060`、`a4d2bb0` 加了读数据库的 5 秒时限、解析出错时只搜标题和摘要、相关文章的最低相似度；这些改动之后没有重新量耗时和镜像。`make check` 与完整 e2e 的结果见下面第一节。

### 300 篇示例文章的耗时

- 数据：每篇 1 万字，随机汉字加标题、列表、链接、代码块。标题以「示例」开头，另有两篇固定的「普通文章」「怪文」。
- 环境：一个容器里同时跑站点与后端（线上也在同一个任务里），内存 1 GB，CPU 用 Docker 限额；真实 PostgreSQL 16.16 在另一个容器，不限额。两个镜像都从该提交的干净导出构建。
- 做法：每种设置重启 3 次，等就绪后再等 10 秒，发一次请求（首次，要建缓存），紧接着再发一次（后续）。直接问后端接口，不经站点。
- 只用自己建的容器、网络和镜像，量完由脚本清掉；脚本不入库。

| CPU | 篇数 | 接口 | 首次（秒，3 次） | 后续（秒，3 次） |
|---|---|---|---|---|
| 2 核（开发机上 Docker 的全部） | 30 | 搜索 | 0.35 / 0.36 / 0.34 | 0.00 / 0.01 / 0.00 |
| 2 核 | 30 | 相关文章 | 0.35 / 0.34 / 0.39 | 0.01 / 0.01 / 0.01 |
| 2 核 | 300 | 搜索 | 2.36 / 2.50 / 2.50 | 0.01 / 0.01 / 0.01 |
| 2 核 | 300 | 相关文章 | 2.42 / 2.24 / 2.31 | 0.04 / 0.03 / 0.03 |
| 0.25 核 | 30 | 搜索 | 1.95 / 1.36 / 1.37 | 0.01 / 0.00 / 0.00 |
| 0.25 核 | 30 | 相关文章 | 1.35 / 2.55 / 2.15 | 0.07 / 0.01 / 0.01 |
| 0.25 核 | 300 | 搜索 | 22.55 / 12.82 / 12.99 | 0.01 / 0.01 / 0.01 |
| 0.25 核 | 300 | 相关文章 | 11.53 / 12.07 / 10.97 | 0.17 / 0.17 / 0.18 |

- 后续请求都在 300 ms 以内，最慢 0.18 秒。
- 上面搜的是「缓存」，随机正文里很少有。另在开发机上直接调用匹配代码（不经接口和数据库，每种 20 次，看 CPU 时间）：300 篇全部命中时，一个词最多 2.0 ms，8 个词的长查询最多 11.2 ms；相关文章最多 21.2 ms。
- **4.79 秒的那一次**：同一提交更早单独跑过一次，0.25 核、30 篇，首次搜索用了 4.79 秒，超过站点等搜索的 3 秒。原因没有查。之后的 3 次是 1.36–1.95 秒。所以刚重启后的第一次搜索可能显示「搜索暂时用不了」，再试一次就好；读者走了，后台也会算完并留下（`test_search_first_build.py`）。协调者 2026-12-31 接受，不是 owner 批准。
- 300 篇的首次要十几秒，列为后续：文章到一百篇左右，改成启动后在后台先算好，或存进数据库。
- 没有测：Fargate 上的真实耗时，负载均衡器，多人同时搜索。

### 怪文章与每篇 2 秒 CPU 上限

- 开发机，98 种输入，每种单独一个进程：100 KB 的，以及 300 KB 夹中文的，都不超过 1.5 秒 CPU，最慢 1.20 秒。
- 0.25 核、1 GB 的同一套容器，每种输入 512 KB（正文上限是 10 万字符，到不了这么大），搜索期间不停地问 `/healthz` 和另一篇文章的页面：98 种里 97 种过。31 种在 2.0–2.2 秒 CPU 处停下，其余在上限内算完。后端 `/healthz` 最慢 2.66 秒，站点 `/healthz` 最慢 2.07 秒。容器没有重启，没有内存不足。
- **没过的一种**：512 KB 全是空列表项。算了 12.07 秒，没有碰到上限；期间另一篇文章的页面有一次返回 503，最慢 4.53 秒。站点等后端最多 3 秒，当时 CPU 被建缓存占着；具体卡在哪一步没有查实。同一输入再跑 6 次没有重现。协调者 2026-12-31 接受，不是 owner 批准。

### 新依赖与镜像

| 包 | 版本 | 用途 | 许可证 | 体积 |
|---|---|---|---|---|
| `markdown-it-py` | 4.4.0 | 认出 Markdown 的结构，取出读者看到的字（design D5） | MIT | 与 `mdurl` 合计，安装后 892 KB |
| `mdurl` | 0.1.2 | 由 `markdown-it-py` 带进来 | MIT | 同上 |

- 许可证取自安装后的包信息。两者原来就在 `uv.lock` 里（开发依赖带进来的），没有升级别的包。
- 后端镜像（arm64，`docker image inspect`）：97,072,126 字节（`b7ed48b`）→ 97,153,267 字节（`5400658`），多 81,141 字节。两个提交之间还有别的改动，不全是依赖。

### 文章页首屏脚本

量法两次相同：`make e2e E2E_ARGS="e2e/post-quality.spec.ts -g 脚本体积"`。生产构建，取文章页 HTML 里所有带 `src` 的脚本（不含 `nomodule`），各自 gzip 后相加。上限 153,600 字节。

| | 字节 | 文件数 |
|---|---|---|
| 改前（代码与 `a2ad476` 相同） | 146,058 | 8 |
| 改后（`f77583e`） | 146,460（多 402，离上限还有 7,140） | 8 |

### 搜索词不进日志

- 后端：`tests/unit/test_search_privacy.py` 用真的 uvicorn、日志级别 DEBUG 跑全部用例，含 WebSocket 握手；数据库的几种情况在 `tests/integration/test_search_privacy.py`。DEBUG 下会打印整行请求的是 WebSocket 库，经 `uvicorn.error` 打印，现在这个日志器最低只到 INFO（`eb0e7ea`，改之前 4 个用例失败）。uvicorn 自己的 TRACE 级别 `LOG_LEVEL` 选不到。
- 站点：`app/search/logs.test.tsx`、`lib/logging/strip-query.test.ts`。
- 线上构建（`next start`）：单独跑搜索 e2e 时站点的全部输出里，搜过的词（缓存、索引、火星、huancun、++）原文和网址编码（大小写）都是 0 处；那次站点只打印了启动信息。后端容器的日志这次没有收集。

### Scenario → 测试覆盖

后端测试在 `apps/api/tests/`，名字省去 `test_`；站点测试是 Vitest，在 `apps/web/src/`；e2e 是 `apps/web/e2e/post-search.spec.ts`。站点与 e2e 的测试名以「需求 / 场景」开头。

| Scenario | 测试 |
|---|---|
| 草稿与下线文章搜不到、未发布的改动与下线即时生效 | `test_search_api.py`、`test_related_api.py` 的 `搜索与推荐只含已发布内容__*` |
| 中文一个字与两个字、英文与中英混合 | `test_search_text.py` 的 `匹配规则__*` |
| 代码与描述能搜到、地址与注释搜不到 | `test_search_text.py` 的 `按读者看到的文字匹配__*`；`test_search_parity.py` 与 `searchText.test.tsx` 的对照样例 |
| 写坏的 Markdown 也不出错 | `test_search_index.py` 的 `按读者看到的文字匹配__写坏的Markdown也不出错` |
| 标题命中排在前面、超过 20 篇、正文很长时的片段 | `test_search_api.py` 的 `结果的排序与显示__*`；`app/search/page.test.tsx` |
| 无法搜索的输入与空结果（各场景） | `test_search_api.py` 的 `无法搜索的输入与空结果__*`；`app/search/page.test.tsx` |
| 从首页搜索并后退、打字途中不搜索、关闭脚本 | e2e；`SearchForm.test.tsx`、`app/page.test.tsx` |
| 超过限流、接口不可用 | `test_window_counter.py`、`test_search_api.py` 的 `限流与搜索失败__超过限流`；`app/search/page.test.tsx` |
| 搜索词不进服务日志（各场景） | 见上一节 |
| 带词的结果页、不带词的搜索页 | `app/search/page.test.tsx` 的「搜索页不被收录」 |
| 相似的排在前面、没有共同内容、只有几个常见的字相同 | `test_related.py`、`test_related_api.py`；`RelatedPosts.test.tsx`、`app/posts/[slug]/page.test.tsx` |
| 只有两篇、读取失败、下线后消失 | `test_related_api.py`、`app/posts/[slug]/page.test.tsx`；「下线后消失」另有 e2e |
| 英文界面 | `SearchForm.test.tsx`、`RelatedPosts.test.tsx`、`app/search/page.test.tsx`、`app/page.test.tsx` |
| 窄屏与无障碍 | e2e，浅色与深色各一次 |

单独跑 `make e2e E2E_ARGS="e2e/post-search.spec.ts"`（`f77583e`，2026-12-31）：6 passed，一次通过，没有因它改过页面代码。

整分支评审的修改（`c4db060`、`a4d2bb0`、`c565c0d`，2026-12-31）之后：

- 后端单元测试 862 passed；ruff、mypy 无问题；Vitest 1946 passed。
- 集成测试只跑了搜索、相关文章、草稿的 5 个文件（`test_search_first_build.py`、`test_search_privacy.py`、`test_related_api.py`、`test_search_api.py`、`test_agent_drafts.py`）：102 passed。第一次跑有 1 个失败：样例文章只有一个常见词相同，不再算相关；改了样例，没有放宽最低相似度。
- 搜索 e2e 7 passed，同一次另跑了截图用的 4 个临时用例（不入库）。

## OpenSpec Verify

## Baseline Compliance

## Human Acceptance
