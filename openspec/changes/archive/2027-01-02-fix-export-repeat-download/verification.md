# Verification: fix-export-repeat-download

## Implementation Evidence

时间：2027-01-01 深夜（Asia/Shanghai）。代码 commit：dc7958cf（已合入 origin/main ea6f24dd）。

**本机未跑 `make check`、整套后端与 e2e**（协调者决定：机器负载过高）。整套证据以 GitHub 检查为准，结果在归档前补记到此处。

| 命令 | 结果 |
|---|---|
| `uv run pytest`（合并后：export 单元、window counter、author export、admin access、admin ownership、author and reader、request bodies、leave while busy） | 281 passed |
| `uv run pytest tests/unit/test_reasons_registered.py tests/integration/test_author_export.py`（dc7958cf） | 31 passed |
| 合并前 `uv run pytest tests/unit tests/integration`（7cd0bdab，仅作参考） | 2247 passed |
| `uv run mypy .` / `ruff check .` / `ruff format --check .` | 227 文件无问题 |
| `vitest run` author-data 与 reasons | 114 passed |
| `tsc --noEmit` / `eslint .` / `prettier --check .` | 退出码 0 |
| `make api-contract` | Contract check PASSED |
| gitleaks（origin/main..HEAD） | no leaks found |

**改代码前的重现**（本机整套环境，经站点代理，约 7.5 MB）：按线上次序重放，电脑一次 200，手机两次中途断开后第 3、4、5 次请求得到 429。iPhone 模拟器 Safari 与电脑 Chrome 现状各只请求 1 次并完整存下。

| Scenario | 自动化测试 |
|---|---|
| 导出内容；超过次数与未登录；图片存储故障 | tests/integration/test_author_export.py、test_admin_access.py |
| 下载程序多次索要；次数用完仍能重下；不能无限重新打包；内容变了或过了时限 | tests/integration/test_author_export.py（test_同一份导出只算一次__*） |
| 分段取得；内容已变的续传；范围超出文件 | tests/integration/test_author_export.py（test_导出可续传__*）、tests/unit/test_export_download.py；经站点代理：e2e/author-data.spec.ts（待 GitHub） |
| 点下载之后；没下成再点；这一份的请求次数用完 | src/features/author-data/DataPanel.test.tsx、test_author_export.py |

**基线自检**：design.md 的 Baseline Compliance 各条无偏离；分层：状态在内容模块、路由只解析请求；个人数据：仍要求登录与两步验证，内存状态随退出、注销清除。

**尚未验证**：最终代码上的经代理重放与 iPhone 模拟器；安卓模拟器（本机无镜像，不安装）；真的安卓手机；Mac 上的 Safari。

### 复查后的证据（commit 779d961e，已合入 origin/main d5816895）

| 命令 | 结果 |
|---|---|
| `uv run pytest`（author export、admin access、admin ownership、export 单元） | 235 passed |
| `uv run mypy .` / `ruff check .` / `ruff format --check .` | 246 文件无问题 |
| `vitest run`（整套 web） | 3610 passed，1 failed；机器负载约 54，失败项名称没有留下 |
| `vitest run` author-data、write/data 页面、messages（单独重跑） | 754 passed |
| `tsc` / `eslint` / `prettier --check` | 通过 |
| gitleaks（origin/main..HEAD） | no leaks found |

GitHub 检查（779d961e）：check、security、make-check（整套单元与集成）、e2e（含经站点代理的 HEAD 与分段用例）全部通过。任务 2.2、5.1、6.1 据此勾选。

### 本机端到端（修复后一次，代码 commit dc7958cf）

2027-01-01 23:39 起在本机整套环境跑（此时分支头 ffc18d3a，代码同 dc7958cf），经站点代理。**之后改了并发上限、导出图片内存、被拒时转回页面和下载后的提示，这些没有在这次里，也没有重跑。** 复查记录里「没有证据」写于这次结果被补记之前。

