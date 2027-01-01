# Design

## Context

站点没有任何图标文件，Next 锁定 16.5.2。三张图已由主人选定（21:42「A 笔尖」）。
规划时在仓库外的临时副本里按下述方案构建并 `next start`（不连 API），观察到：

- 首页、/write、/me、/subscribe（200）、不存在的地址（404）、文章页与作者主页（503）的头部都是同样三个标签，次序为 ICO（`sizes="48x48"`）、SVG（`sizes="any"`）、apple-touch-icon（`sizes="180x180"`），地址形如 `/icon.svg?icon.<哈希>.svg`。
- 三个地址（带不带查询串）都是 200，类型正确，sha256 与给的文件一致，`Cache-Control: public, max-age=0, must-revalidate`。

## Goals / Non-Goals

**Goals:** 只加文件与测试就满足规格。

**Non-Goals:** 不改 layout、首页、文章页、页头（别处正在改）、proxy 与 next.config。

## Decisions

- **D1 用 Next 文件约定**：`src/app/favicon.ico`、`src/app/icon.svg`、`src/app/apple-icon.png`（后两个是给定文件改名）。备选：放 `public/` 并在 layout 手写 `metadata.icons`——要自己维护哈希，还要改 layout。来源：协调者建议，Agent 查 `app-icons.md` 并实测后采纳。依据：arch §3 目录约定。
- **D2 标签次序与 sizes 用 Next 生成的，不手工覆盖**。SVG 排在 ICO 之后且带 `type`，ICO 有明确 `sizes`；按 HTML 规则，同样合适的图标取最后声明者，认 SVG 的浏览器应选 SVG。各浏览器实际选了哪个没有自动化验证。来源：Agent 自定。
- **D3 缓存头沿用 Next 默认**（每次使用前向站点确认），带哈希的地址也一样。需求只说带哈希的「可」长期缓存；三个文件都小于 5 KB，浏览器另有图标缓存；要长缓存得按查询串区分请求，而查询串的键随哈希变化。备选：`next.config` 加 `headers()`，会连不带哈希的 /favicon.ico 一起缓存。来源：Agent 自定。
- **D4 proxy 不改**：它的匹配范围包含这三个地址，但只对文章与作者地址查接口，其余放行；不查库、不要求登录。来源：Agent 自定。
- **D5 测试分两层**：Vitest 比对 `src/app` 下三个文件的 sha256；Playwright 用 `request` 取页面与图标（不开浏览器），次序、类型、字节、缓存头都在这层。本机用仓库外端口的临时配置、不连 API 跑不需要数据的用例，需要数据的由 CI 的 `make e2e` 跑。来源：Agent 自定。依据：arch §5。
- **D6 SVG 里的渐变保留**：design 基线与 site-shell 的「零渐变」约束页面元素和层级表达，图标是图片文件，不在页面里渲染；图是主人选定的，不改。来源：Agent 自定。依据：design §1、§5。
- **D7 终审的一条 Minor 不改**：停掉 api 时的用例只断言 /favicon.ico 状态码 200，没有再断言类型。图标是构建时预渲染的，类型与字节由接口不可达下的本机用例覆盖。来源：Agent 自定（实施阶段，协调者决定之后新增）。

**协调者决定（2027-01-01）**：同意五件套与 plan；D1–D6 接受，D3（沿用 Next 默认缓存头）一并接受。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2 绿灯命令 | 本机跑受影响的测试与 lint、类型检查、构建；整套与 e2e 由 CI 跑 | 不偏离（合并前 CI 须全绿） |
| arch §3 目录 | 图放 App Router 约定位置 | 否 |
| arch §5 测试分层、可追溯 | 见 Test Strategy，测试名含需求名 | 否 |
| arch §5 权限与隔离 | 不涉及数据与权限（AC-1、AC-2、AC-5 不适用） | 否 |
| arch §6 性能预算 | 增量小于 10 KB，不进脚本包 | 否 |
| design §1、§5 零渐变零阴影 | 页面元素不变；见 D6 | 否 |
| design §2 色值只引用令牌 | 不写组件样式；图标是独立图片文件 | 否 |
| prod §8 AC-3、AC-4、AC-6 | 不依赖外部服务、无成本功能；错误页场景已在规格里 | 否 |

## Risks / Trade-offs

- [某个浏览器仍选 ICO] → ICO 是同一图案，只是放大时不如 SVG 清晰。
- [浏览器缓存旧的「无图标」结果] → 页面里是新地址，刷新后即取。
- [Next 升级改变标签或缓存头] → e2e 断言次序与缓存头，会红。

## Migration Plan

无数据迁移；回滚即撤销提交后重新发布。

## Test Strategy

| Scenario | 层 |
|---|---|
| 各页面声明三个图标 | e2e |
| 页面不存在与读不出来时 | e2e（503 用停掉 api 的现有做法） |
| 取图标文件 | e2e；Vitest 另查源文件哈希 |
| 浏览器自己请求 /favicon.ico | e2e（含停掉 api 时） |

「换图后地址改变」是框架行为：实施时在临时副本里改一个字节重新构建，比对地址，记入 verification.md。

## Open Questions

无。
