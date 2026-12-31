# Spec Delta

## ADDED Requirements

### Requirement: 文章页的标签
文章页 MUST 在标题区日期下方按作者的顺序显示线上标签，每个链接到 /tags?name=该标签；没有标签时不显示这一行。预览 MUST 显示编辑中的标签，但不做成链接。

#### Scenario: 点标签
- **GIVEN** 已发布文章带「示例」「机器学习」
- **WHEN** 读者点「机器学习」
- **THEN** 打开该标签的文章列表

#### Scenario: 没有标签
- **GIVEN** 文章没有标签
- **WHEN** 读者打开它
- **THEN** 标题区与改动前一样

## MODIFIED Requirements

### Requirement: 公开文章详情接口
GET /api/v1/posts/slug MUST 匿名返回已发布文章的 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes、bodyMarkdown、previous、next（含 slug 与 title，或 null）与 tags（线上标签，可为空数组）。历史 slug 返回 301 指向当前 slug 的接口地址；其余返回 404 的 problem+json。200 与 301 带 Cache-Control: no-cache，200 带 ETag 并支持 304。

#### Scenario: 读取与缓存
- **GIVEN** 有已发布文章 a
- **WHEN** 请求详情，再带 If-None-Match 请求
- **THEN** 先得到 200 与上述字段及 ETag，再得到 304

#### Scenario: 下线后立即生效
- **GIVEN** 客户端拿到过 a 的 ETag
- **WHEN** a 下线后立即带 If-None-Match 请求
- **THEN** 状态 404，Content-Type 为 application/problem+json
