# Implementation Plan: add-write-english

Spec: openspec/changes/add-write-english/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 写作页、编辑页、图片页中英两套，切换不碰稿子。

**Architecture:** 写作页沿用公开页面的 `LanguageProvider`，删掉固定中文；文字进自己的表，状态里只存 key，渲染时翻；后端原因按代码在前端翻。

**Tech Stack:** Next 16、React 19、Vitest、Playwright、FastAPI、pytest。

## Global Constraints

- 绿灯 = `make check` 通过；端到端 = `make e2e`（arch §2）。
- TDD：先写失败测试并确认按预期失败；纯样式可例外，须写明替代验证（sdd-standard §4）。
- 每个 Scenario 至少一个自动化测试，测试名包含 Requirement 或 Scenario 的名称（arch §5）。
- `features` 之间只经 `index.ts`；`components` 不导入 `features`（arch §3）。
- TS strict、禁 `any`、mypy strict；注释只写「为什么」（arch §4）。
- 320px 无横向滚动条，可点区域 44×44（design 基线）。
- 中英文字以 design.md「中英对照表」为准，逐字使用。
- **建控制器、上传队列、备份、离开拦截的 effect 不得依赖 `t`、`lang`；状态里不存译好的句子；`key`、`id` 不用译文**（design D3、D4）。
- 现有中文测试的断言不改（预览说明一句除外）：它们证明中文没变。
- 提交用 Conventional Commits；仓库公开，不写邮箱、账号 ID、密钥、本机路径。

## Review Focus

1. 插入图片正等组字结束时账号答复换了语言：语法只插一次（Task 6）。
2. 文章标题里含 `{slug}`、`$&`：确认框原样显示，不二次替换（Task 5）。
3. 删除图片请求进行中换语言：框不关，两个按钮仍不可点（Task 7）。
4. 新页面配旧后端，`storage_full` 没有 `params`：显示通用说明，不露出 `{used}`（Task 3）。
5. Cookie 被禁时在编辑页点「English」：本页换语言，稿子还在（Task 1）。

## Tasks

### Task 1: 打开写作页面的语言
- OpenSpec tasks: 1.1
- Proves: site-language / 写作页面的界面语言；写作页面的首屏 / 返回的页面已是英文；切换语言不影响稿子（按钮不夺焦点）
- Files: Modify `apps/web/src/lib/i18n/{LanguageProvider.tsx,lang.ts,messages.ts}`、`app/layout.tsx`、`proxy.ts`、`components/SiteNav.tsx`、`app/write/page.tsx`、`app/write/edit/page.tsx`、`app/write/images/page.tsx` 及各自的测试
- Interfaces:
  - `I18n` 去掉 `fixed`；删除 `isWritePath`、`FIXED_HEADER`
  - `lang.ts` 新增 `export const CONTENT_LANG = 'zh-CN'`
  - `messages.ts` 新增 `writeTitle`、`editTitle`、`imagesTitle`
- RED: `LanguageProvider.test.tsx`：`/write` 下 `initialLang='en'` 得到 `en`、点击写记录；Cookie 写入抛错时仍换语言。`SiteNav.test.tsx`：语言按钮的 `mousedown` 事件 `defaultPrevented === true`。`app/write/page.test.tsx`：`Accept-Language: en` 时 `generateMetadata()` 标题是 `Write`。删掉代理、版式、上下文里「固定中文」的用例。失败原因：仍固定中文
- GREEN: 三个页面改用 `generateMetadata` + `<DocumentTitle k=…/>`（照首页写法，保留 `robots`）；按钮加 `onMouseDown={(e) => e.preventDefault()}`
- Verify: `pnpm --dir apps/web exec vitest run src/lib/i18n src/components src/app src/proxy.test.ts` → 全过

