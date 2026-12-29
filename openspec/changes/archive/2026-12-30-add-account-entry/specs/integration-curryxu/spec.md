# Spec Delta

## ADDED Requirements

### Requirement: 浏览器向登录服务询问登录状态
每个页面 MUST 由读者的浏览器带凭证向登录服务 GET /api/auth/signed-in 询问是否已登录和账号语言，不加自定义请求头。整页载入问一次，在站内换页 MUST NOT 再问；从后退缓存恢复时 MUST 再问一次。MUST NOT 为此续期或延长会话。

#### Scenario: 一次整页载入只问一次
- **GIVEN** 读者停在一篇文章页
- **WHEN** 打开后点页眉「博客」在站内换到首页
- **THEN** 发往 /api/auth/signed-in 的请求共 1 个，方法 GET，带着登录服务的 Cookie
- **AND** 没有续期请求

#### Scenario: 从后退缓存回来
- **GIVEN** 读者没登录时打开首页，离开去登录，登录成功
- **WHEN** 按浏览器后退，首页从后退缓存恢复
- **THEN** 页面再问一次，账号入口由「登录」变为「账号」
- **AND** 收到答复前仍显示「登录」，不变空白

#### Scenario: 答复形状不对
- **WHEN** 接口返回 200 但正文没有布尔值 signedIn
- **THEN** 账号入口显示「登录」，界面语言不变

### Requirement: 查到登录状态之前与查不到时
答复到达前账号入口 MUST 占位但不可见、不可聚焦；请求失败时 MUST 显示「登录」；整页载入时 1 秒内没有答复也 MUST 显示「登录」，之后到的答复仍 MUST 生效。从后退缓存恢复时，答复之前 MUST 保持原来的字。出现文字与换字时页眉其他项 MUST NOT 移动。关闭脚本时 MUST 显示「账号」，指向账号页。

#### Scenario: 答复之前
- **GIVEN** 视口宽 1280px，登录服务 500 毫秒后答复已登录
- **WHEN** 打开首页
- **THEN** 答复前看不到「登录」「账号」；答复后出现「账号」，页眉其他各项的左边缘位置不变

#### Scenario: 超时后又收到答复
- **GIVEN** 读者已登录，登录服务 3 秒后才答复
- **WHEN** 打开首页
- **THEN** 打开约 1 秒时显示「登录」，约 3 秒时变为「账号」

#### Scenario: 从后退缓存回来时答复很慢
- **GIVEN** 首页已显示「账号」，读者离开后登录服务变为 3 秒后才答复
- **WHEN** 后退回来，首页从后退缓存恢复
- **THEN** 答复到达前一直显示「账号」，不变空白、不变「登录」

#### Scenario: 登录服务不通时照常阅读
- **GIVEN** 登录服务无法访问
- **WHEN** 打开首页并点开一篇文章
- **THEN** 列表与正文照常显示，账号入口是「登录」，页面没有错误提示

#### Scenario: 关闭脚本
- **GIVEN** 浏览器关闭脚本
- **WHEN** 打开首页
- **THEN** 页眉有链接「账号」，地址是 https://curryxu.com/account

### Requirement: 登录状态的答复不保存不回传
博客 MUST 只把「是否已登录」留在打开着的页面里，MUST NOT 把它写进 Cookie、浏览器存储或地址，MUST NOT 发给博客服务器或任何第三方。账号语言只按 site-language 记进 `blog_lang`。

#### Scenario: 已登录读者看一圈之后
- **GIVEN** 读者已登录，账号语言是 en，没点过语言按钮
- **WHEN** 打开首页、一篇文章页，再站内换回首页
- **THEN** localStorage、sessionStorage 是空的，本站写的 Cookie 只有 `blog_lang`，值 en.account
- **AND** 发给博客服务器的请求里没有 signedIn

#### Scenario: 发给博客服务器的请求
- **WHEN** 同上，收集发往博客自身地址的全部请求
- **THEN** 所有请求的地址与正文都不含 signedIn

## MODIFIED Requirements

### Requirement: 页眉账号入口指向 curryxu.com
站点每个页面的页眉 MUST 提供账号入口：已登录（含需要重新同意协议）是链接「账号」，指向登录服务的 /account；否则是链接「登录」，指向 /login?next=当前完整网址（经 URL 编码）。都在当前标签页打开；登录、退出、改密码与注销不在博客上提供。

#### Scenario: 首页的账号链接
- **GIVEN** 访客没有任何 Cookie
- **WHEN** 访客打开首页
- **THEN** 页眉里「登录」的地址是 https://curryxu.com/login?next= 加编码后的首页完整网址，没有 target 属性

#### Scenario: 404 页上的账号链接
- **GIVEN** 访客没登录
- **WHEN** 访客打开 /no-such-page
- **THEN** 页眉里「登录」的 next 是这个不存在地址的完整网址

#### Scenario: 已登录
- **GIVEN** 读者已登录
- **WHEN** 打开首页
- **THEN** 页眉里「账号」的地址是 https://curryxu.com/account，没有 target 属性

#### Scenario: 站内换页后点登录
- **GIVEN** 没登录的读者在第 2 页 /?page=2
- **WHEN** 点页眉「博客」回到首页后点「登录」
- **THEN** 到达登录页的地址里 next 是首页完整网址，不含 page=2

### Requirement: 公开页面不依赖登录状态
博客服务器对公开页面的请求 MUST 返回与登录 Cookie 无关的相同内容，MUST NOT 为渲染页面调用任何账号服务，MUST NOT 写 Cookie。页面脚本只写语言 Cookie `blog_lang`（见 site-language），MUST NOT 写其他 Cookie。浏览器向登录服务询问登录状态不受此限。

#### Scenario: 带登录 Cookie 的请求得到相同页面
- **GIVEN** 请求带 Cookie `cx_access=anything`
- **WHEN** 请求首页，并与不带 Cookie 的请求比较
- **THEN** 两个响应状态都是 200，页面正文文字与链接相同，都没有 Set-Cookie 头

#### Scenario: 账号服务不可达时首页照常
- **GIVEN** 站点所在环境无法连接任何外部账号服务，且没有任何认证配置
- **WHEN** 访客打开首页
- **THEN** 响应状态是 200

#### Scenario: 点语言按钮只写一个 Cookie
- **GIVEN** 浏览器没有本站写的 Cookie
- **WHEN** 打开首页后点「English」
- **THEN** 本站新增的 Cookie 只有 `blog_lang`

### Requirement: 只在写作接口读取登录 Cookie
博客服务器 MUST 只在处理 /api/v1/admin/ 下的请求时读取 cx_access。它处理首页、文章页与公开接口时 MUST NOT 读取它、MUST NOT 因它改变响应，也 MUST NOT 为它调用登录服务；文章页 MUST NOT 显示编辑入口。

#### Scenario: 作者带登录状态看文章
- **GIVEN** 请求带作者的有效 cx_access
- **WHEN** 请求首页、文章页与公开接口，并与不带 Cookie 的请求比较
- **THEN** 状态码与正文内容相同，没有指向写作后台的链接，博客没有请求过公钥

#### Scenario: 登录服务不可达时照常阅读
- **GIVEN** 登录服务无法访问，请求带任意 cx_access
- **WHEN** 读者打开首页与一篇文章
- **THEN** 两个响应都是 200
