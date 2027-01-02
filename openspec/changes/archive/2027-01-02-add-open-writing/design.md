# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

主人 2027-01-01 的原话、批准依据与各块先后见 `openspec/changes/add-post-review/design.md`。

**实施前置**：`add-post-review`、`add-author-data-rights` 已合入；`add-post-reactions`（PR 32）2027-01-01 已合入。用到 PR 32 的账号锁 `lock_account`、已注销标记 `is_deleted` 和不要求两步验证的守卫 `require_reader`；用到作者数据分支的 `hold_membership`、`lock_member`、`is_handle_retired`。没有 PR 32，注销通知与开始写作同时到会留下删不掉的账号编号。与 `add-profile-review` 可以同时写，约定见 D9。

`add-write-entry`（PR 46）的首页入口是本块的底子：它没合入时先把它的分支合进来，归档排在它后面。

**现状**：`core/admin.py` 先查两步验证，再认站长，再查 `authors` 名单；没有任何入口能往名单加人。

## Goals / Non-Goals

**Goals:** 登录就能写；站长这条路一步不放宽；没点「开始写作」的人什么都不留。
**Non-Goals:** 停写与恢复的按钮（`add-blog-admin`）；笔名审核（`add-profile-review`）；打开开关。

## Decisions

- **D1 第一次填完笔名时给账号在 `authors` 建一行，锁、停写、退出都靠这一行** —— 备选：第一次保存时建 —— 核对过：`lock_member` 锁的就是这一行，没有行就锁不住；而写之前必须先有笔名，所以行总在第一次保存之前就有 —— 协调者决定（建行），时机 Agent 自定。
- **D2 先认站长，再看别的**：令牌是站长的就只走站长路径，没过两步验证即 403，不再往下 —— 备选：沿用先查两步验证 —— 别人不再需要两步验证，次序不换就会把没过验证的站长当普通人 —— 人确认（站长审核和发布还要两步验证），次序 Agent 自定 —— arch §7。
- **D3 功能生效要同时满足：本开关开、作者资料开关开、配置了站长账号** —— 少了第二个会漏署名；少了第三个，站长自己也会被当成普通人 —— Agent 自定。开的先后因此不会出错：先开哪个都不生效，两个都开才生效。
- **D4 停写单独一张表 `writing_stops`** —— 备选：在 `authors` 加一列（退出时要留行，就得连开始时间一起留）—— 退出照常删掉名单行，停写记录只有账号编号和停写时间；恢复就是删掉它 —— 协调者决定（只留这两样），分表 Agent 自定 —— BR-9。
- **D5 停写时间取整到秒、全表唯一（撞了就加一秒），兼作编号** —— 本人在写作页看到它，写信时附上；后台凭它恢复 —— 协调者决定。
- **D6 `authors` 只加 `guidelines_version`；同意时间就是 `created_at`** —— 备选：另加一列 —— 同一时刻发生，不多存 —— Agent 自定。
- **D6b 开始写作页同时链接用户协议与隐私政策** —— 指向站点页脚已用的两个地址 —— 协调者决定。
- **D7 开始写作走 `/api/v1/me/writing`**（`require_reader`），`/api/v1/admin/` 仍只给已经是作者的人 —— Agent 自定。开关先于登录检查，关着时一律 404。
- **D8 锁的次序**：账号锁 → 名额锁 `writers` → 名单行 → 内容。开始、退出、注销清理、停写、恢复都先拿账号锁；普通写请求只对名单行 `FOR SHARE`，随后在同一事务里再查一次停写 —— 备选：注销清理只锁名单行（行还没提交时锁不住，正是会漏的那一种）—— Agent 自定。
- **D9 建资料只经 `authors.service.create_profile(session, user_id, handle, name, bio)`**；`add-profile-review` 只改它里面存成什么 —— Agent 自定。主页地址插入之后再查一次是否已停用，防止和退出同时发生。
  - 合入 `add-profile-review` 后已补：插入资料之前拿 `pen-names`，和别人公开的、等待通过的笔名按 `names.alike` 比，报 `name_taken`；保留名与看不见的字用改资料的同一套规则。锁的次序是 账号 → `writers` → 名单行 → `pen-names` → 资料行。
