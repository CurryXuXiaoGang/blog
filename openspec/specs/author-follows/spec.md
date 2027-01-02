# author-follows Specification

## Purpose

让登录读者关注喜欢的作者，并在「喜欢」里只看这些作者已发布的文章；谁关注了谁只有读者本人知道，作者、站长和其他读者都看不到，也没有任何公开的关注数。

## Requirements

### Requirement: 关注和取消关注
登录读者 SHALL 能在文章页的作者卡片与作者主页关注有已发布文章的作者（含站长），再点取消，取消不用确认，不要求两步验证。对自己 MUST NOT 能关注，按钮的位置写「这是你」，没有按钮。关注没有已发布文章的作者与不存在的作者 MUST 得到同样的 404；取消 MUST 总是成功，不说明该作者在不在。

#### Scenario: 关注再取消
- **GIVEN** 读者已登录，没关注过站长 curry
- **WHEN** 在 curry 的文章页点「关注」，到作者主页再点一次
- **THEN** 先变成「已关注」，作者主页上也是「已关注」；再点后是「关注」，重新载入后不变

#### Scenario: 没登录
- **GIVEN** 访客没登录
- **WHEN** 点「关注」
- **THEN** 按钮旁显示「登录后才能关注」与登录链接（登录后回到当前页），不自动跳转，其他内容的位置不变

#### Scenario: 自己
- **GIVEN** 作者甲已登录
- **WHEN** 打开自己的文章，并直接请求关注自己
- **THEN** 按钮的位置写着「这是你」，不能点也不能用 Tab 停留，卡片高度与看别人时相同；请求返回 409，没有写入

#### Scenario: 英文界面
- **GIVEN** 英文界面
- **WHEN** 访客点「Follow」；登录读者关注再取消；作者打开自己的文章
- **THEN** 依次显示「Sign in to follow authors」与「Sign in」；「Following」再到「Follow」；「This is you」
- **AND** 作者的笔名不翻译，按钮与提示里没有中文，320px 宽时文字完整

#### Scenario: 保存失败与不存在
- **GIVEN** 接口返回 500；另一次请求关注只有草稿的作者
- **WHEN** 点「关注」或直接请求
- **THEN** 前者按钮回到点击前，就地显示「没有保存成功」与「重试」（英文界面「That was not saved」与「Try again」）；后者 404，与从没有过的主页地址响应相同

#### Scenario: 按钮的样子
- **GIVEN** 系统偏好分别为浅色与深色，视口宽 1280 与 375px
- **WHEN** 读者看作者卡片，关注前与关注后各看一次
- **THEN** 关注前是主色底的按钮，占满卡片宽度；关注后是带边框、没有填色的「已关注」；两种大小相同，不小于 44×44，键盘聚焦有焦点环

### Requirement: 关注只有本人知道
系统 MUST NOT 向作者、站长、其他读者或公开接口给出谁关注了谁，也 MUST NOT 给出任何关注数。初始 HTML MUST NOT 含关注状态，与请求是否带登录 Cookie 无关。读写关注的请求，网址 MUST NOT 含所关注的作者；请求日志也 MUST NOT 含。

#### Scenario: 别人看不到
- **GIVEN** 甲关注了乙
- **WHEN** 乙与站长查看写作页、作者主页、各公开接口与站长统计接口，丙读取自己的关注
- **THEN** 都没有甲关注了乙这件事，也没有关注数

#### Scenario: 日志
- **WHEN** 甲关注、取消关注、读取状态和列表
- **THEN** 日志里没有乙的主页地址、笔名与甲的账号编号

#### Scenario: 网址里没有作者
- **GIVEN** 读者甲已登录，乙的笔名是林一、主页地址 linyi
- **WHEN** 甲打开乙的文章、关注乙、看「喜欢」的两页、在 /me 取消关注、导出自己的数据
- **THEN** 浏览器向 /api/v1/me/ 发出的每个请求，网址里都没有 linyi、林一，也没有乙的任何编号；除页码与每页条数外没有别的参数

#### Scenario: 初始页面
- **WHEN** 带与不带登录 Cookie 分别请求文章页、作者主页与 /following 的 HTML
- **THEN** 两份内容相同

