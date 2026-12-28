# Proposal

## Why
作者还没有写文章的途径。先做后台接口，页面由 `add-write-pages` 做。依赖 `add-backend-runtime`、`add-post-reading`。

## What Changes
- `/api/v1/admin/` 写作接口：列表、新建（重复请求不产生重复草稿）、读取、保存、发布与更新、下线、放弃修改、删除草稿。
- 只认 `cx_access`：须通过两步验证且是作者。
- 保存只改工作稿，发布或更新后读者才看到；带版本号防覆盖。
- 作者账号编号存 SSM 加密参数。

## Capabilities
### New Capabilities
- `post-authoring`: 作者身份、写作接口与发布规则

### Modified Capabilities
- `integration-curryxu`: 令牌校验，只在写作接口读登录 Cookie
- `post-content`: 草稿可缺字段，更新时间规则，写入只限作者

## Impact
- 用户可见行为：网站看起来不变。
- 数据与内容兼容：新增一张工作稿表；已发布内容渲染不变。
- 性能：公开页面与接口不变。
- 安全与隐私：新增写入口；令牌与账号编号不进日志和数据库。
- 可访问性：无（无页面）。
- 可观测性：记录身份拒绝原因，不含令牌与编号。
- 构建、部署与运维：新隐私政策上线后才能合并；主人运行一次 `deploy/deploy.sh infra`。
- URL/SEO：公开 URL 不变；改地址后旧地址 301。
- 公开可见性：草稿、下线与未更新的修改不对外。
- 个人数据：不新增收集。
- 外部依赖与成本：调用 curryxu.com 公钥接口，无费用。
- 迁移与回滚：只加表，应用可直接回滚。
- 接口契约：只新增，无破坏性变更。
- 基础设施与权限：执行角色可读一个参数；CI 角色不变。
- AWS 成本：0。
- 任务与队列：无。
- 依赖与供应链：PyJWT（MIT）、cryptography（Apache-2.0/BSD-3）、httpx（BSD-3）。

## Non-goals
页面与续期逻辑、图片上传、标签、定时发布、多作者、删除发布过的文章、版本历史。
