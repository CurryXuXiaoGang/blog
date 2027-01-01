# Tasks

## 1. 数字与待办
- [x] 1.1 后台概况加资料数（Req: 后台的栏目、从写作页进后台；Verify: 后端集成）
- [x] 1.2 待办的 profiles 接上（Req: 总后台读等待审核的内容；Verify: 后端集成）

## 2. 页面
- [x] 2.1 待审核合并列出文章与资料，数字相加（Req: 后台的栏目、从写作页进后台；Verify: Vitest）
- [x] 2.2 资料项的对照、通过、退回与提示，两个接口的对象放请求正文（Req: 在待审核里处理资料修改、资料审核的中英文；Verify: Vitest）

## 3. 验收
- [ ] 3.1 四个窗口从提交到公开，另走资料通过与退回；要等 add-open-writing 合入（Req: 通过的文章所有人都看得到、在待审核里处理资料修改；Verify: Playwright）

## 4. 邮件与收尾
- [x] 4.1 改提醒邮件文字和部署手册（Req: 有新提交时提醒站长；Verify: deploy/tests）
- [ ] 4.2 改产品基线，按当时主规格核对 MODIFIED，跑全量检查（Req: 后台的栏目；Verify: make check 与 make e2e）

## Workflow follow-up

- 合入后，站长自己在更新后的 main 上运行一次 `deploy/deploy.sh infra`（夜里不做），下一次提醒邮件确认是新文字。