| 项目 | 结果 |
|---|---|
| 按线上次序重放 | 5 次都是 200（两次按线上位置断开，其余 7536621 字节、12 个条目） |
| HEAD 与 3 段并发 | 206×3，拼接与整份逐字节相同，`testzip` 无错 |
| 只计一次 | 之后改内容再导出：第 1、2 次 200，第 3 次 429 |
| iPhone 模拟器 Safari（中文） | 导出只请求 1 次（带登录；此前一次未带登录的 401 不计），200，7537641 字节；存下的文件能打开，15 个条目（草稿、图片、资料） |
| 电脑 Chrome | 存下 7537641 字节，无失败 |

### 最终代码的页面截图（假接口，commit 4929f1cd）

本地起页面配一个固定回答的假接口，电脑 Chrome 手机尺寸，中英文各 5 张：打开、点下载之后、3 次用完被转回、这一份用完被转回、同时太多被转回。只证明页面显示与按钮状态，不证明后端行为。截图不入库。

## OpenSpec Verify

- 时间：2027-01-02 00:26（Asia/Shanghai）
- commit：a6f7b96b（PR 47 当前头，含 origin/main 45640519）。复查开始时是 ffc18d3a，期间的 3548bcad（规格）、b0714296（代码）、a6f7b96b（合并）都已看过
- 新上下文：是（未参与实现）
- change：fix-export-repeat-download（team-sdd）；`openspec validate --strict` 通过

| 维度 | 结果 |
|---|---|
| Completeness | tasks 5/7（2.2、5.1 未勾）；Requirement 5 条（1 MODIFIED、4 ADDED）都找到实现 |
| Correctness | Scenario 都有对应代码与测试；「经站点代理的修复后重放」与 iPhone 模拟器没有证据 |
| Coherence | D1 至 D20 与代码一致；design.md D3 的「分段 ≤ 16 段」与 D18 的并发 3 个对不上（见 W1） |

本次自己跑的（不是抄实现方的）：
- a6f7b96b：`uv run pytest tests/unit/test_export_download.py tests/integration/test_author_export.py tests/integration/test_admin_access.py`：121 passed
- ffc18d3a：`vitest run src/features/author-data/DataPanel.test.tsx`：45 passed（之后页面代码没改导出部分）
- ffc18d3a：临时脚本，随机切成 2 至 13 段并发取 40 轮，拼接与整份逐字节相同，内存额度归零
- b0714296 导出副本：临时探测用例（见 W1）
- GitHub：ffc18d3a 的 make-check、e2e、security 全过；**a6f7b96b 的 make-check 与 e2e 在本文件写成时仍是 pending**

### CRITICAL

- **C1 tasks 2.2、5.1 未勾，最终提交的整套证据还没出来。**
  证据：`tasks.md:11`、`tasks.md:23` 是 `[ ]`；`verification.md` 只到 dc7958cf，没有 b0714296 / a6f7b96b 的结果；`gh pr checks 47` 中 make-check、e2e 为 pending。
  处理：等 a6f7b96b 的检查全绿，补记命令与结果，再勾 2.2、5.1。代码层面没有发现要先改的 CRITICAL。

### WARNING

- **W1 分段多于 3 段且网速慢时，第 4 段起会得到 429 `export_busy`，下载程序可能又只说「下载失败」。**
  证据：探测用例让 3 个接收方停住，再发 5 个分段请求（等待时间由 15 秒缩为 1 秒）：5 个全是 `429 export_busy`；同时 `GET /admin/my-data` 回答 `retryAfterSeconds: 0`、`downloadSpent: false`。代码：`router.py` 的 `export_places.enter`，`main.py` 的 `_EXPORTS_PER_ACCOUNT = 3`、`_EXPORT_WAIT_SECONDS = 15`。
  不多扣次数（名额在计数之前取，这一点成立）。线上日志里后三次间隔约 4 秒、像是一个接一个重试，按此推断那款手机不受影响；它或别的下载程序是否并行多段，未验证。
  建议二选一：接受并写进 design.md Risks（同时改 D3 里「≤ 16 段」的说法）；或放宽并发名额 / 让超出的段不返回错误。
