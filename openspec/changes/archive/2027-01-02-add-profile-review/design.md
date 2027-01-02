# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

主人 2027-01-01 的原话：
- 「别的登录的用户可以写自己的文章……他们写完只能等待我审核之后才能发布」「不是说邀请谁来写作，是自己登录了就能写。只是发布必须经过我的审核才能让其他人看到」（待办 114 的 e4076）
- 「如果审核通过了，也可以在一个地方让别人看到我写的文章，不是说只能看到自己写的文章」（待办 171 的 e4125）
- 「可以，开始写代码」（待办 171 的 e4138）

「笔名和简介也要站长通过才公开」在主人同意的清单里；各块先后见 `openspec/changes/archive/2027-01-01-add-post-review/design.md`。

**现状（2027-01-02 核对 main `5464bd03`）**
- `add-post-review`、`add-author-data-rights` 已合入。`author_profiles` 的 `name`、`bio` 保存即公开；`find_author` 不看有没有已发布文章；笔名检查放过只由组合符号、未分配字符、私用区字符或 U+2800 组成的名字。
- **作者资料开关已经打开**：`update-author-profiles`（PR 45）把默认值改成开启并已发布。线上只有站长有资料（笔名、主页地址都是 curry），没有别的作者，所以本块上线后读者和站长看到的仍然不变。
- `add-open-writing` 与本块同时写：它新增 `create_profile`。谁后合并，谁在 `create_profile` 里先拿 `lock_quota("pen-names")` 再和别人公开的、等待通过的笔名比（用本块的 `name_taken`），并加测试；迁移谁后合并谁改号。

## Goals / Non-Goals

**Goals:** 任何公开位置只出现站长通过的笔名和简介；站长不多点一次；别人冒用不了站长的名字。
**Non-Goals:** 改主页地址；单独审资料的页面（`add-profile-review-admin`）；导出没通过的资料（`update-author-data-for-review`）。

## Decisions

