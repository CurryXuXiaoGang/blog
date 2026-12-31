# Verification: update-text-block-wrap

## Implementation Evidence

时间：2026-12-31（+08:00）。代码提交：`75b836b`（feat）、`4add028`（docs 基线），起点 `d739671`。

### 先失败

把 `CodeBlock.tsx` 与 `post.module.css` 临时取回 `d739671` 的版本、测试保持新版，运行后再取回 `4add028`：

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec vitest run src/features/post-reading` | 2 failed / 112 passed（114） |
| `make e2e E2E_ARGS="post-reading.spec.ts write-preview.spec.ts --reporter=line"`（排锁） | 4 failed / 36 passed（40） |

| 测试（名称含「代码高亮与复制 / text 代码块换行」） | 改前 |
|---|---|
| 单元：不停键盘焦点（围栏） | 失败：`expected '0' to be null` |
| 单元：不停键盘焦点（手写 HTML） | 失败：同上 |
| 单元：其他标注仍可聚焦滚动（未标、bash、js、plaintext、txt、Text） | 通过（守护） |
| e2e post-reading：390px、320px 不用左右滚动 | 失败：`toHaveCSS` 期望 `pre-wrap`，实际 `pre` |
| e2e write-preview：预览页 390px、320px | 失败：`scrollWidth <= clientWidth` 为 false |
| e2e：点「复制」得到原文 | 通过（守护） |
| e2e：全选后键盘复制 | 通过（守护） |
| e2e：鼠标拖选后键盘复制 | 通过（守护） |
| e2e：无障碍检查 light、dark | 通过（守护） |

390/320 两条改前停在第一个断言（`white-space`），其后的缩进、空行、Tab 断言没有因此单独失败过。另用临时脚本在 320 宽改样式确认量法能发现问题：`pre-wrap` 时缩进 4.00 列、行差 3.00 行；改成 `pre-line` 缩进变 0；改成 `normal` 缩进 8.33 列、行差 1.00 行；给 `pre` 加回 `tabindex="0"` 后 Tab 落在该块上。

### 通过

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`（树 `4add028`） | 退出 0：api pytest 1388 passed；web vitest 62 文件 1956 passed；ruff、mypy（136 文件）、eslint、prettier、tsc、build、deploy-check 通过 |
| `make e2e E2E_ARGS="post-reading.spec.ts write-preview.spec.ts post-quality.spec.ts keyboard.spec.ts zz-tmp-shots.spec.ts"`（排锁） | 57 passed、4 skipped。其中 9 条是临时截图与量法脚本（已删，未提交），四个受影响文件为 48 passed、4 skipped（跳过的是既有的截图用例） |
| `pnpm --dir apps/web exec vitest run src/features/post-reading`（还原后） | 114 passed |
| `openspec validate update-text-block-wrap --strict` | valid |

### 实施中的失败

1. 上面的预期失败（实现子代理先跑一次，主会话再复现一次）。
2. Prettier 指出 `post-reading.spec.ts` 新代码格式，`--write` 后通过。
3. ESLint 指出 `CodeBlock.tsx` 里的 `eslint-disable` 指令已无用，删除（design D9）。

没有其他意外失败。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| text 代码块换行 | `renderMarkdown.test.tsx` 3 组；`post-reading.spec.ts` 换行 2 条、复制 3 条、无障碍 2 条；`write-preview.spec.ts` 预览 2 条 |
| 复制代码、剪贴板不可用、手写换行的代码块 | 现有测试，未改 |

### 去掉 tabIndex

去掉成立：换行块没有可滚动内容；深浅色 320 宽 axe 无 serious / critical；Tab 从该块的「复制」直接到下一块的「复制」。

### 基线自检

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 上表 | 符合 |
| arch.md §3、§9 目录与依赖 | 改动在 `features/post-reading/`、测试与基线一行；无依赖变化 | 符合 |
| arch.md §4 strict、注释写为什么 | tsc、eslint 通过 | 符合 |
| arch.md §5 可追溯 | 测试名含需求名 | 符合 |
| design.md §5 代码块 | 该行已随本分支修改 | 按批准的偏离 |
| design.md §7、§8 键盘、axe、320px | e2e | 符合 |
| design.md §10 令牌 | CSS 只加 `white-space`、`overflow-wrap` | 符合 |

### 评审

实施后由独立子代理评审 `d739671..4add028`：规格符合，无 Critical / Important。Minor 3 条，均不改：缩进与 Tab 断言未单独见过失败（已用上面的临时脚本补证）；预览页用例只查溢出（同一组件，plan 如此）；手写 `text` 块里放超宽元素时可滚动但无 Tab 停靠点（C4 与 D3 的结果，极少见）。

### 并入 main 之后

合并提交 `8c8e450`（普通 merge `origin/main`，含 PR #20 标签，无冲突；`post.module.css` 自动合并）。在这棵树上由开实施会话的外层会话运行：

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出 0：api pytest 1480 passed；web vitest 65 文件 2192 passed |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e E2E_ARGS="post-reading.spec.ts write-preview.spec.ts post-quality.spec.ts keyboard.spec.ts --reporter=line"` | 退出 0：48 passed、4 skipped |
| `openspec validate update-text-block-wrap --strict` | valid |

PR #20 改了主规格 `post-reading`，但没有动「代码高亮与复制」，增量规格的 MODIFIED 仍与原文一致。截图拍于合并之前（示例文章不带标签）。

### 没有验证

- 只在 Chromium 跑过；Firefox、Safari 以及真机手指长按选择复制没有试。
- 读屏软件没有人工试听。
- 完整 `make e2e` 没跑，由 PR 上的检查跑。
