# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

路线图见 `add-post-ownership` design R1–R11（本批是第 2 批）。第 1 批之后 `posts.user_id` 空值代表站长。作者名单表 `authors` 只有账号编号。公开接口没有作者字段；`AuthorCard.tsx` 写死「curry」。

## 前置与撞车点（2026-12-31 只读查看）

实施前置：`add-post-ownership`、`add-post-language`、`add-post-sharing` 都已合入 main。语言分支（e9507e6）未合并；分享分支（d39fd55）叠在语言上，任务 1.x 完成、2–5 未做、有未提交文件。

| 文件 | 语言 / 分享改了什么 | 本批怎么办 |
|---|---|---|
| `content/schemas.py`、`services.py`、`repositories.py` | 语言加 `language` 字段与筛选 | 在其上加 `author`；不改语言字段 |
| `post-listing/PostList.tsx`、`post-reading/ArticleView.tsx`、`Article.tsx` | 语言加 `lang` 属性 | 署名放元信息行；笔名不翻译 |
| `app/posts/[slug]/page.tsx` | 分享将加 metadata 与 JSON-LD | 本批不改它；结构化数据在 add-author-bylines |
| `lib/i18n/messages.ts`、`openapi.json`、`api-client` | 两者都改 | 文案追加；生成物 `make api-client` 重新生成 |
| 迁移头 | 语言占 `0010`，第 1 批接其后 | 用占位符，apply 时接单一头 |
| `post.module.css` | `update-text-block-wrap` | 合并时手工合 |

本批不改语言、分享的增量改过的任何需求。

## Goals / Non-Goals

**Goals:** 读者看得到署名与作者主页；只有站长时首页与现在几乎一样。
**Non-Goals:** 邀请、停用、退出、搜索 / 订阅源 / SEO 署名。

## Decisions

除注明外均为 **Agent 自定**。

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
| prod BR-1 / AC-1 | 作者页与计数只含已发布 | 否 |
| prod BR-7 / BR-9 | 账号编号不公开 | 否 |
| prod AC-2、AC-6 | 资料接口 401/403；空与错误状态 | 否 |
| prod BR-8 / AC-5 | 第 5 批 | **偏离**（同上） |
| prod AC-3、AC-4 | 无外部依赖与成本 | 不适用 |
| prod §3 | `author-profile` 补进能力地图 | 否 |

## Risks / Trade-offs

- [分享分支仍在变] → 实施时以合入后的代码为准。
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

## 规划评审

2026-12-31，新上下文只读子代理评审一轮（未改文件）。条目编号为评审报告内编号；改后未复审。

- W11 列表与详情接口缺规格改动：已补两条 MODIFIED（语言、分享批若也改这两条，归档时需合并）。
- S5 零宽字符仿冒笔名：已写进计划 Task 5。