- **D1 `name`、`bio` 两列仍是公开的那一份，没通过的放新列** —— 备选：加「已通过」标记，在每个公开查询里判断 —— 公开查询一处不改就不会漏 —— Agent 自定 —— BR-1。
- **D2 从未有文章公开过的作者，直接改 `name`、`bio`** —— 这时它们没有任何公开出口（D3），随第一篇文章一起被通过；「公开过」按有没有归属于他的 `posts` 行判断 —— 备选：一律走待通过（第一次就要站长点两次）—— Agent 自定。
- **D3 站长以外的作者没有已发布文章时，作者接口与主页返回 404** —— 人确认（笔名和简介要站长通过才公开），「首篇通过才公开主页」是协调者决定。
- **D4 通过时带上「看到的那一份」的摘要 `seen`**：服务器对将要公开的 `json.dumps([handle, name, bio], ensure_ascii=False)` 算 SHA-256，详情里给出，通过时先锁资料行再重算比对；每次通过都必带，资料没有变化时比对现在公开的那一份，相符就什么都不写 —— 备选：存一个随机编号 —— 不多存一列；改走又改回时内容就是站长看到的 —— Agent 自定。
- **D5 通过文章时，笔名已被占用就整个失败，文章也不公开** —— 备选：只公开文章、署旧名 —— 要么全是他看到的，要么都不变 —— Agent 自定。
- **D6 等待通过的笔名别人不能再用，退回后放开；站长不受这条限制** —— Agent 自定。
- **D7 笔名每个字都要看得见**：字母、数字、标点、符号和字与字之间的空格可以；组合符号只能跟在字母后面；拒绝未分配、私用区字符，以及类别上算可见、实际是空白的 U+2800、U+1D159、U+13441、U+13442、U+FFFC、U+16FE4。单个表情、带肤色的表情和旗帜可以；变体选择符 U+FE0F 只能紧跟在一个符号后面（「❤️」键盘打出来就带它，现在被误伤），或者跟在 ‼ ⁉ ℹ 〰 〽 后面：它们也是单个表情，只是 Unicode 归在字母或标点里。用零宽字符拼成的组合表情（如一家人）和数字键帽不行 —— 备选：继续补黑名单 —— Agent 自定。
- **D8 从第一次成功改算起 24 小时最多改 10 次，进程内计数**；没存成就还回去，和提交次数同一种做法 —— 协调者没有单独定，Agent 自定 —— BR-11。改回公开的那一份也算一次。
- **D9 资料开始等待时记同一行 `review_submitted`，已在等待时再改不记；从未公开过的作者改资料不记** —— 站长同样要知道 —— Agent 自定；逐字相同、不带编号是协调者决定。
- **D10 保留名**：规格里的 25 个，整个名字相同才拦 —— 协调者决定，2027-01-02（unsigned、站長、管理員、网站管理员、客服、系统、system、moderator、staff、root 是后补的；「作者」「author」「编辑」「editor」不加）。站长只受「已注销的作者」「former author」限制，和以前一样。
- **D11 形近字母用 Unicode 官方的表** `https://www.unicode.org/Public/security/latest/confusables.txt`（UTS #39，版本 18.0.0，2026-08-06）——「用官方表、不加依赖时只收用得到的」是协调者决定。收录规则（Agent 自定）：来源字符是拉丁、西里尔、希腊字母，规范分解不变，映射结果也全是这三种字母的 291 行；ASCII 里的 `0→O`、`1→l`、`I→l`、`m→rn`、`|→l` 5 行；保留名用得到的三个汉字 `⻓→长`、`末→未`，和官方表里没有、自己定的 `⻑→長`（U+2ED1，Agent 自定）。全角字母和数学字母由兼容分解处理。表写成 `confusables.py`，文件头写明网址、版本和收录规则；Unicode 许可证放进 `LICENSES/`。
- **D12 比法** `alike(new, old)`：对原样、`casefold`、`upper`、`title` 四种写法各算一个骨架（规范分解 → 换形近字 → 兼容分解 → 再换一次 → 去掉空格、横线、下划线、点和 U+FE0F，以及类别不算横线或点、看着却一样的字，见 D32；去完是空的就不去），一方的原样骨架等于另一方任一骨架，或者两边 `casefold` 的骨架再 `casefold` 后相等，就算同名 —— 备选：把 I、i、l 全部当成一个字母（会把「Ali」和「All」算成重名）—— Agent 自定。重音不去掉，「José」和「Jose」是两个名字。用小脚本在 43 个冒名写法和 46 个正常名字上核对过：没有漏拦，没有误伤，正常名字两两不撞。
- **D13 和别人比时在 Python 里逐个比，先拿查重锁 `pen-names`** —— 备选：把骨架存成一列 —— 换表就得重算存量；作者最多几百个，每个名字约 5 微秒 —— Agent 自定。笔名没变时不比，免得只改简介也报重名。`lower(name)` 的唯一索引留着做第二道保险。
- **D14 站长改笔名只受原来的唯一索引限制，不按形近比；但笔名变了也先拿 `pen-names`**（不拿的话，站长和作者同时互换笔名会在索引上互相等）—— 「站长自己不受限制」是协调者决定，落到这一步是 Agent 自定。之后别人等待通过的或第一篇要公开的笔名若与新笔名形近，通过时得到 `name_taken`；已经公开的不受影响。
- **D15 通过时也拿 `pen-names`** —— 备选：只靠唯一索引（挡不住形近）—— Agent 自定。只在笔名要变或第一次公开时比。
- **D16 混用字母的提示 `mixedScripts`** —— 协调者决定要有；判断方法 Agent 自定：只看字母，按 Unicode 字符名的第一个词分类；汉字、假名、注音、韩文可以和拉丁字母一起用，其余两种以上就提示。只提示，不拦。
- **D17 资料审核列表分页，与待审核列表相同** —— arch §3 的列表约定 —— Agent 自定；名单里没有的作者不列出，与文章审核一致。
- **D18 从未公开过的与「公开过、现在全下线了」的分开写** —— 资料接口给 `isPublic`（主页现在打不打得开）和 `awaitsFirstPost`（从未公开过）。后一种人等待通过时只写「等待站长通过。」，因为读者现在什么都看不到 —— Agent 自定。
- **D19 四个 `proposed_*` 列设为延迟加载（组 `proposal`）**，读它们的查询要显式 `undefer_group("proposal")` —— 实施时定，公开查询因此不会顺带读到没通过的内容；漏写会直接报错而不是读错 —— Agent 自定。
- **D20 实施时补的细节**：判混用字母前先做兼容分解（半角假名、全角字母按本来的文字算）；不带文字归属的修饰字母（如 U+02BB）不算；「々」等叠字符号算东亚文字；汉字、假名、韩文与西里尔或希腊字母一起用算混用。保留名检查在作者每次保存时都做（笔名没变也做），只有「和别人比」在笔名没变时跳过。作者存「CURRY」现在提示保留名（原来提示已被使用），仍是拒绝。`serverReasons.json` 里保留名清单这类不展示的中文登记为空值 —— Agent 自定。
- **D21 被退回的那一份不算「已存的」**：退回后保存公开的那一份，四列清空；原样再存被退回的内容，重新进入等待。两种都算一次。依据是「改回公开的那一份时清空」「原因再次保存时删除」 —— Agent 自定。
- **D22 保存时拿到行锁后发现笔名需要比对而没拿 `pen-names`**（同一作者两个窗口同时存），就回滚、带着锁重来一次。「新笔名」指既不是公开的、也不是等待中的那个 —— Agent 自定。
- **D28 通过文章时资料的细节**：从未公开过的，`changed` 为真、`current` 为 null（读者现在什么都看不到）；没有变化时 `current` 也是 null；作者资料开关关着时详情和通过照样带、照样核对这一份；没有资料行的作者见 D26；写新笔名撞上唯一索引时按 `name_taken` 处理 —— Agent 自定。
- **D23 资料编号只放请求正文，不进网址** —— 负载均衡的访问日志记完整网址，留 30 天；编号在网址里就写出了站长处理了谁的资料 —— 协调者决定，2027-01-02。本块别的新接口核对过：网址里都没有编号。
- **D24 博客后台的审核页（`add-blog-admin`，PR 58）要把看到的 `seen` 交回来，谁后合并谁补** —— 不补的话，两个都合进来以后站长通不过任何文章。遇到 `profile_changed` 提示「作者刚改了资料，请重新看一遍再决定」并重新读一次 —— 协调者决定，2027-01-02。
- **D25 文章审核接口和后台审核页的网址里留着提交编号，不改** —— 编号是随机的，每次提交都换，只有站长自己会访问，日志里看不出是谁写的、写了什么；`/write/admin/review?id=` 是和 curryxu.com 总后台约好的固定地址 —— 协调者决定，2027-01-02。
- **D26 没有资料行的作者，文章不让通过，答 409 `profile_missing`** —— 备选：沿用 `profile_changed`（再看多少遍都通不过，提示不对）；不署名通过 —— 提示「这位作者还没有填笔名，填好以后才能通过」。PR 58 确认框里「可以不署名通过」那句，谁后合并谁改掉 —— 协调者决定，2027-01-02。
- **D27 单独审资料时补的细节**：没有这份资料、是站长自己的、没有在等的（含退回过的），都和「看过之后又改了」一样回 409 `review_gone`，文字沿用文章审核的「这次提交已经不在等待审核」；通过时总是先拿 `pen-names`，笔名与公开的相同时不和别人比（只改简介不会因重名失败）；等资料行或 `pen-names` 超时是 `profile_busy`；作者资料开关关着时这三个接口照常可用，与 D28 一致 —— Agent 自定。
- **D29 审核页写明会一起公开的资料** —— 只在第一篇，或者有等待通过的修改时，在文章信息下面多一块：笔名、主页地址、简介，改过的写出现在公开的是什么；混用字母时提示；确认框用将要公开的笔名 —— 备选：只把 `seen` 原样交回（站长会通过他没看到的简介和新笔名）—— 这就是「站长通过的就是他看到的那一份」 —— 协调者决定，2027-01-02；文字给主人看过之前都算草稿。
- **D30 提醒邮件的封数按实际的固定窗口写**：提交和改资料各 10 次、分开计时，一对窗口合起来最多 20 封，清零前后任意 24 小时最多 40 封。plan Task 8 写的「24 小时最多 20 封」不够准确，`deploy/README.md` 没照抄 —— Agent 自定。
- **D31 审核页的几处细节**：署名一行写将要公开的笔名（规格要求先按公开后的样子显示）；资料变了以后，新内容读到之前「通过并发布」不能点，免得通过没看过的；没有资料时一打开就写明原因、不能点通过，不等站长点了才说 —— Agent 自定。
- **D32 看着是点、横线或下划线的字都忽略；「ı 加点」「i 加点」都当成 i** —— 官方表里映射到点、横线、下划线而原来没忽略的一共 48 个：35 个直接忽略；阿拉伯文的两个零 ٠ ۰ 在名字里没有别的阿拉伯文字时忽略，有就是数字；11 个是文字（一、ー、ㅡ 等，以及布希德、巴塔克、科普特字母），不忽略 —— 独立复查发现，协调者要求，2027-01-02；两个零的分法 Agent 自定。只并小写字母上的点：「İbrahim」和「Ibrahim」仍是两个名字。
- **D33 少见文字的提示 `uncommonLetters`，只提示不拦** —— 名字里有字母不属于中文、日文、韩文、拉丁、西里尔、希腊，或者用了小型大写、方框和圆圈里的字母；和混用字母同时成立时只显示混用那一句 —— 协调者决定，2027-01-02。圆圈字母一起算、旗帜用的两个字母连着算一面旗不提示，是 Agent 自定。泰文、阿拉伯文、希伯来文等名字也会有这句提示。
- **D34 新页面读到旧后端的答复时**（发布的几分钟里，没有 `profile` 这一项）：别的照常显示，「通过并发布」不能点，写明网站正在更新 —— 协调者要求，2027-01-02；那句文字 Agent 自定。
- **D35 文章全下线以后 `current` 是 null**：读者现在看不到笔名和简介，不写「现在公开的是」 —— 协调者要求，2027-01-02。

