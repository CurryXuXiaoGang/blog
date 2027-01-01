# Tasks

## 1. 作者名字对齐

- [ ] 1.1 先写对齐与一字笔名点击范围的端到端测试，再改样式（Req: 作者名字的对齐与点击范围；Verify: 改样式前失败输出存 .superpowers/，改后 `make e2e E2E_ARGS="e2e/authors.spec.ts"` 通过）

## 2. 打开线上开关

- [ ] 2.1 先把部署断言改成期望开启，再改模板默认值（Req: 线上保持开启作者资料；Verify: 模板断言与 `bash deploy/tests/run.sh` 先失败后通过）
- [ ] 2.2 更新 deploy/README.md 的开关一节与默认值清单（Req: 线上保持开启作者资料；Verify: 阅读 diff）

## 3. 公开内容核对

- [ ] 3.1 加订阅源与站点地图开关前后对比的守护测试（Req: 线上保持开启作者资料；Verify: 通过，临时改坏代码后失败）
- [ ] 3.2 按出口核对公开字段，缺测试的补上（Req: 线上保持开启作者资料；Verify: 后端测试与端到端通过，verification.md 有出口清单）
