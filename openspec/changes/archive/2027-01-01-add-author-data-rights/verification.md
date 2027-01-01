# Verification: add-author-data-rights

## Implementation Evidence

时间：2027-01-01。代码提交：`1ea69573`（之后只有记录提交）。本节除「最终整组检查」外，数字取自实施子代理与协调者的运行记录；子代理的自述不算证据，以「最终整组检查」与 PR 上的 GitHub 检查为准。写本文件时没有运行测试。

### 提交（本分支 first-parent，`git log --first-parent 6dcf1545..HEAD`）

`6dcf1545..HEAD` 另含经两次合并带进来的 main 提交（PR 30、33、32），不列在这里。

| 提交 | 说明 |
|---|---|
| 8ed51f04 | docs(spec): align add-author-data-rights with the code on main |
| 5b2b19a9 | docs(spec): answer the review of the realigned plan |
| 245ed6d3 | feat(api): add the tables authors leaving needs, and keep database error details out of the log |
| 138fc5e7 | docs(spec): tick the migration and log redaction |
| ae338cdd | feat(api): remove everything a leaving author wrote |
| 4cfa83ef | docs(spec): tick removing content and keeping the handle |
| 97553f84 | fix(api): require a literal true to confirm leaving |
| 7dd5b607 | feat(api): clear an author when their account is deleted |
| 8b8c2e79 | docs(spec): tick the account deletion cleanup |
| 485d3ec9 | fix(web): list the two sentences leaving added to the API |
| 92778a8e | feat: keep published posts under an anonymous byline |
| 66bd008b | docs(spec): tick keeping posts and the anonymous byline |
| 964165f1 | fix(api): keep writes and removal from crossing, and move removed images away |
| 166a1110 | docs(spec): tick the write locks and the image sweeper |
| 27bb5241 | fix(api): keep one bad image from stopping the sweep |
| 83b35c2f | feat(api): let authors take their content with them |
| cfa6f0ca | fix(api): hold one image at a time while exporting |
| 0176643f | docs(spec): tick the export |
| b51084e5 | feat(web): export or leave writing |
| d04d9911 | docs(spec): tick the export-or-leave page |
| df29ab5d | fix(web): say what keeping means, show a used-up export limit, and keep the focus |
| c6828c5e | docs: add author-data to the capability map |
| 71432477 | fix(api): leave nothing that links a departed author to their rows |
| 67d93576 | fix(web): settle an uncertain leave, retry a check as a check, sign departed posts in English |
| 92de98c7 | test(api): register isolation cases for the export and its status |
| 7930ad1b | chore: merge origin/main (5709cc9) and regenerate the API client |
| 038182f4 | test(web): measure tap areas in the middle of the screen（经 PR 32 合入） |
| 02be4f58 | fix: sign anonymised posts in search and related posts |
| 88b00fb2 | test(api): cover deletion of an account that is not on the author list |
| 433546b0 | chore: merge origin/main (ae4e479c) |
| 93e48238 | fix(api): answer 401 to every authoring request of a deleted account |
| a7cc93c6 | docs(spec): say what becomes of reader data when an author leaves |
| 1ea69573 | fix(api): answer 401 when a deletion notice overtakes an authoring request |

（`038182f4` 不在 first-parent 输出里，它经 `433546b0` 进入，列出只为说明 `e2e/tap.ts` 的来源。）

### 合并说明

- `7930ad1b` 合入 main `5709cc9`（PR 30 按人额度、PR 33 署名）。`create()` 里 `hold_membership` 排在 `lock_quota` 之前；订阅源与结构化数据的作者各只留一个函数（`author_of`、`authorData`）；OpenAPI 与客户端用 `make api-client` 重新生成。
- `433546b0` 合入 main `ae4e479c`（PR 32 点赞、收藏、读者数据）。**迁移由 0014 改号为 `20270101_0016`（down_revision `0015`）**。`account_cleanups` 与两个后台任务两边都留；`log_redaction.py` 与 `e2e/tap.ts` 与 main 相同；两边都有名为 `export_my_data` 的路由函数（生成的客户端会让 /me 调错接口），本分支的改名为 `export_my_content`。

### Scenario → 测试覆盖

缩写：AL = `apps/api/tests/integration/test_author_leave.py`，AE = `test_account_events.py`，AR = `test_author_and_reader.py`，EX = `test_author_export.py`（均在同一目录）；DP = `apps/web/src/features/author-data/DataPanel.test.tsx`。表内只写测试名里能区分的部分。

每个 Scenario 都找到了对应测试。一处测试与规格文字相反，见 post-reading「匿名文章」。

#### author-data