- **W2 前 3 个请求还没结束时在页面再点「下载 ZIP」，15 秒后浏览器可能离开页面，显示接口的 JSON 原文（只有中文）。**
  证据（读代码推断，未在浏览器里试）：`service.my_data` 不看 `export_places`，页面照常 `window.location.assign(EXPORT_URL)`（`DataPanel.tsx`）；429 响应没有 `Content-Disposition`。`DataPanel.tsx` 自己的注释说要避免这种情况。只有下载很慢、仍在传时才会遇到。
  建议：状态接口回报名额已满，页面就地说明；或记为已知风险。
- **W3 任务书要的两样本机端到端还没做。** 修复后经站点代理按线上次序重放、iPhone 模拟器 Safari，`verification.md` 仍写「待补」。e2e 新增用例覆盖了经代理的 HEAD 与 Range，但没有覆盖「中途断开再要」。我读过 Next 的 `proxy-request.js`：客户端断开会销毁到后端的连接，名额应能归还，这是读代码的结论，没有实跑。
- **W4 记录和 PR 描述落后于代码。** `verification.md` 缺 D18 至 D20 的证据；PR 47 正文没提并发上限、`export_busy`、超过 64 MiB 不分段。

### SUGGESTION

- **S1** 页面的「没下成可以再点，15 分钟内内容没变不另算次数」没带 30 次的限制：30 次用完而 3 次还有剩时，再点会另计一次。
- **S2** 不带 `If-Range` 的续传在内容变化后会把新文件的一段接到旧文件上（design Risks 已记）。内容没变但换了一份时，两段只差时间戳，能打开，但不是逐字节相同。
- **S3** 导出图片内存 32 MiB 是全站共用、没有总并发上限：图片接近 5 MB 时约 6 个慢速流就占满，其余请求等 10 秒后 503 或中途断开。读者图片不受影响（已分开）。
- **S4** 查状态时说可以、紧接着下载时刚好过了 15 分钟或用掉最后一次，浏览器同样会看到 429 原文；窗口很窄。
- **S5** 合并前再合一次 origin/main（现在是 412a92a8，含 PR 45；`git merge-tree` 试合无冲突）。

### 重点一：断开、换段、同时要（结论：成立）

- 计数：`ExportCounts.held` 到 `claim` 之间没有 await，并发首次请求只计一次；HEAD 不占 30 次；416、429、503 不计。
- 字节：打包时间固定在打开那一份的时刻，内容顺序按 id 固定；`Content-Length` 公式与实际打包一致；`If-Range` 旧标识得整份 200。
- 图片内存：提前结束的范围、连接断开、中途读不到图片都归还额度（有测试）。

### 重点二：30 次用完后各说什么

- 3 次也用完：接口 429，`export_spent`，「这份导出已被请求 30 次，24 小时内的 3 次导出也已用完」，带等待秒数。
- 3 次还有剩：下一个请求直接开新的一份并计一次，不报错。
- 页面（打开时或点按钮时）：「这一份导出已被请求 30 次，不能再下载；24 小时内的 3 次也用完了」+ 多久后可再导出，按钮不可用；英文对应。组件测试覆盖。
- **浏览器下载程序**：拿到的是没有 `Content-Disposition` 的 429 JSON，它显示什么由该浏览器决定（推断多半就是「下载失败」，未验证）。页面这时仍停在「已交给浏览器下载」，不会自己变；主人再点一次按钮才看到原因。

### 另看

