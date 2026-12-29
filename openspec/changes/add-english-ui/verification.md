# Verification: add-english-ui

## Implementation Evidence

### Task 1：实施前核对（2026-12-29，合并提交 9fc8090）

| 项 | 结果 |
|---|---|
| G1 批准提交 | b462451 `docs(spec): approve add-english-ui`（依据 e2653） |
| 导航 change 已归档合入 | `openspec/changes/archive/2026-12-29-update-site-nav` 存在；已普通合并 origin/main 4bb48dd（9fc8090，无冲突）；`SiteNav.tsx` 存在 |
| 规格增量 | `openspec validate add-english-ui --strict` 输出 `Change 'add-english-ui' is valid`；site-shell 两条 MODIFIED 与主规格的差异只在语言按钮相关句子 |
| 线上隐私政策含 `blog_lang` | 本机读不到，合并前由协调者核对。原因是这台电脑连不上 curryxu.com |
| `add-image-upload` | 尚未合入 origin/main，`renderMarkdown.tsx` 是本分支现状 |
| 基线 | `git diff af21331 HEAD -- docs/baseline docs/sdd/sdd-standard.md` 只有 design.md §7「顶部导航」一行，来自已归档的 `update-site-nav`，本规划本来就按它做 |

改定：隐私政策一项从「开工前提」改为「合并前提」（协调者 2026-12-29）。合并即上线，政策生效前绝不合并；编写、测试、复查可以先做。tasks.md 1.1、plan Task 1、design.md 已同步。

归档后的导航代码与规划时（ed63a09）不一样的地方：

1. 手机菜单已实现：`SiteNav` 渲染宽屏 `<nav>` 加 `MobileMenu`（「菜单」按钮与面板）；语言按钮放在两者之间。
2. 开合状态在 `useDisclosure.ts`，「下载」下拉与手机菜单共用。
3. `SiteNav` 以当前路径作 `key`，换页时整个导航重新挂载；语言按钮的状态要放在语言上下文里，不能放在导航里。
4. `NAV` 项仍以中文 `label` 作 React key，改成文字键后 key 仍唯一。
5. 首页标题由 `generateMetadata` 按地址决定：打不开的分页地址用站点默认标题，本 change 保持。
6. 首页有 `h1`「博客」（规划的 Task 5 没列），按对照表译为「Blog」。
7. 关闭脚本时 `SiteHeader.module.css` 末尾的 `@media (scripting: none)` 段要一起隐藏语言按钮。

### Task 4、5 期间改过的测试上限

`e2e/post-listing.spec.ts`「链接可辨识 / 列表标题键盘聚焦时出现下划线」：语言按钮使首篇标题成为第 9 个焦点位，实现时把循环上限 8 改成 9，改前没有先问，事后由协调者认可（2026-12-29）。按协调者决定改为固定按 9 次 Tab 后直接断言焦点（39b2df3）；按 8 次、10 次时浅色与深色两条都失败，按 9 次该文件 41 个全过。

### 最终全分支评审后的说明（2026-12-29）

- Playwright 的 Chromium 关掉了后退缓存，所以端到端「回到旧页面时跟上选择 / 后退回来」证明的是后退后由服务器重新载入的结果；从后退缓存恢复（`pageshow` 的 `persisted`）这条路只有组件测试覆盖，真实浏览器里的核对还没做。
- 评审者另外指出：第二个标签页切换语言后，本标签页从首页换到首页，浏览器标签标题可能停在另一种语言。来自读代码，没有复现，没有修。

### 全量命令与结果（代码提交 feb9993，2026-12-29）

之后的提交只改本 change 的 tasks.md 与 verification.md。

| 命令 | 结果 |
|---|---|
| `make check`（接口契约、lint、类型检查、测试、构建、部署离线检查） | 退出码 0；pytest 375 passed；vitest 45 个文件 894 passed |
| `make e2e`（全量） | 退出码 0；349 passed、10 skipped（截图类用例），无失败、无重试 |
| 文章页首屏脚本（gzip，`post-quality` 用例输出） | 改动前 141878 字节，改动后 144064 字节（+2186），上限 153600 |

过程中的失败（均已处理）：Task 3 时一次 `make test` 在负载约 40 下 `lint-rules.test.ts` 的 worker 启动超时，单独重跑 6/6 通过；Task 5 时首篇标题键盘聚焦用例因多出一个焦点位失败 2 个（见上节）。

没有在 Linux 镜像上跑过（仓库没有对应的 make 目标），量宽度的用例在 CI 上是第一次在 Linux 运行。

### Scenario → 测试

单元与组件在 `apps/web/src`，端到端在 `apps/web/e2e`。