| Requirement / Scenario | 测试 |
|---|---|
| 导出 / 导出内容 | EX `导出内容`（含站长、没有内容、连接断开、只含调用者的行）；`tests/unit/test_export_memory.py`；`test_admin_ownership.py` 两个隔离用例；e2e `经站点代理下载到完整的 ZIP` |
| 导出 / 超过次数与未登录 | EX `超过次数与未登录`；`tests/unit/test_window_counter.py`；DP `次数用完` |
| 导出 / 图片存储故障 | EX `图片存储故障`、`中途缺失时中断`；DP `图片存储故障可重试`；e2e `中途失败时得到的文件打不开` |
| 退出写作 / 确认与取消 | AL `没有确认就拒绝`；DP `确认与取消`（两条） |
| 退出写作 / 失败与站长 | AL `数据库出错时什么都不变`、`站长不能退出`；DP `失败：内容不变，可重试`、`站长只有导出区` |
| 退出写作 / 本机备份保留 | DP `本机备份保留`；e2e `保留已发布文章后署名改变，本机备份保留`（注销路径没有单独测试：服务端通知碰不到浏览器存储） |
| 退出写作 / 退出时仍有写请求 | AL `写在前`、`退出在前`（10 种写 × 退出/注销）、`退出排在注销通知之后得到401`、`渠道替换也要在名单里` |
| 退出写作 / 本人的读者数据不动 | AR `退出写作__不动本人的读者数据_注销时才删` |
| 删除全部 / 删除后 | AL `删除后` |
| 删除全部 / 不落到站长名下 | AL `归属写删除标记而不是置空`；注销路径 AE `直接注销` |
| 删除全部 / 标题摘要占位 | AL `标题摘要占位`（地址仍占用由下一行覆盖） |
| 删除全部 / 地址不复用 | AL `地址不复用` |
| 删除全部 / 图片原文件移走 | AL `图片原文件移走`（及 7 个变体） |
| 删除后的点赞收藏 / 不再公开但仍保存 | AR `不再公开但照读者数据的期限保存[删除退出、注销]` |
| 删除后的点赞收藏 / 读者自己删除或注销 | AR `读者删除自己的数据或注销时跟着删掉` |
| 删除后的点赞收藏 / 保留匿名的文章 | AR `不再公开但照读者数据的期限保存[保留退出]` |
| 保留并匿名 / 保留后 | AL `保留后`（及 `匿名标记与删除标记不同且不置空`、`完整地址引用的图片保留`） |
| 保留并匿名 / 再次加入 | AL `再次加入` |
| 注销处理 / 直接注销 | AE `直接注销`（另 `不在作者名单上的账号`） |
| 注销处理 / 处理失败 | AE `处理失败` |
| 注销处理 / 既是作者又是读者 | AR `一次通知读者数据与作者内容都清`、`任一边失败都不提交_重发后完成`（两边失败 × 两种次序） |
| 注销处理 / 注销时仍有写请求 | AL `写在前`、`退出在前` 的注销组；AR `互相点过赞的两位作者同时注销`、`本人正在赞自己的文章`、`通知在前时本人的点击被拒绝`、`本人正在删除自己的读者数据`、`注销后每个写作与我的数据接口都拒绝`；`test_reactions.py` `请求放行后才注销` |
| 站长内容 / 别人注销 | AE `别人注销`；AL `退出`、`保留退出`、`清扫不碰站长与保留的图片` |
| 站长内容 / 站长账号的通知 | AE `站长账号的通知`；AR `站长账号的通知只清其读者数据` |
| 站长内容 / 没有配置站长或账号编号为空 | AE `没有配置站长`、`账号编号为空`、`账号编号是标记值`；AL `账号编号为空` |
| 匿名署名 / 各处署名 | AL `各处署名`；`app/page.test.tsx`、`Article.test.tsx`、`posts/[slug]/page.test.tsx`、`articleJsonLd.test.ts` 的 `各处署名` |
| 匿名署名 / 搜索与相关文章即时换署名 | AL `搜索与相关文章的缓存在退出后即时换署名` |
| 匿名署名 / 站点地图 | AL `站点地图里没有离开者的主页` |
| 匿名署名 / 更新时间不变 | AL `更新时间不变` |
| 只保留主页地址 / 保留地址 | AL `保留地址`（及 `保留的地址对不上任何记录的时间`） |
| 只保留主页地址 / 地址判定为不可用 | AL `地址判定为不可用` |

#### 其余能力的增量

| 能力 / Scenario | 测试 |
|---|---|
| author-profile / 默认关闭 | `test_author_profiles.py` `默认关闭`；`tests/unit/test_config.py` |
| author-profile / 关闭时的写作页面 | `test_author_profiles.py` `关闭时的写作页面` |
| author-profile / 关闭时的匿名文章 | AL `开关关闭时仍带署名` |
| feeds / 条目字段、上限 20 篇、改地址不产生重复条目、别的作者的条目、归属账号没有资料、开关关闭、笔名含标记字符、改笔名后 | `test_feeds_api.py` `订阅源内容__<Scenario>`（上限一条的测试名是 `上限20篇`） |
| feeds / 匿名文章的条目 | `test_feeds_api.py` `匿名文章的署名__订阅源写已注销的作者`（开、关） |
| post-listing / 按发布时间倒序、不靠下划线也能辨认标题、日期按上海时区、署名链接、没有资料的归属 | `app/page.test.tsx`、`lib/dates.test.ts`、`test_post_list_api.py`、`e2e/post-listing.spec.ts`、`e2e/authors.spec.ts` |
| post-listing / 取最近三篇、没有文章、参数超限、按作者筛选未知地址 | `test_post_list_api.py` |
| post-reading / 署名与关于作者、简介为空或没有资料 | `Article.test.tsx` |
| post-reading / 匿名文章 | `Article.test.tsx` `文章页没有链接，不读作者接口` |
| post-reading / 读取与缓存、下线后立即生效、详情带署名 | `test_post_detail_api.py` |
| seo-metadata / 字段取值、标题含标记字符、笔名含标记字符、归属账号没有资料、开关关闭 | `articleJsonLd.test.ts`、`posts/[slug]/page.test.tsx`、`test_post_detail_api.py` |
| seo-metadata / 匿名文章 | `articleJsonLd.test.ts` `各处署名`（中、英、unsigned） |
| site-search / 结果带笔名、相关文章带笔名、搜笔名不命中、改笔名后、归属账号没有资料、开关关闭 | `test_search_api.py`、`test_related_api.py`、`search/page.test.tsx`、`RelatedPosts.test.tsx`、`byline.test.tsx` |
| site-search / 匿名文章 | `test_search_api.py`、`test_related_api.py`、`search/page.test.tsx`、`RelatedPosts.test.tsx` 的 `匿名文章的署名` |

