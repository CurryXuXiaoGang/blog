# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

路线图见 `add-post-ownership` design R1–R11（本批是第 2 批）。第 1 批之后 `posts.user_id` 空值代表站长。作者名单表 `authors` 只有账号编号。公开接口没有作者字段；`AuthorCard.tsx` 写死「curry」。

## 前置与撞车点（2026-12-31 只读查看）

（下表写于语言、分享合入之前，保留作记录。）2026-12-31 实施时：`add-post-language`、`add-post-sharing` 已在 main；**依赖第 1 批 `add-post-ownership`（草稿 PR #26，本分支自 f715630 切出）**：用它的 `Writer` / `current_writer`、`posts.user_id` 空值约定、`authors` 名单与隔离登记表。第 1 批合并前本批不能合并。

| 文件 | 语言 / 分享改了什么 | 本批怎么办 |
|---|---|---|
| `content/schemas.py`、`services.py`、`repositories.py` | 语言加 `language` 字段与筛选 | 在其上加 `author`；不改语言字段 |
| `post-listing/PostList.tsx`、`post-reading/ArticleView.tsx`、`Article.tsx` | 语言加 `lang` 属性 | 署名放元信息行；笔名不翻译 |
| `app/posts/[slug]/page.tsx` | 分享将加 metadata 与 JSON-LD | 本批不改它；结构化数据在 add-author-bylines |
| `lib/i18n/messages.ts`、`openapi.json`、`api-client` | 两者都改 | 文案追加；生成物 `make api-client` 重新生成 |
| 迁移头 | 语言占 `0010`，第 1 批占 `0011` | 本批原为 `0012`；依赖分支并入 main 后它的归属迁移改成 `0012`，本批改为 `0013` |
| `post.module.css` | `update-text-block-wrap` | 合并时手工合 |

本批不改语言、分享的增量改过的任何需求。

## Goals / Non-Goals

**Goals:** 读者看得到署名与作者主页；只有站长时首页与现在几乎一样。
**Non-Goals:** 邀请、停用、退出、搜索 / 订阅源 / SEO 署名。

## Decisions

除注明外均为 **Agent 自定**。任务书（2026-12-31）：本批规划里的取舍按推荐做，一律视为**协调者决定，待主人确认**；不代表主人批准了 G1。

