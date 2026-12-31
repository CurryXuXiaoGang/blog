# Proposal

## Why

全站没有简介、canonical、Open Graph、sitemap、robots.txt、订阅源和结构化数据：搜索引擎难以发现文章，分享链接没有卡片，读者无法订阅（待办 147，owner：三样一起做）。

## What Changes

- 公开页面补简介、规范地址与收录声明，直接写在 head；文章页加结构化数据
- 分享卡片：用文章里第一张合适的图，没有就用默认图
- 新增 robots.txt、sitemap.xml、Atom 订阅源 feed.xml
- 页脚加「订阅」链接，打开新的说明页 /subscribe；界面文字中英两套

## Capabilities

### New Capabilities
- `seo-metadata`: 搜索与分享元数据、sitemap、robots
- `feeds`: Atom 订阅源与订阅入口

### Modified Capabilities
- `site-shell`: 页脚点击范围扩到三个链接
- `site-language`: 英文界面页脚链接加「Subscribe」
- `taxonomy`: 「首页入口」里页脚不得增加的入口写明指标签、归档两个

能力数共 5 个，超过 sdd-standard §2 的 3 个：协调者 2026-12-31 同意（不是 owner 定的），后两处只是让旧规格跟上页脚的新链接。

## Impact

- 用户可见行为：页脚多一个链接，多一个订阅说明页；分享出现卡片
- 数据与内容兼容：无
- 性能：页面响应要等元数据解析完；两个 XML 端点每次现查
- 安全与隐私：两个端点全局限流；不加 Cookie、不收新数据
- 可访问性：新链接沿用页脚点击范围；说明页 320px 与无障碍检查
- 可观测性：无
- 构建、部署与运维：站点镜像多拷 public 目录
- URL / SEO：新增 /subscribe、/robots.txt、/sitemap.xml、/feed.xml、/og-default.png；无 301 变化
- 内容兼容：正文渲染不变
- 公开可见性：只读已发布表；下线后外部已抓取的副本收不回
- 个人数据：无
- 外部依赖与成本：无新增
- 数据库迁移与回滚：无
- 接口契约：新增两个 GET/HEAD，非破坏性
- 基础设施与权限：无
- AWS 成本：预计无可见变化（未实测）
- 任务与队列：无
- 依赖与供应链：无新增

## Non-goals

按标题自动画图、标签订阅源、RSS 2.0、导航入口、统计、微信 JS-SDK、根域名 robots、文章翻译、Search Console 验证。