### Baseline Compliance 自查（对照 design.md 的表）

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2 全量检查 | 见「最终整组检查」；整套检查见「PR 上的整套检查」 | 符合（`3db46012`，GitHub） |
| arch §3 分层 | `content/author_data/` 三层；名单行锁在 `core/writers`；`tests/unit/test_layering.py` | 符合 |
| arch §3 个人数据与登记制 | 五张作者表与四张读者相关表都带 `user_id`，`tests/integration/author_content.py` 的 `OWNED`、`READER_OWNED` 守住，新增表会让它失败（只认列名 `user_id`）；计数器由 AR `按账号计次的计数器都已登记且注销即忘` 守住 | 符合 |
| arch §3 迁移向前兼容 | `0016` 只加一张表、一个可空列；`test_migrations.py` `迁移后旧行保留` | 符合 |
| arch §3 时间列 | `retired_handles` 有（只存到月）；`author_profiles.updated_at` 本批停用 | **偏离**（D11） |
| arch §3 删除与导出登记 | `retired_handles` 不随注销删除；名单行的加入时间不进导出 | **偏离**（D10）；后者与规格列出的导出内容一致 |
| arch §4 日志 | 新增日志只有图片移走失败；脱敏与 `hide_parameters`、`DETAIL` 去除 | 符合 |
| arch §5 测试 | 集成测试连真实 PostgreSQL | 符合 |
| arch §7 | 导出、状态、退出走作者守卫（两步验证、来源） | 符合 |
| arch §10 | proposal 的 Impact | 符合 |
| design.md §6 导出与删除 | DP `确认与取消`、`默认删除全部，写明后果` | 符合 |
| prod BR-3 | AL `地址不复用` | 符合 |
| prod BR-8 / AC-5 | 导出、删除、30 天回收区 | 符合（保留匿名是本人选择） |
| prod BR-9 | D1、D2b、D6、D19 | 符合 |
| prod BR-11 / AC-4 | EX `超过次数与未登录` | 符合 |
| prod AC-1、AC-2 | 删除内容 404；401/403 用例 | 符合 |
| prod AC-3 | 存储故障用例 | 符合 |
| prod BR-12 | 导出是单个下载请求 | 不适用 |
| prod AC-6 | 失败状态；无内容时只含资料的 ZIP | 符合 |

### PR 上的整套检查

PR 35（草稿）head `3db46012` 上 GitHub 检查 `check`、`make-check`、`e2e`、`security` 四项均为 SUCCESS（用 `gh pr view 35` 查得）。之后合入 origin/main（只带来 add-review-reminder，无冲突，合并提交 `f1928d6e`），本机复跑 `test_author_leave.py`、`test_author_export.py`、`test_account_events.py`、`test_author_and_reader.py`、`test_migrations.py` 共 173 passed，`openspec validate --all --strict` 21 项通过。合并后的提交没有推送，GitHub 未对它跑检查。

### 最终整组检查

提交 `6f1bc0f3`（已合 origin/main `ae4e479c`），本会话在本机运行，后端与 e2e 排机器锁：

| 命令 | 结果 |
|---|---|
| `cd apps/api && uv run pytest -q` | 2195 passed |
| `pnpm --dir apps/web exec vitest run` | 85 个文件，2990 passed |
| `make lint` | 退出码 0 |
| `make typecheck` | 退出码 0（mypy 206 个文件无问题，tsc 通过） |
| `make api-contract` | 通过 |
| `make e2e E2E_ARGS="e2e/author-data.spec.ts"` | 7 passed |

没有跑：整条 `make check`（含构建与 deploy-check）、整套 e2e，留给 PR 上的 GitHub 检查。

一次未复现的失败：同一套代码在前一个提交 `1ea69573` 上整组是 2194 passed、1 failed（`test_admin_unpublish_discard.py` 的 `test_草稿与下线文章永不对外__列表与上下篇里没有未公开文章`，本批没有改过这个测试）。单独复跑 3 次、连同排在它前面的 admin 测试文件复跑均通过，随后整组重跑通过。那次只保留了日志尾部，失败断言没有记下，原因未查明。

## TDD 与反证证据

### RED 与 GREEN（摘要）

