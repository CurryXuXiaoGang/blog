# Verification: add-site-icons

## Implementation Evidence

- 时间：2027-01-01 22:32（+08:00）
- commit：实现 `8779cacd`；验证时 HEAD 为 `86b0f4d8`（其后合并了 origin/main，本 change 的图标与测试文件与 `8779cacd` 一致）

### 命令与结果

| 命令（在 apps/web，另注明者除外） | 结果 |
|---|---|
| `pnpm exec vitest run src/app/icons.test.ts` | 退出码 0，3 passed |
| `pnpm exec eslint .` | 退出码 0 |
| `pnpm exec prettier --check .` | 退出码 0 |
| `pnpm exec tsc --noEmit` | 退出码 0 |
| `pnpm build` | 退出码 0，路由含 /icon.svg、/apple-icon.png |
| 本机 e2e 子集（临时配置，端口 3457，不连 API） | 退出码 0，4 passed |
| 仓库根 `openspec validate add-site-icons --strict` | Change 'add-site-icons' is valid |
| 仓库根 `.sdd/scripts/check.sh` | 规格校验全部通过（50 passed, 0 failed） |

**没有跑的**：`make check`、`make e2e`（按协调者要求，整套与 e2e 交给 CI）。需要数据的两个 e2e 用例（文章页与作者主页、读不出来时）在本机没有运行过，首次运行在 CI。

### TDD：RED

实现子代理在放入图标前运行（记录自其报告）：Vitest 3 failed（三个文件均 ENOENT）；本机 e2e 子集 4 failed（头部图标标签数为 0，/favicon.ico 返回 404）。

### 换图后地址改变（tasks 1.3）

仓库外的临时副本给 `icon.svg` 追加一个换行后重新构建，页面里的 SVG 地址：

- 改前 `/icon.svg?icon.2a5mfwb9zynvm.svg`
- 改后 `/icon.svg?icon.31hkuf1x1--hn.svg`

临时副本已删除，自己起的进程已停，端口 3457 空闲。

### Scenario → 测试

| Scenario | 测试 | 本机 |
|---|---|---|
| 各页面声明三个图标 | e2e `页面带站点图标 / 首页、列表与写作页声明三个图标` | 通过 |
| 各页面声明三个图标 | e2e `页面带站点图标 / 文章页与作者主页声明三个图标` | 未运行，待 CI |
| 页面不存在与读不出来时 | e2e `页面带站点图标 / 页面不存在时` | 通过 |
| 页面不存在与读不出来时 | e2e `页面带站点图标 / 读不出来时` | 未运行，待 CI |
| 取图标文件 | e2e `页面带站点图标 / 取图标文件`；Vitest `页面带站点图标`（源文件哈希） | 通过 |
| 浏览器自己请求 /favicon.ico | e2e `页面带站点图标 / 浏览器自己请求 /favicon.ico` | 通过 |

### 基线自检（按 design.md 的 Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §2 绿灯 | 只跑了受影响部分，见上 | 待 CI 全绿 |
| arch §3 目录 | 三个图在 `apps/web/src/app/` 约定位置 | 符合 |
| arch §5 分层、可追溯 | 见 Scenario 表，测试名含需求名 | 符合（两个用例待 CI） |
| arch §5 权限与隔离 | 改动只有静态图与测试 | 不适用 |
| arch §6 性能预算 | 三个文件共 9564 字节，不进脚本包 | 符合 |
| design §1、§2、§5 | 没有改页面组件与样式 | 符合（渐变见 D6） |
| prod §8 AC-3、AC-4、AC-6 | 不依赖外部服务，无成本功能 | 符合 |
| 图不改 | 三个文件的 sha256 与选定的图一致 | 符合 |

### 评审

- 任务评审：通过，无 Critical / Important。
- 整分支终审（`8779cacd`）：无 Critical / Important 代码问题；一条 Minor 不改，见 design.md D7。
- 终审提示：站点镜像没有自动检查图标，发布后抽查 `/favicon.ico` 应为 200、`image/x-icon`。

## OpenSpec Verify

## Baseline Compliance

## Human Acceptance