### Task 2: 文字表、列表页与身份提示
- OpenSpec tasks: 1.2
- Proves: site-language / 写作页面的英文界面 / 列表与编辑页（列表部分）、空状态与读取失败、没有权限；作者写的内容不翻译 / 没有标题
- Files: Create `apps/web/src/features/post-authoring/{messages.ts,useWriteText.ts,testLang.tsx,messages.test.ts}`；Modify `PostTable.tsx`、`StatusBadge.tsx`、`AuthNotice.tsx`、`DiscardButton.tsx` 及测试
- Interfaces:
  - `messages.ts`：`zh`、`type WriteKey = keyof typeof zh`、`en: Record<WriteKey, string>`、`write(lang: Lang, key: WriteKey, values?: Record<string, string | number>): string`、`type Problem = { key: WriteKey; values?: Record<string, string | number> }`
  - `useWriteText(): Translate`，`type Translate = (key: WriteKey, values?) => string`
  - `AuthNotice.tsx`：`identityKey(kind: IdentityKind): WriteKey`，替换 `identityTitle`
  - `testLang.tsx`：`renderIn(lang: Lang, ui: ReactNode)` 返回 `render` 结果加 `switchTo(lang: Lang): void`
- RED: `messages.test.ts`：两表 key 相同、同一 key 的 `{…}` 集合相同、`en` 的值不含中文与全角标点；`PostTable.test.tsx` 加英文用例（对照表「列表」各句，空标题为「Untitled」，内容标题 `lang="zh-CN"`，「Untitled」不带 `zh-CN`）。失败原因：模块不存在、文字是中文
- GREEN: 替换用函数回调，值不再二次展开
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring` → 全过

### Task 3: 后端原因
- OpenSpec tasks: 2.1、2.2
- Proves: site-language / 服务器原因用界面语言（三个场景）
- Files: Modify `apps/api/app/core/{errors.py,problem.py}`、`app/content/media/service.py`、`apps/api/openapi.json`、`apps/web/src/lib/api-client/`（生成）、`lib/admin-api.ts`、`features/post-authoring/messages.ts`；Create `features/post-authoring/{reasons.ts,reasons.test.ts,serverReasons.json}`、`apps/api/tests/unit/test_reasons_registered.py`
- Interfaces:
  - `ProblemDetails.params: dict[str, int] | None`
  - `TooManyRequestsError(message, retry_after_seconds, *, headers=None, extra: dict[str, object] | None = None)`
  - 超日限：`extra={"code": "daily_limit", "params": {"limit": DAILY_LIMIT}}`；`storage_full`：`params={"usedBytes": usage.total_bytes}`
  - `AdminFailure` 的 refused 改为 `{ kind: 'refused'; code: string; params?: Record<string, number>; stops?: boolean }`；`classifyUpload` 的 code：400 取 `errors[0].code`，409、410、503 取 `code`，429 取 `code`，413 为 `too_large`
  - `reasons.ts`：`fieldProblem(error: FieldError): Problem`、`refusalProblem(code: string, params?: Record<string, number>): Problem`
- RED: `test_media_upload.py` 断言两处 `code` 与 `params`。`test_reasons_registered.py`：用 `ast` 收集 `app/**/*.py` 中含中文或全角标点的字符串（跳过文档串，f-string 的洞记作 `{}`），集合须等于 JSON 的键。`reasons.test.ts`：JSON 中非 `null` 的值都是 `WriteKey`，且 `zh[key]` 把 `{名}` 换成 `{}` 后等于该键；`refusalProblem('nope')` 为 `serverBroke`；`storage_full` 无 `params` 时也是 `serverBroke`；`fieldProblem` 按 design D8。失败原因：文件与字段不存在
- GREEN: 页面发不出的 pydantic 三句、各页面不显示的句子值为 `null`；`usedBytes` 用 `sizeText` 成字。`make api-client` 重生成
- Verify: `make api-contract`、`cd apps/api && uv run pytest tests/unit tests/integration/test_media_upload.py` → 全过

### Task 4: 编辑页
- OpenSpec tasks: 3.1
- Proves: site-language / 写作页面的英文界面 / 列表与编辑页（编辑部分）；切换语言不影响稿子 / 写到一半切换、自动保存时机不变、冲突与恢复提示
- Files: Modify `Editor.tsx`、`Field.tsx`、`Actions.tsx`、`SaveStatus.tsx`、`ConflictPanel.tsx`、`DeletedPanel.tsx`、`messages.ts` 及测试
- Interfaces:
  - `FIELD_KEYS: Record<string, WriteKey>` 替换 `FIELD_LABELS`；`BLANK_SAVE` 改为 key `writeBeforeSaving`
  - 内容输入框与冲突版本带 `lang={CONTENT_LANG}`
- RED: `Editor.test.tsx` 用 `renderIn`：打字后 `switchTo('en')`，正文框是同一个节点、值与 `selectionStart/End` 不变、`api.get` 只调 1 次；假定时器下停打 1 秒换语言，第 3 秒恰好 1 次 `save`；冲突面板换语言前后只读正文框是同一节点。各组件加英文断言。失败原因：文字仍中文；冲突面板以中文作 `key` 而重建
- GREEN: 冲突面板 `key` 改为 `'theirs'`、`'mine'`；`Field` 的长度错误渲染时拼；字段错误经 `fieldProblem`
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring` → 全过