| 内容 | RED | GREEN |
|---|---|---|
| 迁移与脱敏（245ed6d3） | 2 failed, 15 passed（缺迁移版本；`DETAIL` 未去掉） | 17 passed |
| 删除全部内容（ae338cdd） | 空实现上 20 failed, 1 passed（首轮含测试自身错误，修正后按预期原因失败：没有 leave 路由等） | 21 passed |
| 注销处理（7dd5b607） | 对空处理函数 3 failed, 26 passed；`confirm: 1` 返回 204（2 failed） | 52 passed |
| 保留并匿名（92778a8e） | 后端 8 failed, 22 passed；Vitest 5 failed | 后端 1104 passed；Vitest 2648 passed |
| 写请求互斥与清扫（964165f1） | 29 failed, 81 passed（写在前时账号编号残留；退出在前时写请求未被拒） | 184 passed |
| 导出（83b35c2f、cfa6f0ca） | 10 failed；同时持有两张图 `[3, 3] == [2, 2]` | 72 passed |
| 页面（b51084e5、df29ab5d） | 7 failed；评审修复 12 failed, 19 passed。e2e 文件写在组件之后，没有看到它失败 | Vitest 1927 passed；e2e 6 passed |
| 终审修复（71432477、67d93576） | 后端 6 failed, 92 passed；Vitest 7 failed | 单元 948、集成 132、Vitest 2602、e2e 7 passed |
| 搜索与相关文章署名（02be4f58） | 后端 `KeyError: 'author'` 5 处；Web 4 failed | 284 passed；Vitest 2703 passed |
| 注销后写作接口 401（93e48238） | `(403, 'not_author') == (401, 'unauthenticated')` | 见下一行 |
| 两处 401 边角（1ea69573） | 守卫查询间提交通知得 403；退出排在通知后得 204 | 单元 956；AL 92、AE 31、test_admin_access 43、test_reader_erasure 20、AR 26 passed |

第一次运行即通过的用例（行为本来就有，靠下面的变异证明能抓到错误）：订阅源与结构化数据的匿名署名、站点地图、点赞收藏的保存、一次通知清两边、任一边失败不提交（4 例，未另做变异）。

### 反证：归属条件放宽到包含空归属（均未提交）

临时把 `_written_by` 改成 `(column == user_id) | column.is_(None)`。

| 时点 | 结果 |
|---|---|
| Task 2 | `站长的内容不受退出与注销影响__退出` 失败 |
| Task 3 | 7 failed, 45 passed；改回后 52 passed（协调者重跑确认） |
| Task 3 另两种变异 | 去掉处理函数的跳过条件：5 failed；两处保护都去掉并放宽：15 failed, 37 passed |
| Task 4（含保留路径） | 4 failed, 26 passed；改回后 30 passed（协调者重跑确认） |
| 最终代码 67d93576（协调者跑） | 9 failed, 89 passed：AE `别人注销` ×3、`没有配置站长`；AL `删除后`、`归属写删除标记而不是置空`、`退出`、`保留退出`、`清扫不碰站长与保留的图片` |

在进入任何 SQL 前就返回或抛错的用例（空编号、标记值、站长通知、站长不能退出）不受这一变异影响，由上表第三行覆盖。

### 反证：两个清理的登记

临时注掉 `create_app` 里 `account_cleanups` 的一行，跑 AR `一次通知读者数据与作者内容都清`，再用编辑改回。

- 注掉 `erase_deleted_account`：`assert take_deletion_markers(rows) == [WRITER]` 处 `assert [] == [...]`，1 failed。
- 注掉 `account_cleanup(...)`：`assert secret not in repr(rows)` 失败，1 failed。
- 两行改回后通过。

### 其他变异证明

- 不在名单的账号：给 `account_cleanup` 加「不在名单就返回」，AE 1 failed, 30 passed；改回后 31 passed。
- `hold_membership` 里注掉查注销标记：AL `退出在前[*-注销]` 10 条失败。
- 删除点赞收藏（在 `remove_posts` 里临时删收藏行）：AR 5 failed；读者导出去掉「只连已发布」：3 条路径失败。
- 署名：订阅源、结构化数据、站点地图、搜索缓存各做过单行变异并失败（站点地图 `keepPublished=False` 一例在该变异下不失败，靠它的「之前存在」断言）。
- 清扫与导出：去掉 `aclose()` 内存不归还；「超过 30 天」条件换成 `False` 用例失败。

**导出与状态接口的两个隔离用例没有做变异证明（脚本因用整目录还原被拒绝）。** 用例已提交（92de98c7），正常运行通过。

## 评审记录

| 阶段 | 结论 |
|---|---|
| 规划评审（新上下文，共三轮） | 意见并入 design |
| Task 1–5 逐任务评审 | 通过；次要项在下一任务处理 |
| Task 6 | 1 项 Important（同时持有两张图），cfa6f0ca 修复并复审通过 |
| Task 7 | 3 项 Important（保留选项文案、加载时的次数上限、焦点），df29ab5d 修复并复审通过 |
| 整分支终审（新上下文） | 无 Critical；修 I1、I2、I4、I5、M1–M3（71432477、67d93576）；M4 为记录项；M5、M6 搁置；I3（合并 main）第二轮完成 |
| 合并 PR 30/33 与署名 | 无 Critical/Important |
| 读者数据并存 | 0 Critical/Important；两处 401 边角已修（1ea69573） |

