# Design

## Context

主人的话，只有这些记「人确认」：
- 2027-01-01 晚上，聊天「代存草稿」：「我希望博客首页大概是这个样子，左侧是排行榜，综合，AI，软件，硬件，具身智能，开发工具，项目管理，职场，商业，右侧和这个差不多，然后不要那个这是curry的个人博客，记录技术思考和学习笔记。然后AI，软件，硬件，具身智能，开发工具，项目管理，职场，商业都是我写文章时候的标签。」
- 2027-01-01 21:52，待办 191 的 e4611：问「加上「喜欢」和「关注」，别的照样图，可以开始写代码吗？」，答「可以，开始写代码」。下文「样图」指那时给他看的首页、文章页和手机三张图。
- 2027-01-01 23:4x，聊天「代存草稿」：「博客首页的左侧导航栏再加一个生活，排在商业下面」。分类由八个变成九个；规划与已写的代码随后同改。

e4611 那句不包括合并上线。规划产物主人没有逐个读过。

现状：首页右边是作者卡片（介绍在里面），列表标题行有「标签」「归档」；`/tags?name=` 已能按标签列文章，匹配不分大小写、全角半角与空白，canonical 用最新一篇文章的写法，没有文章时 404。后端不用改。

第一批共三个 change，互不等待：`update-page-descriptions`、本 change、`add-category-picker`。

## Goals / Non-Goals

**Goals:** 版式一次搭好，后面加排行榜、页签、小图时只往里填。
**Non-Goals:** 不改列表每一项的内容；不改接口。

## Decisions

- **D1 分类的地址用现有的 `/tags?name=`，不新建** —— 备选：`/?tag=AI`（同一份列表两个地址，旧地址还要跳转） —— 来源：协调者决定（每份列表一个地址、旧地址照旧），用哪个 Agent 自定 —— arch.md §3。
- **D2 分类的 canonical、标题用固定写法；没有文章时 200** —— 备选：沿用最新一篇的写法（有人写「ai」，规范地址就变了）；404（左边点开是「页面不存在」） —— Agent 自定 —— prod.md AC-6。
- **D3 分类页的一级标题仍是「博客」，分类名是列表的二级标题** —— 备选：一级标题写分类名 —— 切换分类时版式和标题位置都不动 —— Agent 自定（样图只画了「综合」）。
- **D4 去掉作者卡片与「作者」列表** —— 备选：挪到列表下面 —— 样图里没有；介绍也在里面。首页少一次 `listAuthors` —— 人确认（样图）。
- **D5 手机上保留搜索框，在标题与分类之间** —— 备选：照样图不放 —— 样图漏画了；site-search 规定首页有搜索框，主人没说不要 —— Agent 自定，**与样图不同**；协调者 2027-01-02 转告：主人已经知道。
- **D6 「写文章」只在 `/`，分类页没有** —— 备选：分类页也放 —— add-write-entry 的规格写明其他页面没有，主人批的也是首页 —— Agent 自定。
- **D7 分类名的中英文放在 `features/post-listing` 自己的文件，不进 `messages.ts`** —— 备选：进公共表 —— 那张表随文章页下载，首屏只剩 1390 字节 —— Agent 自定 —— arch.md §6。
- **D8 `lib/categories.ts` 与 `add-category-picker` 各自新建，内容逐字相同** —— 备选：规定先后 —— 内容相同时 git 合并不冲突，两边能同时写。抄入后都用 Prettier 格式化 —— Agent 自定。

  ```ts
  /** The tags that are always offered, in the order they are listed (owner, 2027-01-01). */
  export const CATEGORIES = ['AI', '软件', '硬件', '具身智能', '开发工具', '项目管理', '职场', '商业', '生活'] as const

  export type Category = (typeof CATEGORIES)[number]

  const keyOf = (name: string) => name.normalize('NFKC').replace(/\s/gu, '').toLowerCase()

  /** The category a tag is, however it is written; the API folds tags the same way (tags.py). */
  export const categoryOf = (name: string): Category | undefined =>
    CATEGORIES.find((category) => keyOf(category) === keyOf(name))
  ```
- **D9 手机上把当前项滚进可见范围用一小段脚本，只改这一排的 `scrollLeft`** —— 备选：把当前项排到最前（每页顺序不同，难找）；`scrollIntoView`（会带动整页上下滚） —— 没有脚本时仍可手动滑 —— Agent 自定。
- **D10 导航链接静止不带下划线，悬停与聚焦时出现** —— 沿用 site-shell「链接可辨识」里导航链接的规定，不改那条规格 —— Agent 自定 —— docs/baseline/design.md §5。
- **D11 左栏宽 `calc(0.875 * var(--aside-width))`（14rem）** —— 「Project management」加图标放得下一行；不新增令牌 —— Agent 自定。
- **D12 图标是行内 SVG，读屏忽略；不加图标库** —— Agent 自定 —— arch.md §7 依赖。
- **D13 `/tags` 总表、其他标签页与 `/archive` 不加左栏** —— 归档右边已有月份一栏；主人只说首页 —— Agent 自定。

