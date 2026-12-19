# Tasks

## 1. 设计基线改写

- [ ] 1.1 改写 docs/baseline/design.md：来源、令牌契约与取值、覆盖项、对比度契约、主题、字体与字号、圆角、链接与按钮与输入框规则、焦点、走查清单、已确认的默认值与遗留事项，蓝本是 design.md 的 D1–D17（Req: 配色取值；Verify: grep 确认基线里没有 x-ai、GeistMono、「暗色为默认」的残留，令牌表与 design.md 的 D5 逐项一致）
- [ ] 1.2 把 docs/baseline/prod.md §3 能力地图里 `site-shell` 说明的「主题切换」改为「主题（跟随系统）」，其余不动（Req: 外观跟随系统偏好；Verify: grep 确认该行含「主题（跟随系统）」且 prod.md 全文不再有「主题切换」，`git diff` 只有这一行）

## 2. 两套令牌与对比度契约

- [ ] 2.1 扩展测试辅助 readTokens，使其能读出深色主题的令牌（Req: 外观跟随系统偏好；Verify: Vitest 对辅助函数的单元测试，浅色与深色两种取值都有断言）
- [ ] 2.2 重写 tokens.css：浅色在 :root，深色在 prefers-color-scheme: dark 里覆盖，取值见 design.md 的 D5（Req: 配色取值；Verify: tokens.test.ts 的取值用例在浅色与深色下通过，取值与基线令牌表一致）
- [ ] 2.3 令牌契约测试覆盖两套主题的对比度（Req: 文字与控件边界对比度；Verify: tokens.test.ts 的对比度用例在两套主题下通过，含淡色底上的文字、主按钮三态、输入框边框、焦点环、错误边框）

## 3. 页面与页眉的外观

- [ ] 3.1 先写外观用例，再改全局样式：页面背景与文字取令牌，声明同时支持浅色与深色（Req: 外观跟随系统偏好；Verify: make e2e 里浅色、深色、未设置偏好、运行中切换、无切换入口五个用例通过）
- [ ] 3.2 先写取值用例，再改页眉：卡片色背景、边框色下边线、站名加粗、不再用等宽字体（Req: 配色取值；Verify: make e2e 里页眉在浅色与深色下的颜色用例通过）
- [ ] 3.3 加静态测试，要求组件 CSS 引用的令牌都已在 tokens.css 定义，并让页眉不再引用已删除的令牌（Req: 字号、字重与行高；Verify: no-hardcoded-values.test.ts 新用例，页眉仍引用 --font-display 时失败，改后通过）
- [ ] 3.4 加首页在浅色与深色下的对比度检查（Req: 文字与控件边界对比度；Verify: make e2e 里 axe 的 color-contrast 规则在两种外观下都是 0 项违规）

## 4. 焦点与链接

- [ ] 4.1 加焦点环用例（浅色、深色、跳到正文），确认全局焦点环取自令牌（Req: 键盘焦点可见；Verify: make e2e 里三个用例通过；用例起初就是绿的，用临时去掉 outline 的方式验证它能失败）
- [ ] 4.2 先写链接用例，再改全局与页眉的链接样式，并把静态测试改为只放行页眉导航的无下划线且要求悬停与聚焦时出现下划线（Req: 链接可辨识；Verify: make e2e 里正文链接、导航悬停、导航聚焦三个用例通过，no-hardcoded-values.test.ts 更新后通过）

## 5. 层级、字号与字体

- [ ] 5.1 加无阴影无渐变的用例（Req: 层级不靠阴影与渐变；Verify: make e2e 里浅色与深色两个用例通过；它是回归守卫，用临时加阴影的方式验证它能失败）
- [ ] 5.2 先写字号、字重、行高、字体族与字体请求的用例，再改全局样式（Req: 字号、字重与行高；Verify: make e2e 里界面正文、标题与站名、根字号缩放、不请求字体文件四个用例，加 320px 宽放大根字号后无横向滚动，共五个用例通过）

## Workflow follow-up

- 合并前由 owner（docs/baseline/design.md 的维护人）在 PR 里评审基线的改写。
- 合并后，由 owner 同步 add-account-registration-login：D14「只做暗色」与对基线 §2.5 的偏离批准作废，proposal 与 tasks 里「亮色主题另开 add-light-theme」的说法作废。
