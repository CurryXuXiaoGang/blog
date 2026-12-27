# Verification: add-post-reading

## Implementation Evidence

### 协调者决定

- 2026-12-28，协调者决定，见待办 79：接受提交 `203e59f` 给 `apps/web/src/styles/no-hardcoded-values.test.ts` 加的例外（只放行 `features/post-listing/PostList.module.css` 的 `.titleLink`，仍要求悬停与聚焦下划线）。依据 owner 2026-12-27 批准的 design D19 与 `site-shell` delta。plan 的改动清单漏了这个测试文件，plan.md 不改。这次是先提交后提问；今后放宽任何检查先问再改。G2 请 owner 一并确认。见 design D20。
- 2026-12-28，协调者决定，见待办 79：`jsx-a11y/no-noninteractive-tabindex` 只在表格容器与代码块 `pre` 两行关闭（`eslint.config.mjs` 不改），两处用 `role="group"`；highlight.js 用实装的 11.11.2（design D8 已改）。见 design D21。

### 首屏脚本体积（非 nomodule 的 script[src] 逐个 gzip 求和，上限 153600 字节）

| 页面 | 量时的提交 | 脚本数 | gzip 字节 |
|---|---|---|---|
| 首页 `/` | 203e59f | 6 | 140072 |
| 文章页（最小版，已发布示例文章） | 0b13d3e | 6 | 140008 |
| 文章页（完整版，示例文章含 3 个代码块、宽表格、长链接） | d63df9d | 7 | 140543（比最小版多 535） |
| 文章页（Task 8 预算用例的示例文章） | a47939d | 7 | 140551 |
