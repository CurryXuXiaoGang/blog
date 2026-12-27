# Proposal

## Why
博客还不能展示文章。本次做存储、公开读取与阅读页面。依赖 `add-backend-runtime`。

## What Changes
- 建文章表与 slug 历史；公开只读接口。
- 首页照样图：分页的「最新文章」与作者卡片，宽屏两栏；有空状态。
- 文章页 `/posts/<slug>/`：Markdown、代码高亮与复制、目录、上下篇；旧地址 301，未公开 404。
- 列表接口放行 `https://curryxu.com`（可配置）跨站读取，每项带完整链接与封面图地址（本期恒为空）。

## Capabilities
### New Capabilities
- `post-content`: 文章内容、状态、slug 与时间规则
- `post-listing`: 首页列表与公开列表接口
- `post-reading`: 文章页与公开详情接口

### Modified Capabilities
无（冲突场景由 `add-backend-runtime` 放宽）。

## Impact
- 用户可见行为：首页多出列表（上线时为空），新增文章页。
- 数据与内容兼容：新增两张表，无旧内容。
- 性能：文章页首屏 JS ≤150KB；页面与接口每次向源站确认。
- 安全与隐私：正文白名单消毒；一处 CORS 放行；不收集个人信息。
- 可访问性：新页面过 axe，320px 无横向滚动。
- 可观测性：沿用现有日志。
- 构建、部署与运维：发布时先迁移；不需新的手动步骤。
- URL/SEO：新增 `/posts/<slug>/`、`/?page=N`；无 sitemap。
- 内容兼容：无已发布文章。
- 公开可见性：草稿与下线一律不对外。
- 个人数据：无。
- 外部依赖与成本：无新服务。
- 迁移与回滚：只加表，应用可直接回滚。
- 接口契约：新增两个 GET，无破坏性变更。
- 基础设施与权限：应用模板给 api 加一个环境变量；IAM 不变。
- AWS 成本：约 0。
- 任务与队列：无。
- 依赖与供应链：Markdown 渲染库（MIT、BSD-3），仅服务端。

## Non-goals
标签、归档、搜索、相关文章、图片上传、订阅、sitemap、分享卡片、评论点赞、写作后台、CloudFront。导航只有「首页」。
