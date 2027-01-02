# Spec Delta

## MODIFIED Requirements

### Requirement: 维护自己的资料
作者 SHALL 能在写作页修改自己的笔名与简介；主页地址只读。笔名去首尾空白后 1–30 字、不含控制字符与格式字符（含零宽字符）、不与他人笔名重复（不分大小写），且不得为「已注销的作者」、Former author、「已注销的作者 · Former author」或「未署名 · Unsigned」；简介最多 100 字。不合格 MUST 拒绝并指出字段。只对能写作的作者本人开放（站长须通过两步验证）。没有资料的账号读写都得到 404 profile_missing，MUST NOT 因此新建资料。

#### Scenario: 改笔名
- **GIVEN** 作者甲的笔名是林一，有一篇已发布文章
- **WHEN** 甲改为「林二」并保存
- **THEN** 下一次打开该文，署名是「林二」，主页地址不变

#### Scenario: 重名与保留名
- **WHEN** 甲把笔名改为「CURRY」「已注销的作者」「已注销的作者 · Former author」或「未署名 · Unsigned」
- **THEN** 保存被拒绝，笔名字段旁显示原因，已输入内容保留，公开署名不变

#### Scenario: 未登录与无权
- **GIVEN** 开放写作关闭
- **WHEN** 未登录者与通过两步验证的非作者分别读写资料接口
- **THEN** 依次得到 401 与 403 not_author，资料不变
