# Proposal

## Why

界面文字分中英两张表，少写一种语言大多会被类型检查拦下，但有两个漏洞：`readMessages.ts` 没写类型，只加英文不加中文也通过；三份表的英文里误填中文，没有测试会发现。只补检查，没有可观察的行为变化，所以 `skip_specs: true`。

## What Changes

- 给 `readMessages.ts` 写上类型。
- 四份表各加一条测试：英文里没有中文，两种语言都不是空的，查全表。

## Capabilities

### New Capabilities

无（`skip_specs: true`）。

### Modified Capabilities

无。

## Impact

- 用户可见行为、数据与内容兼容、性能、安全与隐私、可访问性、可观测性：无
- 构建、部署与运维：无；改了 `apps/web`，合并会触发一次发布
- 数据库迁移、接口契约、基础设施与权限、AWS 成本、任务与队列、依赖与供应链：无

## Non-goals

不改任何一句文字；不动已有同类测试的 `post-authoring`、`post-reactions` 两份表的测试。