| Scenario | 测试 |
|---|---|
| 按浏览器语言 | `lib/i18n/lang.test.ts`「界面语言的决定」 |
| 点过的优先 | `lang.test.ts`、`language.spec.ts`「界面语言的决定 / 点过的优先」 |
| 没有首选语言或记录值不认识 | `lang.test.ts`「界面语言的决定 / 没有首选语言」「记录值不认识」 |
| 切到英文再切回 | `language.spec.ts`、`SiteHeader` 组件测试「语言按钮 / 切到英文再切回」 |
| 浏览器禁用 Cookie | `language.spec.ts`「语言按钮 / 浏览器禁用 Cookie」（用改写 `document.cookie` 写入来模拟） |
| 换页、刷新与新标签页 | `language.spec.ts`「选择只保留到浏览器关闭 / 换页、刷新与新标签页」 |
| 没点过就不记 | `language.spec.ts`「选择只保留到浏览器关闭 / 没点过就不记」 |
| 后退回来 | `language.spec.ts`「回到旧页面时跟上选择 / 后退回来」（服务器重新载入）；后退缓存恢复由 `LanguageProvider.test.tsx` 覆盖 |
| 另一个标签页 | `language.spec.ts`「回到旧页面时跟上选择 / 另一个标签页」 |
| 返回的页面已是英文 | `language.spec.ts`「打开时直接是目标语言 / 返回的页面已是英文」与各页「没有控制台错误」 |
| 关闭脚本 | `language.spec.ts`「打开时直接是目标语言 / 关闭脚本」 |
| 页眉与页脚 | `SiteHeader`、`SiteFooter` 组件测试 |
| 首页 | `app/page.test.tsx`「英文界面的首页」、`post-listing.spec.ts`「首页的浏览器标签标题 / 英文界面」 |
| 文章页 | `Article.test.tsx`「英文界面的文章页」、`renderMarkdown.test.tsx` |
| 复制结果 | `renderMarkdown.test.tsx`「英文界面的文字 / 复制结果」 |
| 空状态与读取失败 | `app/page.test.tsx`、`app/posts/[slug]/page.test.tsx` 英文用例（英文读取失败只在组件层验证） |
| 页面不存在 | `not-found.spec.ts`「英文界面的文字 / 页面不存在」 |
| 读屏名称 | `renderMarkdown.test.tsx`「英文界面的文字 / 读屏名称」、页眉与分页组件测试 |
| 英文界面看中文文章 | `post-reading.spec.ts`、`Article.test.tsx`「内容保持原文并标明语言」 |
| 切换后 html 语言跟着变 | `language.spec.ts`、`LanguageProvider.test.tsx` |
| 选了英文后进写作页 | `language.spec.ts`「写作页面固定中文 / 选了英文后进写作页」；预览在 `Article.test.tsx` |
| 从写作页点回博客 | `language.spec.ts`「写作页面固定中文 / 从写作页点回博客」 |
| 中文界面不变 | 原有中文用例在 `zh-CN`（Playwright 配置固定）下通过；随功能改动的既有断言：页眉右边缘改量语言按钮、页眉不再禁止出现「English」、跳到正文的文字改在渲染后断言、首篇标题固定按 9 次 Tab |
| 英文界面的状态码不变 | `not-found.spec.ts`「其他规格的中文文字 / 英文界面的状态码不变」 |
| 320px 的英文页面、放大字号与无障碍 | `language.spec.ts`「英文界面的窄屏与点击范围」 |
| 爬虫请求 | `language.spec.ts`、`lang.test.ts`「搜索引擎看到的语言 / 爬虫请求」 |
| 地址不随语言变化 | `post-listing.spec.ts`「搜索引擎看到的语言 / 地址不随语言变化」 |
| 宽屏上的顺序与地址、点「博客」回博客首页、已登录时名称不变 | `header.spec.ts`「页眉导航入口与主页一致」 |
| 展开后的顺序与分组、Esc 与点别处、窄屏不超宽、拉宽窗口 | `header.spec.ts`「手机页眉的菜单」 |
| 带登录 Cookie 的请求得到相同页面、账号服务不可达时首页照常、点语言按钮只写一个 Cookie | `public-pages.spec.ts`「公开页面不依赖登录状态」 |

### 基线自检（design.md 的 Baseline Compliance 表）

- 偏离项仅三条且均在本分支改了基线（b278bc3）：prod.md §1 多语言、design.md §7 语言、§9 文案。
- 自动检查：分层与编码规范、令牌守卫由 `make check` 覆盖；320px、44×44、axe、脚本体积由 `make e2e` 覆盖；本分支没有新增依赖、接口、迁移或基础设施改动。
- 依据代码评审：只写 `blog_lang`、不用浏览器存储、公开页面不读 `cx_access`、不请求登录服务（整分支评审）。
