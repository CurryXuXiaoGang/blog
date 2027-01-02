# Verification: update-enable-view-count

## 打开前条件

由派任务的协调会话用只读 AWS 查询核对（2027-01-02，任务书「打开前条件」），本实施会话没有复查：

- ALB `mysecretary-alb`：`routing.http.xff_header_processing.mode = append`。公司代理拦截 blog.curryxu.com，两行伪造 `X-Forwarded-For` 的线上请求没有做。
- 线上 api 日志：不带令牌的 `POST /api/v1/internal/account-events` 有多条 401。
- 认证服务任务定义设了 `AUTH_BLOG_ORIGIN`，近三天没有 `account_event_stuck` / `scan_failed` 日志。
- 线上博客镜像 `ea6f24dd` 已含点赞收藏与读者清理代码；线上任务定义没有这两个开关的环境变量。

## Implementation Evidence

| 项 | 结果 |
|---|---|
| 先红 | 只改模板断言后 `make deploy-check` 退出 2：「api 环境变量不符」（实现子代理运行并报告） |
| 后绿 | `make deploy-check` 退出 0，末组 133 passed / 0 failed（同上） |
| GitHub，提交 `770a6e4b` | `make-check`（14m21s）、`e2e`（21m23s，含 `post-views`、`post-quality` 首屏体积）、`security`、`check` 全部通过 |
| 合入 `origin/main` `d5816895` 之后（`4e0db0aa`） | 以 PR #50 上的 GitHub 检查为准 |

### Scenario → 测试

| Scenario | 证明 |
|---|---|
| 发布后阅读量打开而点赞收藏仍关 | `assert_templates.py` 环境变量完整集合；`post-views.spec.ts`；`post-reactions.spec.ts` 的关闭用例 |
| 回滚后仍打开 | 同一断言；`rollback.sh` 部署本地模板，靠读代码核对 |

### 页面核对

- 已做：两个开关**全开**的本机截图 40 张（文章页、短文章长目录、很短的文章、首页、/me；中英文；1280 与 390 宽；访客与登录读者），实施会话逐组看过，没有漏翻、混用或版面损坏。网页代码与本分支合入 main 之前一致。截图在本机 `.superpowers/shots/`，不入库。
- **没做（归档时）**：仅阅读量打开状态的截图；阅读数读到后插入一行的布局偏移测量（add-post-views S4、Minor 3）；目录高于正文的桌面页面（Minor 4，现有截图正文仍高于目录）。本机端到端排队，按任务书「收尾提速」不等，结果另报协调者。

## OpenSpec Verify

时间 2027-01-02，提交 `15b1b4b6`，**新上下文**（独立子代理，只读，未跑本地测试；`openspec validate --strict` 通过）。之后的修正提交 `9f934e16`、`770a6e4b` 只改文档与注释，没有再做独立复查。

| 条目 | 内容 | 处理 |
|---|---|---|
| CRITICAL C1 | 任务 2.1、2.2 未完成 | 2.2 由 GitHub 检查完成；2.1 部分完成（见「页面核对」），按任务书「收尾提速」（2027-01-02）勾选归档，缺项上报 |
| CRITICAL C2 | 没有 verification.md，ALB 核对没有记录 | 已补：即本文件 |
| WARNING W1 | 打开后偏离 D45（读取中、失败时不显示）需重新确认 | 已记入 design.md D7 与 Baseline Compliance；**须主人复看** |
| WARNING W2 | 回滚 Scenario 引的测试证明不了「部署本地模板」 | 已改 Test Strategy，写明靠读代码 |
| WARNING W3 | 没有引「阅读量开、点赞收藏关」组合的证据 | 已引关闭用例；该组合的截图未做 |
| WARNING W4 | `docker-compose.yml` 注释过时 | 已改 |
| SUGGESTION S1 | `config.py` 注释过时 | 未改：应用代码不在范围，记为后续 |
| SUGGESTION S2 | `deploy/tests/run.sh` 注释只对参数型开关成立 | 未改，记为后续 |
| SUGGESTION S3 | README 未写「合并前从本分支回滚会提前打开」 | 已改 |
| SUGGESTION S4、S5 | proposal 的性能与隐私两句不准 | 已改 |
| SUGGESTION S6 | `views_service.py` 注释称什么都不记日志，与访问日志不符（改动前就有） | 未改，记为后续 |

复查另核对：README 关于 `release.sh`、`rollback.sh`、关闭后 404、旧镜像的说法与代码一致；打开后除阅读数与两个阅读量接口外，站长后台 `/overview` 开始可用，开始累计每篇与每天总数。复查读的是本地 curryxu 仓库里的隐私政策源文件（V3.12 覆盖阅读量与访问日志），线上政策页抓取失败，没有确认线上版本。

归档门禁：上表两条 CRITICAL 处理后没有未决项；其中 C1 的缺项（仅阅读量状态截图、偏移测量）是按任务书「收尾提速」的指示放行归档，不是做完了。

## Baseline Compliance

| 基线条款 | 结论 |
|---|---|
| arch §1、§8 | 沿用已批准偏离（环境变量写在任务定义里）；合并即发布，回滚行为见 design D3 |
| arch §2、§5 | GitHub 上 `make check` 与端到端通过 |
| arch §6 首屏体积 | `post-quality` 端到端通过；没有应用代码改动 |
| prod.md BR-13、AC-7 | 「阅读 N」/「N views」两套文字，端到端与截图核对 |
| design.md §6 | **偏离**（D45 / D7）：2027-01-01 协调者暂定接受，须主人复看 |
| design.md 其余 | 无新界面 |

## Human Acceptance

未进行。合并前协调者会请 curryxu主页 看一眼。
