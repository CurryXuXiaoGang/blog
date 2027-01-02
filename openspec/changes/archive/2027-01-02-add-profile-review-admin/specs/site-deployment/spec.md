# Spec Delta

## MODIFIED Requirements

### Requirement: 有新提交时提醒站长
有人提交文章或资料后，系统 MUST 在 10 分钟内经现有告警通道给站长发一封邮件。与上一次提交相隔 5 分钟以上的 SHOULD 另发一封，两种例外 MAY 合成一封：计数晚到 2 分钟或更久；两次之间有几分钟完全没有日志。间隔更短的 MAY 合成一封。邮件 MUST 同时写中文和英文，中文在前：「有人提交了文章或资料，等你审核。这不是网站故障。请打开 blog.curryxu.com/write/admin 查看。」“Someone submitted a post or a profile for your review. This is not an outage. Open blog.curryxu.com/write/admin to see it.”。邮件 MUST NOT 含标题、正文、笔名、简介、文章编号和写作者的账号信息。没有人提交时和告警恢复时 MUST NOT 发信。

#### Scenario: 有人提交
- **GIVEN** 提醒告警处于正常状态
- **WHEN** 后端日志出现一行 `message` 恰为 `review_submitted` 的记录
- **THEN** 10 分钟内站长的告警邮箱收到一封邮件，说明是上面中英文两段话，没有提交内容和写作者的信息

#### Scenario: 几分钟后又有人提交
- **GIVEN** 5 分钟前有人提交过，邮件已经发出，其间没有别的提交，日志一直有并且按时送到
- **WHEN** 又有人提交
- **THEN** 站长收到第二封邮件

#### Scenario: 很短时间内连着提交
- **GIVEN** 提醒告警处于正常状态
- **WHEN** 同一分钟内有三次提交
- **THEN** 三次提交合计只有一封邮件

#### Scenario: 其他日志不触发
- **WHEN** 日志里出现访问记录、报错堆栈或其他记录，其中含 `review_submitted` 字样，但 `message` 不恰好等于它
- **THEN** 提醒告警保持正常，没有邮件

#### Scenario: 没有人提交
- **GIVEN** 提醒刚建好，或写日志的功能还没上线，或提醒告警刚恢复正常
- **WHEN** 一直没有人提交
- **THEN** 没有邮件
