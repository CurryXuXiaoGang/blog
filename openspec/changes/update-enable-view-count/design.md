# Design

## Context

阅读量功能已随 add-post-views 发布，开关 `VIEW_COUNT_ENABLED` 默认 `false`，应用栈模板没有设它。见 proposal.md。

## Goals / Non-Goals

**Goals:** 线上打开阅读量。
**Non-Goals:** 点赞与收藏开关；应用代码、脚本、接口改动。

## Decisions

- **D1 在应用栈模板后端容器的 `Environment` 里直接写 `VIEW_COUNT_ENABLED: 'true'`** —— 备选：加 CloudFormation 参数 —— `deploy/README.md` 规定的做法 —— 人确认（任务书）—— arch.md §1「密钥与配置」。
- **D2 本 change 只含阅读量，点赞与收藏另开 change 与 PR** —— 备选：两个开关一起 —— 点赞收藏接口路径带文章地址，ALB 访问日志会连同 IP 记下而政策未写明，点赞收藏要等 update-reaction-requests 上线并核对后才合并 —— 人确认（协调者决定，2027-01-02，任务书「协调者决定」，待办 148 e4719、e4757）。
- **D3 `release.sh`、`rollback.sh` 不改，传参不变** —— 备选：做成参数传递 —— 值在模板里，两个脚本都部署本地检出的 `deploy/cfn/app.yaml`。所以回滚只换镜像，开关保持打开；从不含本改动的旧检出运行回滚会关掉它；不认识开关的旧镜像没有这个功能 —— Agent 自定 —— arch.md §8。
- **D4 用 `post-views` 的新增需求记录线上状态** —— 备选：`skip_specs` —— 读者看得到线上变化；原「默认关闭」需求指应用默认，不改 —— Agent 自定。
- **D5 在现有独立 worktree、分支 `CurryXuXiaoGang/enable-views-likes` 上做** —— 备选：另建 `.worktrees/<id>` —— 任务书指定 —— 人确认。
- **D6 规划与归档不停下等批准** —— 按主人指示，协调者决定（任务书「授权」）。
- **D7 沿用偏离 D45，不在本 change 里补加载与错误状态** —— 备选：补骨架屏与重试（要改应用代码）—— 2027-01-01 协调者依主人过夜授权暂定接受，理由之一是「功能目前关着」；打开后这条理由不在了，**须主人复看** —— Agent 自定（沿用，已上报协调者）。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 基础设施与配置 | CloudFormation 任务定义环境变量 | 沿用已批准偏离 |
| arch.md §2 绿灯 | `make check` 与端到端由 GitHub 跑全套，本机跑改到的部分 | 否 |
| arch.md §5 测试分层 | 模板断言先红后绿；行为由既有 e2e 证明 | 否 |
| arch.md §6 首屏体积 | 无代码改动；`post-quality` 端到端把关 | 否 |
| arch.md §8 发布 | 合并即发布；回滚见 D3 | 否 |
| design.md §6 加载与错误状态 | 阅读数读取中、失败、429 时什么都不显示（add-post-views D45） | **偏离基线：design.md §6**，见 D7 |
| design.md 其余条款 | 无新界面；打开后的页面中英文截图检查 | 否 |
| prod.md BR-13、AC-7 | 文字已有中英两套，由 `post-views.spec.ts`「中英两种」证明，两种语言截图 | 否 |

## Risks / Trade-offs

- [ALB 不追加真实地址会让限流与去重失准] → 已核对 `xff_header_processing.mode = append`；两行伪造头的线上请求没有做。
- [从旧检出回滚关掉开关] → 部署手册写明。

## Migration Plan

合并即发布。撤销：删掉该环境变量并发布。

## Test Strategy

| Scenario | 证明 |
|---|---|
| 发布后阅读量打开而点赞收藏仍关 | `deploy/tests/assert_templates.py` 环境变量完整集合；既有 e2e `post-views.spec.ts`、`post-reactions.spec.ts` 的关闭用例；线上组合（阅读量开、点赞收藏关）另有截图 |
| 回滚后仍打开 | 同一断言（模板里写死）；回滚部署本地模板见 `deploy/rollback.sh`，靠读代码核对，没有单独的自动化断言 |

## Open Questions

无。
