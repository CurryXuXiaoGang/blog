# Spec Delta

## MODIFIED Requirements

### Requirement: 直接打开下载地址被拒时回到页面
浏览器直接打开下载地址（请求接受网页）而被拒绝时，系统 MUST 转回导出页，由页面用当前界面语言说明原因和要等多久，MUST NOT 显示接口的原文。不接受网页的请求（下载程序）和带 `Range` 的续传请求仍得到原来的状态码。网址会进访问日志：转回页面的网址里只写 `export_busy`、`export_limit`、`export_spent` 这三个原因代码，其余原因 MUST 写 `refused`，且 MUST NOT 带等待秒数。

#### Scenario: 名额满时直接打开
- **GIVEN** 甲已有 8 个导出请求在传，界面为中文或英文
- **WHEN** 甲的浏览器打开下载地址
- **THEN** 回到导出页，写明同时下载太多、几秒后可以再点

#### Scenario: 下载程序照旧
- **GIVEN** 甲次数已用完
- **WHEN** 下载程序（不接受网页）请求下载地址
- **THEN** 429 与原来的错误内容

#### Scenario: 网址不说明别的原因
- **GIVEN** 甲的下载会因登录过期、不是作者、图片存储故障或其他不在上述三个代码里的原因被拒
- **WHEN** 甲的浏览器打开下载地址
- **THEN** 转到 `/write/data?refused=refused`，网址里没有别的原因代码和等待秒数