### Requirement: 打开这两页不透露关注了谁
打开 /following 与 /me 以后，读者点任何链接之前，浏览器发出的请求，网址里 MUST NOT 有被关注作者的主页地址、笔名，也 MUST NOT 有他们的文章地址、图片地址或任何编号。预取、图片、脚本与取数据的请求都算在内。

#### Scenario: 打开喜欢
- **GIVEN** 读者关注了林一（linyi），林一有 11 篇已发布文章，第 1 篇带本站图片，视口宽分别为 1280 与 375px
- **WHEN** 读者打开 /following，滚到底，鼠标移过每个链接、用 Tab 走过每个链接，等 5 秒
- **THEN** 从打开起的全部请求网址里都没有 linyi、林一、这 11 篇的地址与那张图片的编号；列表里没有图片
- **AND** 点「下一页」后同样如此

#### Scenario: 打开我的页
- **GIVEN** 同一位读者
- **WHEN** 打开 /me，滚到底，鼠标移过每个链接，等 5 秒
- **THEN** 全部请求网址里都没有 linyi、林一与他的文章地址

#### Scenario: 点了才去
- **WHEN** 读者在 /following 点林一的名字或一篇文章
- **THEN** 打开对应的页面，只有这时才有带那个地址的请求

### Requirement: 喜欢
/following MUST 列出本人关注的作者写的已发布文章，按首次发布时间从新到旧，每页 10 篇，每项与首页相同但 MUST NOT 有小图，上面写「你关注了 N 个人」与到 /me 的「管理」。内容 MUST 在浏览器确认登录后读取；页面 MUST NOT 被收录。

#### Scenario: 只列关注的人
- **GIVEN** 读者关注了站长与甲；站长、甲、乙各有已发布文章，甲另有草稿与下线文章
- **WHEN** 打开「喜欢」
- **THEN** 只有站长和甲的已发布文章，新的在前；取消关注甲后重新打开，只剩站长的

#### Scenario: 没登录
- **WHEN** 访客打开 /following
- **THEN** 显示「登录后看你关注的人写的文章」与登录链接，没有任何文章

#### Scenario: 一个都没关注，或关注的人没有文章
- **WHEN** 登录读者打开 /following
- **THEN** 前者显示「还没有关注的人。在文章页点作者旁边的「关注」」；后者显示「你关注的人还没有公开的文章」

#### Scenario: 读取失败与翻页
- **GIVEN** 接口返回 500；另一次共有 11 篇
- **WHEN** 打开 /following；点「下一页」；取消关注到只剩 10 篇后重新载入第 2 页
- **THEN** 依次是：「暂时读不出来」与「重试」（英文界面「This can’t be loaded right now」与「Try again」）；地址是 /following?page=2，有 1 篇；没有文章，有「上一页」，不说「还没有公开的文章」

#### Scenario: 手机与无障碍
- **WHEN** 在 320px 宽、浅色与深色、中文与英文界面打开有内容与没内容的 /following
- **THEN** 没有横向滚动条，按钮与链接不小于 44×44，0 项 serious 或 critical

#### Scenario: 英文界面
- **WHEN** 英文界面分别在没登录、一个都没关注、关注的人没有文章、关注了 1 人、关注了 2 人时打开 /following
- **THEN** 依次显示「Sign in to see posts by the people you follow」；「You don’t follow anyone yet. Select “Follow” next to an author on a post」；「The people you follow have no public posts yet」；「You follow 1 person」；「You follow 2 people」，后两种带「Manage」
- **AND** 标签标题是「Following · curryxu」，中文界面是「喜欢 · curryxu」

### Requirement: 喜欢页签
关注开关开着时，首页、九个分类页与 /following 的「排序」导航末尾 MUST 有「喜欢」（英文界面 Following），指向 /following；点赞收藏开关关着时导航是「最新」「喜欢」。文章列表接口 MUST 给出关注功能开没开，单个作者的接口 MUST 给出此刻能不能关注他。

#### Scenario: 三个都有
- **GIVEN** 点赞收藏与关注两个开关都开着
- **WHEN** 读者打开 /tags?name=AI，点「喜欢」
- **THEN** 页签依次是「最新」「最热」「喜欢」；到达 /following，「喜欢」与左边的「综合」是当前项

