# Verification

## 第一段服务端（2027-01-02，实施阶段；OpenSpec Verify 与 Baseline Compliance 待做）

- 子 Agent 实现、另一个新上下文只读审查：无严重、无一般问题；留三处测试覆盖缺口（失败不记日志没覆盖 not_published 与 429；「通过先到、下线后到」没断言退回记录；两次恢复并发没有测试）。
- `uv run pytest`（tests/unit 全部，加 test_site_admin_posts、test_admin_access、test_review_privacy、test_review_read、test_owner_stats、test_account_places、test_request_bodies、test_migrations、test_author_and_reader）：1272 过，2 败。败的是 test_author_and_reader 里列出全部写作接口的名单没认 /admin/site，补上后该文件单独重跑通过。
- 审核相关其余文件在 5e298406 上随 677 项一起通过。
- `make api-contract`、`tsc --noEmit`（apps/web）通过；ruff、ruff format 通过，mypy 在 952529af 通过。
- 没跑：`make check`、`make e2e`（交给草稿 PR）。
