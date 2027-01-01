# Spec Delta

## MODIFIED Requirements

### Requirement: 文章页署名
作者资料功能开启时，文章页标题下 MUST 显示笔名链接（指向作者主页），与发布日期、阅读时长同在一处；正文之后 MUST 有「关于作者」块，含笔名链接与简介。预览 MUST NOT 显示可点的作者链接。退出写作后保留的匿名文章例外（见 author-data）：标题下 MUST 写「已注销的作者」（英文界面 Former author）且不带链接，「关于作者」块只写这个名字、不带链接与简介，开关关闭时也一样。

#### Scenario: 署名与关于作者
- **GIVEN** 甲（林一，简介「写一点方法和工具」）有一篇已发布文章
- **WHEN** 读者打开该文
- **THEN** 标题下有链到 /authors/linyi/ 的「林一」，正文后「关于作者」含同一链接与简介

#### Scenario: 简介为空或没有资料
- **GIVEN** 一篇归属站长（简介为空）的文章和一篇归属账号没有资料的文章
- **WHEN** 分别打开
- **THEN** 前者「关于作者」只有笔名；后者没有署名也没有「关于作者」

#### Scenario: 匿名文章
- **GIVEN** 一篇保留匿名的已发布文章
- **WHEN** 读者打开该文
- **THEN** 标题下是不带链接的「已注销的作者」，「关于作者」只有这个名字，没有链接与简介

### Requirement: 公开文章详情接口
GET /api/v1/posts/slug MUST 匿名返回已发布文章的 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes、bodyMarkdown、previous、next（含 slug 与 title，或 null）与 tags（线上标签，可为空数组）。历史 slug 返回 301 指向当前 slug 的接口地址；其余返回 404 的 problem+json。200 与 301 带 Cache-Control: no-cache，200 带 ETag 并支持 304。响应还给出署名 author，归属账号没有资料或作者资料功能关闭时为 null；退出写作后保留的匿名文章除外（见 author-data），author 给出「已注销的作者」、空的主页地址与已离开标记。

#### Scenario: 读取与缓存
- **GIVEN** 有已发布文章 a
- **WHEN** 请求详情，再带 If-None-Match 请求
- **THEN** 先得到 200 与上述字段及 ETag，再得到 304

#### Scenario: 下线后立即生效
- **GIVEN** 客户端拿到过 a 的 ETag
- **WHEN** a 下线后立即带 If-None-Match 请求
- **THEN** 状态 404，Content-Type 为 application/problem+json

#### Scenario: 详情带署名
- **GIVEN** 归属账号的笔名是「林一」
- **WHEN** 请求该文章详情
- **THEN** author 为笔名「林一」与其主页地址，不含账号编号
