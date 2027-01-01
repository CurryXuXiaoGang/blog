# Proposal

## Why

发布流程的 check 三次因两条计时测试失败，误报挡住了发布。本机整套验证到回收正好落在那两个输入上；CI 上的超限没有复现。PR 检查用的 Python 与网站、发布不同，所以没有提前发现。

## What Changes

- 两条计时测试把进程里先前积累的对象排除在垃圾回收之外。
- 上限改为按同机现量的一段固定工作换算，不再写死秒数。
- PR 与发布两个工作流都改用 uv 下载的最新 3.14.x，并有断言守住。

## Capabilities

### New Capabilities

无（`skip_specs: true`）。

### Modified Capabilities

无。

## Impact

- 用户可见行为：无
- 数据与内容兼容：无
- 性能：无；测试本身多花几秒
- 安全与隐私：无
- 可访问性：无
- 可观测性：无
- 构建、部署与运维：发布前 check 不再因此误报；PR 检查换 Python
- 项目基线追加的条目：无

## Non-goals

不改产品代码，不写死 Python 小版本，不改 D16 的限额，不关掉垃圾回收。