- **D10 名额 200 个** —— 备选：不设 —— 防止批量注册写满数据库 —— 协调者决定，主人还没看过。
- **D11 被停写或写作关闭时也不能自己下线单篇，只能导出或退出** —— 备选：单独放行下线 —— 多一条例外路径；要下线一篇可以写信给站长 —— Agent 自定。
- **D12 守则文字放网页，版本号在后端，提交时带上页面显示的版本** —— 不一致即 409 —— Agent 自定。

- **D13 停写不撤回已提交的文章，站长仍能通过或退回** —— 备选：停写时一起撤回 —— 要不要公开本来就由站长逐篇决定；关掉总开关时也一样 —— Agent 自定。
- **D14 同一账号 24 小时最多开始 3 次，进程内计数** —— 退出后归属换成标记，每天的图片、草稿计数会归零，不限次数就能绕过上限 —— Agent 自定 —— BR-11。
- **D15 注销后重新注册的是新账号，认不出来，只能再停一次** —— 要认出来就得留下注销者的信息，与注销的承诺冲突 —— Agent 自定。

- **D16 首页入口接着改 `features/post-authoring/WriteEntry.tsx`，不另写组件** —— 生效时始终渲染：未知时指 /write，确认没登录或问不到时指登录页；没生效时行为不变；读不出开关按没生效 —— 协调者决定（接着改那个组件），未知时指 /write 是原规划。
- **D17 退出后再问得到的四种 403 都算已退出** —— 现在只认 `not_author`，其余会误报「没有退出成功」。核对过：已开始过的人被停写或关着时，`/admin/my-data` 放行，得到 200，不会混 —— 协调者决定。`mfa_required` 只有没有名单行、又没开启时才会给站长以外的人。
- **D18 首页的作者卡片与「这是 curry 的个人博客…」由首页改版（`add-home-categories`，PR 59）整个去掉，本块不再改它** —— 两块都改同一条需求，归档会冲突 —— 协调者决定，2027-01-02（取代当天早些时候「整张卡片不显示」的决定）。标签页、归档页、订阅说明页、首页给搜索引擎的说明已由 `update-page-descriptions` 改好，不看开关。从代码里搜过：结构化数据里的 `curry` 只在作者资料关闭时写站长单篇文章的作者，生效时不会出现；分享图只有「curryxu」与网址；页脚、空状态、404 都没有。
- **D19 订阅源的三处固定文字中英文写在一起，不看开关** —— 阅读器不告诉我们读者的语言 —— 协调者决定，依据 BR-13。条目编号、链接、时间不动。「已注销的作者 · Former author」与「未署名 · Unsigned」两整句同时加进保留笔名，免得有人冒充 —— 协调者决定，2027-01-02。
- **D20 被停写的答复带 `params.canLeave`（1 或 0）** —— 页面据此决定给不给「导出或退出写作」 —— Agent 自定。
- **D21 账号编号恰为内部标记（`removed`、`departed`）的令牌不能开始写作，与没有权限相同** —— 现有的导出已这样防 —— Agent 自定。
- **D22 现有测试里名单中的作者要能写，就得打开开关**：测试助手提供「开放写作已生效」的应用，相关文件改用它，断言不改 —— Agent 自定。
- **D23 e2e 默认仍关着，要用的文件自己打开再关回** —— 备选：整套都开着跑（原规划）—— 关着就是线上现在的样子，现有用例正好证明什么都没变 —— 协调者决定，2027-01-02。
- **D24 网址里不写某个人的状态** —— 负载均衡的访问日志连 IP 一起记，留 30 天；下载被拒的原因码原样进网址，就能看出谁被停写过 —— 网址里只放导出页认识的 `export_busy`、`export_limit`、`export_spent`，其余写成 `refused`，去掉页面没用到的 `wait`；真正的原因由页面自己再问 —— 协调者决定，2027-01-02 —— BR-9。「先填一下笔名」里的链接用普通链接，不预取；开始写作的表单控件不带 `name`，脚本没运行时也不会进网址 —— Agent 自定。
- **D25 服务端与页面分两个会话写** —— 页面（3.1 到 3.7）在 `feature/add-open-writing-web`，只改 `apps/web`，不动生成的客户端，写完合回本分支；接口形状先单独提交一次 —— 协调者决定，2027-01-02。
- **D26 开始写作的接口**：不合格的字段答 400 `validation_failed` 加 `errors`（`handle_taken`、`handle_retired`、`handle_invalid`、`agreement_required` 与笔名、简介原有的几种都是其中一项），页面才能指到字段；整张表的失败才用单独的 code：`guidelines_changed`、`writers_full`、`owner_writes`（409）、`start_limit`（429）、`writing_stopped`（403）。「我现在能不能写」沿用 `GET /api/v1/admin/me`，不加新接口 —— Agent 自定。
- **D27 开始写作的几处次序与边角** —— 次数在提交前计、提交失败就退还（计次时还握着账号锁，注销清计数一定在它之后）；先看次数、再看名额，两者都在字段检查之前；格式不合格时先只说格式与没勾选，占用等格式对了才说；站长的正文只要读得成 JSON，不看字段就答 409，读不成的先答 400（见 D44）；名单里有行却没有资料的账号答现有的 404 `profile_missing`，不补建；账号编号是内部标记的开始写作答 403 `not_author`，守卫本身不另查 —— Agent 自定。
- **D28 互斥带来的两处行为** —— 停写后中途退出的写请求答 403 `writing_stopped`（`canLeave` 0），不答 `not_author`；退出先拿账号锁，所以它和本账号进行中的点赞、收藏、读者数据删除互相等待，本账号的图片卡在存储里而退出在等时，这些操作也跟着等 —— Agent 自定。
- **D29 读不出开关时，`/write/start`、`/write/guidelines` 和关着一样是 404，记一条 warn** —— 备选：显示「读不出来」加重试 —— 不能在关着时露出有这两页 —— Agent 自定。
- **D30 `/write/start` 的防嵌入响应头由 `proxy.ts` 在开着时加，不写进 `next.config`** —— 写进去的话，关着时的 404 会比不存在的网址多出这几个头 —— Agent 自定。
- **D31 守则页的浏览器标题是「作者守则 · curryxu」、“Author guidelines · curryxu”；守则里的 support 地址是纯文字，不做成链接** —— 定稿一个字不改 —— Agent 自定。
- **D32 「被停写」「写作关闭」两句按分号拆成标题和正文** —— 文字不变，只分成两行 —— Agent 自定。
- **D33 站长没过两步验证打开开始写作页，看到现有的「需要两步验证」，过了才看到「你是站长」** —— 页面先问 `GET /api/v1/admin/me`，它对站长先要两步验证；直接请求开始写作仍是 409 `owner_writes` —— Agent 自定。
- **D34 没勾选时不发请求；同时在浏览器里查笔名为空、地址格式不对，用现有的和上表里的文字** —— 服务端照样检查 —— Agent 自定。
- **D35 同意那一句里的三个链接在新标签页打开** —— 填了一半的表不会丢 —— Agent 自定。
- **D36 守则换版本后取消勾选，并重新问一次版本号** —— 之前的同意不算新版本的 —— Agent 自定。
- **D37 开始写作页读不出身份时用现有的「这一页读不出来」加重试；操作太快也用现有那句** —— 不另造文字 —— Agent 自定。开始写作这张表上的英文后来换成单独一句，见下面的页面文字表（协调者决定，2027-01-02）。
- **D38 三种新的 403（没开始、停写、关闭）会停掉自动保存和图片上传队列；图片区旁也显示原因** —— 再试也不会成功 —— Agent 自定。
- **D39 页面部分不派实施子代理，由页面会话自己写** —— 偏离「只用 subagent-driven-development」的执行方式 —— 协调者决定，2027-01-02。
- **D40 `eslint.config.mjs` 的文字表清单加两行**（`features/open-writing/messages.ts`、`guidelines.ts`）—— 界面文字只许写在清单里的文件，新能力的文字单独成表，不进每个公开页面都下载的那张；规则本身不放宽 —— 协调者决定，2027-01-02。
- **D41 prod §2 站长一栏除了去掉「邀请作者」，还写上「审核别人提交的文章」，「看不到别人的草稿」改为「看不到没有提交审核的」** —— `post-review` 主规格已经这样，基线没跟上 —— Agent 自定。
- **D42 回滚下限多写一项：本块自己** —— 旧版本不认停写记录，注销通知也不删它，会留下账号编号 —— Agent 自定。
- **D43 开始写作与写作接口共用每个账号每分钟 120 次的写请求计数** —— 备选：只靠 24 小时 3 次（只计成功的，填错的可以无限次重试）—— 要计：派活方决定，2027-01-02。怎么计 Agent 自定：登录检查通过后、看正文和拿任何锁之前计，所以填错的、读不出来的、太大或没收完的也算；没登录、已注销的不算，站长不计；超出答 429 `too_fast` 带 `Retry-After`，与写作接口相同（提交 `a5f44ab6`）—— BR-11。
- **D44 开始写作的正文形状不对时，也答 400 `validation_failed` 加 `errors`** —— 备选：沿用 `/api/v1/me/` 原来的英文 400，页面指不到字段 —— 要指出字段：派活方决定，2027-01-02。怎么指 Agent 自定：少了字段是该字段 `required`，类型不对是该字段 `invalid_format`；没有正文是 `body` `required`；读不成 JSON、不是对象、带了不认识的字段都是 `body` `invalid_format`（不照抄对方起的字段名）；只改这一个接口，其他读者接口的 400 一字不变（提交 `a5f44ab6`）。
- **D45 归档前补的增量** —— `media`「未登录与无权」加前提「开放写作关闭」；`integration-curryxu`「未过两步验证时给链接」与 `post-authoring`「编辑途中失去权限」里会看到两步验证提示的人改为站长（关着时还有没开始过的账号）—— 与下面「谁能做什么」一致 —— 补哪几条派活方决定，`post-authoring` 那一处与措辞 Agent 自定，2027-01-02。
- **D46 接受：关着时两页的响应头比不存在的网址多出改写标记** —— 多的是 `x-middleware-rewrite`，带 `RSC` 请求头时还有 `x-nextjs-rewritten-path`。它只说明这个地址被单独处理过，看不出某个人的状态。备选：`proxy.ts` 放行，由两页自己 `notFound()`（本机 `next build` 加 `next start` 试过，Next 16.5.2）—— 改写标记没了，却多出页面样式的 `link` 预加载头；普通请求的正文变成要靠脚本才画得出的错误外壳；只带 `RSC: 1` 的请求从 404 变成 307。已改回 —— 退路由派活方决定，取舍 Agent 自定，2027-01-02。
- **D47 端到端里调替身登录服务，连接断开时重发一次** —— 只认 `UND_ERR_SOCKET`、`ECONNRESET`；断开原因没查到。`call` 的用处（读计数、签令牌、按给定值设账号、清零）重发结果都一样，没有排除的 —— 派活方决定。测试放在 `apps/web/src/`（Vitest 只收这里），用环境变量 `E2E_FAKE_AUTH_URL` 指到自己的假服务；答复正文收到一半断开也算断开 —— Agent 自定，2027-01-02。
- **D48 同意那一行的链接用行内上下留白加大点击范围** —— 链接不换成有自己盒子的元素：`inline-flex` 和绝对定位的 `::after`（即 `.tap-target`）都会让读屏念勾选框时在链接前后多出空格。1024px 以下留白 `--space-4`、行高 56px，以上留白 `--space-1`、行高 32px，行与行的点击范围不重叠；每个链接不在内部折行。代价：折成两行时行距比原来大 —— 要多大派活方决定（设计基线 §7），做法 Agent 自定，2027-01-02。
- **D49 开始写作与改资料用同一套笔名规则** —— 所以「CURRY」现在先报保留名，不报已被使用；地址的问题仍和笔名一次说完 —— Agent 自定，2027-01-02。
- **D50 订阅源两整句署名的形近写法，站长也不能用** —— 两整句本来就对站长保留，形近写法读起来一样 —— Agent 自定，2027-01-02。
- **D51 第一次填笔名的说明只留开始写作页那一句** —— 「我的主页」原来另有一句，意思相同；改的是 `add-profile-review` 的那一句，主人看过的这一句一个字不改 —— Agent 自定，2027-01-02。
- **D52 两个人同时开始、填形近的名字，在名额锁 `writers` 上已经排队** —— 所以只去掉 `pen-names` 锁时这条并发测试不会失败；能证明这把锁有用的是「开始」与「别人改名」同时到达（两条，去掉锁后失败） —— Agent 自定，2027-01-02。
- **D53 开关关着时** —— 改资料、审资料、博客后台、下线与恢复对站长和读者照 `add-profile-review`、`add-blog-admin` 不变；名单里的人不能写也不能改资料，这是本块的规格（上面「谁能做什么」）—— Agent 自定，2027-01-02。

