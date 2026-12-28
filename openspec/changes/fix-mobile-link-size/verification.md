# Verification: fix-mobile-link-size

## Implementation Evidence

时间：2026-12-29（Asia/Shanghai）。验证所在提交：`41475ff`（分支 `feature/fix-mobile-link-size`，基于 `main` 的 `c9e89e1`）。没有运行改动 AWS 的命令。

### 授权

G1 与合并按 owner 2026-12-28 的授权（明早上班前有效）处理，见 design.md D7，记在待办 103 上。主人本人的手机验收与代码人工审阅不在授权内。

### 命令与结果（在 `41475ff` 上，经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock` 排队）

| 命令 | 输出摘要 |
|---|---|
| `make check` | 退出码 0：`Contract check PASSED`；后端 `375 passed`；vitest `19 passed (19)` 文件、`175 passed` 用例；lint、类型、构建镜像通过；`deploy-check 通过` |
| `make e2e` | 退出码 0：`149 passed`、`4 skipped` |
| `openspec validate fix-mobile-link-size --strict` | `Change 'fix-mobile-link-size' is valid` |
| `.sdd/scripts/check.sh` | `9 passed, 0 failed`、`19 passed, 0 failed`、`规格校验全部通过` |

4 个跳过的用例不是本 change 新增的。

### 量到的点击范围（CSS px，0.25px 步进量取，读数可比 CSS 值大约 0.5）

| 链接 | 视口 | 实现前 | 实现后 |
|---|---|---|---|
| 首页、账号 | 390×844、320×640、844×390 | 26.5×24.5 | 44.5×44.5 |
| 用户协议、隐私政策 | 390×844、320×640 | 52.5×24.5 | 52.5×44.5 |

实现前数值来自实现子代理在改代码前运行新用例的输出（`.superpowers/sdd/plan/task-1-report.md`，不入库）。

### 先失败后通过

- 页眉：实现前 5 个用例失败（命中不足、间距 16、首页上方 18px 处点击不跳转）。
- 页脚：实现前两个视口用例失败（高 24.5）。「页脚外观不变」「换行时范围不重叠」是回归守卫，实现前就通过。
- 重叠断言：把伪元素高度临时改为 `calc(100% + 40px)`，换行用例失败；还原后 9 个全过。

### Scenario → 测试（`apps/web/e2e/tap-target.spec.ts`）

| Scenario | 测试 |
|---|---|
| 手机宽度下页眉链接的点击范围 | 同名用例（3 个视口）与「…扩大区域里点击生效」 |
| 页眉外观不变 | 同名用例 |
| 手机宽度下页脚链接的点击范围 | 同名用例（2 个视口） |
| 页脚链接换行时范围不重叠 | 同名用例 |
| 页脚外观不变 | 同名用例 |

下划线与焦点环不变：伪元素不改链接盒子；既有的 `site-shell.spec.ts`、`footer.spec.ts` 焦点与下划线用例通过。

### 评审记录

- 任务评审：页脚行间距用不上、换行用例守不住它 → 撤掉行间距（`e889362`，design.md D3）。
- 整分支终审：换行用例发现不了大幅重叠 → 加矩形相交断言（`41475ff`）。

### 基线自检

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | 上表 | 符合 |
| arch.md §3、§4 | 只改 `components/`、`app/globals.css`、`styles/tokens.css`；tsc、eslint、prettier 通过；无依赖变化 | 符合 |
| arch.md §5 | 尺寸由 Playwright 量 | 符合 |
| design.md §2.1 令牌 | 新令牌 `--tap-target`；`no-hardcoded-values` 与 `tokens` 测试通过 | 符合 |
| design.md §7 目标尺寸 | 上表量值 | 四个链接符合；站名链接不在本次范围 |
| design.md §8 | 320px 页脚换行用例无横向滚动；`layout.spec.ts` 通过 | 符合 |

### 没做的验证

- 真机手机上的点按与外观（含 iOS Safari 的焦点环）：未做，由主人上线后查看。
- Safari、Firefox：未做，e2e 只用 Chromium。
- 代码人工审阅：未做。
