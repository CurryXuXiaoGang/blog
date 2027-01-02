# Spec Delta

## ADDED Requirements

### Requirement: 线上站点打开开放写作
正式站点的每次发布 MUST 显式把开放写作开关传为开启；回滚 MUST NOT 改变线上的开关值。应用自身的默认值仍是关闭。

#### Scenario: 发布
- **GIVEN** 应用栈里的开关是任意值
- **WHEN** 按仓库当前版本发布
- **THEN** 传给应用栈的开放写作开关值是开启

#### Scenario: 改默认值就能关掉
- **GIVEN** 线上开关是开启
- **WHEN** 把发布配置里的默认值改为关闭后发布
- **THEN** 传给应用栈的开关值是关闭

#### Scenario: 回滚
- **GIVEN** 线上开关是开启
- **WHEN** 回滚到某个镜像标签
- **THEN** 回滚不传开关参数，线上仍是开启
