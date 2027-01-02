# Implementation Plan: fix-export-repeat-download

Spec: openspec/changes/fix-export-repeat-download/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 浏览器为一次下载要几遍同一份导出都只算一次，且能分段续传、页面说实话。

**Architecture:** 内存里按账号记住当前打开的一份导出（内容摘要与打包时间），字节因此可复现；大小按 ZIP 结构算出；范围请求从头生成后切片。

**Tech Stack:** FastAPI、zipfile、PostgreSQL、React、pytest、Vitest、Playwright

## Global Constraints

- 「绿灯 = `make check` 通过。」（arch §2）
- 「**不 mock 数据库**」；「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」（arch §5）
- 「`routers` 只做请求解析、鉴权、调用 service、返回」；「`services` 放业务规则，不依赖 FastAPI。」（arch §3）
- mypy strict；注释只写「为什么」；不记录令牌与请求体（arch §4）
- 改动只限导出：content/author_data 的 router、service、export、计数器（新文件可以）、main.py 里换计数器的一行、DataPanel.tsx 的下载部分、导出文案、相应测试与生成的接口文件。PR 38（origin/feature/update-guest-limits）随后合并，不改它碰的 /leave 部分。
- 公开仓库：不写邮箱、账号编号、IP、本机路径；不写手机厂商与型号。

## Tasks

### Task 1: 同一份导出只算一次，带大小与续传（后端）
- OpenSpec tasks: 1.1, 1.2, 2.1
- Proves: author-data / 同一份导出只算一次、导出可续传、导出自己的内容
- Files: 新建 apps/api/app/content/author_data/downloads.py；改 export.py、service.py、router.py、apps/api/app/main.py；测试 apps/api/tests/integration/test_author_export.py、apps/api/tests/unit/test_export_download.py；`make api-client` 更新 openapi.json 与 api-client
- Interfaces:
  - `ExportCounts(KeyedWindowCounter)`，构造 `ExportCounts()` = 3 次 / 86400 秒：`held(key: str, digest: str, now) -> datetime | None`（可重下时返回打包时间）；`claim(key, digest, now, *, spend: bool) -> datetime | int`（打包时间，或还要等的秒数；held 时 spend 扣 1；否则 take 成功后开新的，until=now+900 秒，left=30，spend 则 29）；`expire`、`drop` 同时清掉打开的那份。注销清理已经按 account_counters 调 drop/forget，沿用 main.py 现有登记。
  - `export.digest(texts, images) -> str`：对每个文本的名字与字节、每张图的 id/ext/size_bytes 做 sha256（带长度分隔）。
  - `export.length(texts, images) -> int | None`：Σ(30+n+size+16 + 46+n) + 22；超过 2147483647 或条目数 > 65535 返回 None。
  - `export.byte_range(header: str | None, length: int) -> tuple[int, int] | None`：`bytes=a-b|a-|-n` 返回含端点的区间；语法不认、多段、b<a 返回 None；a>=length 或 -0 抛 `RangeNotSatisfiable`。
  - `export.slice(stream, start, end)`：异步生成器，只产出 [start,end]，结束时 aclose 内层。
- RED: 集成测试：部分读取+重复请求后第 4 次仍 200、retryAfterSeconds 为 0；HEAD 200 带 Content-Length/Accept-Ranges/ETag（现状 405、无这些头）；3 段 206 拼接等于整份；If-Range 旧标识得 200；416；30 次后 429；改草稿后计第 2 次；15 分钟后计新的一次（用 app.state.clock 假时钟）；注销/退出后打开的那份清掉。单元测试：length 与真实打包长度一致（含空文件、非 ASCII 名）、byte_range 各分支。现有「超过次数」测试需要改成每次让内容变化或推进时钟。
- GREEN: service 先收集内容算 digest；`held` 为空且 `counts.wait` > 0 时 429；探测图片存储；`claim` 返回 int 则 429；用返回的时间打包。读到的图片字节数与 size_bytes 不符按 StorageUnavailable 处理。ETag = `"{digest[:32]}-{int(at.timestamp())}"`。路由 `api_route(methods=["GET","HEAD"])`；206 带 Content-Range 与分段 Content-Length；416 带 `Content-Range: bytes */N`（problem+json）；HEAD 不迭代生成器；保留 `_Download` 的 aclose。
- Verify: `cd apps/api && uv run pytest tests/unit tests/integration && uv run mypy . && uv run ruff check . && uv run ruff format --check .`；`make api-contract`

