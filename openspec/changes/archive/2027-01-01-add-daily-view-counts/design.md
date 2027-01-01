# Design

## Context
`views_service.record_view` 在去重与爬虫判断通过后调用 `add_view` 并提交；开关与限流在路由层。

## Goals / Non-Goals
**Goals:** 与每篇总数在同一事务里累加全站当天总数。
**Non-Goals:** 任何读取接口与页面；打开开关。

## Decisions
- **D1 新表 `site_view_days(day date 主键, views bigint)`** —— 备选：在每篇表上加日期维度（会记下哪一篇，违反约定 2.6）—— 约定要求一天一行 —— 来源：人确认（约定 2.6）—— 依据：arch.md §3 数据库约定。
- **D2 两条写入在同一事务、先每篇后当天** —— 备选：分两次提交（会出现只加一边）；触发器（逻辑藏在库里）—— 顺序固定，不会互相死锁 —— 来源：Agent 自定 —— 依据：arch.md §3 分层。
- **D3 日期取去重用的同一次时钟读数** —— 备选：数据库 `now()`（测试不能控制时间，且跨零点时可能与去重记在不同的日子）—— 来源：Agent 自定 —— 依据：post-views「同一访问者当天只计一次」。
- **D4 迁移编号 0018，`down_revision = "0016"`** —— 备选：0017 —— `add-post-review` 分支的迁移也叫 0016，与 main 已有的 0016 撞号，它合并前要改号，很可能用 0017；留给它，避免再撞一次。两者谁后合并谁把 `down_revision` 接到对方后面；0018 在合入 main 前就地改过一次（D6），跑过旧版的本地库需降到 0016 再升级 —— 来源：Agent 自定 —— 依据：arch.md §3「已应用的迁移文件不得修改」。
- **D5 不另设开关，沿用 `VIEW_COUNT_ENABLED`** —— 来源：人确认（约定 2.6）。
- **D6 表里只有 `day` 和 `views`，不加 `created_at` / `updated_at`。偏离基线：arch.md §3「每张表有 `created_at` 与 `updated_at`」** —— 备选：保留两列 —— 隐私政策 V3.12 写每天总数「只有日期和次数」且长期保留，两个时间列会是当天首末次阅读的时刻，超出政策所写，还能和每篇表的时刻对上 —— 来源：人确认（协调者补充 2；按主人授权，协调者决定）—— 依据：arch.md §3、§7。
- **D7 规划与归档的批准** —— 按主人授权，协调者决定（主人 2027-01-01 授权按推荐做）—— 来源：人确认。

## Baseline Compliance
| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 分层 | SQL 只在 repositories | 否 |
| arch.md §3 数据库约定 | snake_case、只扩展的迁移；不加 `created_at` / `updated_at` | 是，见 D6 |
| arch.md §3 个人数据 | 表里没有个人数据，不登记导出与注销 | 否 |
| arch.md §4 | 参数化语句、mypy strict、ruff | 否 |
| arch.md §5 | 连真实 PostgreSQL 的集成测试，测试名含需求名 | 否 |
| arch.md §7 隐私 | 只收日期与次数 | 否 |
| prod.md §8 AC-1 至 AC-6 | 不适用：没有展示、登录、外部服务、成本或个人数据 | 否 |

## Risks / Trade-offs
- [发布切换时旧任务只加每篇总数] → 当天少记几分钟，接受。
- [当天那一行是所有计数的共同写入点] → 全站限流每分钟 600 次，事务只有两条语句。
- [写当天总数失败时请求回滚，去重已记下，该读者当天这篇不再计] → 与原有每篇计数的顺序一致，接受。
- [另一分支也带迁移，两边检查都绿时合并仍可能出现两个 head] → 后合并的一方先合入 main、改 `down_revision`、重跑 CI。
- [开关关着期间没有数据且无法回填] → 在部署说明与交付报告里写明。

## Migration Plan
发布流程先跑迁移（只加表）再更新应用。回滚应用不降库。`downgrade` 删表会丢掉已记的天数。

## Test Strategy
全部 Scenario 由后端集成测试（`tests/integration/test_post_views.py`）证明；迁移升降级由 `tests/integration/test_migrations.py` 证明。

## Open Questions
无
