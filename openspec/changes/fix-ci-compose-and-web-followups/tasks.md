# Tasks

## 1. 归档补记
- [x] 1.1 应用 curryxu 仓库的归档改动并加补记说明，单独提交（Req: 无，design.md D2；Verify: 除说明段外与来源 diff 一致，`.sdd/scripts/check.sh` 通过）

## 2. CI 引用固定
- [x] 2.1 扩展工作流断言覆盖全部工作流文件并看到失败（Req: 无，design.md D3；Verify: `assert_workflow.py` 因 ci.yml、sdd-check.yml 失败）
- [x] 2.2 把 ci.yml 与 sdd-check.yml 的引用固定到 SHA（Req: 无，design.md D4；Verify: `assert_workflow.py` 全部通过，PR 上两个工作流通过）

## 3. 本地端口只绑定本机
- [x] 3.1 先加检查见红，再给 compose 端口加 127.0.0.1（Req: 无，design.md D5；Verify: 单元测试与 `make e2e` 通过）

## 4. lint 规则测试超时
- [ ] 4.1 把依赖加载移入单独计时的钩子（Req: 无，design.md D6；Verify: 重装依赖后首次运行该文件 6 个用例通过）

## 5. 注册页焦点
- [ ] 5.1 先写会失败的组件与端到端用例（Req: 发送注册验证码；Verify: 按预期失败）
- [ ] 5.2 倒计时按钮改用 aria-disabled 并守卫点击（Req: 发送注册验证码；Verify: 组件与端到端用例通过）

## 6. next 不是文字
- [ ] 6.1 先写会失败的单元用例（Req: 登录后的去向；Verify: TypeError 失败）
- [ ] 6.2 在 sanitizeNextPath 里收窄类型（Req: 登录后的去向；Verify: 单元用例、类型检查通过）

## 7. 归档人工验收补记
- [ ] 7.1 按 plan 的确切文字补记 6 份归档的人工验收，单独提交（Req: 无，design.md D18；Verify: diff 只含列明位置，`.sdd/scripts/check.sh` 通过）

## Workflow follow-up
- 合并到 main 后 deploy 停在 production 审批，由 owner 批准后才上线。
- 通知登录改造分支：本 change 已改过它将删除的文件与 `account` 规格。
