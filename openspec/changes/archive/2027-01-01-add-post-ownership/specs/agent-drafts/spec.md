# Spec Delta

## ADDED Requirements

### Requirement: 代存只涉及站长名下的内容
代存的草稿与图片 MUST 归站长。本能力里判断草稿是否占用地址、替换旧草稿、判断是否已存过时，草稿与图片 MUST 只算站长名下的；已发布与下线文章的地址仍按全站唯一。别的作者的草稿与图片 MUST NOT 被读出内容、改动或删除。

#### Scenario: 别的作者有同地址的草稿
- **GIVEN** 作者甲有一篇地址 hello、编号为代存样式且没改过的草稿
- **WHEN** 带 `--replace` 投递地址为 hello 的包
- **THEN** 结果是「已保存」，甲的草稿不变
