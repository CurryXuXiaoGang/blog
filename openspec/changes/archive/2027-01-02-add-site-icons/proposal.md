# Proposal

## Why

标签页上博客只是个灰色地球。主人要蓝色简洁的图标，已选定「笔尖」。

## What Changes

- 全部页面带 SVG、ICO、主屏幕 PNG 三个图标，地址带内容哈希。
- /favicon.ico 可直接取到。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `site-shell`: 新增「页面带站点图标」要求。

## Impact

- 用户可见行为：标签页与主屏幕显示笔尖图标。
- 数据与内容兼容：无；已发布文章渲染结果不变。
- 性能：首次访问多一个小于 5 KB 的图标请求。
- 安全与隐私：无；图标地址公开，不读数据。
- 可访问性：无。
- 可观测性：无。
- 构建、部署与运维：图随站点镜像发布；无新配置。
- URL / SEO：新增 /favicon.ico、/icon.svg、/apple-icon.png；sitemap、canonical、订阅源不变。
- 公开可见性：无。
- 数据库迁移与回滚、接口契约、基础设施与权限、AWS 成本：无。

## Non-goals

不做 Manifest、PWA 尺寸、订阅源图标、页眉标志；不改图。
