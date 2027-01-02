# Verification: update-enable-open-writing

## Implementation Evidence

2027-01-02，本机，从 `4912854a` 切出。

| 项 | 结果 |
|---|---|
| 先红 | 只改检查：`assert_templates.py` 退出 1，「参数 OpenWritingEnabled 不符」；`deploy/tests/run.sh` 退出 1，133 通过、1 失败，用例 26 没有匹配 `OpenWritingEnabled=true` |
| 后绿 | 改默认值后 `assert_templates.py` 64 通过；`run.sh` 134 通过、0 失败；`cfn-lint` 通过；`test_compose_consistency` 8 passed |
| 规格 | `openspec validate update-enable-open-writing --strict` 通过 |
| 试用步骤 | `trial.md` 里引用的按钮与提示，用脚本在字表里逐条找到，中英文都在；没有在线上走过，也没有照它在本机走过一遍 |
| 清单 | 「已完成」的各项由 GitHub 上的合并记录和 `8a548ddc` 的发布结果核对；没有访问线上站点 |
| 全量检查 | `b8ee5715` 在 GitHub 上四项通过（来源：复查记录）：后端 3823，网页 4390，部署脚本 134，端到端 1027 passed、10 skipped。之后只改了说明文字 |
| 关掉要多久 | 最近 12 次必过的检查 28 到 42 分钟、发布 19 到 27 分钟（复查的人量的；本人另量最近 12 次检查为 30 到 42 分钟） |
| 照手册的四处关掉 | 本机照着改：`assert_templates.py` 与 `run.sh` 退出 0，134 通过、0 失败；随后改回 |
| 快一点的关法 | 没有在线上做。在 `deploy/` 的副本里用假的 `aws`、`docker` 跑 `release.sh --tag 8a548ddc`，默认值改成关：两个镜像都「跳过构建和推送」，传给应用栈的是 `OpenWritingEnabled=false`、`AuthorProfilesEnabled=true` 和原来的镜像标签。用时按 `8a548ddc` 的发布日志：从迁移到「发布完成」5 分半。本机把两种改法各改一次看 `git diff`：都只有一行变化，靠它上面的参数名分得出改对还是改错（复查的人试过，改错了发布照样成功） |

RED 里用例 29b3（改默认值为关闭就传关闭）一开始就通过，它守的是已有的传值行为。
