# Implementation Plan: add-post-language

Spec: openspec/changes/add-post-language/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 每篇文章有一个语言值（zh / en），写作页可选，所有显示其内容的地方按它标注。

**Architecture:** 草稿表与已发布表各加一列；写入照标签的做法（请求里可省略、改过才发、回应缺字段算没说）；读接口只增字段，公开列表另加可选参数 `language`；前端用 `htmlLang(language)` 取代固定的 `zh-CN`。

**Tech Stack:** FastAPI、SQLAlchemy、Alembic、Next.js、Vitest、Playwright。不加依赖。

**开工前提:** 标签与归档已合进 main，本分支已合入 main，迁移头是 `0009`。

## Global Constraints

- 「迁移必须向前兼容」「已应用的迁移文件不得修改」（arch.md §3）
- 「`repositories` 是**唯一**发 SQL 的地方」「`services` 放业务规则，不依赖 FastAPI」（arch.md §3）
- 「错误响应统一用 RFC 9457 `application/problem+json`」（arch.md §3）
- 「mypy 对 `apps/api` 用 strict」「`strict` 打开；禁止 `any`」（arch.md §4）
- 「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称」（arch.md §5）
- 「不 mock 数据库」（arch.md §5）
- 「**绿灯 = `make check` 通过。**」（arch.md §2）
- 界面只用现有令牌；320px 无横向滚动；移动端点击范围 ≥ 44×44 CSS px；`html lang` 随界面语言（docs/baseline/design.md §2、§5、§7、§8）
- 语言值只有 `zh`、`en`；页面标注值为 `zh-CN`、`en`；标签名不随文章语言
- 页面只在语言与已知服务器值不同时发送；回应缺 `language` 不当作中文（design D3、D4）
- 只改语言不动 `updated_at`
- 文案（中 / 英）：「文章语言」/ "Post language"；选项固定「中文」「English」

## Tasks

### Task 1: 数据库加语言列（先证明，再往下做）
- OpenSpec tasks: 1.1
- Proves: site-language / 公开接口给出文章语言 / 原有文章算中文
- Files: Create `apps/api/alembic/versions/20261231_0010_post_language.py`；Modify `apps/api/app/content/models.py`；Test `apps/api/tests/integration/test_migrations.py`
- Interfaces: `revision = "0010"`、`down_revision = "0009"`；`Language = Literal["zh", "en"]`（`models.py`）；`Post.language`、`PostWorkingCopy.language: Mapped[str]`，`server_default="zh"`，非空，check 名 `language`
- RED: `test_迁移0010__原有文章算中文_旧式插入可用_回滚往返`：升到 0009 插一行 posts 与 working copy；升到 head，两行为 zh；不带该列的 INSERT 得 zh；`fr` 抛 `IntegrityError`；降到 0009 列消失；再升成功。预期 FAIL（列不存在）
- GREEN: `upgrade()` 两表 `add_column` + `create_check_constraint`；`downgrade()` 反向
- Verify: `cd apps/api && uv run pytest tests/integration/test_migrations.py` → passed（含 `alembic check`）。提交 `feat(api): add post language columns`。**不过就停下**

### Task 2: 写作接口接收并流转语言
- OpenSpec tasks: 1.2
- Proves: post-authoring / 语言随草稿与发布版本走 / 全部；语言参与自动保存与冲突处理 / 不带语言的保存、不合法的值；上线期间… / 旧页面配新后端
- Files: Modify `apps/api/app/content/admin_schemas.py`、`admin_service.py`；Test `tests/integration/test_admin_save.py`、`test_admin_publish.py`、`test_admin_unpublish_discard.py`、`test_admin_posts.py`
- Interfaces: `PostInput.language: Language | None = None`（省略：新建记 zh，保存保留；`insert_working_copy` 已丢掉 None）；`AdminPostSummary.language: Language`（必填）
- RED: 新建不带→zh、带 en→en；保存不带保留 en；`fr` → 400，field `language`；只改语言 → 版本递增、`hasUnpublishedChanges` 真；发布后读者版为 en 且 `updatedAt` 不变；放弃修改回已发布值；删草稿后列为 zh；首次发布 `updatedAt == publishedAt`
- GREEN: `_has_unpublished_changes` 加语言比较；`publish` 把 `copy.language` 单独传给 `insert_post` / `update_post`（**不进 `_as_published`**）；`discard` 抄回；`_empty` 复位
- Verify: `cd apps/api && uv run pytest tests/integration/test_admin_save.py tests/integration/test_admin_publish.py tests/integration/test_admin_unpublish_discard.py tests/integration/test_admin_posts.py` → passed。提交 `feat(api): save and publish post language`

