# Spec Delta

## ADDED Requirements

### Requirement: 站点日志不记请求地址的查询串
站点转发请求或处理请求失败时，站点的日志 MUST NOT 含请求地址中问号及其后面的内容；日志 MUST 仍记下请求路径与失败原因。

#### Scenario: 后端连不上时访问带查询串的接口地址
- **GIVEN** 站点在运行，后端已停止
- **WHEN** 访客请求 `/api/v1/posts?probe=q91marker` 与 `/api/readyz?probe=q91marker`
- **THEN** 站点日志里有这两个请求的路径和连接失败原因
- **AND** 站点日志里没有 `q91marker`

#### Scenario: 查询串里含多个问号与编码字符
- **GIVEN** 站点在运行，后端已停止
- **WHEN** 访客请求 `/api/v1/posts?a=q91marker?b=%E4%B8%AD&c=q91tail`
- **THEN** 站点日志里没有 `q91marker` 与 `q91tail`