- **D14 英文界面下，分类页的二级标题与标签标题用英文分类名；分享卡片标题用分类名，说明沿用标签页那句** —— 与左边导航一致；文章上的标签仍是原文 —— Agent 自定 —— site-language。
- **D15 空分类不再问文章列表接口** —— 标签接口已说明没有 —— Agent 自定。
- **D16 共用框架与分类组件不经 `post-listing/index.ts` 导出，由 `app/` 直接引文件** —— 备选：进 index（会被别的页面一起下载） —— 首页引搜索框已是同样做法 —— Agent 自定 —— arch.md §6。

实施前补的（2027-01-01，协调者交代「间距、层次、选中的样子照样图」，下面是照样图落到细处，Agent 自定）：

- **D17 分类导航的样子照样图，与 plan.md 不同处以这里为准** —— 静止的字用 `fg-2`，悬停与聚焦变 `fg`；宽屏上「全部标签」「归档」并排在最下面一行，上面一条分隔线，字用 `accent-text`；窄屏的按钮不带图标，当前项的边线用 `accent`；窄屏那一排向右伸到屏幕边上，被切掉的按钮让人看出还能滑 —— 备选：plan.md 原写法（字用 `fg`，十二项一样竖排，按钮带图标，到内容边缘为止） —— docs/baseline/design.md §5。
- **D18 草稿与下线的文章分开证明** —— 一个分类只有草稿、只有下线文章时，整份 HTML（正文、标题、说明、canonical、随页数据）里都没有它们的标题、摘要、正文与地址；再临时让接口列出草稿，确认测试会失败 —— 备选：只查正文里没有标题 —— prod.md BR-1 / AC-1。
- **D19 首页与九个分类页的初始 HTML 与登录 Cookie 无关，用 `expectSamePage` 比** —— 它把 Next 随页数据的行排序后再比，因为头尾两段到达的先后不固定；其余逐字比 —— 沿用 `public-pages.spec.ts` 的做法 —— arch.md §7。
- **D20 版面不跳：扣住脚本时量一次，放行后再量一次** —— 标题行、分类、列表卡片的位置与大小相同，页面的上下滚动位置不变，累计布局偏移为 0 —— arch.md §6。

实施中定的（Agent 自定）：

- **D21 两个放分类名的文件列入 ESLint「不写死中文」的忽略名单** —— 备选：行内关掉规则（`categories.ts` 就不再与 D8 逐字相同） —— `add-category-picker` 建同一文件时要同样加这一行。 —— 来源：协调者批准，2027-01-01（放宽检查，先改后批；一个存文章标签，一个是中英文字表，和名单里已有的同一类）。
- **D22 手机上「全部标签」「归档」是和别的项一样的按钮，字用 `fg-2`；`accent-text` 静止时用在当前项与宽屏最下面一行；悬停与聚焦时每一项都变 `fg` 并出现下划线** —— 备选：这几处悬停时保持强调色（与基线不符，没有采用） —— docs/baseline/design.md §5「链接」。
- **D23 宽屏用一个两列网格的列表放下全部十二项；图标 20px，手机上不显示** —— 读屏听到的仍是一份十二项的列表。
- **D24 「生活」排在「商业」后面、分隔线上面，图标是线条画的杯子** —— 位置人确认；图标样子协调者举例、画法 Agent 自定；地址、空状态与别的分类一样。
- **D25 分类的中英文名字放在 `lib/category-labels.ts`，导航自己的两个词（分类、综合）留在 `features/post-listing/categoryLabels.ts`** —— 写作页的标签按钮也要用英文名，`add-category-picker` 建同一份，内容逐字相同，合并不冲突；D7 不进公共表的理由不变。新文件列入 D21 的忽略名单 —— 来源：协调者决定并批准，2027-01-02。
- **D26 共用框架由 `app/` 直接引文件；列表卡片只用 `card` 一个类名** —— `list` 类已经没有样式 —— 与 D16 一致。
- **D27 键盘聚焦到没露全的分类时，只滚那一排把它放到中间** —— 320px 下按 Tab，浏览器不滚动露出一部分的项，端到端量到只露出约四成 —— 备选：靠浏览器默认行为（场景要求焦点所在项在视口内，不满足）；点击聚焦也滚（链接会在点下去之前移走） —— 没有脚本时按浏览器默认。
- **D28 手机上的胶囊按钮另垫一层方形的点击范围（`::after`）** —— 点击判定跟着圆角走，「归档」按钮四角点不中，端到端查出来的 —— 备选：放宽点击范围检查（不做）；改成方角（与样图不同） —— 外观不变。
- **D29 合入 main 时，`post-authoring` 与 `author-profile` 各改一处措辞（不再提作者卡片）** —— 备选：另开一个 change —— 卡片由本 change 去掉，规格要同时对上；行为不变。因此碰到五个 capability，多于 sdd-standard §2 的三个，后两个只改措辞，单独拆开没有好处 —— 来源：协调者决定，2027-01-02。
- **D30 说明用 `update-page-descriptions` 的新写法，分类页用标签页那一句；`authorIntro` 没有人用了，删掉** —— 照「与别的分支」那张表。

