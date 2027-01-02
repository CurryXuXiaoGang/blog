# Design

## Context

点赞与收藏已发布，开关 `REACTIONS_ENABLED` 默认 `false`。本分支叠在 update-enable-view-count 之上。

## Goals / Non-Goals

**Goals:** 备好打开点赞收藏的改动。
**Non-Goals:** 改应用代码；update-reaction-requests（单独的 change）。

## Decisions

- **D1 在应用栈模板后端容器 `Environment` 里写 `REACTIONS_ENABLED: 'true'`** —— 备选：加参数 —— 部署手册规定 —— 人确认（任务书）。
- **D2 PR 保持草稿、不合并，叠在阅读量分支上；先合阅读量，再把本 PR 改为指向 `main`** —— 备选：并行两个指向 `main` 的 PR（同一处文件会冲突）—— 协调者决定（2027-01-02）；合并次序写法：Agent 自定。
- **D3 合并条件**：update-reaction-requests（PR 57）合并且发布成功；部署手册「打开前」各条。curryxu主页 已核对本改动（`123a7271`），主人同意合并（待办 148，2027-01-02）—— 协调者决定、人确认。
- **D4 本 change 暂不归档** —— 备选：现在归档（主规格会先写成“线上已打开”）—— 合并条件未满足 —— Agent 自定。
- **D5 沿用点赞数首读失败静默的偏离，不改应用代码** —— 备选：补加载与重试 —— 原理由含“开关开着时首读失败要刷新才出现”的代价，打开后生效，**须主人复看** —— Agent 自定。
- **D6 update-reaction-requests 会删改写接口路径** —— 合并本 PR 前先合最新 `main`，按新接口改部署手册与 Test Strategy，重跑开关关闭的测试与端到端；它有意保留带文章地址的读取接口（`GET /me/posts/{slug}`、`GET /posts/{slug}/likes`），打开后生效，交 curryxu主页 核对时说明 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 基础设施与配置 | 任务定义环境变量 | 沿用已批准偏离 |
| arch.md §2、§5 | 模板断言先红后绿；行为由既有测试证明 | 否 |
| arch.md §3 个人数据 | 导出、删除、注销清理已实现且不受开关控制 | 否 |
| arch.md §8 发布 | 合并即发布，本 PR 不合并 | 否 |
| prod.md BR-13、AC-7 | 文字已有中英两套，两种语言截图 | 否 |
| design.md §6 加载与错误状态 | 第一次读点赞数时没有加载提示，失败时什么都不显示也没有重试（add-post-reactions design 的既有做法，理由是开关关着） | **偏离基线：design.md §6**，见 D5 |
| design.md 其余条款 | 无新界面 | 否 |

## Risks / Trade-offs

- [旧写接口路径带文章地址，访问日志连 IP 记下] → 排在 PR 57 发布成功之后合并；打开以后不回滚到它之前的镜像。
- [打开后回滚到没有读者数据清理的版本会漏删] → 部署手册禁止。

## Migration Plan

合并即发布，排在 PR 57 发布成功之后。撤销：删掉该环境变量并发布，接口全部 404；已存数据保留，导出、删除与注销清理照常。

## Test Strategy

| Scenario | 证明 |
|---|---|
| 发布后登录账号能用 | `assert_templates.py` 环境变量完整集合；既有 e2e `post-reactions.spec.ts` |
| 撤掉配置后接口不存在 | 既有 pytest `test_默认关闭__404且不写库`（含单独取消点赞与收藏）与 `test_下线记录_开关关闭404`（`POST /me/offline-reactions/cancel`），均在 `apps/api/tests/integration/test_reactions.py` |

## Open Questions

无。
