# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

主人 2027-01-01 的原话：
- 早上，待办 114 的 e4076：「别的登录的用户可以写自己的文章……他们写完只能等待我审核之后才能发布」「不是说邀请谁来写作，是自己登录了就能写。只是发布必须经过我的审核才能让其他人看到」
- 待办 171 的 e4125：「如果审核通过了，也可以在一个地方让别人看到我写的文章，不是说只能看到自己写的文章」
- 待办 171 的 e4138：「可以，开始写代码」

其余取舍标「协调者决定」或「Agent 自定」，主人没有单独看过。各块先后见 `openspec/changes/archive/` 里的 `add-post-review`。

**实施次序（协调者决定，2027-01-02）**：叠在 `feature/add-profile-review`（PR 62，含 PR 58）上写，不等合并。先做不用别的分支的（Task 1–3），再合进 PR 47 与已经合好 PR 62 的 PR 55（`f5b8fb57`）做其余的。最后一推接在 PR 65 后面，提交号由协调者给。对别人开放写作之前必须上线。

**2027-01-02 按现在的代码和主规格改过规划**，和 `6c7f81de` 不同的地方：
- 新增「离开时写下的时间对不回账号」「离开与站长处理同时到达」「退出页写清楚后果」「离开后审核记录一条不剩」四条需求。
- 主规格已改过「导出自己的内容」「退出写作」，MODIFIED 以 PR 47、55 改过的正文为底重写；「账号注销后处理作者内容」不再改，新增的部分写进新需求，免得归档冲突。
- `has_been_published` 已由 PR 62 写好（`content/authors/repositories.py`），直接用。
- 导出改为单独查一次审核记录，不外连。

各处删除由谁负责：

| 记录 | 退出写作（两种） | 账号注销 | 现状 |
|---|---|---|---|
| `post_reviews` | 删 | 删 | 已在 `remove_author` |
| `author_profiles`（含没通过的四列）、`authors`（含守则版本、开始时间） | 删 | 删 | 已在 `remove_author`，整行删 |
| `writing_stops` | **保留** | 删 | PR 55 已在 `account_cleanup` 里用 `forget_stop` 删；写进 `remove_author` 就错了 |
| `retired_handles` | 公开过才写 | 同左 | 现在一律写，本块改 |
| 已注销标记 `deleted_accounts` | 不写 | 写，至少留 1 天 | 已有 |
| 读者数据（昵称、点赞、收藏） | 不动 | 删 | 已有 |

### 谁在用这两个时间（逐处查过）

| 用处 | 归属换成删除标记以后还会不会走到 | 改成只到天的影响 | 处理 |
|---|---|---|---|
| 图片页列表、缩略图、恢复、本人用量（30 天） | 不会，都按本人归属查 | 无 | 不改 |
| 草稿与文章的各处查询 | 只看是不是空 | 无 | 不改 |
| `_move_away`：回收区里没有这张图、又复制不了时，满 30 天才删原文件 | 会，只处理删除标记的图 | 最多**提前**一天删 | 门槛加一天：满 30 天、不超过 31 天 |
| `stored_bytes_guests`：全站图片上限计入删除不到 30 天的 | 会 | 最多提前一天不计 | 删除标记的行多算一天 |
| `list_unmoved_media`、`record_object_removed` | 会，只看 `object_removed_at` 是不是空 | 无 | 只改写入的值 |
| 回收区到期清空 | 由桶按对象放进去的时间算，不看数据库 | 无 | 不改 |

### 离开时写下的每一个时间

| 列 | 现在写什么 | 能否对上 | 改成 |
|---|---|---|---|
| `post_working_copies.deleted_at` | 事务时间 | 与标记完全相等 | 当天零点（Asia/Shanghai） |
| `media.deleted_at` | 事务时间 | 同上 | 同上 |
| `media.object_removed_at` | 那一轮处理的时间 | 启动时那一轮可能只差几秒 | 同上 |
| `retired_handles.created_at`、`updated_at` | 当月一号 | 不能 | 不改 |
| `posts.published_at` | 原值，没有就用建立时间 | 离开前一分钟内刚通过的才会接近 | 有值的不改（D13）；没有的用截到天的建立时间 |
| 不再公开的 `posts`、`post_slugs`、`post_working_copies`、`media` 原有的建立、更新、删除时间 | 保持原值 | 离开前一分钟内写过的能对上 | 截到天（D8） |
| 匿名保留的文章的工作稿 `created_at`、`updated_at` | 保持原值 | 同上；这两个时间从没公开过 | 截到天（D8） |
| 匿名保留的 `posts`、`post_slugs`、`media` 的时间 | 语句里写明保持原值 | 文章的时间是公开的 | 不改 |
| `deleted_accounts.created_at`、`updated_at` | 事务时间 | 标记自己 | 不改，清理要用 |
| `writing_stops.stopped_at` | 停写时写，离开时不写 | 离开时写下的都只到天，对不上 | 不改 |