### Task 5: 确认框与离开提醒
- OpenSpec tasks: 3.2
- Proves: site-language / 写作页面的英文界面 / 发布确认框、离开未保存的页面；切换语言不影响稿子 / 确认框开着时账号答复到达
- Files: Modify `confirmText.ts`、`Actions.tsx`、`DiscardButton.tsx`、`leaveGuard.ts`、`Editor.tsx`、`messages.ts` 及测试
- Interfaces:
  - `publishConfirm(post, fields, t: Translate): ConfirmText`，`unpublishConfirm(t)`、`discardConfirm(t)`、`deleteConfirm(title, t)`、`dropConfirm(title, t)`
  - `Actions` 的 `Question = { kind; seen }`，文字每次渲染由 `seen` 现拼
  - `installLeaveGuard(isDirty: () => boolean, question: () => string)`
- RED: `confirmText.test.ts` 英文：1 张与 2 张没描述的单复数、标题 `{slug}$&` 原样；`Actions.test.tsx`：开框后 `switchTo('en')`，框仍开、点「Publish」以打开时的内容调用一次；`leaveGuard.test.ts`：句子在点击时取。失败原因：签名不符
- GREEN: `Editor` 用 ref 保存当前句子，effect 依赖不变
- Verify: 同 Task 4

### Task 6: 插图区与上传队列
- OpenSpec tasks: 3.3
- Proves: site-language / 切换语言不影响稿子 / 图片上传中切换、组字中切换；服务器原因用界面语言 / 带数字的原因
- Files: Modify `ImagePanel.tsx`、`uploadQueue.ts`、`processImage.ts`、`messages.ts` 及测试
- Interfaces:
  - `UploadItem.message` 改为 `problem?: Problem`
  - `ProcessedImage` 失败分支改为 `{ ok: false; reason: WriteKey }`
- RED: `ImagePanel.test.tsx`：三张图传到一半 `switchTo('en')`，条目与 `uploadImage` 调用次数不变、状态变英文；组字中换语言后结束组字，图片语法只插一次；`storage_full` 带 `usedBytes` 显示「1.99 GB」且无中文。`uploadQueue.test.ts`、`processImage.test.ts` 改断言 key。失败原因：存的是中文
- GREEN: 渲染时 `t(problem.key, problem.values)`；队列的 effect 依赖保持 `[api, insert, pendingRef]`
- Verify: 同 Task 4

