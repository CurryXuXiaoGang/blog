# Spec Delta

## REMOVED Requirements

### Requirement: 线上站点打开阅读量
**Reason**: 它的场景写着点赞收藏仍关，打开点赞收藏后不成立。
**Migration**: 由「线上阅读量开关打开」代替，阅读量行为不变。

## ADDED Requirements

### Requirement: 线上阅读量开关打开
线上站点的发布配置 SHALL 打开阅读量开关。应用自身的默认值仍是关闭。

#### Scenario: 发布后阅读量打开
- **GIVEN** 线上用本仓库的发布配置发布
- **WHEN** 读者打开一篇已发布文章
- **THEN** 页面显示阅读数

#### Scenario: 回滚后仍打开
- **GIVEN** 线上阅读量已打开
- **WHEN** 作者用含本配置的代码检出把镜像回滚到一个带阅读量功能的旧版本
- **THEN** 文章页仍显示阅读数
