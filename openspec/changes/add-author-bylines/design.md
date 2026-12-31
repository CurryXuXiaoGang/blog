# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

2026-12-31 写的规划早于现在的 main。2027-01-01 按 6dcf1545 对齐：

- 作者资料有开关 `AUTHOR_PROFILES_ENABLED`，默认关、线上关（add-author-profiles D12）。规划原来没提。
- `PostSummary.author: Byline | None` 已有；关闭或没有资料时都是 null，站点单看它分不出两种情况。
- 订阅源、站点地图已实现（`content/feeds/service.py`，`author_of()` 恒返回 curry）；`feeds`、`seo-metadata` 主规格已存在，本 change 的增量按它们重写。
- 作者主页的标题、简介、canonical 已实现（`app/authors/[handle]/page.tsx`），只缺规格与测试。
- main 里还没有「已注销」的概念（`add-author-data-rights` 未合入）。

## Goals / Non-Goals

**Goals:** 开关开启时各公开出口署名一致；关闭时一字不差。
**Non-Goals:** 订阅源 title、subtitle 不改；不打开开关；匿名署名。

## Decisions

除注明外均为 **Agent 自定**。本批规划的取舍：按主人 2027-01-01 过夜授权，协调者决定。

- **D1 拆成独立 change** —— 备选：并入第 2 批 —— 超 3 个能力 —— sdd-standard §2。
- **D2 笔名跟着每次请求的已发布清单查询一起连表读出，不进正文缓存和匹配字段** —— 备选：缓存进索引（改笔名不改 `posts.updated_at`，缓存不会过期）；出结果后再查一次（多借一次数据库连接）。连表不增加查询次数 —— arch §3。
- **D3 开关开启且归属账号没有资料：订阅源作者写「curryxu」（Atom 要求有作者），JSON-LD 省略 author，搜索与相关文章不署名**。
- **D4 订阅源副标题保持「curry 的博客」** —— 站点仍是 curry 的博客。
- **D5 开关关闭时一切照旧**：订阅源与 JSON-LD 仍写 curry，站点地图不列作者主页；搜索与相关接口不带 `author` 键（不是 null），响应字节与现在相同 —— 备选：像文章列表那样给 null（多出字节）—— 任务书要求。
- **D6 文章详情接口加 `unsigned: true`，只在开启且没有资料时出现** —— 站点据此省略 JSON-LD author，否则照旧写 curry —— 备选：站点也读开关（两处可能不一致，add-author-profiles D12 否决过）；关闭时改成不带 author 键（改了现有接口输出）。
- **D7 搜索结果与相关文章的笔名是指向作者主页的次要链接，`.tap-target`，样式沿用列表署名** —— 与首页列表一致 —— docs/baseline/design.md §5、§7。
- **D8 笔名不设 `lang`，且放在文章语言标注之外** —— 照作者主页与列表的现有做法。
- **D9 订阅源作者只给名字，不给主页地址** —— 任务书要的是笔名；现有条目也只有名字。
- **D10 笔名清掉 XML 不允许的字符后为空时，订阅源写「curryxu」** —— Atom 的 author 名字不该是空的。
- **D11 作者主页元信息沿用现有实现与现有文案**「{笔名} 发布的文章。」—— 备选：原规划的「{笔名}的文章」—— 有冲突以现在的代码为准（任务书）。
- **D12 匿名（已注销）署名不在本批** —— main 里还没有这个概念；`add-author-data-rights` 后合入时要让订阅源、JSON-LD、搜索、相关文章把匿名文章写成「已注销的作者」；若它先合入，本批在合并时补。
- **D13 计划生成前不停下** —— 任务书要求。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2 | `make check`、`make e2e` | 否 |
| arch §3 分层 | SQL 只在 repositories | 否 |
| arch §3 接口 | 只新增可缺省字段；XML 端点缓存与限流不变；客户端重新生成 | 否 |
| arch §5 | 真实 PostgreSQL；草稿不进 feed、sitemap 的测试沿用 | 否 |
| arch §6 | 不加客户端代码；文章页首屏脚本改前改后各量一次（≤153600 B） | 否 |
| arch §7、§10 | 不公开账号编号；无迁移 | 否 |
| docs/baseline/design.md §2、§5、§7、§8 | 元信息样式与现有令牌，44px，320px | 否 |
| prod BR-1 / AC-1 | 只含已发布；作者页条目只给有已发布文章者 | 否 |
| prod BR-7、BR-9 | 只公开笔名与主页地址 | 否 |
| prod AC-2、AC-4、AC-5 | 无登录功能、成本与新个人数据 | 不适用 |
| prod AC-3、AC-6 | 读取失败沿用现有场景 | 否 |

## Risks / Trade-offs

- [开关打开后订阅阅读器里旧条目的作者名变化] 条目 id 不变，不会重复推送。
- [无资料的账号] 第 6 批邀请开门前不会出现别的作者。
- [与 add-author-data-rights 的先后] 见 D12。

## Migration Plan

无数据迁移。回滚换镜像即可：新增字段可缺省。

## Test Strategy

每处开关关、开各一组。

| Scenario | 层 |
|---|---|
| 搜索、相关接口、订阅源、站点地图、详情 unsigned 各场景 | 后端集成 |
| 结果与相关文章署名显示、JSON-LD、作者页元信息 | Vitest |
| 经站点取 XML、页头、署名链接尺寸、首屏脚本体积 | Playwright（开关开启）|

## Open Questions

无。

## 批准状态

**G1 未批准。** 主人批准过多人写作的方向（待办 114 的 e3482）。本批规划确认与取舍：按主人 2027-01-01 过夜授权，协调者决定。可在新政策前合并。

## 规划评审

第一轮 2026-12-31（规划阶段），W3、S1 写进计划；改后未复审。

第二轮 2027-01-01（实施前）：新上下文只读子代理对照 6dcf1545 评审，未改文件；改后未复审。

| 编号 | 问题 | 处理 |
|---|---|---|
| C1 | 单元测试用定长元组伪造版本查询，未列入计划 | 接受：Task 1 |
| C2 | 认为 pydantic 没有 `exclude_if` | 不成立：2.14.4 上实测可用 |
| W1 | 测试引用 `authorName` | 接受：Task 3 |
| W2 | 404 作者页的 noindex 由谁加 | 不改实现（Next 对 404 自动加），Task 3 用 e2e 断言 |
| W3、W4 | 订阅源循环解包与关闭态的现有测试 | 接受：Task 2 |
| S1、S2 | 现有测试仍适用 | 无需改动 |
