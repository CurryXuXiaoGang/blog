# Spec Delta

## ADDED Requirements

### Requirement: 每天新建草稿的上限
站长以外的作者每个自然日（Asia/Shanghai）最多新建 50 篇草稿，删掉的也计；超出 MUST 返回 429（code 为 daily_draft_limit）并说明次日 00:00 恢复，已输入内容 MUST 保留在本机备份。重复提交同一编号 MUST NOT 计数。站长与代存 MUST NOT 受限。

#### Scenario: 反复新建再删除
- **GIVEN** 甲今天新建并删除了 50 篇
- **WHEN** 甲再新建一篇并输入内容
- **THEN** 响应 429，页面写「今天新建的草稿已达 50 篇，明天 00:00 后恢复」，输入仍在

#### Scenario: 站长与代存
- **GIVEN** 站长今天新建了 50 篇
- **WHEN** 站长再新建，代存通道再投递一篇
- **THEN** 都成功

### Requirement: 写请求的频率上限
站长以外的每个账号每分钟最多 120 次写请求；超出 MUST 返回 429（code 为 too_fast）带 Retry-After 且不改动数据。页面 MUST 保留输入，到时间后自动再保存。

#### Scenario: 连续写
- **GIVEN** 甲在一分钟内已发出 120 次保存
- **WHEN** 甲再保存
- **THEN** 响应 429 带 Retry-After，内容与版本不变；到时间后自动保存成功

#### Scenario: 站长不受限
- **WHEN** 站长一分钟内发出 121 次保存
- **THEN** 都不是 429
