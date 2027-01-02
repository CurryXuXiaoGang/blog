# Verification: update-enable-reactions

未归档。本文件记到开草稿 PR #54 为止。

## Implementation Evidence

| 项 | 结果 |
|---|---|
| 先红 | 只改断言后 `assert_templates.py` 退出 1：「api 环境变量不符」（实现子代理报告） |
| 后绿 | `assert_templates.py` 63 通过、0 失败；`openspec validate --strict` valid |
| `make deploy-check` | 交给 PR #54 的 GitHub 检查。子代理在本机跑过一次，镜像启动检查里 `curl` 连不上而失败（退出 7），原因未确认 |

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