### Task 3: 读接口给出语言，更新客户端
- OpenSpec tasks: 1.3（1.4 已在 add-post-tags 里补，本 change 不做）
- Proves: site-language / 公开接口给出文章语言 / 四处接口、没发布的改动看不到、只改语言更新后立即生效、按语言筛列表、筛选只认已发布版本
- Files: Modify `apps/api/app/content/{routers,schemas,services,repositories}.py`、`search/{schemas,index,service}.py`、`media/{schemas,service,repositories}.py`；Regenerate `apps/api/openapi.json`、`apps/web/src/lib/api-client/`；Modify 受类型影响的测试样例；Test `tests/integration/test_post_list_api.py`、`test_post_detail_api.py`、`test_search_api.py`、`test_related_api.py`、`test_media_library.py`
- Interfaces: `PostSummary`、`PostLink`、`SearchHit`、`RelatedPost`、`AdminMediaPost` 增 `language`；`AdminMediaItem.alt_language`；`list_published_versions` 增 `Post.language`；`IndexedPost.language: str`（放在每次读的部分，不进 `_Text`）
- RED: 标签那条测试已在 add-post-tags 里补，不改。语言：经 `repositories.update_post(..., touch_updated_at=False)` 只改语言的 `test_只改语言更新后立即生效`（搜索与相关文章），缺字段时 FAIL；四处接口与图片库字段
- 列表筛选（design D15，协调者定）: `list_posts` 增 `language: Language | None`，重复给出与 `month` 同样返回 400；`count_published` / `list_published` 增同名条件（按 `posts.language`）。RED：中英各 3 篇，zh / en / 不带的总数与分页、与 tag、month 组合、fr / EN / 空值 / 两次为 400、草稿改语言不算、更新后下一次即变。标签与月份的计数、写作页接口不变
- GREEN: 加字段、查询列与参数；`make api-client`
- Verify: `cd apps/api && uv run pytest tests/integration tests/unit` → passed；提交生成物后 `make api-contract` 通过；`pnpm --dir apps/web exec tsc --noEmit` 无错误。提交 `feat(api): expose post language`

### Task 4: 读者端按文章语言标注
- OpenSpec tasks: 2.1、2.2
- Proves: site-language / 内容保持原文并标明语言 / 全部；site-search / 搜索界面的语言与可访问性 / 中英结果混排
- Files: Modify `post-listing/PostList.tsx`、`post-reading/{ArticleView,Article,Toc,PostNav,renderMarkdown}.tsx`、`post-search/{SearchResults,RelatedPosts}.tsx`，`post-authoring/{Preview,PreviewPane}.tsx`（只传参）；Test `post-reading/Article.test.tsx`、`renderMarkdown.test.tsx`、`post-search/RelatedPosts.test.tsx`、`app/search/page.test.tsx`、`app/tags/page.test.tsx`、`app/archive/page.test.tsx`、`app/page.test.tsx`
- Interfaces: `renderMarkdown(source, options)` 增 `language?: Lang`（默认 `zh`）；`ArticleView`、`Toc`、`Preview` 增 prop `language`
- RED: 英文文章的 h1、正文容器、`pre`、表格、目录为 `en`，复制按钮仍界面语言，标签仍 `zh-CN`；三处列表、搜索、相关文章、上下篇逐项
- GREEN: 一律 `htmlLang(language)`
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-reading src/features/post-search src/app` → passed。提交 `feat(web): mark content with post language`

### Task 5: 编辑状态带语言
- OpenSpec tasks: 3.1
- Proves: post-authoring / 语言参与自动保存与冲突处理 / 两处改语言；未保存内容的本机备份 / 恢复文章语言、旧的本机备份；上线期间… / 新页面配旧后端、回应里没有语言；选择文章语言 / 空白新文章只改语言
- Files: Modify `lib/admin-api.ts`、`post-authoring/{saveController,backup,Editor,Actions}.ts(x)`、`SaveStatus.tsx`、`messages.ts`；Test 同名 `*.test.ts(x)`
- Interfaces: `PostFields.language: Lang`；`PostInputFields`、`AdminPost` 里 `language?`；`BLANK.language = 'zh'`；`isBlank(fields)`（不看 language）；`SaveState.tagsUnknown` / `tagsUnchecked` 之外增语言的对应项（或合为按字段名的集合，实现者定，调用处一并改）
- 做法: 先把 `saveController` 里 `known / sure / mine / surprise / sentTags / unreported / tagsOpen` 改为对 `tags`、`language` 两个字段通用（纯重构，现有测试全过后单独提交），再开语言
- RED: 只改语言触发保存且请求带 `language`；没改时请求不带；新建选 zh 不带、en 带；空白只改语言不建稿；旧回应缺字段时 `language` 未知、改标题的请求不带；之后新回应的值被采用；动过语言而服务器是别的非默认值 → 冲突；旧备份恢复保留 en；改语言的保存得 400 时内容留在备份且之后能重试
- GREEN: 见 design D3 至 D5、D12
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring src/lib/admin-api.test.ts` → passed，原有标签用例未改动。提交 `refactor(web): track optional post fields`、`feat(web): autosave post language`

