# Verification

## 第一段服务端（2027-01-02，实施阶段；OpenSpec Verify 与 Baseline Compliance 待做）

- 子 Agent 实现、另一个新上下文只读审查：无严重、无一般问题；留三处测试覆盖缺口（失败不记日志没覆盖 not_published 与 429；「通过先到、下线后到」没断言退回记录；两次恢复并发没有测试）。
- `uv run pytest`（tests/unit 全部，加 test_site_admin_posts、test_admin_access、test_review_privacy、test_review_read、test_owner_stats、test_account_places、test_request_bodies、test_migrations、test_author_and_reader）：1272 过，2 败。败的是 test_author_and_reader 里列出全部写作接口的名单没认 /admin/site，补上后该文件单独重跑通过。
- 审核相关其余文件在 5e298406 上随 677 项一起通过。
- `make api-contract`、`tsc --noEmit`（apps/web）通过；ruff、ruff format 通过，mypy 在 952529af 通过。
- 没跑：`make check`、`make e2e`（交给草稿 PR）。

## 第一段评审后的补充（2027-01-02）

- 补测试（4a5f1250）：三处缺口、不在名单的作者三处都不算、`changed` 与通过后读者看到的一致。超过 50 篇已有 test_总后台读等待审核的内容__超过50篇。没有测出代码错误。
- `uv run pytest tests/integration/test_site_admin_posts.py tests/integration/test_review_read.py`：80 过；ruff、ruff format、mypy 通过。
- `openspec validate add-blog-admin --strict` 通过。

## 第一段页面（2027-01-02，实施阶段；OpenSpec Verify 与 Baseline Compliance 待做）

在合入服务端 690f5164 与 main d5816895 的 c49b8619 上（其后只改了规划文档和一行测试说明）：

- `pnpm exec vitest run src/proxy.test.ts src/components src/app src/lib src/features/blog-admin src/features/post-reading src/features/post-authoring --maxWorkers=2`：83 个文件、3628 条通过。覆盖 tasks 2.1、2.2、3.1–3.7。
- `make e2e E2E_ARGS="e2e/admin-hidden.spec.ts e2e/blog-admin.spec.ts e2e/post-images.spec.ts <临时截图脚本>"`：29 条通过（其中 1 条只用来截图，脚本没有提交）。覆盖 tasks 2.1、4.1。
- `uv run pytest tests/unit` 加 test_author_and_reader、test_account_places、test_request_bodies、test_migrations、test_admin_access、test_site_admin_posts、test_review_read（`-v -o faulthandler_timeout=150`）：1204 条通过。含列出全部写作接口、接口清单、报错原因、数据库表的几类检查。
- `tsc --noEmit`、eslint、`make api-contract`、`openspec validate add-blog-admin --strict` 通过；`make api-client` 重新生成没有差异。

证明测试抓得住：

- 把审核页改成不套「别人的文章」规则、CSP 放开 `img-src *`，跑「脚本不运行，不向外站发请求」：失败（页面里应有 0 张外站图片，实有 4 张；记录到的外站请求与预期不符）。改回后通过。
- 外部图片链接的三处修改：先写测试，42 条失败；实现后通过。
- 连点两次只发一次：通过、退回、下线、恢复的测试先失败，加上拦截后通过。
- 待审核最后一页处理完：现有代码直接通过；临时关掉「超出页数回到最后一页」后失败，改回后通过。
- 429 `writer_leaving`、`review_busy` 的测试：现有代码已经如此，没有先看到功能上的失败（恢复的两条先因测试里英文按钮名写错而失败）。

没跑：整套 `make check` 与 `make e2e`（交给草稿 PR）；首屏脚本体积改前改后（本机没量，看 GitHub 端到端日志里的 `post page scripts`）；Safari、Firefox；线上负载均衡后面的表现。
