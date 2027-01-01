# Tasks

## 1. 认证
- [x] 1.1 校验站长查询令牌并守住三个路径（Req: 只认站长查询令牌；Verify: 集成测试）
- [x] 1.2 设不缓存的响应头且不记内容（Req: 站长接口不缓存不记内容；Verify: 集成测试）

## 2. 统计
- [x] 2.1 实现全站阅读统计（Req: 全站阅读统计；Verify: 集成测试）
- [x] 2.2 实现一批账号的数字与收藏例外（Req: 一批账号的数字、收藏只有本人可见；Verify: 集成测试）
- [x] 2.3 实现一个账号的详情（Req: 一个账号的详情；Verify: 集成测试）

## 3. 契约与文档
- [x] 3.1 重新生成接口客户端并在能力地图登记 owner-stats（Req: 全站阅读统计；Verify: `make api-contract`）

## Workflow follow-up
- 发布后由登录服务一侧联调
- `add-post-review` 合并时（或本 change 后合并时），把 `pending` 接到待审提交的时间，现在固定为空数组
