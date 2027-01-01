# Verification: add-write-entry

## Implementation Evidence

时间：2027-01-01。检查时的提交：`68ca0b7c`（分支 feature/add-write-entry，工作区里只多一个不提交的临时截图 spec）。

### 提交

| 提交 | 内容 |
|---|---|
| `b6abf59c` | test：登录时只有首页有一个入口（先失败） |
| `6d753a81` | test：公开页面须答 200，更正单个标签页地址 |
| `bd48a90a` | feat：首页的「写文章」 |
| `4118eb3e` | test：大字号用例补 1024px，能抓住标题行换行 |
| `d0414ee2`、`68ca0b7c` | docs(spec)：实施中的决定 |

### 命令与结果

| 命令 | 结果 |
|---|---|
| `vitest run`（WriteEntry.test.tsx、no-hardcoded-values.test.ts、lib/i18n、app/page.test.tsx） | 5 个文件、143 个用例通过 |
| `pnpm --dir apps/web exec tsc --noEmit` | 退出 0 |
| `eslint`、`prettier --check`（本次改过的文件） | 退出 0 |
| `make e2e E2E_ARGS=…`（write-entry、write-access、post-listing、post-search、account、public-pages、admin-api、language、authors、post-browsing、site-shell、header、tap-target、keyboard，另加临时截图 spec） | 320 passed (8.6m)，退出 0；其中 8 个是截图用例 |
| `make check`、整套 `make e2e` | **本机没有跑**，由草稿 PR 的 CI 跑 |

### 先失败的记录

| 用例 | 失败原因 |
|---|---|
| `write-access.spec.ts` 登录后只有首页有一个入口 | 首页期望 1 个链接，实得 0（14 过 1 败） |
| `write-entry.spec.ts`（写产品代码之前） | 26 败 7 过：找不到链接；过的 7 条是守住现状的用例 |
| `WriteEntry.test.tsx` | `Failed to resolve import "./WriteEntry"` |
| 字号调大时下面不动（1024px），临时去掉 `flex-wrap: nowrap` | 标题的 y 从 122.59 变成 109。失败在标题位置的断言上，之后那条搜索框变窄的断言没有单独见过红 |

### 实施中其他的失败

- 端口 3100 被别的运行占用，两个 Task 各有一次没跑到用例。各工作区共用 compose 项目 `curryxu-e2e`，这样的尝试收尾时会执行 `down -v`：Task 2 那次删掉了另一个工作区正在用的环境，Task 1 那次很可能也是（没有确认）。
- 另一个仓库的运行删掉了共用的 `curryxu-e2e` 环境，一次 48 个用例报 `the database system is shutting down`。
- 第一次完整变绿前 4 条真实失败：标签页地址写错（2 条），按钮出现时下面的内容移了约 1/64px（2 条）。见 design.md D12、D5。
- 下划线清单测试失败 1 次，见 design.md D11。

### Scenario → 测试

测试在 `apps/web/e2e/write-entry.spec.ts`，另有注明的除外。

| Scenario | 测试 |
|---|---|
| 登录后从首页到写作页 | `登录后从首页到写作页（zh/en）`；`WriteEntry.test.tsx` |
| 分页也有入口（D10） | `含分页` |
| 没登录或问不到时不显示 | `没登录或问不到时不显示`（没登录、503、连不上、关闭脚本）；`WriteEntry.test.tsx` |
| 答复很慢 | `答复很慢` |
| 没有写作权限的账号 | `没有写作权限的账号` |
| 登录状态变了以后回到首页 | `登录状态变了以后回到首页` |
| 初始页面与登录 Cookie 无关 | `初始页面与登录 Cookie 无关` |
| 出现时页面不动 | `出现时页面不动`（320、390、640、1280px） |
| 没登录时没有空白 | `没登录时没有空白`（390、1280px） |
| 各种宽度下不挤 | `各种宽度下不挤`（3 种宽度 × 中英 × 深浅） |
| 浏览器字号 200%（D10） | `字号调大时下面不动`（640、1024、1280px） |
| 首页的写文章（链接可辨识） | `首页的写文章`（浅色、深色） |
| 公开页面没有入口、登录后只有首页有一个入口 | `write-access.spec.ts` 同名用例 |

### 基线自检

| 条款（design.md 的表） | 依据 |
|---|---|
| arch.md §2 绿灯 | 相关测试本机通过；全量待 CI |
| arch.md §3、§4 | 组件在 `features/post-authoring/`，没有后端调用；tsc、eslint 退出 0 |
| arch.md §5 | 见上表 |
| arch.md §7 隐私与账号 | `初始页面与登录 Cookie 无关` 通过 |
| docs/baseline/design.md §2、§5 | `no-hardcoded-values.test.ts` 通过；样式用例通过 |
| docs/baseline/design.md §6 至 §9 | 点击区域、焦点环、320px 无横向滚动、axe 由 e2e 通过；文案「写文章」「Write」 |
| prod.md §8 AC-2 | `没登录或问不到时不显示`、`没有写作权限的账号` 通过 |

### 评审与未验证

- 逐 Task 评审：Task 1 通过；Task 2 一轮修复后通过。整分支终审没有 Critical 与 Important。
- 截图 8 张（390 与 1280px，登录与否、中英、深色）看过，与规格一致；截图不入库。
- 未验证：`make check` 与整套 `make e2e`（由草稿 PR 的 CI 跑）；真机上的样子（发布后由主人在手机上看）。

### 并入 main 之后

并入 `origin/main` 的 `ea6f24dd`，无冲突。在合并后的代码上，主控会话自己运行：

| 命令 | 结果 |
|---|---|
| `vitest run`（WriteEntry、styles、lib/i18n、lib/account、app/page、components） | 248 个用例通过 |
| `tsc --noEmit`、`prettier --check`（本次改过的文件） | 退出 0 |
| 后端「列出全部」的几类（接口契约、写作路由、按账号计次的计数器、数据库的表与迁移） | 18 passed |
| `make api-client` | 退出 0，没有改动 |
| gitleaks v8.30.1（`origin/main..HEAD`） | no leaks found |
| 端到端 | 合并后本机没有重跑，由 CI 跑整套 |