**页面文字**（守则正文另见定稿；给主人看过之前都算草稿，先照它做；来源 Agent 自定，协调者 2027-01-02 同意先用。带 † 的行改过，来源：协调者决定，2027-01-02。**带 ‡ 的行中文已由主人同意，不要再改**：主人 2027-01-02 在待办 171 答「可以，都照这样写」（e4965，问的是 e4930），包括说明、主页地址提示、被停写、写作关闭与作者守则；英文只按「同一种人一律叫 author」顺。这不包括合并上线，也不包括打开总开关。其余各行主人没有单独答复）

| 位置 | 中文 | 英文 |
|---|---|---|
| 开始写作页标题、按钮、浏览器标题 | 开始写作 | Start writing |
| 说明 †‡ | 站长通过你的第一篇文章后，笔名、主页地址和简介会一起公开。 | Your pen name, page address and bio become public once the site owner approves your first post. |
| 字段 | 笔名；主页地址；简介（可不填） | Pen name; Page address; Bio (optional) |
| 主页地址提示 †‡ | 例如 blog.curryxu.com/authors/linyi/。用 2 到 30 个小写字母、数字或连字符，定下以后不能改。 | For example, blog.curryxu.com/authors/linyi/. Use 2 to 30 lowercase letters, digits or hyphens. You can’t change it later. |
| 勾选 | 我看过并同意作者守则、用户协议和隐私政策 | I have read and agree to the author guidelines, the Terms of Service and the Privacy Policy |
| 没勾选 | 要先同意才能开始 | Please agree before you start |
| 地址不合格 †（提示照旧显示在错误下面）、被用、停用 | 地址格式不对，请照下面的要求改；这个地址已被使用；这个地址不能用 | That address doesn’t fit the rule below; This address is taken; This address can’t be used |
| 守则换了版本 | 守则刚更新过，请重新看一遍，再勾选同意。 | The guidelines have just changed. Please read them again, then agree. |
| 名额满 | 名额已满。有人退出后才能开始。 | All places are taken. You can start once someone leaves. |
| 开始次数用完 † | 24 小时内最多开始 3 次，约 {n} 小时后再试。 | You can start writing up to 3 times in 24 hours. Try again in about {n} hours.（只剩 1 小时写 about 1 hour） |
| 开始写作这张表上操作太快 † | 操作太快，{n} 秒后再试（现有那句） | Too many tries. Please wait a moment and try again.（写作页其他地方的英文不变） |
| 站长打开 | 你是站长，不用填这张表。（链接「去写文章」） | You own this site, so you don’t need this form. (link “Go to writing”) |
| 其他失败 | 没有成功，请重试。填的内容都还在。 | That didn’t work. Please try again. What you typed is still here. |
| 没开始过 | 先填一下笔名（链接「开始写作」） | Choose a pen name first (link “Start writing”) |
| 被停写 †‡ | 站长在 {time}（北京时间）停了你的写作；不同意可以写信到 support@curryxu.com，并附上这个时间。 | The site owner stopped your writing on {time} (Beijing time); If you disagree, email support@curryxu.com and include this time. |
| 写作关闭 ‡ | 写作暂时关闭；已公开的文章照常显示。 | Writing is paused for now; Your public posts stay up. |
| 守则页标题、版本 ‡ | 作者守则；版本日期：2027-01-01 | Author guidelines; Version date: 2027-01-01 |

