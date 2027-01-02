# Proposal

## Why

e2e「从提交到公开：四个窗口」最后两行用乙的窗口打开 /write，只断言不含甲的标题。列表还没读出来时就已经通过，换成作者本人的窗口也通过，这个检查没有作用（PR 65 复查 W6）。

## What Changes

- 该测试先等乙的列表出现空状态「还没有文章」，再断言不含标题。
- 只改测试，不改产品代码和系统行为（`skip_specs: true`）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

无。

## Impact

- 用户可见行为：无
- 数据与内容兼容：无
- 性能：无
- 安全与隐私：无（检查的是别人的投稿不出现在自己的列表里，行为不变）
- 可访问性：无
- 可观测性：无
- 构建、部署与运维：无
- 项目基线追加的条目：无

## Non-goals

- 不改其它测试文件和 scripts/e2e.sh。
