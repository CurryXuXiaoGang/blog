# Spec Delta

## MODIFIED Requirements

### Requirement: 退出页写清楚后果
退出页 MUST 在退出前按实际情况说明：以后怎样才能再写、什么会删除、什么会留下。主页地址 MUST 写明只有公开过文章的才保留。被停写的人 MUST 看到会留下账号编号和停写时间、为什么留、什么时候删除；别人 MUST NOT 看到这一句。三种情况都 MUST 写明本人的点赞、收藏和昵称不受影响、可以在哪里导出或删除。页面读到关注开关开着时还 MUST 写明本人的关注不受影响、别人对他的关注会删除；关着或读不到时 MUST NOT 提到关注。中英文 MUST 意思一致。

#### Scenario: 开放写作开着
- **GIVEN** 甲没被停写，开放写作开着
- **WHEN** 甲用中文或英文界面打开退出页
- **THEN** 写着「退出后，要重新点「开始写作」才能再写」（After leaving, you need to choose “Start writing” again before you can write here），没有「不再是这个博客的作者」

#### Scenario: 开放写作关着
- **GIVEN** 甲没被停写，开放写作关着
- **WHEN** 甲用中文或英文界面打开退出页
- **THEN** 写着写作现在关着，退出后要等重新开放、再点「开始写作」才能写

#### Scenario: 被停写
- **GIVEN** 甲被停写，开放写作开着或关着
- **WHEN** 甲用中文或英文界面打开退出页
- **THEN** 写着写作已被站长停掉、退出后也不能重新开始，以及会留下账号编号和停写时间；没有叫他再点「开始写作」

#### Scenario: 本人的点赞收藏
- **GIVEN** 关注开关关着；甲没被停写且开放写作开着、关着，或被停写
- **WHEN** 甲用中文或英文界面打开退出页
- **THEN** 都写着你的点赞、收藏和昵称不受影响，可以在「我的」页面导出或删除。（Your likes, favorites and nickname aren’t affected; you can export or delete them on “My page”.）；「我的」指向 /me

#### Scenario: 关注开着时的一句话
- **GIVEN** 关注开关开着；甲没被停写且开放写作开着、关着，或被停写
- **WHEN** 甲用中文或英文界面打开退出页
- **THEN** 都写着你的点赞、收藏、关注和昵称不受影响，可以在「我的」页面导出或删除。别人对你的关注会删除。（Your likes, favorites, follows and nickname aren’t affected; you can export or delete them on “My page”. Other people’s follows of you will be deleted.）；「我的」指向 /me

#### Scenario: 主页地址
- **WHEN** 甲用中文或英文界面看「删除全部内容」与「保留已发布文章」的说明
- **THEN** 两处都写明有文章公开过时主页地址才不再分配给别人，并写明等待审核和没通过的内容一起删除