### Task 7: 图片页
- OpenSpec tasks: 3.4
- Proves: site-language / 写作页面的英文界面 / 图片页、空状态与读取失败
- Files: Modify `ImageLibrary.tsx`、`usage.ts`、`messages.ts` 及测试
- Interfaces: `sizeText(bytes: number, t: Translate): string`、`usageHints(usage: MediaUsage, t: Translate): string[]`
- RED: 英文：卡片、用在哪里、删除确认框各句；删除进行中 `switchTo('en')` 框仍开且两按钮 `disabled`；`usage.test.ts`：`under 1 MB`、`1.99 GB`。失败原因：中文
- GREEN: 提示行的 `key` 用序号或代号，不用译文；标题与描述带 `lang={CONTENT_LANG}`
- Verify: 同 Task 4

### Task 8: 预览
- OpenSpec tasks: 3.5
- Proves: site-language / 预览用作者的界面语言；作者写的内容不翻译 / 英文界面编辑中文文章
- Files: Modify `Preview.tsx`、`PreviewPane.tsx`、`lib/i18n/lang.ts` 的使用方（`features/post-reading/renderMarkdown.tsx` 改引 `CONTENT_LANG`）、`messages.ts` 及测试
- Interfaces: 无新增
- RED: `Editor.preview.test.tsx`：英文下有「Contents」「Copy」与英文说明；`switchTo('zh')` 后仍在预览、控件是中文、正文节点不变。失败原因：说明是中文
- GREEN: 说明句按对照表（中文一并改）
- Verify: 同 Task 4

### Task 9: 中文字面量检查
- OpenSpec tasks: 4.1
- Proves: site-language / 写作页面的英文界面（防漏翻，design D9）
- Files: Modify `apps/web/eslint.config.mjs`、`src/lint-rules.test.ts`、`features/post-reading/renderMarkdown.tsx`（两行豁免）
- Interfaces: `no-restricted-syntax`，正则 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`，选择器 `Literal`、`TemplateElement`、`JSXText`；忽略 `**/*.test.{ts,tsx}`、`src/lib/i18n/messages.ts`、`src/features/post-authoring/messages.ts`
- RED: `lint-rules.test.ts`：组件里的中文字符串、模板、JSX 文字各报一次，注释与 `messages.ts` 不报。失败原因：没有规则
- GREEN: 加规则；残留逐个移进文字表
- Verify: `make lint` → 通过

### Task 10: 端到端、窄屏与能力地图
- OpenSpec tasks: 4.2、4.3、4.4
- Proves: site-language / 切换语言不影响稿子（全部）、写作页面的首屏、写作页面英文界面的窄屏、其他规格的中文文字
- Files: Create `apps/web/e2e/write-language.spec.ts`；Modify `e2e/language.spec.ts`（删「写作页面固定中文」组，改首屏的 `/write` 标题）、`features/post-authoring/write.module.css`、`docs/baseline/prod.md`
- Interfaces: 无
- RED: 新用例：正文中间打字后点「English」，焦点与选区在原处、`Control+Z` 撤销、没有新的 document 与 `/api/v1/admin/posts/` 读取请求；CDP `Input.imeSetComposition` 组字中点按钮不丢字；带与不带 `cx_access` 请求 `/write` 的文字相同；英文 320px（根字号 16、32px）列表、编辑页、确认框、图片页无横向滚动、按钮不重叠、页脚链接在固定栏上方；axe 浅深色。失败原因：按钮不换行而溢出
- GREEN: `.button, .primary` 去 `white-space: nowrap`，加 `text-align: center`、`padding-block: var(--space-2)`（纯样式，以 E2E 验证）；`prod.md` §3 一行按 design D15
- Verify: `make e2e` → 全过；`make check` → 通过

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1、2.2 | 3 |
| 3.1 | 4 |
| 3.2 | 5 |
| 3.3 | 6 |
| 3.4 | 7 |
| 3.5 | 8 |
| 4.1 | 9 |
| 4.2、4.3、4.4 | 10 |