### Task 6: 语言单选控件
- OpenSpec tasks: 3.2
- Proves: post-authoring / 选择文章语言 / 新文章默认中文
- Files: Create `post-authoring/LanguageField.tsx`、`LanguageField.test.tsx`；Modify `Editor.tsx`（放在标题之上）、`ConflictPanel.tsx`（`NAMES` 首位加语言）、`messages.ts`、`write.module.css`
- Interfaces: `LanguageField({ value: Lang | undefined, onChange, error?, disabled? })`（undefined：都不选）
- RED: `fieldset` 名；默认「中文」；未知时都不选；选项各带 `lang`；说明经 `aria-describedby` 关联；冲突面板两边的值；放弃后回显
- GREEN: 两个原生 radio，label 高 ≥ 44px；说明「正文用什么语言就选什么，读屏软件按它朗读；不会翻译文章」/ "Pick the language you write in; screen readers use it. The post is not translated."
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring` → passed。提交 `feat(web): choose post language`

### Task 7: 不符提醒
- OpenSpec tasks: 3.3
- Proves: post-authoring / 语言与正文明显不符时提醒 / 全部
- Files: Create `post-authoring/languageMismatch.ts`、`languageMismatch.test.ts`；Modify `confirmText.ts`、`confirmText.test.ts`、`messages.ts`
- Interfaces: `languageMismatch(bodyMarkdown: string, language: Lang | undefined): Lang | null`
- RED: 三个场景；29/30 个单词、汉字恰为单词数十分之一、99/100 个汉字；代码块、行内代码、链接地址、HTML 标签不计；语言未知不提醒
- GREEN: `\p{Script=Han}`，单词 `[A-Za-z]+(['’-][A-Za-z]+)*`；文案「正文看起来是英文，文章语言选的是中文」「正文看起来是中文，文章语言选的是 English」及对应英文
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring/languageMismatch.test.ts src/features/post-authoring/confirmText.test.ts` → passed。提交 `feat(web): warn on language mismatch`

### Task 8: 写作页其余标注
- OpenSpec tasks: 3.4
- Proves: site-language / 作者写的内容不翻译 / 全部
- Files: Modify `post-authoring/{Field,ImagePanel,ConflictPanel,ConfirmDialog,Actions,PostTable,ImageLibrary,Editor}.tsx`；Test 对应 `*.test.tsx`
- Interfaces: `Field`、`ImagePanel`、`ConfirmDialog` 增 prop `language`；`CONTENT_LANG` 保留给标签与语言未知时
- RED: 改选后各输入框 `lang` 立即变；列表、本机备份、冲突两侧、确认框标题、图片页按各自语言；标签框仍 `zh-CN`
- GREEN: `htmlLang(language ?? 'zh')`
- Verify: `pnpm --dir apps/web exec vitest run` → passed。提交 `feat(web): mark authored content language`

### Task 9: 代存稿件带语言
- OpenSpec tasks: 4.1、4.2
- Proves: agent-drafts / 稿件包可以带文章语言 / 全部；投递包必须完整且合格 / 语言值不认识；按要求替换… / 作者只改过语言
- Files: Modify `apps/api/app/content/inbox/{package,service}.py`、`post-authoring/serverReasons.json`、`docs/agent-drafts.md`；Test `tests/unit/test_draft_package.py`、`tests/unit/test_agent_draft_docs.py`、`tests/integration/test_agent_drafts.py`
- Interfaces: `Package.language: Language = "zh"`
- RED: `fr` 与非字符串被拒；不写为 zh；不带语言的包 `post_id` 等于改动前写死的期望值；`en` 包编号不同；存稿后草稿为 en；作者只改语言后带 `--replace` 被拒
- GREEN: 允许键加 `language`；散列仅 `en` 时加；提示句改为「…可另加 replace（true 或 false）和 language（zh 或 en）」；`CreateInput` 带上语言
- Verify: `cd apps/api && uv run pytest tests/unit/test_draft_package.py tests/unit/test_agent_draft_docs.py tests/unit/test_reasons_registered.py tests/integration/test_agent_drafts.py` → passed。提交 `feat(api): accept language in draft packages`

### Task 10: 端到端与全量
- OpenSpec tasks: 5.1
- Proves: post-authoring / 选择文章语言 / 手机宽度与键盘；语言随草稿与发布版本走 / 给已发布文章补选
- Files: Create `apps/web/e2e/post-language.spec.ts`
- Interfaces: 现有 `e2e/seed.ts`、`auth.ts`
- RED: 三篇示例文章；补选→更新前读者页 zh-CN、之后 en；首页与标签页混排；320px（根字号 16 与 32）中英界面无横滚；纯键盘改选；axe 无 serious / critical
- GREEN: 只修它发现的问题
- Verify: `make check` 通过；`make e2e` 0 failed。提交 `test(web): post language end to end`

## Review Focus

- 现有标签用例是否原样通过（Task 5 的重构）
- 旧回应缺字段时有没有任何一处当成中文写回服务器（Task 5）
- 只改语言就「更新」：读者端与搜索立即变，更新日期不变（Task 2、3）
- 正文几乎全是代码的文章不该误提醒（Task 7）
- 旧稿件包重投仍认作同一篇（Task 9）

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 1.4 | 不做（已在 add-post-tags 里补） |
| 2.1、2.2 | 4 |
| 3.1 | 5 |
| 3.2 | 6 |
| 3.3 | 7 |
| 3.4 | 8 |
| 4.1、4.2 | 9 |
| 5.1 | 10 |
