# Tasks

## 1. 任务定义显式声明监听所有接口

- [x] 1.1 在模板断言里新增「web 容器 Environment 含 HOSTNAME=0.0.0.0」，先确认它按预期失败（Req: 站点监听所有网络接口；Verify: `uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py` 新增用例输出「失败」，原因是缺少 HOSTNAME）
- [x] 1.2 在 `deploy/cfn/app.yaml` 的 web 容器 `Environment` 加 `HOSTNAME: 0.0.0.0`（Req: 站点监听所有网络接口；Verify: 同一命令全部「通过」，`uvx cfn-lint==1.64.0 deploy/cfn/*.yaml` 无输出）

## 2. 容器自检与内网地址可连

- [x] 2.1 用 docker 本机复现：容器主机名与 `HOSTNAME` 都设为同一个主机名时 127.0.0.1:3000/healthz 连不上，`HOSTNAME=0.0.0.0` 时返回 200（Req: 站点监听所有网络接口；Verify: 命令与输出写入 verification.md）
- [x] 2.2 在 `scripts/check-web-image.sh` 新增第 ⑦ 项：`--hostname` 非 `0.0.0.0` 且 `-e HOSTNAME=0.0.0.0`，容器内自检命令退出码 0，容器外映射端口 `/healthz` 返回 200；头部注释同步改为七项（Req: 站点监听所有网络接口；Verify: `bash scripts/check-web-image.sh` 输出「通过 ⑦」）

## 3. 全量验证

- [x] 3.1 跑全量检查并记录证据（Req: 站点监听所有网络接口；Verify: `make check`、`make e2e`、`actionlint`、`uvx cfn-lint==1.64.0 deploy/cfn/*.yaml`、`bash deploy/tests/run.sh`、`gitleaks git .`（与 CI 同一调用）全部通过，命令与输出摘要写入 verification.md）

## Workflow follow-up

- owner 决定发布后，重新发布 `curryxu-blog-app`，看容器日志的监听地址是 `0.0.0.0` 且服务稳定，再跑 `deploy/smoke.sh`。
- 另开新会话运行 `/openspec-verify-change fix-web-task-hostname`。