英文名：综合 All、软件 Software、硬件 Hardware、具身智能 Embodied AI、开发工具 Developer tools、项目管理 Project management、职场 Careers、商业 Business（Agent 自定）、生活 Life（协调者决定）。

**要改的基线（本分支同改）：** `docs/baseline/design.md` §5 加一行「分类导航：左栏，1024px 以下一排左右滑；当前项用 `accent-soft` 底、`accent-text` 字、字重 600」；`docs/baseline/prod.md` §3 `taxonomy` 一行加「九个固定分类」。依据：上面的人确认。

**与别的分支：**

| 分支 | 碰到的地方 | 后合的一方 |
|---|---|---|
| feature/add-write-entry | `app/page.tsx` 与 `HomeLayout.module.css` 的标题行 | 保留「写文章」，放进新的标题行，只在 `/` 出现 |
| feature/update-author-profiles | `authors.spec.ts` 里量首页作者卡片的几处 | 删掉那几处，其余保留 |
| update-page-descriptions | 首页与标签页的 `generateMetadata`、`messages.ts` | 说明取它的，版式取本 change；`authorIntro` 由后合的一方删 |
| PR 38、39、40、42 | 无共同文件 | — |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2、§5 | 本机跑相关测试，全量由 PR 的 CI 跑；测试名含 Requirement 名 | 否 |
| arch.md §3 前端 | 列表框架在 `features/post-listing`；接口调用不变 | 否 |
| arch.md §6 | 文章页首屏脚本改前改后各量一次，不得变大 | 否 |
| docs/baseline/design.md §1、§2 | 只用现有令牌；无阴影无动效 | 否 |
| docs/baseline/design.md §2.4 | `accent-text` 在 `accent-soft` 上，铺在卡片色是 5.25（浅）、4.92（深），铺在页面底色是 4.95、5.51 | 否 |
| docs/baseline/design.md §5 | 首页改左栏；同分支加「分类导航」一行 | 基线在本分支同改 |
| docs/baseline/design.md §5 链接（导航链接悬停与聚焦时文字变 `fg`） | 每一项都是（D22） | 否 |
| docs/baseline/design.md §6 | 空状态与读取失败各有 Scenario | 否 |
| docs/baseline/design.md §7、§8 | `nav` 有名字、当前项有标记、44×44、320px 无横向滚动 | 否 |
| prod.md BR-1 / AC-1 | 只列已发布；「没有文章的分类」证明草稿不露 | 否 |
| prod.md AC-6 | 「分类页」的两条 | 否 |
| prod.md BR-13 / AC-7 | 新增的字都有中英文；「分类导航 / 英文界面」写明英文与较长时的版面 | 否 |
| prod.md AC-2 至 AC-5 | 无登录、外部服务、成本、个人数据 | 不适用 |

## Risks / Trade-offs

- [刚上线时多数分类是空的] → 显示「还没有文章」；给旧文章补标签要主人自己在写作页做。
- [首页不再列出作者] → 笔名链接仍在每篇文章上。
- [手机上首屏多一排按钮，第一篇文章下移约 60px] → 接受，去掉作者卡片抵消了大部分。

## Migration Plan

无。回滚换镜像即可。

## Test Strategy

| Scenario | 层 |
|---|---|
| 没有介绍、空状态与读取失败、英文界面、分类的标题、canonical、没有文章的分类、还没有的功能不出现 | Vitest：首页与标签页 |
| `categoryOf` 的写法 | Vitest |
| 宽屏两栏、窄屏单栏、卡片样式、阅读顺序、点分类再后退、当前项看得见、第二页、从首页进入、没有脚本 | Playwright |
| 草稿与下线不漏（D18）、带不带登录 Cookie 一样（D19）、版面不跳与慢网速（D20） | Playwright，真实数据库 |
| 无障碍检查 | Playwright + axe |
| 文章页脚本体积 | `post-quality.spec.ts` |

## Open Questions

无。

## 规划评审

2027-01-01 由没参与的新上下文只读评审一轮，三个 change 一起看：必须改 1 条（`add-home-categories` 的列表需求漏了「列表标题例外」），应该改 1 条（同一 change 的 D3 来源标错），都已改；可以不改 1 条（`add-category-picker` 的「手机、键盘与只读」合在一个场景里），没有改，测试里分开写。