过程中一条命令被自动模式拒绝（为做两个隔离用例的变异证明而用整目录还原），按任务书停下，该证明放弃，见上。

### 遗留问题（未改代码）

1. （已处理）匿名文章页的「关于作者」块：post-reading 增量原写「没有该块」，与代码和测试不符。按「凡写作者处都写已注销的作者」改增量为「只写这个名字、无链接与简介」，代码未改（Agent 自定）。
2. **读者不能单独取消已下架或已删除文章上的点赞收藏**（取消接口对未公开文章回 404，是 add-post-reactions 的既有行为），只能「删除我的数据」或注销账号；政策写的是「保存到本人取消」。需派活方决定。
3. 与删除同时到达的一次浏览，可能在删除后又写回一行阅读量（`add_view` 不锁文章）。只是一个数字，不含读者信息。
4. 已过守卫的请求可能在计数器清掉之后再记一次（导出次数等），账号编号在进程内存里最多再留 24 小时多 1 分钟。
5. `test_admin_access.py` `拒绝时不泄露内容是否存在` 的令牌在收集用例时签发、有效 15 分钟；整组跑得慢时会以 401 失败，单独跑通过。不是本批引入的行为。
6. 删除行的 `deleted_at`、图片的 `object_removed_at` 仍能看出退出时间；同一个月退出的人很少时，可据此猜到某个保留地址属于哪批记录。另外，注销时删除行的 `deleted_at` 与同一事务写入的注销标记时间相同，标记保留期内（以及数据库备份里）可把这些空行对回账号编号。
7. 某张图（不是第一张）永久缺失时，该账号每次导出都中途失败且计次；第一张缺失时页面一直提示存储「暂时」不可用。
8. 与退出重叠的新建请求可能回 409 `id_in_use`（提交后重读时行已被清理）。
9. 由受邀作者改配置为站长的账号，注销时其名下的作者行不处理，账号编号留在行里（规格要求站长通知不动作者内容）。
10. 页面：重新查看失败时仍写「没有导出成功」；390px 英文下站长的「New post」换行。
11. 下载中断只在本机 Chromium 经站点代理验证过；其他浏览器与线上 CDN、负载均衡未验证。
12. 人工验收：未做。

## 账号数据逐项核对

「删除」指退出选删除全部；「保留」指退出选保留匿名。

### 带账号编号的表与列

| 表.列 | 作者导出 | 读者导出 | 退出-删除 | 退出-保留 | 注销 |
|---|---|---|---|---|---|
| `posts.user_id` | 是，全部状态 | 否 | 清空内容，归属 `removed` | 已发布改 `departed`，其余同删除 | 同删除 |
| `post_working_copies.user_id` | 是，仅未删除 | 否 | 清空、版本归 1、置 `deleted_at`、`removed` | 已发布文章的换成线上版并改 `departed`，其余同删除 | 同删除 |
| `media.user_id` | 是，仅未删除 | 否 | `removed`、置 `deleted_at`，对象由清扫移走 | 被保留正文引用的改 `departed`，其余同删除 | 同删除 |
| `author_profiles.user_id` | `handle`、`name`、`bio` | 否 | 删行，地址入 `retired_handles` | 同左 | 同左 |
| `authors.user_id`（名单） | 否（只有编号与加入时间） | 否 | 删行 | 删行 | 删行 |
| `readers.user_id`（含昵称、昵称版本、`trusted`、`blocked_at`） | 否 | 昵称、是否被禁 | 不动 | 不动 | 删（含禁止记录） |
| `post_likes.user_id`（本人点的） | 否 | 是；未公开文章的地址与标题为空 | 不动，含给自己文章的 | 不动 | 删，含给自己已删文章的 |
| `post_favorites.user_id`（本人收藏的） | 否 | 同上 | 不动 | 不动 | 删 |
| 别人点在本人文章上的赞与收藏 | 否（别人的数据） | 进别人自己的导出 | 保存，不再公开 | 保留文章上的不变；被删文章上的保存、不公开 | 保存，不再公开 |
| `deleted_accounts.user_id` | 否 | 否 | 不写 | 不写 | 写账号编号与时间，满 1 天后清 |

### 进程内状态（重启即空）

| 状态 | 键 | 导出 | 退出 | 注销 |
|---|---|---|---|---|
| `export_counts`（作者导出，3 次/24 小时） | 账号编号；站长为空串 | 不需要 | 提交后忘掉该账号 | 提交后忘掉 |
| `export_rate`（读者导出，5 次/小时） | 账号编号 | 不需要 | 不动 | 提交后忘掉 |
| `reaction_minute_rate`、`reaction_daily_rate` | 账号编号 | 不需要 | 不动 | 提交后忘掉 |
| `account_counters` | 上面四个计数器的清单；每分钟清过期项 | - | - | - |
| `view_address_rate` | 读者网络地址，不按账号 | - | - | - |
| `view_dedupe` | 每日加盐的（地址、浏览器标识、文章）摘要 | - | - | - |
| `view_site_rate`、`search_rate`、`feed_rate`、`reader_traffic`、`reader_memory` | 无账号键 | - | - | - |
| `search_index` | （文章编号, `updated_at`），只缓存正文文本；署名每次现读 | - | 下一次搜索时清出被删文章 | 同左 |
| 验签公钥缓存 | 密钥编号 | - | - | - |
| `request.state.writer`、`request.state.reader` | 单次请求 | - | - | - |

