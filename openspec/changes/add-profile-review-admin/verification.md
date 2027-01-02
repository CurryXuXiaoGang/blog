# Verification

实施阶段的记录（2027-01-02，代码到 `9b7908a7`）。本 change 还没做完：3.1、4.2 未勾。独立的 OpenSpec Verify 与 Baseline Compliance 还没做。

## 先红后绿

| 内容 | 红 | 绿 |
|---|---|---|
| 邮件文字 | `assert_templates.py`「有提交时提醒站长 / 有人提交」失败，给出旧句子 | 改 `AlarmDescription` 后该脚本退出码 0 |
| 概况与待办 | 4 条失败（`profiles` 为空、没有 `pendingProfiles`） | 五个相关文件 `220 passed` |
| 页面 | 29 条失败加 `readPending` 无法导入 | `vitest run`（`features`、`app`、`lib`、`proxy`、`styles`）78 个文件 `3529 passed` |
| 390 宽的排版 | 截图里两个按钮把简介挤成窄列（只看截图，没有断言） | 改样式后重拍；`features/blog-admin`、`styles` 13 个文件 `422 passed` |

## 合并

- `origin/feature/add-blog-admin-web`（`fdee9913`）合到 `add-profile-review`：两边都保留；`openapi.json` 与接口客户端重新生成。`decided_soon` 用一个带提示语的版本，`hold_writer` 改用 `unless_writer_leaving`。
- 合并后两个分支动过的后端测试：`1040 passed, 6 failed`。三条在 `add-profile-review` 上就会失败（两条名单缺资料审核的地址，一条缺 `profile_rate`）；三条是 PR 58 的测试通过文章时没带 `profileSeen` 或作者没有资料。改测试后两个文件 `72 passed`，断言没有放宽。
- 之后又合了 `add-profile-review` 的 `d573b2bd` 及之前的提交，无冲突。

## 检查

| 命令 | 结果 |
|---|---|
| `ruff check`、`ruff format --check`、`mypy .` | 通过 |
| `eslint src e2e`、`prettier --check src e2e` | 通过 |
| `make api-contract` | PASSED |
| `tsc --noEmit` | **失败，3 处**：审核页的通过请求没带 `profileSeen`、两个测试的详情缺 `profile` |
| `scripts/deploy-check.sh` | 模板与脚本测试通过；**站点镜像构建失败**，原因同上 |
| `openspec validate --strict` | 通过（提示依赖的主规格还没归档） |

## 端到端

`e2e/open-writing-acceptance.spec.ts`：`2 passed, 1 skipped`（中英文的资料通过与退回、键盘、320/390/1280、浅色与深色 axe）。

- **跑在 `next dev` 上，不是 `make e2e`**：站点现在构建不出来。临时配置没有提交。
- 跳过的一条是四个窗口从提交到公开，**等 add-open-writing**，也等 `add-profile-review` 的 tasks 3.5。它从没运行过。
- 三次失败过的运行：第一次是测试里的简介超过 100 字；第二次创建文章得到 500，没有留下接口日志，重跑没有再现，原因没有查明（栈是几个会话共用的）。
- 截图在 `.superpowers/shots/admin-profile-*.png`，左下角的圆标是开发服务器的。

## 没验证的

- `make check`、`make e2e` 整套。
- 主规格的 MODIFIED 要到归档时对当时的主规格重抄（`add-writer-controls` 也改「后台的栏目」）。
- 邮件真的发出：要站长运行 `deploy/deploy.sh infra`，本次没有运行任何改动 AWS 的命令。

## 合入审核页之后（2027-01-02，`942f694b`）

上面「检查」里的类型检查和站点镜像构建失败、端到端只能跑在 `next dev` 上，到这里都不再成立。

- 合 `add-profile-review` 的 `7b1fcf01`（`252b7875`）。冲突都是同一件事的两种写法或两处并列的新增：并列的两边都留，其余取 `add-profile-review` 的写法；接口客户端重新生成。
- 合并后两边重复的资料文字（5 个键重名，2 句换了键名又写一遍）和样式只留一份，见 design D12。另外删掉一处重复的 `profile_rate`（`ruff` 报错），语言测试里两个同名的造数函数改名。
- 四个主规格的 MODIFIED 逐条和现在的 `openspec/specs/` 比过：原有场景都在，只有要改的句子和新增场景不同，不用重抄。

| 命令 | 结果 |
|---|---|
| `tsc --noEmit`、`eslint src e2e`、`prettier --check` | 通过 |
| `vitest run` | 104 个文件 `4182 passed` |
| 审核、资料、后台、站长、作者、账号相关的后端测试 | `1127 passed` |
| `ruff check`、`ruff format --check`、`mypy .`、`make api-contract` | 通过 |
| `scripts/deploy-check.sh`（含站点镜像构建） | `通过 133 / 失败 0` |
| `scripts/e2e.sh`，`E2E_ARGS` 为 `open-writing-acceptance`、`profile-review`、`blog-admin` 三个文件（生产构建） | `25 passed, 1 skipped` |
| `openspec validate --strict`、`.sdd/scripts/check.sh` | 通过（57 项） |

仍没做：四个窗口那条（`test.fixme`，等 `add-open-writing`，tasks 3.1 不勾）；`make check`、`make e2e` 整套（tasks 4.2 不勾）；OpenSpec Verify 与 Baseline Compliance。