说明里「站长通过你的第一篇文章后……一起公开」要等 `add-profile-review` 上线才成立：在那之前建好资料，作者主页就打得开。开关在它上线以前不打开，见下面的清单。

**谁能做什么（本块之后）**

| 谁 | 写作接口 | 提交审核 | 直接发布、审核接口 | 导出、退出 | 开始写作 |
|---|---|---|---|---|---|
| 未登录 | 401 | 401 | 401 | 401 | 关 404 / 开 401 |
| 站长，没过两步验证 | 403 mfa_required | 同左 | 403 mfa_required | 403 mfa_required | 关 404 / 开 409 owner_writes |
| 站长 | 可以 | 409 owner_publishes | 可以 | 导出可以，退出 409 | 同上 |
| 已开始写作，开关开 | 可以（只有自己的） | 可以 | 403 review_required / 404 | 可以 | 回到已有的资料 |
| 已开始写作，开关关 | 403 writing_paused | 同左 | 同左 / 404 | 可以 | 404 |
| 被停写 | 403 writing_stopped | 同左 | 同左 / 404 | 可以 | 关 404 / 开 403 writing_stopped |
| 被停写且已退出 | 403 writing_stopped | 同左 | 同左 / 404 | 403 writing_stopped | 同上 |
| 登录了没开始过，开关开 | 403 not_started | 同左 | 同左 / 404 | 403 not_started | 可以 |
| 登录了没开始过，开关关 | 没过两步验证 403 mfa_required，否则 403 not_author | 同左 | 同左 / 404 | 同左 | 404 |
| 已注销，旧令牌 | 401 | 401 | 401 / 404 | 401 | 关 404 / 开 401 |
| 没有配置站长时的任何人 | 同「没开始过，开关关」 | 同左 | 同左 / 404 | 同左 | 404 |