**新增存储（全部）**：`author_profiles` 加四个可空列：`proposed_name`、`proposed_bio`、`proposed_at`、`proposal_reason`。三种情况之一：四列全空；等待通过（前三列有值）；被退回（笔名、简介、原因有值，`proposed_at` 清空）。部分唯一索引：等待通过的 `lower(proposed_name)`。通过、改回公开的那一份时清空；退出与注销时整行删除。次数在进程内存里，按账号编号，满 24 小时清掉。

**锁的次序**：名单行 → 工作稿 → 审核记录 → `pen-names` → 资料行。拿着 `pen-names` 的只会再等资料行；退出先独占名单行，等得到时别人都已提交。

**接口**

| 接口 | 谁 | 变化 |
|---|---|---|
| `GET/PUT /api/v1/admin/profile` | 作者本人 | 多 `proposal: {name, bio, state: pending 或 returned, reason} 或 null`、`isPublic`、`awaitsFirstPost`；PUT 多 429 `profile_limit`（`params.limit`、Retry-After） |
| `GET /api/v1/admin/reviews/{id}` | 站长 | 多 `profile: {handle, name, bio, current: {name, bio} 或 null, seen, changed, first, mixedScripts, uncommonLetters} 或 null`（没有资料行时 null） |
| `POST /api/v1/admin/reviews/{id}/approve` | 站长 | 正文 `{profileSeen}` 必填；409 `profile_changed`、`profile_missing`，400 `name_taken` |
| `GET /api/v1/admin/profile-reviews` | 站长 | `{items: [{profileId, handle, current: {name, bio}, proposed: {name, bio}, seen, proposedAt, mixedScripts, uncommonLetters}], page, pageSize, total}`，最早的在前 |
| `POST /api/v1/admin/profile-reviews/approve`、`/return` | 站长 | 正文 `{profileId, seen}`、`{profileId, seen, reason}`，204；409 `review_gone`、400 `name_taken`、429 `profile_busy`、`writer_leaving` |

