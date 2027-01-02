# Proposal

## Why

下载被拒后转回页面的网址原样带错误代码和秒数，连同访问者地址记进访问日志 30 天，能看出某人为何被拒。`fix-export-repeat-download` 已归档未合并，协调者决定同一 PR 另开 change 修正。

## What Changes

- 网址里只写 `export_busy`、`export_limit`、`export_spent`，其余一律写 `refused`
- 网址不再带等待秒数

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `author-data`: 「直接打开下载地址被拒时回到页面」限定网址里可以写什么

## Impact

- 用户可见行为：仅转回后的网址变化
- 数据与内容兼容、性能：无
- 安全与隐私：访问日志不再能看出上述三种之外的被拒原因
- 可观测性：访问日志里的原因代码变少
- 可访问性、构建部署与运维：无
- 基线追加条目：无

## Non-goals

不改日志配置、接口响应和页面文字。