**新增存储（全部）**：`authors.guidelines_version`（可空文字）；表 `writing_stops`：`user_id`（主键）、`stopped_at`（唯一）。`authors` 原有 `user_id`、`created_at`（开始写作与同意守则的时间）、`updated_at`（这一行从不修改，恒等于前者）。

**「受邀作者」「作者名单」改成什么**

| 位置 | 改成 |
|---|---|
| `docs/baseline/prod.md` §2 角色、§5 术语「作者」、§9 第二条 | 角色「作者：登录后填笔名、同意守则即可写，公开须经站长通过」；站长一栏去掉「邀请作者」；§9 改为「不做多租户；登录用户可以写，站长通过才公开」；§5 补等待审核、需要修改、提交审核、撤回、开始写作、停写、博客后台 |
| `docs/baseline/prod.md` §3 | 加 `open-writing`；`integration-curryxu` 一行的「受邀作者」改「作者」 |
| `docs/baseline/arch.md` §7 角色与权限 | 站长必须两步验证，其他作者不要求；作者判定改为本设计的表 |
| `core/config.py` 的「the one account allowed to write」，`core/writers/{__init__,models}.py`、`core/admin.py`、`core/quota/limits.py`、`content/admin_service.py` 的注释与 `_INVITED` | writer、`_GUEST` |
| 网页 `DataPanel.tsx`、`PostTable.tsx`、`QuotaCard.tsx`、`admin-api.ts`、`write.module.css` 的注释与变量 `invited` | writer、`guest` |
| 主规格场景名「受邀作者…」（media、integration-curryxu） | 名称是归档匹配键，保留；正文已改 |
| 测试的名称、注释与变量里的「受邀作者」、invited | 名称取自上面的场景名；测试不随改名动，保留 |
| 页面文字「这个账号没有写作权限」 | 只在开关关着时出现，不改 |