- 不停重新打包：仍拦得住，每账号 24 小时最多 3 × 30 = 90 次带内容请求；HEAD 不打包；次数用完且没有打开的一份时不读内容就拒绝。
- 图片读不到：仍整个中断，拿不到能打开的 ZIP；大小不符现在也中断（上传路径里记录的大小与存入的字节同源）。
- 电脑浏览器：ffc18d3a 的 e2e 通过；超过 64 MiB 只是不能续传。电脑 Chrome 真机我没试。
- 日志：新增代码没有写日志的语句，网址里没有凭据。
- 公开仓库：对 diff、提交说明、PR 正文与评论按本机路径、IP、邮箱（noreply 除外）、账号编号、令牌、手机厂商名做了模式扫描，无命中。
- PR 38 合并处：`_MyDataRoute` 仍只包 `/leave`；导出是安全方法，不占写名额和频率；`export_counts` 在 `account_counters`；两条写路由用例排除 HEAD。正确。
- PR 42 合并处（a6f7b96b）：`main.py`、`test_admin_access.py` 两处冲突两边都保留了；`remove_author`、`leave` 里 PR 42 的新增都在。正确。
- 未验证：真的安卓手机、安卓模拟器、iPhone 模拟器（修复后）、Mac Safari。

### 处理结论（对 a6f7b96b 的复查，处理于 779d961e）

| 条目 | 处理 |
|---|---|
| C1 任务未勾、证据未出 | 补记录；2.2、5.1 在 GitHub 检查通过后勾 |
| W1 分段多于 3 段得 429 | 并发放宽到 8（协调者决定）；超过 8 段又很慢仍可能 429，记 design Risks |
| W2、S4 浏览器看到接口原文 | 直接打开被拒时 303 回页面，按界面语言说明（D21，协调者决定）；带 Range 的续传不转（Agent 自定） |
| W3 本机端到端 | 修复后跑过一次，见下「本机端到端」；最终代码上没有重跑 |
| W4 记录与 PR 正文 | 本节与 PR 正文已更新 |
| W5（第二轮）刷新后按网址旧参数停用按钮 | 页面忽略网址里的次数类原因（72ff3314，先失败后通过；DataPanel 与页面测试 68 passed，tsc / eslint / prettier 通过） |
| S6（第二轮）收尾 | 已照实补记；303 经站点代理与真浏览器显示未验证（S7、S8 同） |
| S1 提示没提 30 次 | 中英文改准（D22） |
| S2 无 If-Range 的续传 | 不改，design Risks 已记 |
| S3 导出图片内存全站共用 | 不改；额度随 D18 调到 48 MiB，仍无总并发上限 |
| S5 合并最新 main | 已合 |
| 设计基线「3 / 3」写法、proposal 接口影响 | 前者不改（那句讲的是 30 次）；后者已补 |

### OpenSpec Verify（第二轮）

- 时间：2027-01-02 01:58（Asia/Shanghai）
- commit：779d961e（PR 47 当前头，含 origin/main d5816895；复查范围 a6f7b96b..779d961e）。本地另有未推送的 ce27631d，只改 verification.md，已看
- 新上下文：否（与第一轮是同一个复查会话；仍未参与实现）

本次自己跑的：
- `uv run pytest tests/integration/test_author_export.py tests/unit/test_export_download.py tests/unit/test_reasons_registered.py`：73 passed
- `vitest run` DataPanel 与 write/data 页面：通过（临时导出副本里另加的探测用例见 W5）
- GitHub（779d961e）：check、make-check、e2e、security 四项全过

#### CRITICAL

无。第一轮 C1 的整套证据按本轮口径看 GitHub：四项全过。

#### WARNING