### 锁与其他落点

| 落点 | 结论 |
|---|---|
| advisory lock `quota:posts:<账号>`、`quota:reader:<账号>` | 只以散列值存在于事务期间，不落盘；`quota:media`、`quota:agent-inbox` 无账号编号 |
| 配额与用量 | 没有用量表；草稿数、每日发布与上传由内容行现算，归属改写后不再计到该账号 |
| 点赞数 | 每次现数，不存计数；文章不公开即 404 |
| `GET /admin/me` 的 `backupScope`（账号编号散列） | 服务器不存；浏览器用它给本机备份分组 |
| 日志 | 任何应用日志都不含账号编号；数据库错误的 `DETAIL` 去掉 |
| 对象存储 | 对象键只有图片编号；收件箱只属站长 |

### 不含账号编号的表

`post_slugs`（保留，防地址复用）、`post_view_counts`（被删文章的行删掉，保留文章的不动，不进导出）、`retired_handles`（长期保留）。旧的账号类表（`users`、`auth_rate_limits`、`auth_verification_codes`、`legal_documents`）已由迁移 0005 删除。

## 数据清单：存什么、公开什么、记什么日志、保存多久

依据代码 `1ea69573` 与 `deploy/cfn`，靠读代码得出，没有查线上配置。仓库里没有隐私政策原文，逐条对照由协调方做。

### 作者数据

| 存什么 | 公开什么 | 保存多久 |
|---|---|---|
| 在用内容：文章、工作稿、图片、地址、资料、名单行、阅读量 | 已发布文章、被引用的图片、笔名、简介、主页 | 到作者删改、退出或注销 |
| 删除后：文章行（内部编号、时间、`unpublished`、标题摘要「已删除」、`removed`）；工作稿行（编号、版本 1、时间、`removed`）；图片行（编号、扩展名、宽高、字节数、时间含 `deleted_at` 与 `object_removed_at`、`removed`）；`post_slugs`（地址是作者起的文字，可能含个人信息） | 全部 404；地址不再分配 | 长期 |
| 删除后：资料行、名单行、阅读量行 | 无 | 立即删除 |
| 保留匿名：已发布文章、其工作稿（线上版副本）、引用的图片，归属 `departed` | 原样公开，署名「已注销的作者」，无链接 | 长期；目前只能改库下线 |
| `retired_handles`：地址与两个只到月的时间 | 不展示；主页 404 | 长期 |

### 图片对象与备份

- `media/`：在用与保留匿名的图片长期保留。
- 删除后：启动时、每小时、退出应答后移入 `trash/`；存储故障时一直重试。`trash/` 按 S3 生命周期 30 天过期（从进回收区起算）。删除超过 30 天、原件仍在而无法复制到回收区的，直接删原件。桶未开版本控制（以模板为准）。
- 数据库备份保留多久：**需另行核对**（数据库不由本仓库的模板创建；基线只要求自动备份不少于 7 天；最终快照与手工快照不随保留期过期）。备份里含删除前的内容与账号编号。

### 读者数据（含作者本人作为读者的）

| 存什么 | 公开什么 | 保存多久 |
|---|---|---|
| `readers`：账号编号、昵称、昵称版本、`trusted`、`blocked_at`、建立时间（不记最近活动时间） | 现在不公开任何一项 | 到本人删除自己的数据或注销；被禁止评论者自删后只留禁止记录，注销时删 |
| `post_likes`：账号编号、文章编号、时间 | 只公开已发布文章的点赞总数 | 到本人取消、删除自己的数据或注销账号。**不因文章下线或删除而删除**，只是不再公开 |
| `post_favorites`：同上 | 对任何其他人都不公开，不公开收藏数 | 同上 |
| `deleted_accounts`：账号编号与时间 | 不公开 | 至少 1 天；之后由启动时与每天一次的清理删除 |
| 进程内计数（见上表） | 不公开 | 最长 24 小时多 1 分钟或到重启；注销时即忘 |

取消单个点赞收藏只对已发布文章可用（遗留问题 2）。

### 导出

服务器不存 ZIP、不写临时文件；响应 `private, no-store`。作者 ZIP 含自己的文章、未发布修改、草稿、未删图片、资料，不含账号编号。读者 JSON 见上。下载后的文件由本人保管。

### 日志

| 日志 | 内容 | 保存多久 |
|---|---|---|
| `image object not moved: media/<图片编号>.<扩展名>`；`removed images: image not moved error=<类名>`；`removed images: pass failed error=<类名>` | 内部图片编号或异常类名 | 14 天 |
| `reader: id=<读者行内部编号> action=account_deleted`（PR 32） | 行删除后不指向任何人 | 14 天 |
| `deleted accounts: purge failed error=<类名>`；`rate limits: expiry failed error=<类名>` | 类名 | 14 天 |
| 访问日志（既有） | 方法、不带查询串的路径、状态、客户端地址字段；本批接口路径里没有账号编号 | 14 天 |

