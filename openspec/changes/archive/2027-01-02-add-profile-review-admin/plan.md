# Implementation Plan: add-profile-review-admin

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。

Spec: openspec/changes/add-profile-review-admin/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 站长在后台审笔名和简介。

**实施方式**（协调者决定）：叠在 `add-profile-review` 上，先合 `origin/feature/add-blog-admin-web`；一个会话自己做，不派实施子代理；Task 3 的验收还要 `add-open-writing` 和 `add-profile-review` 的 tasks 3.5。审核页上的资料不在本 change。资料通过、退回是 `POST /api/v1/admin/profile-reviews/approve|return`，`profileId` 在正文，成功 204。

## Global Constraints

- 后台接口用 `app.core.admin.OwnerRoute`，待办用 `app.core.owner.OwnerRoute`。
- 响应、页面、邮件里没有账号编号、邮箱；待办不含简介。
- 笔名、简介只经 React 文本节点显示；「禁止：…未经消毒的 `dangerouslySetInnerHTML`」（arch.md §4）。
- API 的中文句子登记在 `serverReasons.json`；中英文一起加；「禁止 `any`」；组件里禁止写死色值、字号、间距。
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」「**绿灯 = `make check` 通过。**」
- 不运行会改动 AWS 的命令。

## Tasks

### Task 1: 概况与待办
- OpenSpec tasks: 1.1、1.2
- Proves: owner-stats / 总后台读等待审核的内容
- Files: Modify `apps/api/app/content/site_admin/{service,schemas}.py`、`content/owner_stats/{schemas,service}.py` 与各自的集成测试
- Interfaces: `SiteOverview.pending_profiles`；`PendingProfileTodo(pen_name, proposed_pen_name, submitted_at)`
- RED: 规格每个场景；不在名单里的、从未公开过的不计；总数与后台列表一致。
- GREEN: 用 `add-profile-review` 列表的同一个查询。
- Verify: `uv run pytest tests/integration -k "owner or site_admin"`；`make api-contract`
- Commit: `feat(api): count profile changes among what waits`

### Task 2: 待审核里的资料
- OpenSpec tasks: 2.1、2.2
- Proves: blog-admin / 后台的栏目、在待审核里处理资料修改、资料审核的中英文；post-authoring / 从写作页进后台
- Files: Create `features/blog-admin/{ProfileRow.tsx,ProfileCompare.tsx,readPending.ts}` 与测试；Modify `Pending.tsx`、`AdminShell.tsx`、`AdminEntry.tsx`、`messages.ts`、`lib/admin-api.ts`
- Interfaces: `createAdminApi().profileReviews(page, pageSize)`、`.approveProfile(profileId, seen)`、`.returnProfile(profileId, seen, reason)`（两个都把 `profileId` 放请求正文，不进网址）；`readPending(api, page)`
- RED: 规格每个场景；合并分页 12 项与一边超过 50 项；任一边读失败显示读不出来；页码超过末页时落到最后一页（如处理掉第 2 页唯一一项）；回音丢了时重读照实说；焦点在这一项消失后落到合理位置。
- GREEN: 复用 `ReasonDialog`、`ConfirmDialog`、`Pagination`。
- Verify: `pnpm --dir apps/web exec vitest run src/features/blog-admin src/features/post-authoring`
- Commit: `feat(web): review pen names and bios from the admin pages`

### Task 3: 从提交到公开
- OpenSpec tasks: 3.1
- Proves: blog-admin / 通过的文章所有人都看得到
- Files: Create `apps/web/e2e/open-writing-acceptance.spec.ts`；Modify `e2e/{auth,seed}.ts`
- Interfaces: 四个浏览器窗口：甲、乙、没登录、站长
- RED: 甲开始写作、写、提交 → 乙和没登录的人在首页、标签、归档、搜索、订阅源、甲的主页都找不到 → 站长在后台通过 → 两人看到、写「林一」、点进去是甲公开的文章 → 乙的「我的文章」没有它。再走资料改名的通过与退回。320px、键盘、axe。
- GREEN: 不过就修。开放写作在端到端里默认关着：本文件在 beforeAll 用 `add-open-writing` 的 `openWriting(true)` 打开，afterAll 关回。
- Verify: `make e2e E2E_ARGS="e2e/open-writing-acceptance.spec.ts"`
- Commit: `test(web): follow a post from submission to every reader`

### Task 4: 邮件与收尾
- OpenSpec tasks: 4.1、4.2
- Proves: site-deployment / 有新提交时提醒站长
- Files: Modify `deploy/cfn/base.yaml`、`deploy/tests/assert_templates.py`、`deploy/README.md`（「待审核提醒」引的原文与启用步骤）、`docs/baseline/prod.md`；Create `openspec/changes/add-profile-review-admin/verification.md`；Modify 本 change 的 `specs/blog-admin/spec.md`
- Interfaces: 无
- RED: 模板断言告警说明逐字等于新文字。
- GREEN: 改 `AlarmDescription`；手册写明站长自己运行一次 `deploy/deploy.sh infra`，夜里不做。对照当时主规格的「后台的栏目」：另一个 change 已归档的话，把两边并成一条（三栏、「文章与资料修改总数」，场景「切到作者」「文章和资料一起排」「超过一页」都在），改本 change 的增量后再 validate。
- Verify: 草稿 PR 上的 `make check` 与 `make e2e`
- Commit: `feat(deploy): say in the reminder that a profile may wait too`

## Review Focus

1. 有没有一条路让站长公开了没看到的那一份资料。
2. 合并列表有没有漏项、重项。
3. 待办、邮件里有没有简介、账号编号、邮箱。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 2.1、2.2 | 2 |
| 3.1 | 3 |
| 4.1、4.2 | 4 |