- **W5（新）页面查到现在可以导出时，仍按地址栏里的旧参数说次数用完，并禁用下载按钮。**
  证据：临时用例让状态接口回答 `retryAfterSeconds: 0`，以 `refused=export_limit&wait=82800` 打开，实际显示「24 小时内的 3 次已经用完（3 / 3）23 小时后可以再导出 重新查看」，按钮 `aria-disabled="true"`。
  代码：`DataPanel.tsx` 的 `useState(wait > 0 ? { wait, spent } : refused)`；参数一直留在地址栏，秒数也不会走动。
  场景：被转回页面后过一段时间刷新，或手机浏览器重新载入这个标签页；额度已经恢复，主人却被告知还要等约 23 小时（点「重新查看」可解开）。
  现有用例「export_limit / export_spent 写明原因和多久」用的正是状态接口回 0 的桩，把这个行为固定下来了。
  建议：状态接口回 `retryAfterSeconds: 0` 时忽略网址里的 `export_limit`、`export_spent`（次数类原因本来就能从状态接口拿到）；那两条用例改为状态接口回大于 0 的秒数，再加一条回 0 的用例。

#### 第一轮各条

- **W1 已处理。** 并发 8、导出内存 48 MiB；新用例证明 8 个慢速接收者不互相打断。超过 8 段仍可能 429，已记 design Risks。
- **W2、S4 主体已处理。** 接受网页且不带 `Range` 的请求被拒得 303 `/write/data?refused=…&wait=…`；429（busy、limit）、401、403、503 有集成用例；不接受网页的请求与带 `Range` 的续传仍得原状态码和 problem+json。网址只带固定代码与秒数，页面只认已知代码和纯数字，不显示网址里的文字。中英文各有组件用例，文案我读过，无问题。遗留见 W5。
- **W3 未做**（排锁被占）。按本轮口径记为未做，不因此判不通过。
- **W4 基本已处理。** ce27631d 记了第一轮结论与 779d961e 的证据，PR 正文已更新。剩下的见 S6。
- **S1 已处理**，中英文都改了并有用例。**S5 已合**，当前 origin/main 没有新提交。

#### SUGGESTION

- **S6 收尾**：ce27631d 还没推送；verification.md 里「W3 本机端到端：见下文结果」下面没有结果，请照实写「没做」（PR 正文也指向那里）；补记 779d961e 的四项检查结果，勾 2.2、5.1、6.1。
- **S7** 303 经站点代理没有端到端覆盖（读代码看，相对 `Location` 会原样传给浏览器，未实跑）。
- **S8** 有的手机下载程序可能沿用页面请求的 `Accept: text/html`。它不带 `Range` 被拒时会跟着 303 存下一个网页，而不是报失败。是否有这种浏览器未验证；只在本来就要被拒的时候发生。
- **S3（沿用）** 导出图片内存仍是全站共用、没有总并发上限。

#### 未验证

经站点代理的按次序重放、iPhone 模拟器（修复后）、在真浏览器里看 303 回到页面（中英文）、真的安卓手机、安卓模拟器、Mac Safari。

#### Baseline Compliance（第二轮）

| 条款 | 结果 |
|---|---|
| arch §3 | 符合。转回页面在路由层做，只看请求头和领域异常的代码，不写业务规则 |
| arch §4、§5 | 779d961e 的 make-check 与 e2e 通过；新 Scenario 都有带 Requirement 名的用例 |
| arch §7 | 符合。`Location` 是固定路径，不含凭据，带 `private, no-store` |
| 设计基线 §6 错误与用量超限 | 就地提示、可重试、恢复时间都有；**W5 的情况下说的是过时的状态** |
| 设计基线 §9 | 符合，中英两套 |
| 公开仓库 | 对 ce27631d 与 diff 新增行做模式扫描，无本机路径、IP、账号编号、厂商名 |

补看 58ce6aa1（只改 tasks.md 与 verification.md）：2.2、5.1、6.1 已勾并记了四项检查，S6 里这两项已完成；还剩推送两个本地提交、把「W3 见下文结果」补成实话。W5 未变。

结论：不通过

### OpenSpec Verify（第三轮）

- 时间：2027-01-02 02:13（Asia/Shanghai）
- commit：d5f19c49（PR 47 当前头；复查范围 779d961e..d5f19c49）。origin/main 没有未合入的提交，PR 可合并
- 新上下文：否（同一个复查会话，仍未参与实现）
- 本次自己跑的：`vitest run` DataPanel 与 write/data 页面 68 passed；`tsc --noEmit` 退出码 0；新增行模式扫描无本机路径、IP、账号编号、厂商名
- GitHub（d5f19c49）：check、security 通过；**make-check、e2e 仍在跑**，按本轮口径不计为问题，合并前另行确认