退出、导出、注销处理本身没有应用日志，不记请求体。共用负载均衡是否开访问日志不由本仓库决定，未核对。

### 浏览器本机

写作备份存在 `localStorage`（内容与按账号编号散列分组的键），到保存成功、本人丢弃或清浏览器数据为止；退出与注销都不删。账号编号是短数字串，散列可穷举还原。本批没有新增浏览器存储。

## 加锁次序与死锁分析

结论：登记次序与调换次序下，两个清理与写作、上传、点赞收藏请求之间没有互相等待的环，没有漏清路径。

一次注销通知（一个事务，`run_account_cleanups`）依次取得：

1. advisory lock `quota:reader:<账号>`
2. 本账号的点赞行、收藏行，再是读者行
3. 插入 `deleted_accounts`
4. 名单行 `FOR UPDATE`
5. 本账号文章的阅读量行、`posts`（不改主键，`FOR NO KEY UPDATE`）、工作稿、图片、资料、`retired_handles`、名单行

清理不取 `quota:posts:<账号>`、`quota:media`。退出写作只做 4、5；拿到锁后若没有名单行，先查注销标记，已注销的账号回 401（1ea69573）。

| 同时进行的请求 | 它的次序 | 为什么没有环 |
|---|---|---|
| 同一账号写文章、改资料 | 名单行 `FOR SHARE` → 工作稿 → `quota:posts` → posts、post_slugs | 第一把锁就是名单行，整个排队；从不要 1–3 的锁 |
| 同一账号传图、删图、恢复 | 名单行 `FOR SHARE` → `quota:media` → 图片行 | 同上；占着 `quota:media` 的别人不等本账号的锁 |
| 删图提交后的第二个事务 | 一行图片 | 持锁时不再等别的锁 |
| 同一账号点赞、收藏、取消 | `quota:reader` → 读者行 → 点赞行，外键对 posts 取 `FOR KEY SHARE` | 同一把首锁；调换次序时 `FOR KEY SHARE` 与 `FOR NO KEY UPDATE` 不冲突 |
| 别的账号点在正被删除的文章上 | 它自己的锁与行 | 清理不碰别人的行 |
| 同一账号删除自己的数据 | `quota:reader` → 点赞、收藏、读者行 | 与 1、2 同次序 |
| 另一位作者同时注销 | 各自的锁与行 | 行按 `user_id` 分开 |
| 站长写作、收稿箱 | 归属为空的行、`quota:agent-inbox`、`quota:media` | 清理不碰、不取 |
| 图片清扫 | 单行 `removed` 图片 | 清理只改归属是本账号的图片 |
| 阅读量计数 | 阅读量行 → 外键 `FOR KEY SHARE` | 与 posts 更新不冲突 |

单向等待（不成环）：

- 插入注销标记可能等每日清理删除同一账号的旧标记（重发通知时）；清理事务不再要别的锁。
- 另一位作者此时把笔名改成离开者的笔名，会在笔名唯一索引上等本次删除提交；它只持有自己的名单行与资料行，清理不需要。

漏清：写请求要么先拿到名单行锁、提交后被清理看到，要么在清理后被拒绝；读者写入在 advisory lock 之后再查标记。

理论例外：advisory lock 键是 32 位散列。`quota:reader:<账号>` 若恰与 `quota:media` 或 `quota:posts:<账号>` 相同，可能与同账号的上传或写文章请求互等。概率约 2^-32；PostgreSQL 中止其中一个，通知回 500 后重发即完成。接受。

过程记录：曾按后来作废的做法删别人的点赞收藏，「互相点过赞的两位作者同时注销」实测 `DeadlockDetected`。以后若改成随文章删除，必须重做加锁。

## OpenSpec Verify

时间：2027-01-01 13:15（CST）之后。代码提交：`3db46012`（与 PR 35 的 head 一致）。新上下文：是（复查者没有参与实现）。

### 结论

| 维度 | 状态 |
|---|---|
| Completeness | 任务 13/14；增量要求全部找到实现 |
| Correctness | 增量要求与 Scenario 均有实现与测试，未发现与规格不符 |
| Coherence | 设计决定 D1–D32 抽查一致，分层与目录沿用既有写法 |

CRITICAL 1，WARNING 0，SUGGESTION 2。

### CRITICAL

1. `tasks.md:20` 任务 3.3 未勾选（流程项，不是代码缺陷）。它等的是 PR 上的整套检查：本次查到 `3db46012` 上 `check`、`make-check`、`e2e`、`security` 均为 SUCCESS。最小修法：把这一结果写入 Implementation Evidence 并勾选 3.3。处理结论：**已处理**。结果写入「Implementation Evidence」的「PR 上的整套检查」，3.3 已勾选。

### WARNING

无。

### SUGGESTION

