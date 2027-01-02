# Verification: update-enable-reactions

2027-01-02 归档。「OpenSpec Verify」一节记到开草稿 PR #54 为止，之后的结果见「合并与发布」。

## Implementation Evidence

| 项 | 结果 |
|---|---|
| 先红 | 只改断言后 `assert_templates.py` 退出 1：「api 环境变量不符」（实现子代理报告） |
| 后绿 | `assert_templates.py` 63 通过、0 失败；`openspec validate --strict` valid |
| `make deploy-check` | 交给 PR #54 的 GitHub 检查。子代理在本机跑过一次，镜像启动检查里 `curl` 连不上而失败（退出 7），原因未确认 |

## 合并与发布

PR #54 head `5559b01b`（含 PR 57 的 `main`），2027-01-02 的 GitHub 检查全部通过，合并提交 `cbd40484`，发布运行 `53236990791` 成功。

| 项 | 结果（GitHub，run 53233899420 / 53233899433） |
|---|---|
| `make-check`（含 deploy-check） | 通过；api 2827 passed，web 93 文件 3671 passed |
| `e2e` | 通过；741 passed、10 skipped |
| 文章页脚本体积门禁（任务 2.2） | 152197 / 153600 B（gzip） |
| `check`、`security` | 通过 |

PR 57 之后的接口改动已按 D6 更新部署手册与 Test Strategy。本机整套检查按协调者要求中途停止，以 GitHub 结果为准。合入 PR 57 之后没有再做独立复查。

## OpenSpec Verify

时间 2027-01-02，提交为合入阅读量分支后的 HEAD，**新上下文**（独立子代理，只读，未跑 pytest 与端到端）。CRITICAL 0。

| 条目 | 内容 | 处理 |
|---|---|---|
| W1 | 合并后 post-views 主规格“没有点赞与收藏按钮”会失效 | 已加 delta：移除原需求、另加不含该句的需求 |
| W2 | 回滚说明漏了回到旧写接口的隐私情形 | 已写进部署手册 |
| W3 | update-reaction-requests 会改接口，文字与证据会过时 | 记入 D6 与 Workflow follow-up |
| W4 | design.md §6 的已知缺口没记 | 记入 D5，须主人复看 |
| W5 | Impact 写少了 | 已改 |
| S1 | 没写合并前从本分支发布或回滚会提前打开 | 已改 |
| S2 | `config.py` 两处注释合并后过时 | 未改：应用代码不在范围，记为后续 |
| S3 | 没有 verification.md | 即本文件 |
| S4 | 基线两行用词不一 | 已改 |

## Baseline Compliance

见 design.md 的表；唯一偏离是 design.md §6（D5），须主人复看。中英文截图（两个开关全开）已看过，见任务 2.1。
