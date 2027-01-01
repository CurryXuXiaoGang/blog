# Spec Delta

## MODIFIED Requirements

### Requirement: 作者资料功能开关
署名、作者主页与资料维护 MUST 由一个默认关闭的开关控制。本能力其余需求以及列表、文章页的署名要求只在开启时适用。关闭时 MUST：作者列表与作者接口、/authors/ 下的页面返回 404；文章列表与详情的 author 为 null（退出写作后保留的匿名文章除外，见 author-data），带 author= 的列表为空；通过权限检查的作者读写资料接口得到 404 profiles_off；首页、文章页与写作页面不出现署名（匿名文章的署名除外）、作者列表、资料入口与署名说明。

#### Scenario: 默认关闭
- **GIVEN** 没有配置开关
- **WHEN** 匿名请求作者接口、/authors/curry/、文章列表与详情
- **THEN** 前两者是 404，列表与详情的 author 为 null，页面上没有署名链接

#### Scenario: 关闭时的写作页面
- **GIVEN** 开关关闭
- **WHEN** 作者打开写作页与编辑页
- **THEN** 没有「我的主页」入口，编辑页没有署名说明；资料接口返回 404 profiles_off

#### Scenario: 关闭时的匿名文章
- **GIVEN** 开关关闭，有一篇保留匿名的文章
- **WHEN** 读取它的详情
- **THEN** author 写「已注销的作者」，没有主页地址
