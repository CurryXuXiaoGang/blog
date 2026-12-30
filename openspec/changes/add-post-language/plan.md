# Implementation Plan: add-post-language

Spec: openspec/changes/add-post-language/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 每篇文章有一个语言值（zh / en），写作页可选，所有显示其内容的地方按它标注。

**Architecture:** 草稿表与已发布表各加一列；写入走可选查询参数，响应只增字段；前端用 `htmlLang(language)` 取代固定的 `zh-CN`。

**Tech Stack:** FastAPI、SQLAlchemy、Alembic、Next.js、Vitest、Playwright。不加依赖。

**开工前提:** `feature/add-agent-drafts` 已合并进 main 且已归档，本分支已合入 main。迁移编号按当时的最新版本顺延（下文按 `0009` 写）。

## Global Constraints

- 「迁移必须向前兼容」「已应用的迁移文件不得修改」（arch.md §3）
- 「`repositories` 是**唯一**发 SQL 的地方」「`services` 放业务规则，不依赖 FastAPI」（arch.md §3）
- 「错误响应统一用 RFC 9457 `application/problem+json`」（arch.md §3）
- 「mypy 对 `apps/api` 用 strict」「`strict` 打开；禁止 `any`」（arch.md §4）
- 「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称」（arch.md §5）
- 「不 mock 数据库」（arch.md §5）
- 「**绿灯 = `make check` 通过。**」（arch.md §2）
- 界面只用现有令牌；320px 无横向滚动；移动端点击范围 ≥ 44×44 CSS px；`html lang` 随界面语言，内容区域标内容语言（docs/baseline/design.md §2、§5、§7、§8）
- 语言值只有 `zh`、`en`；页面标注值为 `zh-CN`、`en`
- 写入语言只用查询参数 `language`，请求体模型不增字段（design D3）
- 文案（中 / 英）：「文章语言」/ "Post language"；选项固定「中文」「English」

## Tasks

### Task 1: 数据库加语言列（先证明，再往下做）
- OpenSpec tasks: 1.1
- Proves: site-language / 公开接口给出文章语言 / 原有文章算中文
- Files: Create `apps/api/alembic/versions/20261230_0009_post_language.py`；Modify `apps/api/app/content/models.py`；Test `apps/api/tests/integration/test_migrations.py`
- Interfaces: Produces `Language = Literal["zh", "en"]`（`models.py`）；`Post.language`、`PostWorkingCopy.language: Mapped[str]`，`server_default="zh"`，非空，check 名 `language`
- RED: `test_迁移0009__原有文章算中文_旧式插入可用_回滚往返`：升到 0008 插一行 posts 与 working copy；升到 head，两行 `language == "zh"`；不带该列的 INSERT 成功且为 zh；`language='fr'` 抛 `IntegrityError`；降到 0008 列消失；再升成功。预期 FAIL（列不存在）
- GREEN: `upgrade()` 两表 `add_column` + `create_check_constraint`；`downgrade()` 反向
- Verify: `cd apps/api && uv run pytest tests/integration/test_migrations.py` → 全部 passed（含 `alembic check`）。提交 `feat(api): add post language columns`。**这一步不过就停下**

### Task 2: 写作接口接收并流转语言
- OpenSpec tasks: 1.2
- Proves: post-authoring / 语言随草稿与发布版本走 / 全部；语言参与自动保存与冲突处理 / 不带语言的保存、不合法的值；上线期间… / 旧页面配新后端
- Files: Modify `apps/api/app/content/admin_router.py`、`admin_service.py`、`admin_schemas.py`；Test `tests/integration/test_admin_save.py`、`test_admin_publish.py`、`test_admin_unpublish_discard.py`
- Interfaces: POST `/admin/posts` 与 PUT `/admin/posts/{id}` 增查询参数 `language: Language | None`；`create` / `save` / `replace_drafts` 增末位参数 `language: Language | None = None`（None：新建记 zh，保存保留原值）；`AdminPost`、`AdminPostSummary` 增必填 `language: Language`
- RED: 新建不带→zh、带 en→en；保存不带保留 en 且版本照常递增；`?language=fr` → 400，errors[0].field 为 `language`，内容不变；只改语言 → `hasUnpublishedChanges` 为真；发布后已发布行为 en、`updatedAt` 仍是改前的值；放弃修改回到已发布语言；首次发布 `updatedAt == publishedAt`
- GREEN: `_as_published` 含 `language`；发布时 `touch_updated_at` 只看标题、摘要、正文、地址是否变化或首次发布；`discard` 抄回语言
- Verify: `cd apps/api && uv run pytest tests/integration/test_admin_save.py tests/integration/test_admin_publish.py tests/integration/test_admin_unpublish_discard.py tests/integration/test_admin_posts.py` → passed。提交 `feat(api): save and publish post language`