- **D1 新表 `author_profiles(id uuid, user_id text null, handle, name, bio)`，`user_id` 空值代表站长（唯一索引 NULLS NOT DISTINCT）；迁移插入站长行 curry / curry / 空** —— 备选：给 `authors` 加列（站长不在该表）—— 与第 1 批归属约定一致 —— Agent 自定 —— **偏离基线：arch.md §3**（`user_id` 可空，理由同第 1 批 D1）。
- **D2 位置：`content/authors/`**（router → service → repository）—— 公开资料是内容；`core` 只留准入名单 —— Agent 自定 —— arch.md §3。
- **D3 接口**：`GET /api/v1/authors`、`GET /api/v1/authors/{handle}`、文章列表加 `author=<handle>`；`PostSummary.author: {name, handle} | null`；写作侧 `GET/PUT /api/v1/admin/profile` —— Agent 自定 —— arch.md §3 接口约定。
- **D4 主页地址格式 `[a-z0-9-]{2,30}`，全站唯一、定下不改** —— R3 —— Agent 自定。
- **D5 笔名唯一（不分大小写）并保留「已注销的作者」** —— 防冒充站长或占用匿名署名 —— Agent 自定。
- **D6 首页：一位作者时卡片不变，两位以上换列表** —— 备选：总是换 —— R3「只有站长时与现在几乎一样」—— Agent 自定。
- **D7 有资料、无文章的主页是 200 空状态** —— 样图 `author-empty.html` —— Agent 自定。
- **D8 写作页加「我的主页」资料表单（/write/profile）** —— 备选：只能接受邀请时填一次 —— 站长也需要一个改的地方 —— Agent 自定；样图 `profile.html`（本次补）。
- **D9 邀请前没有资料的账号不显示署名** —— 资料由第 6 批接受邀请时建立 —— Agent 自定。
- **D11 站点代理把 `/authors/<主页地址>/` 按文章页同样处理（保留斜杠、不存在 404、读不到 503）** —— 备选：地址不带斜杠 —— R3 写的是带斜杠；代理否则会 308 去掉 —— Agent 自定。
- **D12 功能开关 `AUTHOR_PROFILES_ENABLED`，默认关** —— app 栈参数 `AuthorProfilesEnabled`（默认 `'false'`），`release.sh` 每次显式传模板默认值；打开 = 改默认值发一个 PR。关闭时：迁移照跑（建表、站长行）；`/api/v1/authors*` 404；文章列表与详情的 `author` 为 null，`author=` 得空列表；`/api/v1/admin/profile` 在两步验证与名单检查之后 404 `profiles_off`；代理对 `/authors/…` 照常问接口，因而 404；首页卡片、列表、文章页、写作页、编辑页与现在一致（不显示署名、入口和说明）。站点容器不需要单独的开关 —— 备选：站点与后端各一个变量（两处可能不一致）—— 协调者决定（要有开关且默认关），做法 Agent 自定。**打开前 curryxu主页 对照隐私政策核对读者与作者两面。**
- **D13 `PUT /api/v1/admin/profile` 只改已有资料，没有则 404 `profile_missing`，不新建** —— 备选：没有就建 —— 清理处理上线前资料表里只能有站长一行（见下文回滚一节）—— Agent 自定。
- **D14 笔名拒绝控制与格式字符（Unicode Cc、Cf，含零宽字符），code `name_invalid`** —— 防仿冒站长 —— Agent 自定。
- **D15 预览不显示署名；简介不设 `lang`；署名链接在列表用 `.tap-target`、文章页用 44px 实盒** —— Agent 自定（Task 3）。
- **D16 笔名另拒绝 Cs/Zl/Zp（`name_invalid`）；简介拒绝 Cc/Cs/Zl/Zp（`bio_invalid`），允许 Cf（组合表情需要）** —— Agent 自定（Task 5）。
- **D17 笔名里连续的空白存成一个空格** —— 网页会把它们显示成一个，否则能仿出别人的笔名或保留名 —— Agent 自定（Task 5）。
- **D18 笔名另拒绝看不见的非格式字符（U+034F、U+115F–1160、U+17B4–17B5、U+180B–180F、U+3164、U+FE00–FE0F、U+FFA0、U+E0000–E0FFF），并先做 NFC 归一** —— 防看起来一样的仿冒；代价：带 U+FE0F 的表情、汉字异体选择符不能用在笔名里（简介不受限）—— Agent 自定（Task 5 评审后）。
- **D19 作者主页与首页卡片的细节**：少斜杠用 301（带 `no-cache`）；读不到作者时页面标题用「作者」，描述有简介用简介；两位以上作者时卡片不再单列站长大名；只有一位作者时（即使不是站长）卡片保持原文案、名字链到其主页（按规格）；文章页署名与卡片名字链接的点击区域做到高 44px、宽至少 48px，让点击区域测量在亚像素边缘也达标 —— Agent 自定（Task 4）。
- **D20 资料页细节**：开关关闭时 `/write/profile` 显示「页面不存在」但状态码是 200（写作页外壳不知道开关，D12）—— **偏离 docs/baseline/design.md §6「状态码与页面一致」**，仅作者本人可见；没有资料时显示「还没有作者资料」；资料读取失败时不给入口；点按钮保存，不自动保存；编辑页说明放在正文框下方，晚到不挪动输入框 —— Agent 自定（Task 6）。
- **D10 规划写在 `CurryXuXiaoGang/plan-multi-author` 分支，生成计划前不停下** —— 任务书要求 —— 人确认（任务书）—— CLAUDE.md 硬性规则 4、lifecycle。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1、§2 | 零新依赖；`make check`、`make e2e` | 否 |
| arch §3 分层与接口 | `content/authors` 三层；列表分页默认 10 | 否 |
| arch §3 个人数据 | 资料表带 `user_id` 与索引，写入按本人 | **偏离**：D1 可空；导出与注销登记在第 5 批（第 6 批开门前完成，在此之前表里只有站长） |
| arch §5 | 隔离与公开字段用真实 PostgreSQL | 否 |
| arch §6 | 服务端渲染，无新增客户端脚本（资料表单除外） | 否 |
| arch §7 | 公开接口不读 Cookie | 否 |
| arch §10 | 见 proposal Impact | 否 |
| docs/baseline/design.md §5 文章卡片「只有一个主要链接目标」 | 标题是主链接，笔名是次要链接 | 否 |
| docs/baseline/design.md §2、§7–§9 | 令牌、44px、320px、axe、中英文案 | 否 |
| docs/baseline/design.md §6 状态码与页面一致 | 公开页面一致 | **偏离**：D20，开关关闭时 `/write/profile` 返回 200 的「页面不存在」 |
| arch §3 列表接口分页 | `GET /api/v1/authors` 不分页：名单上限 20 人 | **偏离**（Agent 自定） |
| prod BR-1 / AC-1 | 作者页与计数只含已发布 | 否 |
| prod BR-7 / BR-9 | 账号编号不公开 | 否 |
| prod AC-2、AC-6 | 资料接口 401/403；空与错误状态 | 否 |
| prod BR-8 / AC-5 | 第 5 批 | **偏离**（同上） |
| prod AC-3、AC-4 | 无外部依赖与成本 | 不适用 |
| prod §3 | `author-profile` 补进能力地图 | 否 |
| seo-metadata / feeds | 作者主页不进 sitemap；订阅源 `author_of()` 仍写 curry | **已知缺口**：在 `add-author-bylines` 补，邀请开门（第 6 批）前完成；在此之前作者只有站长 |

## Risks / Trade-offs

