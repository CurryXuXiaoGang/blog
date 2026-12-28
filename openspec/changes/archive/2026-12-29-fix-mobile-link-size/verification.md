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

## OpenSpec Verify

- 时间：2026-12-29 02:27:04 CST
- 验证的提交：`32e444f`（代码与测试同 `41475ff`，之后只改了本文件）
- 新上下文：是（验证者未参与实施）

| 维度 | 结果 |
|---|---|
| Completeness | tasks 2/2；ADDED 需求 2 条均有实现；无 REMOVED / RENAMED |
| Correctness | 需求 2/2；Scenario 5/5 有对应 e2e 用例 |
| Coherence | design.md D1–D5 与代码一致；D6、D7 是流程决定 |

全量套件未重跑，沿用上文在 `41475ff` 上的记录。本次运行了 `openspec validate fix-mobile-link-size --strict`（`Change 'fix-mobile-link-size' is valid`）。

### CRITICAL

无

### WARNING

无

### SUGGESTION

1. `apps/web/e2e/tap-target.spec.ts` 的 `expectNoOverlap`：伪元素不存在时 `::after` 的宽高是 `auto`，`parseFloat` 得 `NaN`，判断恒为「不重叠」。现有用例里 `expectTapTarget` 会同时失败，所以不会整体漏过。可加一条断言要求宽高是有限数。处理：未改（验证者不改测试），不阻塞归档。
2. `plan.md` Task 2 的 Files 仍列 `SiteFooter.module.css`，实际没有改（design.md D3 已撤掉行间距）。处理：已改（归档前从 plan.md 删掉该文件）。
3. spec 要求下划线与焦点环不变，但没有自动化用例直接比较扩大前后的外观（现有 Scenario 只量盒子与页眉页脚高度）。处理：本次用仓库外的临时脚本在 Chromium 里比较（见下），不阻塞归档。

### 重叠断言（`41475ff`）能否失败、是否正确

用仓库外的临时 Playwright 脚本，套用 `globals.css` 里的 `.tap-target` 规则和用例中的矩形算法，在最小页面上量（不是站点页面）：

| 情形 | 判定 | 含义 |
|---|---|---|
| 间距 20px | 不重叠 | 与现状一致 |
| 间距 16px（改前） | 重叠 | 断言能失败 |
| 间距 18px（两个范围刚好相接） | 不重叠 | 严格小于，边界正确 |
| 伪元素宽 `calc(100% + 40px)` | 重叠 | 能发现中心 44×44 以外的重叠 |
| 去掉 `tap-target` 类 | 不重叠（`NaN`） | 即 SUGGESTION 1 |

结论：算法正确（伪元素以链接盒子为中心，`getComputedStyle` 给出的是计入 `min-width` / `min-height` 后的尺寸），能失败。同一脚本里，聚焦并带下划线时，加与不加 `tap-target` 类的截图逐字节相同。

### 结论

无 CRITICAL、无 WARNING，3 条 SUGGESTION。可以归档。真机与非 Chromium 浏览器不在本次验证范围内。

## Baseline Compliance

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | Implementation Evidence：`41475ff` 上退出码 0；本次未重跑 | 符合 |
| arch.md §3 目录与依赖规则 | diff 只改 `components/`、`app/globals.css`、`styles/tokens.css` 与 `e2e/` | 符合 |
| arch.md §4 编码规范（TypeScript、注释只写为什么） | 组件只加 className；新增注释都说明原因 | 符合 |
| arch.md §5 测试分层与可追溯 | e2e 在 `apps/web/e2e/`，5 个 Scenario 名都出现在用例名或分组名里 | 符合 |
| arch.md §7 依赖 | diff 无依赖与锁文件变化 | 符合 |
| design.md §2.1 令牌 | 44px 只写在 `tokens.css` 的 `--tap-target`，间距用 `--space-5` | 符合 |
| design.md §2.3、§7 焦点环 | 焦点样式未改；临时脚本截图一致 | 符合 |
| design.md §5 链接 | 下划线与悬停规则未改；悬停范围随点击范围变大（design.md Risks 已记） | 符合 |
| design.md §7 移动端目标尺寸 44×44 | e2e 命中测试与上文量值 | 四个链接符合；站名链接在 Non-goals，本次不涉及 |
| design.md §8 320px 无横向滚动 | 页眉外观用例量 390px；页脚换行用例量 320px 并断言无横向滚动；`layout.spec.ts` 随 `make e2e` 通过 | 符合 |
| design.md §8 浏览器范围 | e2e 只用 Chromium | Firefox、Safari（含 iOS）未验证 |

## Human Acceptance

主人手机验收：未做。
代码人工审阅：未做。

## 归档后、推送前的全量检查

2026-12-29，归档提交 `ed362f1`（相对 `41475ff` 只改了 `openspec/`）：`make e2e` 退出码 0（149 通过、4 跳过）；`make check` 第一次退出码 2：`scripts/check-web-image.sh` 在第 ⑤ 项从宿主机请求映射端口时中断（`make: *** [deploy-check] Error 7`），前面的契约、lint、类型、后端 375、前端 175 都通过。推断是端口映射就绪晚于容器内自检（该处 curl 没有重试，脚本 `set -e`），未进一步复现；本次没有改这个脚本。原样重跑退出码 0，部署检查 123 通过、0 失败。