#### Scenario: 只开关注
- **GIVEN** 点赞收藏关着、关注开着
- **WHEN** 读者打开首页
- **THEN** 页签只有「最新」「喜欢」

#### Scenario: 接口给出开没开
- **GIVEN** 关注开着，甲有已发布文章，乙只有草稿
- **WHEN** 匿名请求文章列表、甲与乙的作者接口；关掉开关后再请求一次
- **THEN** 依次是开着、能关注、不能关注；关掉后三处都是否

### Requirement: 管理关注的人
/me SHALL 列出本人关注的作者（笔名与关注日期，最近关注的在前），每位可单独取消。现在没有已发布文章的作者 MUST 仍列出，但不带链接。

#### Scenario: 取消一位
- **GIVEN** 读者关注了站长与甲
- **WHEN** 在 /me 对甲点「取消关注」
- **THEN** 甲从列表消失并读出「已取消关注」，站长仍在

#### Scenario: 没有关注
- **WHEN** 没关注过任何人的读者打开 /me
- **THEN** 「我关注的人」下写「还没有关注的人」

#### Scenario: 作者的文章都下线了
- **GIVEN** 读者关注了甲，甲的文章后来全部下线
- **WHEN** 打开 /me
- **THEN** 甲仍在列表里，没有链接，可以取消

#### Scenario: 英文界面
- **GIVEN** 英文界面，读者关注了林一
- **WHEN** 打开 /me，取消关注林一，再看「My data」
- **THEN** 依次有「People I follow」「Followed on 日期」「Unfollow」；「Unfollowed」与「You don’t follow anyone yet」；数据的说明与删除确认都提到「follows」
- **AND** 除笔名与文章标题外没有中文

### Requirement: 作者离开以后
作者退出写作（删除或保留匿名）或注销账号时，对其的关注记录 MUST 在同一次处理里删除。匿名保留的文章 MUST NOT 出现在「喜欢」里。作者改笔名、被停止写作 MUST NOT 影响已有的关注。

#### Scenario: 退出并保留
- **GIVEN** 读者关注了甲
- **WHEN** 甲退出写作并保留文章，之后重新成为作者
- **THEN** 甲保留的文章不在「喜欢」里，/me 里没有甲；重新加入后读者仍是没关注

#### Scenario: 改笔名与停写
- **GIVEN** 读者关注了甲
- **WHEN** 甲把笔名改成「林二」，之后被停止写作
- **THEN** /me 里是「林二」，甲已发布的文章仍在「喜欢」里

### Requirement: 关注的频率限制
同一账号每分钟最多 30 次、24 小时最多 200 次关注与取消；超出 MUST 返回 429，页面显示多久后可再试。

#### Scenario: 超过每分钟次数
- **GIVEN** 账号 1 分钟内已操作 30 次
- **WHEN** 第 31 次
- **THEN** 429 带 Retry-After，状态不变，页面显示「操作太频繁，请在 N 秒后再试」（英文界面「Too many actions. Please try again in N s」）

#### Scenario: 与点赞分开算
- **GIVEN** 账号 1 分钟内已点赞收藏 30 次
- **WHEN** 点「关注」
- **THEN** 成功

### Requirement: 关注默认关闭
关注 SHALL 由一个默认关闭的开关控制，作者资料开关关着时也算关闭。关闭时相应接口与 /following MUST 返回 404，页面 MUST NOT 有「关注」「喜欢」，系统 MUST NOT 读登录凭证或写数据库。导出、删除与注销清理 MUST NOT 受它控制。

#### Scenario: 默认关闭
- **GIVEN** 没有设置开关
- **WHEN** 打开首页、文章页、作者主页、/me 与 /following，并直接请求接口
- **THEN** 都没有「关注」「喜欢」，作者卡片不留空位；/following 与接口是 404

#### Scenario: 打开后又关上
- **GIVEN** 读者关注过两位作者，之后开关关上
- **WHEN** 读者导出自己的数据，再删除自己的数据
- **THEN** 导出里有两条关注；删除后数据库里没有该账号的关注记录
