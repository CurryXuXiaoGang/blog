# Proposal

## Why

站点视觉取自 x-ai（仅暗色、等宽标题），与「我的秘书」App 不一致。owner 要求同一风格，浅色与深色跟随系统。

## What Changes

- 令牌、全局样式、页眉改用 App 的配色、字号、圆角，零阴影；浅深两套跟随系统，无切换入口。
- App 里不达 WCAG 2.2 AA 的颜色另定取值。
- 改写 design.md 基线；prod.md §3 `site-shell` 的「主题切换」改为「主题（跟随系统）」。

## Capabilities

### New Capabilities
- `site-shell`: 站点外观：双配色、对比度、焦点、链接、字体。

### Modified Capabilities

## Impact

- 用户可见行为：首页与页眉的颜色、字体、字号改变。URL、数据：无。
- 性能、安全与隐私、可观测性、构建部署：无，纯 CSS。
- 可访问性：新增浅色主题，重验对比度、焦点、链接。
- 基线追加项：无。add-account-registration-login 的「只做暗色」过时，另行同步。

## Non-goals

- 手动主题切换、新页面与组件、布局调整、改 mysecretary。