## Goals / Non-Goals

**Goals:** 本组新增的每一项个人数据都能导出，离开后按说好的消失；留下的记录对不回账号。
**Non-Goals:** 改变两种退出方式本身；改写早已离开的人留下的时间；匿名保留的文章的时间。

## Decisions

- **D1 「公开过」按有没有归属该账号的 `posts` 行判断，在改归属之前查** —— 备选：另存一个标记 —— `posts` 行只在第一次通过时产生，下线后仍在 —— 判断方法 Agent 自定；没公开过的直接删是协调者决定 —— BR-9。
- **D2 审核状态写进文章的文件头，写在送审的那一份上**：有 `.changes.md` 就写在它里面，没有才写在文章文件里 —— 备选：单独一个文件，或两份都写 —— 送审的是修改稿，写在线上版里会让人以为线上版在等审核 —— Agent 自定。没有审核记录的文章不写这几项。
- **D3 账号层面的几项放进 `profile.json`**，作者的总有这些键，没有值写 null；站长的不出现这些键 —— Agent 自定。不导出提交编号、版本号和账号编号：内部用的。
- **D4 总测试按数据库里实际有的表和列查**：表名从数据库的目录读，不从代码的模型读，也不写死 —— 备选：遍历 `Base.metadata` —— 只建了表、没写模型的也会被抓住 —— 协调者要求 —— arch §3 登记制。
- **D5 保留匿名时，等待审核和被退回的修改都删** —— 现有代码把工作稿换成公开的那一版，审核记录另删 —— 协调者决定。
- **D6 删除时间写 Asia/Shanghai 当天零点** —— 备选：UTC 零点、写到月 —— 站内按天的规则都用这个时区；写到月会让清理晚一个月 —— 只到天是协调者决定，时区 Agent 自定 —— BR-9。
- **D7 清理门槛只对离开留下的行多加一天** —— 备选：离开时写第二天零点 —— 将来的时间更难懂，别处比较也容易错 —— Agent 自定。
- **D8 不再公开的行，离开之前就有的时间也截到天；匿名保留、读者还看得到的文章不动** —— 备选：只管离开时写下的（2027-01-02 早些时候的做法）—— 作者注销前一分钟内存过稿或删过图，那个时间会和标记对上 —— 协调者决定，2027-01-02。文章地址 `post_slugs` 与匿名文章的工作稿一起截：地址行属于清空的文章，工作稿的时间从没公开过 —— Agent 自定。逐处查过：用这些时间的清理只有 `_move_away` 与 `stored_bytes_guests`，门槛都已多一天（D7），所以不会提前；其余查询都按本人归属或只看公开文章，走不到这些行。离开后本来就没有人能恢复，30 天内可恢复的规则不受影响。
- **D13 文章第一次公开的时间不截** —— 备选：加迁移改掉「写入后不准改」的触发器 —— 它当时就显示在文章页和订阅源里，截了也藏不住；改触发器会放松对所有文章的保护 —— 剩下的情况：站长刚通过、作者一分钟内就注销，在标记清掉前的一两天里能对上；站长通过一篇后一分钟内又停写、作者随后退出，公开时间能和停写记录对上，停写记录会一直留到恢复或注销；选保留退出的，匿名文章的其他精确时间同理 —— Agent 自定，已告诉协调者。
- **D11 实施时改准规格两处措辞**：「一条不剩」限定在作者数据里，本人的读者数据退出时照旧保留；离开前作者自己已删的图片，原文件仍从自己删的时刻算（D8 以后是满 30 天、不过 31 天） —— 备选：改代码迁就原措辞 —— 主规格「退出写作」与上面的表就是这样，行为不变 —— Agent 自定。
- **D12 被退回的资料不带提交时间**：数据库约束只在等待审核时存 `proposed_at`，退回后只存原因；导出照实写 `proposedAt: null`，规格同步改准 —— 备选：退回后也保留提交时间（要改约束和迁移） —— 本块不加迁移、不多存 —— Agent 自定。
- **D9 `MyData` 加 `stopped_at` 和 `open_writing`** —— 备选：页面另问一次开关 —— 少一次请求，开关本来就是公开的 —— Agent 自定。
- **D10 退出页按停写、开着、关着三种情况给一段说明，停写优先** —— 关着时也不叫他点「开始写作」就能写 —— 协调者要求，文字 Agent 自定。
- **D14 接口回应里缺停写时间或开关时，退出区不出现，原处显示「这一页读不出来」和「重试」，下载区照常** —— 备选：缺了当作没停写、开着 —— 页面先发或后端回滚时，缺的字段会让页面说出与实际不符的话；宁可先不让退出 —— Agent 自定。
- **D15 退出页说的是打开页面那一刻的情况**：打开以后被停写或开关变了，重新打开才显示 —— 备选：点退出前再问一次 —— 少一次请求，也不在确认途中换文字 —— Agent 自定。
- **D16 退出页三种情况都写明点赞、收藏和昵称不受影响** —— 备选：只对被停写的人写 —— 退出后这些读者数据仍带账号编号，只说「留下账号编号和停写时间」不完整 —— 协调者决定，2027-01-02；「我的」做成链接 Agent 自定。

