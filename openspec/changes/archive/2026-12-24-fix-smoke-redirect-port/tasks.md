# Tasks

## 1. 明文重定向比较把 :443 视为等价

- [x] 1.1 在 `deploy/tests/run.sh` 新增用例 42a（带 `:443` 通过）与 42b（端口、主机、路径、查询、协议不同仍失败），先确认 42a 按预期失败（Req: 发布后自动冒烟检查；Verify: `bash deploy/tests/run.sh` 输出「失败 …明文重定向的地址带默认端口 443 时仍通过：…」，原因是 `http-redirect` 把带 `:443` 的 Location 判为不符；42b 在严格全等的旧脚本上本来就通过，作为防放宽的护栏）
- [x] 1.2 在 `deploy/smoke.sh` 新增 `_strip_https_default_port` 并用于 `http-redirect` 的比较，只改这一处比较（Req: 发布后自动冒烟检查；Verify: `bash deploy/tests/run.sh` 全部「通过」、失败 0；把函数临时放宽成「忽略任意端口」时 42b 必须失败，随后还原）
- [x] 1.3 在 `deploy/README.md` 的冒烟检查表里，把 `http-redirect` 一行改为 `:443` 视为等价、其余完全一致（Req: 发布后自动冒烟检查；Verify: `bash deploy/tests/run.sh` 的用例 49、50、52 仍通过，README 该行含 `:443`）

## 2. 全量验证

- [x] 2.1 跑全量检查并记录证据（Req: 发布后自动冒烟检查；Verify: `make check`、`actionlint`、`gitleaks git .`（与 CI 同一调用）、`openspec validate fix-smoke-redirect-port --strict`、`.sdd/scripts/check.sh` 全部通过，命令与输出摘要写入 verification.md）

## Workflow follow-up

- owner 决定发布后，重新发布一次，看冒烟检查 7 项全部「通过」（含 `http-redirect`）。
- 另开新会话运行 `/openspec-verify-change fix-smoke-redirect-port`。
