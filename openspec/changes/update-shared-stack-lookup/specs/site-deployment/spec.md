# Spec Delta

## MODIFIED Requirements

### Requirement: 接入共用负载均衡不影响「我的秘书」
博客接入共用负载均衡后，访问 `mysecretary.curryxu.com` 的请求 MUST 与接入前一样处理：监听器的默认动作、已有证书与已有规则（条件与动作）MUST 保持不变；博客只新增一条仅匹配主机名 `blog.curryxu.com` 的规则和一张证书，且 MUST 能被单独移除。默认动作指向哪里不限。部署输出与日志 MUST NOT 包含规则条件的值。

#### Scenario: 接入后监听器的默认转发与已有配置不变
- **GIVEN** 接入前记录了监听器的默认动作、证书列表与规则列表
- **WHEN** 作者部署博客的基础设施
- **THEN** 监听器的默认动作与接入前完全一致；证书列表等于接入前的列表加博客的一张证书；规则列表等于接入前的列表加博客的一条规则，该规则的条件只有主机名 `blog.curryxu.com`

#### Scenario: 默认动作不指向任何站点时也能部署
- **GIVEN** 监听器的默认动作是固定返回 404，共用资源没有提供「我的秘书」的目标组
- **WHEN** 作者部署博客的基础设施或查看状态
- **THEN** 命令以 0 退出

#### Scenario: 已有配置被改动时部署失败且不泄露条件值
- **GIVEN** 某条已有规则的条件含一个密钥值
- **WHEN** 作者部署博客的基础设施，部署前后默认动作或任一其他规则的条件、动作不同
- **THEN** 命令以非 0 退出并给出回退办法，输出与日志里没有该密钥值

#### Scenario: 接入后「我的秘书」仍可访问
- **GIVEN** 博客已部署
- **WHEN** 访客 GET `https://mysecretary.curryxu.com/health`
- **THEN** 响应状态为 200，与接入前一致

#### Scenario: 移除博客后「我的秘书」不受影响
- **GIVEN** 博客已部署
- **WHEN** 作者删除博客的基础设施
- **THEN** 监听器的证书列表与规则列表恢复为接入前的内容，`https://mysecretary.curryxu.com/health` 仍返回 200，`blog.curryxu.com` 无法解析