- [形近字符仿冒笔名] 全角字母、其他文种里长得像拉丁字母的字符仍能通过（D14、D18 只管看不见的字符与组合形式）；邀请开门（第 6 批）前由站长决定是否做归一化。
- [关闭时编辑页仍可能出现说明句] 资料接口超时或 5xx 时浏览器分不清开关状态，按「读不出来」显示说明（文字属实、只有作者可见、自动保存照常）。接受。
- [改名后署名不一致] 订阅源与文章页 JSON-LD 仍写 curry；站长在 `add-author-bylines` 上线前不要改笔名。打开开关前处理。
- [邀请开门（第 6 批）前要补] 看起来空白的笔名仍能通过（U+2800、未分配字符、单独的组合符）；资料页保存前不核对是否还是载入时的账号，两个账号或两个标签页会互相覆盖；`update_profile` 改到 0 行也算成功（第 5 批删资料时处理）。
- [开关打开前页面行为未在生产验证] → 打开后按 Workflow follow-up 核对。
- [笔名与账号昵称不同造成认知差] → 资料页写明「公开显示的是笔名」。
- [回滚] → 旧代码忽略新表。

## Migration Plan

只扩展：一张表、两个唯一索引、一行站长资料。回滚换镜像、不降库。接口只新增字段。

## Test Strategy

| Scenario | 层 |
|---|---|
| 公开接口不带账号信息、只列本人已发布、404、资料校验与权限 | 后端集成 |
| 站长初始资料 | 迁移测试 + 集成 |
| 列表与文章页署名、首页卡片三种、空与读取失败、编辑页说明 | Vitest |
| 署名链接尺寸、320px、axe、作者主页走通 | Playwright |

## Open Questions

无。

## 账号编号的发布与回滚（协调方要求，2026-12-31）

本批的作者资料带账号编号列，但第 6 批开门前只有站长一行（账号编号为空）。清理处理在 `add-author-data-rights`，它上线并换掉旧任务之前不得往资料表加别人。

1. 带清理处理的版本先发布且功能关着，旧任务全部换掉后再打开。
2. 功能打开后不得回滚到没有清理处理的版本。
3. 登录服务无法重发注销通知（博客返回 2xx 即删除，不记是谁）。漏删只能人工对照：博客库里有、登录库 `users` 表里没有的账号编号。此办法未演练。
4. curryxu主页 确认 401 之前不打开；打开前它会核对以上几条。

## 批准状态

**G1 未批准。** 主人 2026-12-31 批准的只是整体方向：邀请制、先发后审加举报下架、注销默认删除可改选保留匿名、邀请开门前先做完注销通知和新政策。本批可在新政策上线前合并（不新增读者数据）。

2027-01-01 更新：规划确认与归档「按主人 2027-01-01 过夜授权，协调者决定」（任务书末节）。合并由协调者执行；功能开关保持关闭，打开前仍要 curryxu主页 对照隐私政策核对。

## 规划评审

第一轮（规划阶段，2026-12-31）：新上下文只读子代理；改后未复审。

- W11 列表与详情接口缺规格改动：已补两条 MODIFIED。
- S5 零宽字符仿冒笔名：写进计划 Task 5。

第二轮（实施前，2026-12-31）：新上下文只读子代理对照 f715630 的代码评审，未改文件。

| 编号 | 问题 | 处理 |
|---|---|---|
| M1 | 没有功能开关 | 接受：D12，规格加「作者资料功能开关」。评审建议「关闭时左连接自然得 null」不成立（站长行在迁移时就有），改为由开关决定是否带署名 |
| M2 | 资料表未登记注销清理 | 不在本批做，维持规划的偏离：导出与注销在第 5 批；D13 保证此前表里只有站长（账号编号为空）。**待主人确认** |
| M3 | 订阅源署名仍写 curry | 记为已知缺口（Baseline Compliance），`add-author-bylines` 修 |
| S1 | 代理要在通用 308 之前处理 /authors/ | 接受，Task 4 |
| S2 | PUT 是否新建资料 | 定为不新建（D13） |
| S3 | 重名要按约束名识别 | 接受，Task 5 |
| S4 | 账号编号进日志 | 接受：`content/authors` 不写日志，接口测试扫描响应正文 |
| S5 | 迁移头过时 | 接受：0012 |
| S6 | 无资料或关闭时不显示入口 | 接受，Task 6 |
| S7 | 首页读作者列表的超时 | 与文章列表并行，沿用 `apiOptions()` 的 3 秒超时，失败按 null |
| W1 | sitemap | 记为已知缺口 |
| W2 | 作者接口的缓存与跨域 | `cached_json`（no-cache + ETag），不开跨域 |
| W3 | /write/profile 的 frame-ancestors | 计划 Task 6 已含 |
| W4、W5 | 搜索与相关文章不署名；主页地址由第 6 批写入、本批 check 约束兜底 | 无需改动 |

gate-apply：x-baseline-rev 106265f 之后基线有改动（第 1 批的多作者角色与术语、代码块换行），与本批一致，规划不因此修订（Agent 自定）。
