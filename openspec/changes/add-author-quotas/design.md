# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

第 3 批。`media/service.py` 里 `TOTAL_LIMIT_BYTES`、`DAILY_LIMIT` 是全站常量，`lock_quota("media")` 一把锁（提交前不放）。第 1 批 D8 有意保持全站。依赖只有第 1 批；与第 2、4 批可并行。本分支从依赖分支 `feature/add-post-ownership`（草稿 PR #26，f715630，已含 main 5f38ed0）切出，不等它合入 main；依赖合并后并入 main 再跑全套。撞车点：`media/{service,repositories}.py`（第 5 批）、`admin_service.py`（第 4、5 批）、写作列表页。

## Goals / Non-Goals

**Goals:** 一个作者用不掉别人的份；站长上限不变。
**Non-Goals:** 可配置额度、读者流量上限。

## Decisions

- **D1 上限数字取路线图 R6** —— Agent 自定（主人未单独确认数字）—— BR-11。
- **D2 图片仍用同一把全局锁 `media`** —— 备选：按账号锁 —— 全站 5 GB 需要全局串行；人数 ≤ 21 —— Agent 自定 —— arch.md §3 quota。
- **D3 「每天发布 5 篇」按首次发布计（`published_at` 落在当天且归属本人）** —— 备选：每次点发布都计（要新存发布流水）—— 不多存数据；更新不产生新公开页面 —— Agent 自定。
- **D4 草稿 = 有工作稿、无 `posts` 行、未删除** —— Agent 自定。
- **D5 发布与新建用按账号的咨询锁 `posts:<归属>`** —— 防并发超限；锁名不入日志 —— Agent 自定。
- **D6 限额常量放 `core/quota`，按「是否站长」取** —— Agent 自定 —— arch.md §3。
- **D7 新接口 `GET /api/v1/admin/quota`；`MediaUsage` 语义改为本账号** —— Agent 自定。
- **D8 计划生成前不停下** —— 任务书要求 —— 人确认（任务书）。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2 | `make check`、`make e2e` | 否 |
| arch §3 用量经 core | D2、D5、D6 | 否 |
| arch §3 个人数据 | 查询带归属；无新表 | 否（全站总量求和不带归属，只返回总数） |
| arch §3 接口 | admin 下，problem+json | 否 |
| arch §5 | 并发与隔离连真实 PostgreSQL | 否 |
| arch §7、§10 | 无权限变化、无迁移、成本 +0.07 | 否 |
| docs/baseline/design.md §5 用量显示、§6 超限与八成 | 文字加进度条，按钮不可用时说明原因 | 否 |
| prod BR-11 / AC-4 | 每项超限有提示与恢复时间（总量类写如何腾出） | 否 |
| prod AC-1、AC-2 | 额度只给本人；401/403 沿用 | 否 |
| prod AC-3 | 存储不可用沿用 | 否 |
| prod AC-5 | 不新增个人数据 | 不适用 |
| prod AC-6 | 额度读取失败有场景；无空状态（总有 0 值） | 否 |

## Risks / Trade-offs

- [删除已发布记录无法发生，但下线文章重发不计] → 接受。
- [当天计数随第 5 批退出而变化] → 退出后该账号不能再写，无影响。
- [部署角色与成本] → 不动基础设施。

## Migration Plan

无迁移。回滚换镜像即回到全站额度。

## Test Strategy

| Scenario | 层 |
|---|---|
| 图片各上限、并发、各看各的、代存计入站长 | 后端集成 |
| 草稿与发布上限、并发 | 后端集成 |
| 额度卡、提示、读取失败、超限文案、输入保留 | Vitest |
| 额度卡 320px 与 axe | Playwright |

## Open Questions

无。

## 批准状态

**G1 未批准**（主人只批准了整体方向）。可在新政策前合并。

## 规划评审

2026-12-31，新上下文只读子代理评审一轮（未改文件）。条目编号为评审报告内编号；改后未复审。

- W6 代存通道不认 site_full、W7 前端错误分类：已写进计划。
