# Spec Delta

## MODIFIED Requirements

### Requirement: 分类导航
首页、排行榜与九个分类页 MUST 有名为「分类」的导航，依次是「排行榜」（/ranking，只在阅读量开关开着时有）、「综合」（/）、「AI」「软件」「硬件」「具身智能」「开发工具」「项目管理」「职场」「商业」「生活」（/tags?name=该标签）、「全部标签」「归档」。当前一项 MUST 标明为当前页，且除颜色外字重也不同。1024px 以下 MUST 是一排可左右滑的按钮，打开时当前一项 MUST 在可见范围内。没有脚本时 MUST 同样可用。「喜欢」是列表上方的页签（见 author-follows），MUST NOT 在这个导航里。

#### Scenario: 点分类再后退
- **GIVEN** 有带「硬件」的已发布文章，视口宽 1280px
- **WHEN** 读者在首页点「硬件」，再按浏览器后退
- **THEN** 先到 /tags?name=硬件（地址经过编码），「硬件」是当前项、「综合」不是；后退回到 /，「综合」是当前项

#### Scenario: 手机上当前项看得见
- **GIVEN** 视口宽 320px
- **WHEN** 读者打开 /tags?name=商业
- **THEN** 「商业」整个按钮在视口内，每个按钮点击范围不小于 44×44，页面没有横向滚动条；按 Tab 能走到每一项，焦点所在的一项在视口内

#### Scenario: 英文界面
- **GIVEN** 阅读量开关开着
- **WHEN** 英文界面打开首页
- **THEN** 导航名为「Categories」，各项依次是「Most read」「All」「AI」「Software」「Hardware」「Embodied AI」「Developer tools」「Project management」「Careers」「Business」「Life」「All tags」「Archive」，地址与中文界面相同
- **AND** 1280px 与 1024px 宽时每项文字是一行，不超出左栏
- **AND** 文章页上的标签「软件」仍是「软件」

#### Scenario: 中文界面
- **GIVEN** 阅读量开关开着
- **WHEN** 中文界面在 1280px 与 320px 宽打开首页
- **THEN** 导航名为「分类」，前两项是「排行榜」「综合」；320px 时页面没有横向滚动条

#### Scenario: 还没有的功能不出现
- **GIVEN** 关注开关关着
- **WHEN** 读者打开首页与任一分类页
- **THEN** 没有「喜欢」「关注」「推荐」，也没有指向它们的链接

#### Scenario: 关注开着时只多「喜欢」
- **GIVEN** 关注开关开着
- **WHEN** 读者打开首页与任一分类页
- **THEN** 「排序」页签末尾有指向 /following 的「喜欢」；「分类」导航里没有它，页面上没有「推荐」

#### Scenario: 阅读量关着
- **GIVEN** 阅读量开关关着
- **WHEN** 读者打开首页
- **THEN** 导航第一项是「综合」，没有「排行榜」，前面不留空位
