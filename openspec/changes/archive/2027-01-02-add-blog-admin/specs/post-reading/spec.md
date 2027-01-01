# Spec Delta

## MODIFIED Requirements

### Requirement: 别人文章里的外部图片显示成链接
归属站长以外账号（含已匿名保留）的文章，打开时 MUST NOT 让读者的浏览器向本站以外的地址要任何内容。正文里只有上传到本站的图片显示为图片；指向 http 或 https 地址的其他图片 MUST 显示为链接，链接的文字以「图片：」开头（英文文章是 “Image: ”），后面是图片描述；描述里没有看得见的字时（只有空白、零宽空格、零宽连接符、方向标记这类）用网址。两张图紧挨着写时，两个链接之间 MUST 看得出分开。其余地址 MUST 只显示描述文字。例外：协议写成大写（含大小写混合），写明协议的地址前有空格、制表符、换行或其他控制字符，或协议中间夹着制表符或换行时，只显示描述文字，浏览器同样不发请求。

#### Scenario: 外部图片
- **GIVEN** 甲的已发布文章含一张 https://example.com/a.png（描述「示例」）和一张上传到本站的图片
- **WHEN** 读者打开它并滚动到底
- **THEN** 「图片：示例」是指向该网址的链接，浏览器没有向 example.com 发请求；本站图片照常显示

#### Scenario: 各种写法
- **GIVEN** 甲的文章用 HTML 的 img（含 srcset）、picture 与 source、不带协议的 //example.com/a.png、/api/ 开头的本站地址、data: 地址写图片，并写了 video、audio、poster、style 里的 url()、svg 里的 image 与预取用的 link
- **WHEN** 读者打开它并滚动到底
- **THEN** 浏览器没有向这些地址发任何请求，img 的描述文字都还在

#### Scenario: 正文相同的两篇
- **GIVEN** 站长与甲各有一篇正文完全相同、含 https://example.com/a.png 的已发布文章
- **WHEN** 读者依次打开两篇，不论先后
- **THEN** 站长那篇显示图片，甲那篇显示链接

#### Scenario: 站长的文章不变
- **GIVEN** 站长的文章含 https://example.com/a.png
- **WHEN** 读者打开它
- **THEN** 图片照常显示

#### Scenario: 有描述
- **GIVEN** 甲的中文文章含一张描述为「示例」的外部图片
- **WHEN** 读者打开它
- **THEN** 链接的文字是「图片：示例」

#### Scenario: 描述只有零宽空格
- **GIVEN** 甲的文章含一张描述只有零宽空格的外部图片
- **WHEN** 读者打开它
- **THEN** 链接的文字是「图片：」加该图片的网址

#### Scenario: 没有描述
- **GIVEN** 甲的文章含一张没有描述的外部图片
- **WHEN** 读者打开它
- **THEN** 链接的文字是「图片：」加该图片的网址

#### Scenario: 两张连着
- **GIVEN** 甲的文章把两张外部图片紧挨着写，中间没有空格
- **WHEN** 读者打开它
- **THEN** 看得出是两个分开的链接

#### Scenario: 英文文章
- **GIVEN** 甲的英文文章含一张描述为 “diagram” 的外部图片
- **WHEN** 读者以中文界面打开它
- **THEN** 链接的文字是 “Image: diagram”