通过接口的正文是不兼容的改动：线上还没有页面用它，也没有别的作者，所以不留旧写法。

**界面文字**（协调者 2027-01-02 同意先用，早上给主人看）

| 位置 | 中文 | 英文 |
|---|---|---|
| 新笔名在等 | 等待站长通过，读者现在看到的是「{name}」。 | Waiting for the site owner’s approval. Readers still see “{name}”. |
| 只有新简介在等 | 新简介等待站长通过，读者现在看到的还是旧的。 | Your new bio is waiting for the site owner’s approval. Readers still see the old one. |
| 在等，但文章全下线了 | 等待站长通过。 | Waiting for the site owner’s approval. |
| 还没有文章公开过 | 站长通过你的第一篇文章后，笔名、主页地址和简介会一起公开。 | Your pen name, page address and bio become public once the site owner approves your first post. |
| 被退回 | 需要修改（已有）加站长写的原因 | Changes needed（已有） |
| 次数用完 | 24 小时内最多改 {n} 次资料，{time} 以后可以再改 | You can change your profile up to {n} times in 24 hours. You can change it again after {time}. |
| 给后台：资料变了 | 作者刚改了资料，请重新看一遍再决定 | The author has just changed their profile. Please look at it again before you decide. |
| 给后台：有别的操作 | 有别的操作正在处理这份资料，请稍后再试 | Something else is being done with this profile. Please try again shortly. |
| 给后台：作者没有资料 | 这位作者还没有填笔名，填好以后才能通过 | This author hasn’t set a pen name yet. You can approve this once they have. |

