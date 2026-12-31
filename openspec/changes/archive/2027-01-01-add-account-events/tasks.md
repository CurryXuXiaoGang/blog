# Tasks

## 1. 接收账号注销通知

- [x] 1.1 校验事件令牌（Req: 拒绝不合格的注销通知；Verify: `test_auth.py` 事件令牌用例）
- [x] 1.2 提供通知接口与清理登记，更新接口生成物（Req: 接收账号注销通知、清理全部完成才确认送达、处理通知不留账号信息；Verify: `test_account_events.py`、`make api-contract`）
- [x] 1.3 经站点地址实测（Req: 接收账号注销通知；Verify: `make e2e` 中 `account-events.spec.ts`）