### 两件同时到达，最后留下什么

「离开」指退出（两种）与注销。锁的次序沿用 PR 55 的 D8：账号锁 → 名单行 → 内容。

| 两件 | 前者先 | 后者先 |
|---|---|---|
| 离开 / 通过文章 | 通过得 409 review_gone；没有 `posts` 行，主页地址不留 | 文章公开过：按选的方式删除或匿名，主页地址长期保留 |
| 离开 / 通过资料 | 通过得 409；没通过的笔名不留 | 先公开新笔名，再整行删；都不留 |
| 退出 / 停写 | 退出成功，停写不成，什么都不留 | 都成功，留停写记录两项 |
| 注销 / 停写 | 注销成功，停写不成 | 都成功，停写记录也删 |
| 退出 / 注销 | 都 204；选保留的文章仍匿名公开；只剩已注销标记 | 退出得 401；全部删除；只剩已注销标记 |
| 离开 / 开始写作（本人又点了一次） | 退出后重新开始，是新的空账号，旧内容不回来；公开过的旧主页地址不能再用，没公开过的可以。注销后开始得 401 | 已是作者，开始只回到已有的资料；随后照常离开，什么都不多留 |
| 被停写的人退出 / 开始写作 | 开始得 403 writing_stopped，停写记录仍是两项 | 同左 |
| 停写 / 通过文章、通过资料 | 都成功（PR 55 的 D13：停写不撤回已提交的） | 都成功 |

通过等锁超过 5 秒会得 429，可以重试，不改变上表。

### 页面文字（中英文；Agent 自定，要给协调者看）