### Task 3: 公开接口与图片库给出语言，更新客户端
- OpenSpec tasks: 1.3
- Proves: site-language / 公开接口给出文章语言 / 列表与详情、没发布的改动看不到
- Files: Modify `apps/api/app/content/schemas.py`、`services.py`、`media/schemas.py`、`media/service.py`、`media/repositories.py`；Regenerate `apps/api/openapi.json`、`apps/web/src/lib/api-client/`；Modify 受类型影响的前端测试样例；Test `tests/integration/test_post_list_api.py`、`test_post_detail_api.py`、`test_media_library.py`
- Interfaces: `PostSummary`、`PostLink`、`AdminMediaPost` 增 `language`；`AdminMediaItem` 增 `alt_language`（JSON `altLanguage`，取给出 alt 的那份正文所属的语言：草稿正文取草稿语言，已发布正文取已发布语言；alt 为空时 `zh`）
- RED: 英文与中文两篇的列表、详情、`previous.language`；草稿改语言未发布时详情仍 zh；图片库的两个字段
- GREEN: 三个模型与两处查询加字段；`make api-client`
- Verify: `cd apps/api && uv run pytest tests/integration` → passed；`make api-contract`（提交生成物之后）→ 通过；`pnpm --dir apps/web exec tsc --noEmit` → 无错误。提交 `feat(api): expose post language`

### Task 4: 读者端按文章语言标注
- OpenSpec tasks: 2.1
- Proves: site-language / 内容保持原文并标明语言 / 全部
- Files: Modify `apps/web/src/features/post-listing/PostList.tsx`、`post-reading/{ArticleView,Article,Toc,PostNav,renderMarkdown}.tsx`，`post-authoring/{Preview,PreviewPane}.tsx`（只为传参）；Test `post-reading/Article.test.tsx`、`renderMarkdown.test.tsx`，Create `post-listing/PostList.test.tsx`
- Interfaces: `renderMarkdown(source, options)` 的 options 增 `language?: Lang`（默认 `zh`）；`ArticleView`、`Toc`、`Preview` 增 prop `language: Lang`；`PostNav` 用每个 `PostLink.language`
- RED: 英文文章的 h1、正文容器、`pre` 内容、表格、目录 `ul` 为 `lang="en"`，复制按钮仍是界面语言；列表中英混排逐项正确；上下篇各按自己
- GREEN: 一律 `htmlLang(language)`
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-reading src/features/post-listing` → passed。提交 `feat(web): mark content with post language`

### Task 5: 编辑状态带语言
- OpenSpec tasks: 3.1
- Proves: post-authoring / 语言参与自动保存与冲突处理 / 两处改语言、保存不了时选择不丢、旧的本机备份；上线期间… / 新页面配旧后端；选择文章语言 / 空白新文章只改语言
- Files: Modify `apps/web/src/lib/admin-api.ts`、`post-authoring/{saveController,backup,Editor,Actions}.ts(x)`、`SaveStatus.tsx`（字段名）、`messages.ts`；Test 同名 `*.test.ts(x)`
- Interfaces: `PostFields` 增 `language: Lang`；`BLANK.language = 'zh'`；导出 `isBlank(fields): boolean`（只看四个文字项）；`api.create(id, fields)` / `api.save(id, version, fields)` 把 `language` 放进 query、从 body 去掉；备份解析结果的 `language` 可缺省，缺省时恢复沿用服务器值
- RED: 只改语言触发保存；请求 query 有、body 没有；空白新文章只改语言不调用 create、`dirty` 为假；之后填标题时 create 带 en；旧备份恢复保留 en；**假后端回应不带 language：新建 en 草稿不出现 conflict，phase 为 unsaved；zh 草稿为 saved**；响应缺 language 时 `pick` 得 zh
- GREEN: 比较「回应与所发」处用同一个辅助函数：回应缺 `language` 时只比四项；`same(x, BLANK)` 的几处换成 `isBlank`
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring src/lib/admin-api.test.ts` → passed。提交 `feat(web): autosave post language`