**审核页的文字**（协调者 2027-01-02 同意先用，早上给主人看）

| 位置 | 中文 | 英文 |
|---|---|---|
| 小标题 | 会一起公开的资料 | Published along with this post |
| 三行的名称 | 笔名；主页地址；简介 | Pen name; Page address; Bio |
| 简介是空的 | 没有填 | Not filled in |
| 改过的那一行 | 现在公开的是「{text}」 | Readers now see “{text}” |
| 改过，原来是空的 | 现在公开的是空的 | Readers now see nothing here |
| 混用字母 | 这个笔名混用了两种以上字母，长得一样的字可能不是同一个。 | This pen name mixes letters from more than one alphabet. Some letters may look the same but be different characters. |
| 少见文字 | 这个笔名用了少见的文字，看起来可能像别的名字。 | This pen name uses uncommon characters, so it may look like a different name. |
| 发布的几分钟里，读到旧后端的答复 | 网站正在更新，请过几分钟刷新页面再通过。 | The site is being updated. Refresh this page in a few minutes to approve this. |
| 确认框，有资料一起公开时 | 笔名「{name}」、主页地址和简介会一起公开。（PR 58 已有） | The pen name “{name}”, the author page address and the bio become public too.（PR 58 已有） |
| 笔名被占用 | 这个笔名已经被别人用了，没有发布。可以退回，请作者换一个。 | Someone else already uses this pen name, so it wasn’t published. You can return it and ask the author for another one. |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2、§5 | 整套由 GitHub 跑；并发与隔离连真实 PostgreSQL | 否 |
| arch §3 分层、迁移 | 现有三层；只加可空列 | 否 |
| arch §3 登记制 | 随资料行删除，写测试守住；导出由 `update-author-data-for-review` 补 | 否 |
| arch §3 对外标识、列表分页 | 用 `author_profiles.id`（随机），不用账号编号；分页同待审核列表 | 否 |
| arch §3 接口约定 | 不兼容的一处见上 | 否 |
| arch §4 日志 | 一行固定文字 | 否 |
| arch §7 | 站长守卫沿用 `require_owner` 与 `OwnerRoute` | 否 |
| docs/baseline/design.md §5–§9 | 状态带文字、读屏读得到；错误与控件关联；320px | 否 |
| docs/baseline/prod.md BR-1、BR-7 / AC-1、AC-2 | D1、D3 | 否 |
| prod BR-9 | 没通过的内容只留一份；网址里没有笔名 | 否 |
| prod BR-11 / AC-4 | D8 | 否 |
| prod BR-13 / AC-7 | 上面的文字表，中英文各有场景 | 否 |
| prod AC-3、AC-5、AC-6 | 失败保留输入；空列表；删除随资料行 | 否 |