| 位置 | 中文 | 英文 |
|---|---|---|
| 说明，开着 | 退出后，要重新点「开始写作」才能再写。需要留一份内容的话，请先下载。 | After leaving, you need to choose “Start writing” again before you can write here. Download your content first if you want a copy. |
| 说明，关着 | 写作现在暂时关闭。退出后，要等重新开放、再点「开始写作」才能再写。需要留一份内容的话，请先下载。 | Writing is paused for now. After leaving, you can write here again only once it reopens and you choose “Start writing” again. Download your content first if you want a copy. |
| 说明，被停写 | 你的写作已被站长停掉，退出后也不能重新开始。退出后我们会留下你的账号编号和停写时间，防止重新开始；恢复写作或注销账号时删除。需要留一份内容的话，请先下载。 | The site owner has stopped your writing, and leaving doesn’t let you start again. After you leave we keep your account ID and the time you were stopped, so that writing can’t be started again; both are deleted when your writing is restored or your account is deleted. Download your content first if you want a copy. |
| 三种情况都有的一句，单独成段，「我的」是链接 | 你的点赞、收藏和昵称不受影响，可以在「我的」页面导出或删除。 | Your likes, favorites and nickname aren’t affected; you can export or delete them on “My page”. |
| 删除全部内容 | 文章马上不再公开，内容清空，等待审核和没通过的内容一起删除。图片移入回收区，30 天后删除。笔名和简介删除。用过的文章地址不再分配给别人；有文章公开过的，主页地址也不再分配给别人。 | Your posts stop being public at once and their content is erased, along with anything waiting for review or not approved. Images go to a recycle area and are deleted after 30 days. Your pen name and bio are deleted. Post addresses you used are never given to anyone else; if any of your posts was ever public, neither is your page address. |
| 保留已发布文章 | 前两句不变；「草稿、已下线文章、等待审核和没通过的内容、还没更新到线上的修改和这些文章没用到的图片会删除：图片移入回收区，30 天后删除。笔名和简介删除。用过的文章地址不再分配给别人；有文章公开过的，主页地址也不再分配给别人。」 | 前几句不变；“Drafts, unpublished posts, anything waiting for review or not approved, changes you haven’t published and images these posts don’t use are deleted; the images go to a recycle area for 30 days. Your pen name and bio are deleted. Post addresses you used are never given to anyone else; if any of your posts was ever public, neither is your page address.” |
| 下载说明，作者多一句 | 还有审核状态、提交时间和站长写的原因，没通过的笔名和简介，开始写作和停写的时间，以及同意的守则版本。 | It also holds review states, when you submitted and the site owner’s reasons, any pen name and bio not approved, when you started and were stopped from writing, and the version of the guidelines you agreed to. |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2、§5 | 整套由 GitHub 跑；连真实 PostgreSQL | 否 |
| arch §3 登记制 | D4 | 否 |
| arch §3 分层、§4 日志 | 沿用 `content/author_data/`；不新增日志 | 否 |
| arch §3 时间用 `timestamptz` | 列不变，只是值到天 | 否 |
| arch §7 | 站长导出仍要两步验证 | 否 |
| docs/baseline/design.md §6 | 退出二次确认，说明后果 | 否 |
| docs/baseline/prod.md BR-8 / AC-5 | 导出与删除覆盖全部新数据 | 否 |
| prod BR-9 | 没公开过的地址不留；停写只留两项；时间对不回账号 | 否 |
| prod BR-3 | 已公开文章的地址照旧不复用 | 否 |
| prod BR-13 / AC-7 | 每段文字中英文各有场景 | 否 |
| prod AC-1–AC-4、AC-6 | 沿用现有 | 否 |

## Risks / Trade-offs

- [没公开过的地址放开后，别人马上占用] → 从没有人在公开处见过它，没有冒用的问题。
- [被停写又退出的人一直留着账号编号] → 恢复或注销时删；退出页和隐私政策写明。
- [数据库的内部事务号、回收区对象的存放时间仍是精确的] → 前者不是表里的列，要有数据库权限才看得到，标记约一天后删掉就无从对起；后者 30 天后随对象删除。写进报告。
- [导出后 15 分钟内站长处理了文章，再下载算新的一次] → 内容确实变了，与 PR 47 的规则一致。
- [匿名保留的图片，存储里的上传时间一直在] → 要有存储权限才看得到；文章公开着，图片不能删。写进报告。
- [数据库备份到期以前，能还原出离开以前的内容] → 备份由架构基线管，实际天数不在本仓库，没有核对。写进报告。
- [导出变大] → 每篇只多几十到几百字节文字，仍按 PR 47 的方式一段段送。

## Migration Plan

无迁移。已有的 `retired_handles` 和精确的删除时间不动（线上还没有别的作者）。接口只加字段，先发后端或先发页面都不出错；页面配旧接口时下载照常，退出区要等后端发布后才出现（D14）。回滚换镜像即可；开放写作打开后不得回滚到本块之前。

## Test Strategy

| Scenario | 层 |
|---|---|
| 时间、地址、一条不剩、站长不变、导出 | 后端集成；总测试先去掉一条删除语句证明能抓到 |
| 同时到达 | 后端集成，用 `overlap.py`，两种先后各一次 |
| 退出页与下载说明，中英文 | Vitest；390 与 1280 宽的 Playwright 截图 |

## Open Questions

无。

## 规划评审与批准

2027-01-01 由没参与的新上下文只读评审两轮（`ae9298c4`、`4bd697f8`）。第一轮一条严重：停写记录由谁删、写在哪里没写明；已加上面那张表。第二轮没有严重问题。2027-01-02 按协调者的任务书改过，任务书写明不一样的以它为准、先改规划再写；改动部分没有另外评审。

被停写的人退出后留下两项、没公开过的主页地址直接删、删除时间只到天都是协调者决定，主人没有单独看过。