#### CRITICAL

无。

#### WARNING

无。

- **W5 已修。** `refusedDownload` 对 `export_limit`、`export_spent` 返回空，原因与等待时间只取状态接口的当前回答；页面不再读 `wait`。中英文各有用例：状态接口回 0 时不说用完、按钮可用且能下载；回大于 0 时写明原因与时间、按钮停用。
- **W3** 仍未做，verification.md 已照实写明（排锁被占）。按本轮口径不阻塞。
- 记录：tasks 全部已勾；verification.md 已写清 W3 没做与 W5 的处理。

#### SUGGESTION

- **S9** 后端 303 仍带 `wait=`，页面已不用。留着无害；以后清理时可以去掉，D21「网址只带错误代码与秒数」随之改。
- **S10** verification.md 补记第二、三轮复查结论和 d5f19c49 的四项检查结果（现在末尾仍写「779d961e 的复查结果待补」）。
- **沿用** S3（导出图片内存全站共用）、S7（303 经站点代理没有端到端覆盖）、S8（下载程序若沿用网页的 `Accept`，被拒时会存下网页）。

#### 未验证

经站点代理的按次序重放、iPhone 模拟器（修复后）、在真浏览器里看 303 回到页面（中英文）、真的安卓手机、安卓模拟器、Mac Safari。

#### Baseline Compliance（第三轮）

| 条款 | 结果 |
|---|---|
| arch §3、§4、§5 | 改动只在页面与其测试；新用例带 Requirement 名。整套以 d5f19c49 的 GitHub 检查为准（在跑） |
| arch §7 | 无变化；网址参数只认固定代码，不显示其中文字 |
| 设计基线 §6 | 用量超限按当前状态说明原因与恢复时间；第二轮记的过时状态问题已消除 |
| 设计基线 §9 | 无新文案 |

结论：通过

第三轮处理：S9（303 仍带页面不用的 `wait`）、S3、S7、S8 不改。

## Baseline Compliance


| 条款 | 结果 |
|---|---|
| arch §3 分层与依赖 | 符合。`Turns` 放 `core/quota`，计数状态在 content 并继承 core 计次器；路由里取名额与同文件 `/leave` 的先例一致 |
| arch §3 quota 原子性 | 符合，判断与扣减之间无 await |
| arch §3 / §7 个人数据与权限 | 符合，HEAD 同样要求作者身份与两步验证，隔离用例已补；内存状态随退出、注销清除，名额记录随请求结束删除 |
| arch §4 编码 | 未发现问题；mypy、ruff 我没单独跑，以 a6f7b96b 的 make-check 为准（pending） |
| arch §5 测试 | 符合，测试名带 Requirement 名，数据库用真实 PostgreSQL |
| arch §9、§10 | proposal 的 Impact 未按 §10 逐项列（接口契约有变化：206、416、`downloadSpent`，向后兼容）；建议补一句 |
| 设计基线 §5、§7 | 符合，只改文案，沿用现有组件；状态在 `role="status"` 里可被读屏读到 |
| 设计基线 §6 用量超限 | 基本符合（原因、恢复时间、按钮不可用并关联说明）；30 次那句没带「3 / 3」的已用 / 上限写法 |
| 设计基线 §9 文案 | 符合，中英两套，无感叹号与表情 |
| 设计走查清单的目视项 | 未做（没有起页面） |

复查结论（针对 a6f7b96b）：不通过，处理见上表。其后两轮见「OpenSpec Verify」节。

最终结论（第三轮，d5f19c49）：通过；CRITICAL、WARNING 均为 0，无未批准的基线偏离。上表的「不通过」针对 a6f7b96b，已按「处理结论」处理。
