# Tasks

## 1. 接口

- [ ] 1.1 把点赞、收藏与取消合成网址固定的接口并删除旧网址（Req: 点赞收藏的请求网址不含文章；Verify: `test_reactions.py`）
- [ ] 1.2 把下线记录的取消改成网址固定的接口并删除旧网址（Req: 点赞收藏的请求网址不含文章；Verify: `test_reactions.py`）
- [ ] 1.3 校验请求内容，缺、多、类型不对、过大、文章不存在各有结果（Req: 请求内容不合要求时不保存；Verify: `test_reactions.py`）
- [ ] 1.4 证明日志里没有文章与账号编号，并更新接口清单与出口对照测试（Req: 点赞收藏的请求网址不含文章；Verify: `test_credential_privacy.py`、`test_reader_erasure.py`、`test_review_privacy.py`、`test_request_bodies.py`）
- [ ] 1.5 重新生成接口客户端（Req: 点赞收藏的请求网址不含文章；Verify: `make api-contract`）

## 2. 页面

- [ ] 2.1 文章页按钮、收藏列表与下线区块改用新接口（Req: 点赞收藏的请求网址不含文章；Verify: 三个组件的 Vitest）
- [ ] 2.2 端到端中英文各走一遍并检查全部请求网址，更新受影响的用例（Req: 点赞收藏的请求网址不含文章；Verify: `make e2e E2E_ARGS="e2e/post-reactions.spec.ts"` 与 `e2e/reader-data.spec.ts`）
- [ ] 2.3 量改前改后的首屏脚本字节数，存中英文、深浅色、各宽度截图（Req: 点赞收藏的请求网址不含文章；Verify: `e2e/post-quality.spec.ts` 输出与截图）

## Workflow follow-up

- 上线后核对负载均衡日志里这几行的网址，再打开点赞收藏开关
