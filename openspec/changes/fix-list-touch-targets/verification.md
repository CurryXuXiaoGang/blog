# Verification: fix-list-touch-targets

## Implementation Evidence

2027-01-02，代码提交 eaf88b2b（样式 70d622ea，用例修正 eaf88b2b）。依据用 superpowers:verification-before-completion；下表除注明外都在 eaf88b2b 上重跑。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web build`（`API_INTERNAL_URL` 指向假接口） | 退出 0 |
| `list-tap-targets.spec.ts`，构建好的网站加假接口与假种子，不用 Docker | 14 passed |
| `pnpm --dir apps/web exec vitest run --maxWorkers=2` | 111 文件、4023 个用例通过 |
| `pnpm --dir apps/web typecheck`、`lint` | 退出 0 |
| `.sdd/scripts/check.sh` | 69 passed, 0 failed |
| 首屏脚本（gzip） | 文章页 148988（改前）→ 148987；首页 150283 → 150283 |
| `make e2e` | **由 PR 的 CI 跑，待补**。新用例对真实数据库、接口与登录替身还没有跑过 |
| `make check`（含后端测试、镜像构建、部署检查） | **由 PR 的 CI 跑，待补** |

量到的点击范围：甲、Go 44.5×46.5；Next 44.5×48.5；Previous 59.5×48.5。

### 先失败与改坏（实施时跑，之后只改过写作页用例的页面等待条件）

| 情况 | 结果 |
|---|---|
| 改样式前 | 13 failed, 1 passed（甲、Go 宽 24.5，Next 32.5）；通过的那条是中文翻页，两个链接改前已是 45px 宽 |
| 去掉标题那一行选择器 | 10 failed, 4 passed |
| 去掉翻页那一行选择器 | 3 failed（英文翻页、排行榜、写作页）, 11 passed |

### 样子不变

改前改后在 320、390 宽 × 中英文下量文字盒子（Range）、各项与翻页栏的位置、焦点框：40 个画面、2244 个文字盒子，两份记录逐字节相同；16 张截图（静止与键盘聚焦）逐字节相同。

### Scenario → 测试

| Scenario | `apps/web/e2e/list-tap-targets.spec.ts` 里的用例 |
|---|---|
| 中文界面的短标题与翻页 | zh-CN：首页、分类页、普通标签页、归档页、作者主页的短标题，翻页；含根字号 32px、宽 320px 的不重叠与无横向滚动 |
| 英文界面的翻页 | en-US 的同样六条；排行榜的翻页、写作页文章列表的翻页（各在 320 宽查一次） |
| 样子不变 | 上述用例里的盒子宽、左边缘、键盘焦点框断言；加上面的本机改前改后比对 |

### 基线自检

| 基线条款 | 依据 |
|---|---|
| docs/baseline/design.md §7 目标尺寸、焦点 | 上面量到的数；焦点框断言与改前改后记录 |
| docs/baseline/design.md §8 320px | 用例里查无横向滚动 |
| docs/baseline/design.md §10 只用令牌 | `vitest run src/styles` 29 个通过（实施时跑，也在上面的全量里） |
| arch.md §4、§5 | lint、typecheck 通过；测试名含 Requirement 名 |
| arch.md §6 首屏脚本 | 不变大 |

### 评审

实施后任务评审一轮（无 Critical / Important），整分支终审一轮（要求写作页用例等页面加载完，已改 eaf88b2b；这一行改动没有再派复审，由主会话看过 diff）。两行以上的长标题没有单独量：点击范围是 100% 宽、与盒子同高。
