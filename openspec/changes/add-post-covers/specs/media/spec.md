# Spec Delta

## ADDED Requirements

### Requirement: 小图地址
/media/编号-thumb.jpg MUST 返回该图片居中裁切的 360×240 JPEG，不大于 60 KB。它 MUST 与原图同一条规则公开：原图此刻不能匿名读取时返回 404，与不存在的地址无法区分。响应头与缓存复验同「公开读取不涉及登录」。画面超过 800 万像素的图片 MUST 返回 404。

#### Scenario: 读取
- **GIVEN** 已发布文章引用一张 1600×1200 的 PNG、一张竖长的 JPEG、一张会动的 GIF、一张带透明的 WebP
- **WHEN** 匿名读取四张的小图
- **THEN** 都是 200、image/jpeg、360×240、不大于 60 KB；GIF 是第一帧，透明处是白色

#### Scenario: 下线与删除
- **GIVEN** 读者拿到过小图与 ETag
- **WHEN** 唯一引用它的文章下线，或作者删除图片，之后再带 If-None-Match 请求
- **THEN** 404，带 Cache-Control: no-store

#### Scenario: 草稿里的图
- **GIVEN** 图片只在草稿里
- **WHEN** 匿名或带作者的登录 Cookie 请求它的小图
- **THEN** 404，服务器没有解码过这张图

#### Scenario: 小图只按自己的大小计流量
- **WHEN** 匿名下载一张 20 KB 的小图，原图 3 MB
- **THEN** 当天已发出的流量增加 20 KB；当天流量用完后，小图与原图一样返回 429

### Requirement: 生成小图不拖垮站点
同一时刻 MUST 最多生成一张小图，其余排队，等待超过 10 秒 MUST 返回 503 与 Cache-Control: no-store；已生成的 MUST 直接给出。坏掉或解不开的图片 MUST 返回 404，MUST NOT 影响其他请求。

#### Scenario: 一起打开很多张
- **GIVEN** 服务刚重启，首页有 10 张小图
- **WHEN** 同时请求 10 张，其间请求文章列表
- **THEN** 同一时刻只有一张在生成；列表照常返回 200；再次请求 10 张时不再生成

#### Scenario: 解不开的图片
- **GIVEN** 一张通过了上传检查、但画面数据是坏的 PNG，已发布文章引用它
- **WHEN** 请求它的小图，再请求另一张正常的
- **THEN** 前者 404，后者 200，日志有一条只含图片编号的警告
- **AND** 再请求前者仍是 404，服务器不再读取或解码它
