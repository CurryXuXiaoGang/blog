# Proposal

## Why
第 1 批之后内容有了归属，但读者看不出谁写的。邀请别人之前，要先有笔名和作者主页。

## What Changes
- 每位作者有笔名、主页地址（定下不改）、简介；站长默认为 curry。
- 首页列表与文章页署笔名；首页作者卡片在有两位以上作者时改为站点介绍加作者列表。
- 新增作者主页 /authors/主页地址/。
- 写作页可改笔名与简介，编辑页说明署名。
- 以上全部由默认关闭的功能开关控制。

## Capabilities

### New Capabilities
- `author-profile`: 作者的公开身份与作者主页

### Modified Capabilities
- `post-listing`: 列表项带署名，作者卡片
- `post-reading`: 文章页署名

## Impact
- 用户可见行为：列表与文章页多一个署名链接；新增作者主页。
- 数据与内容兼容：新增资料表；正文渲染不变。
- 性能：公开列表多一次连接查询。
- 安全与隐私：公开笔名、主页地址、简介；账号编号不公开。
- 可访问性：新页面与链接按设计基线。
- 可观测性：无。
- 构建、部署与运维：一个扩展型迁移。
- URL / SEO：新增作者主页；sitemap 在 add-author-bylines。
- 内容兼容：无。公开可见性：只列已发布。
- 个人数据：笔名、简介，导出与删除在第 5 批。
- 外部依赖与成本：无。
- 接口契约：列表与详情加 author 字段，非破坏性。
- 基础设施与权限：app 栈新增参数 `AuthorProfilesEnabled`（默认 `'false'`）与 api 容器环境变量 `AUTHOR_PROFILES_ENABLED`，`release.sh` 显式传入；IAM 不变；cfn-lint 与模板断言在 `make check` 里。
- 任务与队列、依赖：无。

## Non-goals
头像、关注、改主页地址、搜索与订阅源署名（add-author-bylines）。