**对别人打开开关之前必须做完**（以前写「加第一个受邀作者之前」的都归到这里）

| 事 | 谁 |
|---|---|
| 新隐私政策与用户协议上线 | curryxu主页，主人看原文 |
| `add-profile-review-admin`：单独审资料的页面已经上线（否则作者只改笔名或简介会一直等着） | curryxu主页；协调者 2027-01-02 要求 |
| `add-profile-review-admin`：总后台的待办（`/internal/owner/todo`）给出等待通过的资料，现在固定是空的 | curryxu主页；协调者 2027-01-02 要求 |
| `add-writer-controls`：停写的页面已经上线，站长能停掉某个人 | 它的 worker；协调者 2027-01-02 要求 |
| `add-home-categories`（PR 59）上线（否则首页仍写着「这是 curry 的个人博客」） | 它的 worker，主人同意合并 |
| `add-profile-review` 上线（否则表单上「站长通过你的第一篇文章后，笔名、主页地址和简介会一起公开」不成立） | 它的 worker，主人同意合并 |
| 博客后台的审核页交回看到的资料上线（`add-profile-review` 里的那一条）。没有它，站长通不过任何文章 | `add-profile-review` |
| 主人看过上面的页面文字 | 主人，2027-01-02 已同意带 ‡ 的五处；其余各行由协调者定 |
| 守则定稿 | 主人，2027-01-01 已定 |
| `add-author-data-rights`、`add-post-reactions` 上线（注销时清掉账号编号，日志不带账号编号） | 各自的 worker，主人同意合并 |
| `add-author-bylines` 上线 | 已完成 |
| 本组其余各块上线，提醒邮件实收一次 | 各 worker；`deploy/deploy.sh infra` 由主人运行 |
| 旧版本任务全部换下，之后不再回滚到本组之前 | 协调者核对 |
| 用测试账号走一遍：开始、提交、退回、通过、停写、退出、注销 | 协调者，主人在场验收 |
| 下载被拒的网址不写原因（D24）。转回导出页来自 `fix-export-repeat-download`（PR 47）：它先合，由本块改 `_back_to_page`；本块先合，由它改 | 后合的一方 |
| 先打开作者资料开关，核对后再打开本开关 | 各一个 PR，主人同意 |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2、§5 | 整套由 GitHub 跑；权限与并发连真实 PostgreSQL | 否 |
| arch §3 分层 | 名单与停写在 `core/writers`，资料在 `content/authors` | 否 |
| arch §3 登记制 | 两处账号编号都随注销删除；导出由 `update-author-data-for-review` 补 | 否 |
| arch §3 每张表有 `created_at`、`updated_at` | `writing_stops` 没有 | **偏离**：停写时间就是唯一需要的时间，多一列就多存一个时间（协调者决定） |
| arch §3 迁移向前兼容 | 加一列一表 | 否 |
| arch §4 日志 | 不记账号编号，无新日志 | 否 |
| arch §7 角色与权限 | 站长不变；别人不要求两步验证 | **偏离并改基线**：人确认 |
| arch §8 发布 | 开关默认关，随应用栈参数走 | 否 |
| arch §10 | 见 proposal | 否 |
| docs/baseline/design.md §5–§8 | 显式 label、错误关联、焦点、320px、44×44 | 否 |
| docs/baseline/prod.md §2、§9 | 见上表 | **偏离并改基线**：人确认 |
| prod BR-1 / AC-1 | 公开仍只经审核 | 否 |
| prod BR-6 / AC-2 | 上表 | 否 |
| prod BR-7–BR-9 / AC-5 | 只看不存；退出与注销清除 | 否 |
| prod BR-11 / AC-4 | 200 个名额 | 否 |
| prod AC-3、AC-6 | 失败保留输入 | 否 |