### Task 2: 页面提示与端到端
- OpenSpec tasks: 2.2, 3.1
- Proves: author-data / 下载提示与实际一致；导出可续传（经站点代理）
- Files: apps/web/src/features/post-authoring/messages.ts、apps/web/src/features/author-data/DataPanel.test.tsx、apps/web/e2e/author-data.spec.ts（DataPanel.tsx 无需改逻辑则不改）
- Interfaces: downloadStarted zh「已交给浏览器下载。没下成可以再点，15 分钟内内容没变不另算次数」en "Sent to your browser. If it didn’t save, press again: the same content within 15 min isn’t counted again"；downloadLimit zh「每 24 小时最多导出 3 次；内容没变时，15 分钟内重新下载不另算。」en "Up to 3 exports in 24 hours. Downloading the same content again within 15 min isn’t counted."
- RED: 组件测试断言新中英文字、按钮点后仍可用再点再次 assign；E2E 经站点地址发 HEAD 与两段 Range，拼起来等于下载到的文件
- GREEN: 只改文案
- Verify: `pnpm --dir apps/web exec vitest run src/features/author-data/DataPanel.test.tsx`；`pnpm --dir apps/web exec tsc --noEmit`；`make e2e E2E_ARGS="e2e/author-data.spec.ts"`

### Task 3: 30 次用完时说清楚（在合并 origin/main 之后）
- OpenSpec tasks: 4.1
- Proves: author-data / 同一份导出只算一次 / 不能无限重新打包；下载提示与实际一致 / 这一份的请求次数用完
- Files: downloads.py、service.py、schemas.py、author_data 测试、DataPanel.tsx（仅下载部分）、DataPanel.test.tsx、messages.ts、serverReasons.json、`make api-client` 生成文件
- Interfaces: `ExportCounts.spent(key, digest, now) -> bool`（同一份、未过期、剩余 0）；429 且 spent 时错误码 `export_spent`，detail「这份导出已被请求 30 次，24 小时内的 3 次导出也已用完」；`MyData.download_spent: bool`（仅当 retry_after_seconds > 0 时可为真）；文案键 downloadSpent 与 downloadLimit 见 design.md D9 修订
- RED: 集成测试 30 次后 429 代码为 export_spent、my-data downloadSpent 为 true 且 retryAfterSeconds > 0；组件测试中英文显示 downloadSpent 与「N 小时后可以再导出」，不出现「没有导出成功」
- GREEN: 如 Interfaces
- Verify: `cd apps/api && uv run pytest tests/integration/test_author_export.py tests/unit/test_export_download.py`；`pnpm --dir apps/web exec vitest run src/features/author-data/DataPanel.test.tsx`

### Task 4: 整分支复审的修复
- OpenSpec tasks: 5.1
- Proves: author-data / 导出不挤占别人；导出可续传
- Files: author_data 的 router、service、export、downloads；main.py；测试；messages.ts/serverReasons.json（如需）
- Interfaces: design.md D18 至 D20
- RED: 见规格两条 Scenario；超过 64 MiB 带 Range 得 200 且无 Accept-Ranges
- GREEN: 如 D18 至 D20
- Verify: 相关单个测试文件、mypy、ruff

### Task 5: 被拒时回到页面（复查 W2、S4、S1）
- OpenSpec tasks: 6.1
- Proves: author-data / 直接打开下载地址被拒时回到页面；下载提示与实际一致
- Files: author_data/router.py 与集成测试；DataPanel.tsx 下载部分与测试；messages.ts
- Interfaces: design.md D21、D22；303 `Location: /write/data?refused=<code>&wait=<seconds>`（无秒数时省略 wait）
- RED: Accept text/html 的 429/401/503 得 303；不带则原状；页面按 refused 显示中英文
- GREEN: 如 D21、D22
- Verify: 相关单个测试文件、mypy、ruff、tsc、eslint、prettier

## Review Focus

规格暗示、最容易咬人的五类输入（都已写进 Task 1 的 RED，测试名如下）：

1. 两个首次请求同时到达 → 只计一次（test_同一份导出只算一次__同时要只计一次）
2. 另一账号内容完全相同 → 各算各的（test_同一份导出只算一次__账号之间不共用）
3. `Range` 写法不认、多段或 `b<a` → 忽略，200 整份（test_导出可续传__不认的范围给整份）
4. 后缀范围比文件还长 → 206 整份（test_导出可续传__后缀超长）
5. 图片字节数与记录不符 → 中断，不交出长度不对的文件（test_导出自己的内容__图片大小不符时中断）

另需复查：

- 两个首次请求并发时是否只计一次（claim 内无 await）
- 提前结束的范围请求是否归还图片内存额度
- 中途读不到图片时是否仍然得不到可打开的完整文件
- 注销后内存里不留该账号

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1, 1.2, 2.1 | 1 |
| 2.2, 3.1 | 2 |
| 4.1 | 3 |
| 5.1 | 4 |
| 6.1 | 5 |