1. 导出次数是从第一次起算的固定 24 小时窗口（`apps/api/app/core/quota/__init__.py:77` 起，`content/author_data/service.py:127,139`），不是滑动窗口：窗口交界前后任意 24 小时内最多可到 5 次。最小修法：在 design D8 写明「固定窗口」；若要严格「任意 24 小时 3 次」，改为记每次时间。处理结论：**写明，不改代码**。design D8 写明固定窗口；author-data 增量的「导出自己的内容」措辞改准。页面文案「每 24 小时最多 3 次」未改。
2. 注销时删除行的 `deleted_at`（`content/author_data/repositories.py:121,134` 的 `now()`）与同一事务写的注销标记时间相同，标记保留期内（以及数据库备份里）可把这些空行对回账号编号。规格只要求这些行不含账号编号，已满足。最小修法：在遗留问题 6 补记这一点。处理结论：**记入遗留问题 6，不改代码**。

### 取证（本次自己运行，均在本机）

| 命令（`apps/api` 下为 `uv run pytest -q`） | 结果 |
|---|---|
| `test_author_leave.py`、`test_account_events.py`、`test_author_export.py`、`test_author_and_reader.py` | 158 passed |
| `tests/unit` 与订阅源、搜索、相关文章、列表、详情、迁移、写作权限、归属隔离、存储、作者资料、投稿等 12 组集成测试文件 | 1485 passed |
| `pnpm --dir apps/web exec vitest run author-data post-authoring post-reading post-listing post-search app lib next-config` | 2730 passed |
| PR 35 的 GitHub 检查（`gh pr view 35`） | 四项 SUCCESS（本机没有跑整套与 e2e） |

### 反证（均用编辑改、编辑改回；改回后 `git status` 干净）

- 归属条件放宽到包含空归属，**一次只放宽一条语句**（`_written_by` 的 14 处调用），跑 `test_author_leave.py` 与 `test_account_events.py`（`-x`）：9 处各自被测试抓到；5 处单独放宽不失败（`keep_published` 的工作稿更新、在用图片查询、图片归属更新，`record_object_removed`，`delete_member`）。读代码判断这 5 处单独放宽不改变行为：另有只限本账号或删除标记的条件兜着，`authors.user_id` 非空。其中图片查询与图片归属更新两处**同时**放宽，`保留退出` 失败（1 failed, 122 passed）。
- 去掉 `account_cleanup` 对站长账号的跳过：AE `站长账号的通知` 失败（1 failed, 30 passed）。
- 导出的归属过滤改成恒真：9 failed, 99 passed，含两个导出接口的隔离用例。上文「两个隔离用例没有做变异证明」一项就此补上。

### 重点项核对

| 项 | 结论 |
|---|---|
| 站长内容（含没配置站长、账号编号为空） | 不受影响；见反证与 `账号编号为空`、`没有配置站长` |
| 注销通知 | 两个清理同一事务，提交后才 204；不在名单的账号照常清理；未发现与写作、点赞请求互等的环（读代码 + 并发用例） |
| 资料行、保留地址、停用的 `updated_at` | 资料行两条路径都删；`retired_handles` 无账号编号；迁移不动 `author_profiles`，旧代码所用的列仍在 |
| 浏览器备份、日志 | 退出与注销路径不删备份；新增日志只有图片编号与异常类名 |
| 删除后的点赞收藏 | 保留、不公开 |
| 匿名署名（列表、文章页、搜索、相关、订阅源、结构化数据、站点地图） | 一致，无链接 |
| 迁移 | `0016` 接 `0015`；origin/main（本地引用）最新为 `0015`；只加表与可空列 |
| 公开仓库 | 对分支改动、提交说明与 PR 标题正文扫邮箱、本机路径、密钥、12 位账号编号、花费：未发现真实值 |

## Baseline Compliance

核对提交 `3db46012`。

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch §2 常用命令 | GitHub `check`、`make-check`、`e2e` SUCCESS | 符合 |
| arch §3 分层与依赖 | 路由只调服务，SQL 在 repositories，`core` 不依赖 `content`；分层单元测试在本次单元组内通过 | 符合 |
| arch §3 个人数据与登记 | 导出与注销覆盖带 `user_id` 的作者表，测试守住表清单 | 符合 |
| arch §3 时间列与删除登记 | D10（长期保留主页地址）、D11（停用 `updated_at`） | 已记录的偏离 |
| arch §3 接口约定 | `/api/v1/admin/` 下；`private, no-store`；错误为 problem+json | 符合 |
| arch §3 迁移 | 只扩展 | 符合 |
| arch §4 编码与日志 | lint 与类型检查随 `make-check` 通过；不记账号编号；注释写原因 | 符合 |
| arch §5 测试 | 连真实 PostgreSQL | 符合 |
| design §5、§10 令牌与组件 | 只改了一处选择器，没有写死的颜色尺寸；危险样式在发送中不再显示为可用 | 符合 |
| design §6 状态 | 删除为单选加勾选两步并写明后果与 30 天；取消靠页头「回到文章列表」，没有单独的取消按钮；次数用完写明已用与恢复时间；加载超过 1 秒显示文字，与既有写作页一致 | 符合 |
| design §7、§8 | 受邀作者页 320px、axe（浅色与深色）有 e2e 并在 GitHub 通过；焦点有 Vitest | 符合 |
| design §9 文案 | 中英两套，无感叹号 | 符合 |
| 未验证 | 字号放大到 200%；`../../.superpowers/shots/` 只有站长视图，受邀作者的退出区没有截图 | 未验证 |

## Human Acceptance

未做。