| docs/sdd/sdd-standard.md §2 规模 | 19 条任务、7 个能力，超过拆分线 | **偏离**：任务书把退出页、订阅源与公开页面文字并进本块，各只改一两条需求（协调者决定，2027-01-02） |
| prod BR-13 / AC-7（PR 48，已合入） | 上面的文字表，中英文各有场景 | 否 |

## Risks / Trade-offs

- [站长通过或退回时正好在等一次停写] → 现在会答 429 `writer_leaving`「这位作者正在退出或注销」，主规格 `post-review`「站长处理时不久等」要求这种情况答 `review_busy`。本块没有任何入口能调 `stop_writing`，所以看不到；`add-blog-admin` 加按钮时 MUST 一并处理，并让调用方限定等锁时间（`limit_lock_waits`）—— Agent 自定，2027-01-02。
- [关开关要发一次版，不是点一下] → 出事先停写某个人或下线文章（后台即时生效）；要整站立即关，以后可以加后台按钮。
- [一个人注册很多账号] → 名额、等待审核上限、站长停写；挡不住有耐心的人。
- [回滚到本块之前] → 开关打开后不得回滚到 `add-post-review`、`add-author-data-rights`、`update-guest-post-display` 之前，写进 deploy/README。

## Migration Plan

只扩展。名单里已有的行 `guidelines_version` 为空（线上没有）。应用栈加参数 `OpenWritingEnabled`，默认 `false`，`release.sh` 显式传，`rollback.sh` 沿用现值。

