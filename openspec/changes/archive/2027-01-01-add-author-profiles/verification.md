# Verification: add-author-profiles

## Implementation Evidence

时间：2027-01-01。代码提交：4b55281d（已并入 main df5b8f5b，含第 1 批 add-post-ownership）。

| 命令 | 在哪里跑 | 结果 |
|---|---|---|
| `make check`（契约、lint、类型、pytest + Vitest、构建、deploy-check） | GitHub Actions `make-check` | 4b55281d：通过 |
| `make e2e` | GitHub Actions `e2e` | 4b55281d：通过 |
| 依赖审计、gitleaks、actionlint | GitHub Actions `security` | 通过 |
| `uv run pytest tests/unit` 与资料、归属、权限、列表、详情、迁移集成测试 | 本机，并入依赖后（f53c6fce） | 1189 passed |
| `pnpm exec vitest run` | 本机，同上 | 75 个文件 2639 passed |
| `openspec validate add-author-profiles --strict` | 本机，39c83e1c | valid |

各 Task 的 RED / GREEN 由实施子代理记录并经逐任务评审；整分支终审（新上下文）结论：开关关闭时可合并，无需改代码。

### Scenario → 测试覆盖

AP = `apps/api/tests/integration/test_author_profiles.py`，PL / PD = 同目录 `test_post_list_api.py` / `test_post_detail_api.py`，E2E = `apps/web/e2e/authors.spec.ts`。

| Scenario | 测试 |
|---|---|
| 默认关闭 / 关闭时的写作页面 | AP、PD、PL、`proxy.test.ts`、`app/page.test.tsx`、`Article.test.tsx`、`PostTable.test.tsx`、`Editor.test.tsx`、`test_config.py` |
| 公开接口不带账号信息 | AP、PD、PL |
| 站长的初始资料 | `test_migrations.py`、E2E |
| 只列本人已发布 / 还没有已发布文章 / 不存在与超出页数 / 读取失败 | AP、PL、`authors/[handle]/page.test.tsx`、`proxy.test.ts`、E2E |
| 改笔名 / 重名与保留名 / 未登录与无权 | AP、`test_admin_ownership.py`、`ProfileForm.test.tsx`、E2E |
| 打开编辑页 / 资料读不出来 | `Editor.test.tsx`、E2E |
| 列表接口各场景、按作者筛选未知地址 | PL |
| 首页列表：署名链接（44×44）、没有资料的归属、排序与版式 | `app/page.test.tsx`、PL、`post-listing.spec.ts`、E2E |
| 首页作者列表三场景 | `app/page.test.tsx`；其中「两位以上」「只有站长」另有 E2E |
| 文章页署名两场景、详情接口各场景 | `Article.test.tsx`、PD |

## OpenSpec Verify

时间 2027-01-01，commit b718137a，新上下文只读子代理。2 CRITICAL / 3 WARNING / 7 SUGGESTION，未发现功能缺陷；30/30 Scenario 有对应测试。

| 条目 | 内容 | 处理 |
|---|---|---|
| CRITICAL 1 | 任务 4.1 未勾 | 本文件与 CI 结果即证据，勾选 |
| CRITICAL 2 | 「打开前核对」未勾 | 它在打开开关时做，移到 tasks.md 的 Workflow follow-up，未代为勾选 |
| W1 | proposal 写基础设施「无」 | 已改 |
| W2 | 基线表漏 D20 偏离 | 已补 |
| W3 | 偏离项未经基线维护人批准 | 按主人 2027-01-01 过夜授权，协调者决定；列入给主人的汇报 |
| S1 | 作者列表不分页 | 基线表记为偏离 |
| S2、S3 | 两处 h2 字号与行高 | 已改 |
| S4 | D19 措辞 | 已改 |
| S5 | 资料页写死域名 | 不改：线上域名固定 |
| S6 | 默认关闭用例缺列表与详情断言 | 已补 |
| S7 | 术语表缺「笔名」「主页地址」 | 已补 |

归档前复核：时间 2027-01-01，commit 885b9c06，新上下文只读子代理。**CRITICAL 0** / WARNING 1 / SUGGESTION 4。三条 MODIFIED 不会覆盖已归档内容。

| 条目 | 内容 | 处理 |
|---|---|---|
| W1 | 打开前事项漏了「订阅源与 JSON-LD 仍写 curry」 | 已补进 tasks.md Workflow follow-up 与 PR 描述 |
| S1 | 证据提交未推送 | 归档后一并推送，等 CI |
| S2 | 本轮结果应记录 | 即本节 |
| S3 | 覆盖表措辞 | 已改 |
| S4 | 打开前核对改为文字后易忽略 | PR 描述与给主人的汇报单列 |

## Baseline Compliance

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §3 分层、前端边界、生成客户端 | `content/authors` 三层，SQL 只在 repositories；`tests/unit/test_layering.py`；契约检查在 `make check` | 符合 |
| arch §3 接口与数据库约定 | problem+json、no-cache + ETag；迁移 0013 只扩展、可回退（`test_migrations.py`） | 符合；作者列表不分页（偏离） |
| arch §3 个人数据 | `user_id` 唯一索引，读写按本人 | 偏离：可空；导出与注销登记在第 5 批 |
| arch §4、§7 | ruff、mypy、tsc、ESLint 通过；无新依赖；两步验证与名单检查先于开关 | 符合 |
| arch §5 | 真实 PostgreSQL，含跨账号隔离用例 | 符合 |
| design §2 令牌 | 新样式只用令牌（`no-hardcoded-values.test.ts`） | 符合 |
| design §7、§8 | E2E：320px、390px 点击区域、axe（首页、作者页、文章页浅深两色；资料页默认配色） | 符合 |
| design §6 状态与状态码 | 空、错误、401/403、404/503 | 偏离 D20（关闭时 `/write/profile` 200） |
| design §9 | 中英两套文案 | 符合 |
| design §10：200% 字号放大、人工看图 | 没有做 | 未验证 |

偏离项（个人数据表可空与登记推后、作者列表不分页、D20）的批准：按主人 2027-01-01 过夜授权，协调者决定；列入给主人的早间汇报。

## Human Acceptance

未做。开关默认关闭，读者与作者看不到任何变化；打开前需 curryxu主页 对照隐私政策核对，打开后按 tasks.md 的 Workflow follow-up 看页面。
