# Tasks

## 1. 转发与请求处理失败的日志不含查询串

- [ ] 1.1 在启动钩子里截掉两句 Next 错误日志的查询串（Req: 站点日志不记请求地址的查询串；Verify: Vitest 单元测试）
- [ ] 1.2 在镜像检查第 ⑥ 项停掉后端后检查站点容器日志（Req: 站点日志不记请求地址的查询串；Verify: 修复前失败、修复后 `scripts/check-web-image.sh` 通过）

## Workflow follow-up

- 合并后看发布运行与冒烟结果，只读核对线上站点日志。
