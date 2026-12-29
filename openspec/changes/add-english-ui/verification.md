# Verification: add-english-ui

## Implementation Evidence

### Task 1：实施前核对（2026-12-29，合并提交 9fc8090）

| 项 | 结果 |
|---|---|
| G1 批准提交 | b462451 `docs(spec): approve add-english-ui`（依据 e2653） |
| 导航 change 已归档合入 | `openspec/changes/archive/2026-12-29-update-site-nav` 存在；已普通合并 origin/main 4bb48dd（9fc8090，无冲突）；`SiteNav.tsx` 存在 |
| 规格增量 | `openspec validate add-english-ui --strict` 输出 `Change 'add-english-ui' is valid`；site-shell 两条 MODIFIED 与主规格的差异只在语言按钮相关句子 |
| 线上隐私政策含 `blog_lang` | **未能核对**：`curl https://curryxu.com/api/legal/privacy` 两次被连接重置（curl 35），另一次没有返回内容。这是合并的前提（见下），合并前必须查到 |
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
