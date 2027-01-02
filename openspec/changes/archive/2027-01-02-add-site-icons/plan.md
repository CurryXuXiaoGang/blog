# Implementation Plan: add-site-icons

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development；每个 Task 走 superpowers:test-driven-development。

Spec: openspec/changes/add-site-icons/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 全部页面带上主人选定的笔尖图标。
**Architecture:** 只用 Next 16.5.2 的图标文件约定；不改任何现有源码文件。

## Global Constraints

- 「绿灯 = `make check` 通过。」（arch §2）本机按协调者要求只跑受影响部分，整套与 e2e 由 CI 跑。
- 「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」（arch §5）
- 图不改：三个文件与 `.superpowers/favicon/` 逐字节一致。
- 不改 layout、首页、文章页、页头、proxy、next.config。
- 仓库公开：代码与记录里不写邮箱、账号编号、本机路径、花费。
- 端口不用 3100、5175、5532、8100、9200、3300–3303；不用 colima；只停自己起的进程。

## Tasks

### Task 1: 图标文件与测试

- OpenSpec tasks: 1.1、1.2、1.3
- Proves: site-shell / 页面带站点图标 / 全部 4 个 Scenario
- Files:
  - Create: `apps/web/src/app/icons.test.ts`、`apps/web/e2e/site-icons.spec.ts`
  - Create（二进制复制）: `apps/web/src/app/favicon.ico` ← `favicon.ico`、`apps/web/src/app/icon.svg` ← `favicon.svg`、`apps/web/src/app/apple-icon.png` ← `apple-touch-icon.png`（源目录 `.superpowers/favicon/`）
- Interfaces:
  - 两个测试里的 sha256：
    - favicon.ico `f04cc84721ee0b804993c78581bbf79e31219ea251188ec1858b970ea01c529e`
    - icon.svg `96d8be7e43404304d3d6c81c5b924e1d96b2cc696579f9796402abf61b661d60`
    - apple-icon.png `c7ed9e1342ec5ec8232a57bf844e6c78ea582df53652bdb78036f76a453bf94e`
  - e2e 只用 `request` fixture；数据用 `./seed` 的 `seedPosts`、`clearPosts`、`seedAuthor`、`clearAuthors`、`compose`。
- RED:
  - `icons.test.ts`（首行 `// @vitest-environment node`）：`页面带站点图标 / %s 与选定的图一字节不差`，对三个文件读 `join(import.meta.dirname, name)` 算 sha256。预期失败：ENOENT。
  - `site-icons.spec.ts` 公共断言 `expectIcons(html)`：取 `<head>` 内 `rel` 含 `icon` 的 `<link>`，恰好 3 个，依次
    1. `rel="icon"`，href 匹配 `^/favicon\.ico\?favicon\.[0-9a-z_~-]+\.ico$`，`sizes="48x48"`，`type="image/x-icon"`
    2. `rel="icon"`，href 匹配 `^/icon\.svg\?icon\.[0-9a-z_~-]+\.svg$`，`sizes="any"`，`type="image/svg+xml"`
    3. `rel="apple-touch-icon"`，href 匹配 `^/apple-icon\.png\?apple-icon\.[0-9a-z_~-]+\.png$`，`sizes="180x180"`，`type="image/png"`
  - 用例（名称前缀 `页面带站点图标 / `）：
    - `首页、列表与写作页声明三个图标`：`/`、`/archive`、`/tags`、`/search`、`/subscribe`、`/me`、`/write`、`/write/edit`、`/write/images`、`/write/profile`、`/write/data`，各 200 且 `expectIcons`
    - `文章页与作者主页声明三个图标`：先 seed 一篇文章与一个作者，`/posts/<slug>/`、`/authors/<handle>/` 各 200
    - `页面不存在时`：`/no-such-page` 404
    - `取图标文件`：从首页取三个 href，用 `{ maxRedirects: 0 }` 请求，断言 200、`content-type`、body 的 sha256
    - `浏览器自己请求 /favicon.ico`：200、`image/x-icon`、sha256；`cache-control` 不含 `immutable` 且 `max-age` ≤ 86400
    - `读不出来时`：`compose(['stop','api'])`，`try` 里断言 `/posts/<slug>/` 为 503 且 `expectIcons`、`/favicon.ico` 仍 200；`finally` `compose(['up','-d','--wait','api'])`（同 `post-address.spec.ts`，`test.setTimeout(120_000)`）
  - 本机跑法：建临时 `apps/web/playwright.icons.tmp.config.ts`（`testDir: './e2e'`、`baseURL` 端口 3457、`webServer` 只起 `pnpm exec next start --port 3457`、`reuseExistingServer: false`、env `API_INTERNAL_URL=http://127.0.0.1:1`），先确认端口空闲，`pnpm build` 后
    `pnpm exec playwright test -c playwright.icons.tmp.config.ts e2e/site-icons.spec.ts -g "首页、列表|页面不存在|取图标|自己请求"`。
    预期失败：标签数为 0、/favicon.ico 404。跑完删掉临时配置，不提交。
    （首页、写作页、不存在的页面在本机验证；文章页、作者主页、停 api 的用例要数据，由 CI 验证。）
- GREEN: 复制三个文件，不写代码。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/app/icons.test.ts` → 3 passed
  - 上面的本机 e2e 子集 → 4 passed
  - `pnpm --dir apps/web exec eslint . && pnpm --dir apps/web exec prettier --check . && pnpm --dir apps/web exec tsc --noEmit && pnpm --dir apps/web build` → 退出码 0
  - 换图核对：仓库外 `mktemp -d` 里复制 `apps/web`，给 `src/app/icon.svg` 追加一个换行，构建并起在 3457，`/` 里 SVG 的 href 与改前不同；停掉自己起的进程
- Commit: `feat(web): 全站加笔尖浏览器图标`

### Task 2: 页面比较不看行编号（复查 C1）

- OpenSpec tasks: 2.1、2.2
- Proves: 现有要求 公开页面不依赖登录状态、只在需要身份的接口读取登录 Cookie 的页面比较在有图标时仍成立
- Files:
  - Create: `apps/web/e2e/same-page.spec.ts`
  - Modify: `apps/web/e2e/same-page.ts`（`expectSamePage(actual, expected)` 签名不变）
- RED: 两份内容相同、行编号与次序不同的文档应判相同；旧实现失败。
- GREEN: design D8、D9。
- Verify:
  - 只跑这一个 spec（临时配置放仓库外，不起站点）→ 全过
  - 保存的真页面数据：改编号判相同；数据或标记里加 `/write` 链接、少一行、改一处文字判不同
  - `eslint`、`tsc --noEmit`、`prettier --check` 通过；整套 e2e 交给 CI
- Commit: `test(web): 页面比较不看 React 数据的行编号`

## Review Focus

- 带尾斜杠的文章地址与 proxy 的跳转不影响图标地址（图标地址无尾斜杠；`取图标文件` 用 `maxRedirects: 0` 钉住）。
- 英文界面的页面同样带图标：标签来自根路由段，与语言无关；不另加用例。
- 站点镜像（standalone）里图标仍可取：图标编进 `.next`，不依赖 `public/`；CI 的镜像构建不查图标，发布后抽查 `/favicon.ico`。
- 深色标签栏上图标可辨：图自带蓝底，由协调者截图确认。
- 不带 SVG 支持的浏览器：靠 ICO，`取图标文件` 覆盖其内容。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 RED |
| 1.2 | Task 1 GREEN / Verify |
| 1.3 | Task 1 Verify（换图核对） |
| 2.1 | Task 2 RED |
| 2.2 | Task 2 GREEN / Verify |