## Risks / Trade-offs

- [作者改名后以为立刻生效] → 资料页和编辑页都写明。
- [形近表没收的文字，如切罗基字母、希伯来字母] → 站长审的时候有混用或少见文字的提示，靠站长看。
- [Python 自带的 Unicode 是 16.0，更新的表情算未分配，会被拒绝] → 升级 Python 后自动放开。
- [名字被没公开过的作者占着时，站长也不能用] → 和现在一样；站长可以让他改，或停掉他的写作（`add-open-writing`）。
- [开始写作时主页地址查重，会让人知道某个没公开的地址有人占了] → 只泄露「被占用」，接受。
- [提醒邮件的正文只写「有人提交了文章」] → 这次不改邮件，`deploy/README.md` 照实写 —— 协调者决定。

## Migration Plan

只加可空列和索引，接在合并时 main 最后一个后面。回滚换镜像即可；`add-open-writing` 的总开关打开后不得回滚到本块之前（改名会立即公开）。

## 后续事项

- 提醒邮件的文字要把「文章」改成「文章或资料」、加上后台地址，主人只用再运行一次 `deploy/deploy.sh infra`。原定由 `add-blog-admin` 做，拆分以后在 `add-profile-review-admin` 的规划里。
- **归 `add-profile-review-admin`**（curryxu主页 已写好规划）：单独审资料的页面（本块只有接口）；`GET /api/v1/internal/owner/todo` 的 `profiles`、`profilesTotal`（PR 58 里固定是空的和 0，本块上线后就不对了）—— 协调者决定，2027-01-02。

**打开 `add-open-writing` 的总开关之前必须做完**（加进它的清单）

| 事 | 谁 |
|---|---|
| 单独审资料的页面上线。没有它，作者只改笔名或简介时会一直等着 | `add-profile-review-admin` |
| 总后台的待办给出等待通过的资料 | `add-profile-review-admin` |
| 博客后台的审核页交回看到的资料（Task 9）上线。没有它，站长通不过任何文章 | 本块 |

## Test Strategy

| Scenario | 层 |
|---|---|
| 公开出口只有旧的、主页 404、站长不变 | 后端集成，逐个出口，含反证（通过后能找到新的；临时让一个出口读没通过的那一份，测试要失败） |
| 一起通过、单独通过、退回、次数、占名、退出与注销 | 后端集成；同时到达用 `overlap.py` |
| 看不见的笔名、保留名、形近、混用字母 | 后端单元，接口各一条集成 |
| 资料页、编辑页说明、中英文 | Vitest |
| 改名 → 等待 → 通过 → 公开，320px、390、1280、键盘、axe，中英文 | Playwright |

## Open Questions

无。

## 规划评审与批准

2027-01-01 由没参与的新上下文只读评审两轮（`c2341ea9`、`e07af708`）。第一轮两条严重（看不见的笔名怎么判断没写清；资料没有变化时通过要带什么没写）已改；第二轮没有严重问题，逐对推演了通过、单独通过、改资料、退回、退出和抢同一笔名，没有死锁，也没有找到让没看过的资料公开的次序。

主人同意笔名和简介要站长通过才公开。第一篇通过才公开主页是协调者决定；标「Agent 自定」的，主人没有单独看过。

**2027-01-02 实施前修订**（在上面两轮评审之后，没有再单独评审）：按任务书补了冒用站长名字的规则（D10–D16）；按合入后的主规格改了编辑页署名的三个场景；按实际情况改了作者资料开关的说法；补了 D7 的「❤️」、D15、D17、D18、界面文字表，以及「不能冒用的笔名」「资料页写明公开了没有」「提示混用字母的笔名」「退出与注销时删除没通过的资料」四条需求。协调者 2027-01-02 答复了其中五件事，见各条。
