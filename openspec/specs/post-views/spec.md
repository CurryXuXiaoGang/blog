# post-views Specification

## Purpose

让读者和作者看到一篇文章被读过多少次，同时不在读者浏览器里留任何标识、不在数据库里保存读者的地址，并限制简单的刷量行为。

## Requirements

### Requirement: 文章页显示阅读量
已发布文章的文章页 SHALL 向所有读者显示该文章的阅读量；取不到时 MUST NOT 显示数字，正文照常显示。

#### Scenario: 显示阅读量
- **GIVEN** 文章的阅读量是 1234
- **WHEN** 未登录的读者打开文章页
- **THEN** 互动区显示「阅读 1,234」，英文界面显示「1,234 views」

#### Scenario: 计数读取失败
- **GIVEN** 计数接口返回 500
- **WHEN** 读者打开文章页
- **THEN** 标题与正文照常显示，页面没有阅读数字，也没有「阅读 0」

#### Scenario: 下线文章的计数
- **GIVEN** 文章已下线
- **WHEN** 请求它的计数接口
- **THEN** 响应是 404，与不存在的文章相同

### Requirement: 停留后计一次阅读
系统 SHALL 仅在读者的浏览器让文章页处于可见状态累计满 5 秒后计一次阅读。

#### Scenario: 停留满 5 秒
- **GIVEN** 文章阅读量是 10
- **WHEN** 读者打开文章页并保持可见 6 秒，再重新载入
- **THEN** 页面显示「阅读 11」

#### Scenario: 不足 5 秒或页面不可见
- **GIVEN** 文章阅读量是 10
- **WHEN** 读者打开 3 秒后离开，或在后台标签页打开后一直未切过去
- **THEN** 阅读量仍是 10

#### Scenario: 只抓取页面
- **GIVEN** 文章阅读量是 10
- **WHEN** 客户端只请求文章页 HTML，不执行脚本
- **THEN** 阅读量仍是 10

### Requirement: 同一访问者当天只计一次
同一网络地址与浏览器标识对同一文章，在 Asia/Shanghai 的同一天内 MUST 只计一次；系统 MUST NOT 为此写 Cookie 或浏览器存储，MUST NOT 把地址写入数据库。服务重启后允许重新计一次。

#### Scenario: 当天重复打开
- **GIVEN** 读者今天已被计过一次
- **WHEN** 同一浏览器再打开同一文章并停留 6 秒
- **THEN** 阅读量不变

#### Scenario: 次日再读
- **GIVEN** 读者昨天被计过一次
- **WHEN** 今天打开并停留 6 秒
- **THEN** 阅读量加 1

#### Scenario: 不留标识
- **WHEN** 未登录的读者读完一篇文章
- **THEN** 本站没有新增除 `blog_lang` 以外的 Cookie，localStorage 与 sessionStorage 是空的，数据库里没有读者的地址

### Requirement: 限制刷阅读量
系统 MUST NOT 计入浏览器标识含 bot、spider、crawler 或 slurp 的请求，MUST NOT 计入非本站来源的请求；同一网络地址每分钟最多接受 30 次计数请求，全站每分钟最多 600 次，超出 MUST 返回 429 且不计数。

#### Scenario: 爬虫不计
- **GIVEN** 浏览器标识含 Googlebot
- **WHEN** 它发送计数请求
- **THEN** 阅读量不变

#### Scenario: 单一地址超限
- **GIVEN** 同一地址 1 分钟内已发 30 次计数请求
- **WHEN** 第 31 次
- **THEN** 响应 429 并带 Retry-After，阅读量不变，文章页照常可读

#### Scenario: 跨站请求
- **WHEN** 请求的 Origin 不是本站
- **THEN** 响应 403，阅读量不变

### Requirement: 阅读量默认关闭
阅读量 SHALL 由站点的一个开关控制，开关默认关闭。关闭时计数与读取接口 MUST 表现为不存在（404），系统 MUST NOT 为阅读量处理读者地址或写数据库，文章页 MUST NOT 显示阅读数，MUST NOT 发计数请求。本能力的其他要求只在开关打开时适用。

#### Scenario: 默认关闭时的接口
- **GIVEN** 没有设置开关
- **WHEN** 对一篇已发布文章请求读取接口与计数接口
- **THEN** 两个响应都是 404，阅读量数据没有变化

#### Scenario: 默认关闭时的页面
- **GIVEN** 没有设置开关
- **WHEN** 读者打开文章页并保持可见 6 秒
- **THEN** 页面没有阅读数，浏览器没有发出计数请求

#### Scenario: 打开开关
- **GIVEN** 开关已打开
- **WHEN** 读者打开文章页
- **THEN** 页面显示阅读数

### Requirement: 内存里的记录按时清除
防止重复计数的摘要 MUST 在 Asia/Shanghai 当天结束时清除，不依赖之后是否有请求；按网络地址的限流记录 MUST 在它的时间窗口过后清除。两者 MUST NOT 写入数据库。

#### Scenario: 夜里没有访问
- **GIVEN** 当天有读者被计过一次，之后没有任何请求
- **WHEN** 北京时间进入下一天
- **THEN** 内存里没有前一天的摘要和盐

#### Scenario: 地址停止请求
- **GIVEN** 某地址发过计数请求后不再请求
- **WHEN** 它的时间窗口过去并经过一次清除
- **THEN** 内存里没有这个地址的记录
