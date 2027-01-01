# Proposal

## Why
首页给搜索引擎和分享卡片的说明写着「这是 curry 的个人博客」。主人不要这句，以后也会有别人的文章。

## What Changes
- 首页说明换成写什么内容。
- 标签页、归档页、订阅说明页的说明去掉「curry 的」。

## Capabilities

### New Capabilities
无

### Modified Capabilities
- `seo-metadata`: 四个页面的固定说明

## Impact
- 用户可见行为：页面上不变；搜索结果和分享卡片的说明改变。
- 数据与内容兼容：无。
- 性能：文章页首屏脚本略减。
- 安全与隐私、个人数据、公开可见性：无。
- 可访问性、可观测性：无。
- 构建、部署与运维、基础设施与权限：无。
- URL / SEO：地址与 canonical 不变；搜索引擎过一段时间才换。
- 外部依赖与成本、数据库迁移、接口契约、任务与队列、依赖：无。

## Non-goals
页面上那句介绍归 `add-home-categories`；订阅源副标题「curry 的博客」、README 与产品基线的定位不改。