## Test Strategy

| Scenario | 层 |
|---|---|
| 上面「谁能做什么」整张表 | 后端集成，参数化，遍历全部 `/admin/` 路由 |
| 开始写作、只看不存、名额、停写、导出与退出、注销同时到 | 后端集成；并发各一条，先证明去掉锁会失败 |
| 开关参数 | 部署离线检查 |
| 表单、提示、入口、守则两种语言 | Vitest |
| 首页 → 登录 → 开始 → 写 → 提交；320px、键盘、axe；开启时公开页面不说博客是某一个人的 | Playwright |
| 退出的四种 403 与 200、401、断网、500 | Vitest，先证明现在的代码误报；后端集成核对四种身份真的得到这四种答复 |
| 订阅源文字、条目编号与网址不变 | 后端集成 |
| 守则逐字等于定稿 | Vitest，定稿另存一份作比对用 |

## Open Questions

无。

## 规划评审与批准

2027-01-01 由没参与的新上下文只读评审两轮（`01111e33`、`2f8e1527`），都没有严重问题。第一轮 5 条一般问题已改；第二轮逐对推演了开始写作、停写、退出、注销、站长通过的锁次序，没有死锁，一条一般问题（停掉没有名单行的账号）已改。

批准依据见 `openspec/changes/add-post-review/design.md` 的 Context。主人同意的是：登录就能写、不要求两步验证、站长仍要、首页「写文章」。200 个名额是协调者决定，主人还没看过；24 小时最多开始 3 次等标「Agent 自定」的，主人没有单独看过。守则文字由主人定稿。

**2027-01-02 实施前修订**（评审之后；来源见各条）：按合入后的代码与任务书补了 D6b、D16–D22、页面文字表、`author-data`、`author-profile`、`feeds`、`post-listing` 四份增量（`post-listing` 后来去掉，见 D18）；首页入口改为在 `add-write-entry` 上改，原 `open-writing` 里的同名需求移到 `post-authoring`；`identify` 不再对站长以外的人要求两步验证，所以「请求体先收完再处理」跟着改一句。主人的原话：2027-01-01 早上「别的登录的用户可以写自己的文章……他们写完只能等待我审核之后才能发布」「不是说邀请谁来写作，是自己登录了就能写。只是发布必须经过我的审核才能让其他人看到」；「如果审核通过了，也可以在一个地方让别人看到我写的文章，不是说只能看到自己写的文章」；「可以，开始写代码」。守则：主人 2027-01-01「可以，都照这样写」。

**2027-01-02 与 main 对齐**（合入 PR 48、49、53、59 之后；冲突时以 main 和代码为准）：逐条比对了六份增量里全部 MODIFIED 需求与现在的主规格，只有一条会盖掉别人的改动——`post-authoring`「写文章入口的版式」，main 的「分类」（来自 `add-home-categories`，PR 59）在增量里还是「作者卡片」，已以 main 的正文为底重写，只留下本块加的开关前提。`open-writing`「开放后不说博客是某一个人的」写明首页没有介绍（`post-listing`，PR 59）和页面说明（`seo-metadata`，PR 49）不看本开关。基线在 main 现有文字上改，PR 48 加的 BR-13、AC-7 与 PR 59 改的能力地图都保留。「导出自己的内容」等 PR 47 合入后还要再比对一次（tasks 3.9）。