### Task 6: 语言单选控件
- OpenSpec tasks: 3.2
- Proves: post-authoring / 选择文章语言 / 新文章默认中文
- Files: Create `post-authoring/LanguageField.tsx`、`LanguageField.test.tsx`；Modify `Editor.tsx`（放在 `.fields` 里标题之上）、`ConflictPanel.tsx`（差异项含语言）、`messages.ts`、`write.module.css`
- Interfaces: `LanguageField({ value: Lang, onChange(language: Lang), error?: string, disabled?: boolean })`
- RED: `fieldset` 名「文章语言」/"Post language"；默认选中「中文」；选项 `lang` 各为 zh-CN、en；说明句经 `aria-describedby` 关联；冲突面板列出语言两边的值；放弃修改后回显已发布值
- GREEN: 两个原生 radio，label 高 ≥ 44px；说明「正文用什么语言就选什么，读屏软件按它朗读；不会翻译文章」/ "Pick the language you write in; screen readers use it. The post is not translated."
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring` → passed。提交 `feat(web): choose post language`

### Task 7: 不符提醒（owner 不要则整个删掉）
- OpenSpec tasks: 3.3
- Proves: post-authoring / 语言与正文明显不符时提醒 / 全部
- Files: Create `post-authoring/languageMismatch.ts`、`languageMismatch.test.ts`；Modify `confirmText.ts`、`confirmText.test.ts`、`messages.ts`
- Interfaces: `languageMismatch(bodyMarkdown: string, language: Lang): Lang | null`（返回正文看起来的语言；相符或看不出为 null）
- RED: 规格三个场景；边界 29/30 个单词、汉字恰为单词数十分之一（不提醒）、99/100 个汉字；代码块、行内代码、链接地址、HTML 标签不计
- GREEN: 汉字 `\p{Script=Han}`，单词 `[A-Za-z]+(['’-][A-Za-z]+)*`；文案「正文看起来是英文，文章语言选的是中文」「正文看起来是中文，文章语言选的是 English」及对应英文
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring/languageMismatch.test.ts src/features/post-authoring/confirmText.test.ts` → passed。提交 `feat(web): warn on language mismatch`

### Task 8: 写作页其余标注
- OpenSpec tasks: 3.4
- Proves: site-language / 作者写的内容不翻译 / 全部
- Files: Modify `post-authoring/{Field,ImagePanel,ConflictPanel,ConfirmDialog,Actions,PostTable,ImageLibrary,Editor}.tsx`、`lib/i18n/lang.ts`（删 `CONTENT_LANG`）；Test 对应 `*.test.tsx`
- Interfaces: `Field`、`ImagePanel`、`ConfirmDialog` 增 prop `language: Lang`
- RED: 改选后各输入框 `lang` 立即变；列表、本机备份、冲突两侧、确认框标题、图片页按各自语言
- GREEN: `htmlLang(...)`；本机备份缺语言时用对应文章的语言
- Verify: `pnpm --dir apps/web exec vitest run` → passed；`git grep CONTENT_LANG apps/web/src` → 无输出。提交 `feat(web): mark authored content language`

### Task 9: 代存稿件带语言
- OpenSpec tasks: 4.1、4.2
- Proves: agent-drafts / 稿件包可以带文章语言 / 全部；投递包必须完整且合格 / 语言值不认识
- Files: Modify `apps/api/app/content/inbox/{package,service}.py`、`apps/web/src/features/post-authoring/serverReasons.json`、`docs/agent-drafts.md`；Test `tests/unit/test_draft_package.py`、`tests/integration/test_agent_drafts.py`、`tests/unit/test_agent_draft_docs.py`
- Interfaces: `Package.language: Language`（默认 `"zh"`）
- RED: `language: "fr"` 与非字符串被拒；不写为 zh；不带语言的包 `post_id` 等于改动前写死的期望值；`en` 包编号不同；存稿与替换后草稿语言为 en；提示句登记测试
- GREEN: 允许键加 `language`；散列字典仅 `en` 时加该键；提示句改为「…可另加 replace（true 或 false）和 language（zh 或 en）」，同步 `serverReasons.json`；用法页按 design.md 改
- Verify: `cd apps/api && uv run pytest tests/unit/test_draft_package.py tests/unit/test_agent_draft_docs.py tests/unit/test_reasons_registered.py tests/integration/test_agent_drafts.py` → passed。提交 `feat(api): accept language in draft packages`

### Task 10: 端到端与全量
- OpenSpec tasks: 5.1
- Proves: post-authoring / 选择文章语言 / 手机宽度与键盘；语言随草稿与发布版本走 / 给已发布文章补选
- Files: Create `apps/web/e2e/post-language.spec.ts`
- Interfaces: 用现有 `e2e/seed.ts`、`auth.ts`
- RED: 建「示例中文」「示例 English」「示例中英混合」；补选→更新前读者页 zh-CN、之后 en；320px（根字号 16 与 32）中英界面无横滚；纯键盘改选；axe 无 serious / critical
- GREEN: 只修它发现的问题
- Verify: `make check` 通过；`make e2e` 0 failed。提交 `test(web): post language end to end`

## Review Focus

- 新页面对旧后端新建英文草稿：不能弹出冲突面板（Task 5）
- 上线前写下的本机备份：恢复后不能把英文改回中文（Task 5）
- 只改语言就点「更新」：读者端要变，更新日期不变（Task 2）
- 正文几乎全是代码的文章：不该误提醒（Task 7）
- 旧稿件包重投：必须仍认作同一篇（Task 9）

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 2.1 | 4 |
| 3.1 | 5 |
| 3.2 | 6 |
| 3.3 | 7 |
| 3.4 | 8 |
| 4.1、4.2 | 9 |
| 5.1 | 10 |
