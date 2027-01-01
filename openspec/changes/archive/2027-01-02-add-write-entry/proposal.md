# Proposal

## Why

写文章要在地址后面手打 /write（待办 189）。

## What Changes

- 登录的人在博客首页标题同一行的右边看到「写文章」（英文 Write），点了到 /write
- 其他情况不显示，页面和现在一样

## Capabilities

### New Capabilities

### Modified Capabilities
- `post-authoring`: 新增入口及其版式；「公开页面不链接到写作页」加这一处例外
- `site-shell`: 「链接可辨识」的例外加上它

## Impact

- 用户可见行为：首页多一个按钮，登录但没有写作权限的也看得到
- 安全与隐私：沿用浏览器已有的答复；服务器不读登录 Cookie
- 可访问性：可点区域不小于 44×44，键盘可达
- 性能：不多发请求
- 数据与内容兼容、可观测性、构建部署与运维、数据库迁移、接口契约、基础设施与权限、成本、任务与队列、依赖：无

## Non-goals

- 页眉、页脚和其他页面不加入口
- 不判断有没有写作权限，不对别人开放写作（add-open-writing）
