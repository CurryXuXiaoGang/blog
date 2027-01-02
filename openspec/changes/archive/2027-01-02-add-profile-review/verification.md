# Verification: add-profile-review

## Implementation Evidence

时间：2027-01-02。代码的最后一个提交：`84f8bef2`。下面「最终检查」的命令都在这个提交上跑。

### 范围

做了 plan 的 Task 1–7，和 Task 8 里改文档、记证据的部分。**没做**：Task 9 / tasks 3.5（博客后台审核页，另行处理）、tasks 3.4（整套检查）、合并 main、推送、开 PR。

`make check` 与 `make e2e` 整套由 GitHub 在 PR 上跑，**还没有跑**。

### 提交

| 提交 | 内容 |
|---|---|
| `3b27d633`、`ed79d69c` | 四列与索引、拒绝看不见的笔名；迁移测试改为在 head 上比对 |
| `d953ecac` | 保留名与形近字母 |
| `b61cafc8` | 没有已发布文章的作者主页 404 |
| `6061f084` | 别人改资料先等待，限次数 |
| `1ca481ce`、`53e55094` | 通过文章时一起通过资料；没有资料行答 409 `profile_missing` |
| `c4bf316a` | 单独列出、通过、退回资料 |
| `138c2e72` | 资料页与编辑页的说明 |
| `b3f9401d` | 能力地图与提醒说明 |
| `c6ab1318`、`84f8bef2` | 最终评审后的小修 |

### 最终检查

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/unit` 加 author_profiles、author_public_fields、profile_proposals、profile_reviews、review_{decide,read,privacy,while_busy,author_left}、migrations | 1497 passed |
| `uv run pytest` review_{locks,submit,off_list,account_deleted,schema}、admin_{access,publish,ownership}、author_{leave,export}、account_events、owner_stats、credential_privacy、request_bodies | 563 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过（252 个文件） |
| `pnpm --dir apps/web exec vitest run --maxWorkers=2` | 93 个文件，3621 passed |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check .` | 通过 |
| `make api-contract` | PASSED |
| `openspec validate add-profile-review --strict` | valid |
| `make e2e SCREENSHOTS=1`，只跑 profile-review、authors、write-review 三个文件 | 44 passed |

后端命令都带 `-o faulthandler_timeout=150 -o faulthandler_exit_on_timeout=true`。没有跑其余的后端集成测试和其余的端到端用例。

端到端之前试过一次（33 passed、11 failed），不算数：从第一条用例起 postgres 就没在运行，跑完时同一组端口上是另一个工作区的环境。那次收尾按共用的名字删掉了容器和数据卷，另一个工作区当时的运行可能被打断（从日志推断，未核实）。

### 截图

16 张都拍了并打开看过：资料页的等待、被退回、还没公开过三种和编辑页，中英文各一套，390 与 1280 宽，内容是示例。没有横向溢出，界面文字没有漏翻。存在工作区的 `.superpowers/shots/`，不入库。两处观察没有处理：390 宽编辑页的整页截图里固定操作条盖住一部分表单；英文编辑页正文框上方比中文多约 60px 空白，原因没查。

### Scenario → 测试

`be/` 指 `apps/api/tests/`，`web/` 指 `apps/web/`。

| Requirement / Scenario | 测试 |
|---|---|
| 作者公开资料 / 公开接口不带账号信息 | be `test_作者公开资料__公开接口不带账号信息`（含逐出口版） |
| 作者公开资料 / 站长的初始资料 | be `test_作者公开资料__站长的初始资料` |
| 作者公开资料 / 改了还没通过 | be `test_作者公开资料__改了还没通过_每个公开出口都是旧的` |
| 作者主页 / 只列本人已发布的文章 | be `test_作者主页__只列本人已发布的文章`；web 同名 Vitest |
| 作者主页 / 还没有已发布文章 | be `test_作者主页__还没有已发布文章`；Vitest 两条；e2e `authors.spec.ts` |
| 作者主页 / 不存在的地址与超出页数 | be `test_作者主页__不存在`；Vitest「超出页数」「不存在的地址」 |
| 作者主页 / 读取失败 | Vitest「读取失败时不给规范地址」；e2e「读取失败」 |
| 作者主页 / 第一篇通过与最后一篇下线 | be `test_作者主页__第一篇通过与最后一篇下线` |
| 维护自己的资料 / 改笔名 | be `test_维护自己的资料__改笔名`、`__改笔名后保存为等待通过`、`test_单独审笔名和简介__通过` |
| 维护自己的资料 / 重名与保留名 | be `test_维护自己的资料__重名与保留名及不合格内容` |
| 维护自己的资料 / 未登录与无权 | be `test_维护自己的资料__未登录与无权` |
| 维护自己的资料 / 站长改自己的 | be `test_维护自己的资料__站长改自己的资料` |
| 维护自己的资料 / 看不见的笔名、常见的名字都能用 | be 单元与集成的同名测试 |
| 维护自己的资料 / 笔名正被别人公开使用、等待通过 | be `test_不能冒用的笔名__两人同时存同一个笔名恰有一个成功`、`__笔名正被别人等待通过_退回后放开` |
| 编辑页说明署名 / 四个场景 | web `Editor.test.tsx`、`Editor.review.test.tsx`「编辑页说明署名 / …」 |
| 不能冒用的笔名 / 六个场景 | be 单元与集成 `test_不能冒用的笔名__…` |
| 资料页写明公开了没有 / 五个场景 | web `ProfileForm` 的 Vitest；e2e `profile-review.spec.ts` |
| 文章带着新笔名一起审 / 六个场景 | be `test_文章带着新笔名一起审__…`；「通过时没说」见 `__通过时没说看到的是哪一份` |
| 单独审笔名和简介 / 五个场景 | be `test_单独审笔名和简介__…` |
| 退回笔名和简介 / 两个场景 | be `test_退回笔名和简介__…` |
| 资料修改的次数 / 两个场景 | be `test_资料修改的次数__第11次`、`__改回原来的_四列清空`；Vitest「第 11 次」 |
| 审核时不露账号 / 两个场景 | be `test_审核时不露账号__…` |
| 提示混用字母的笔名 / 两个场景 | be 单元与集成 `test_提示混用字母的笔名…` |
| 退出与注销时删除没通过的资料 / 两个场景 | be `test_退出与注销时删除没通过的资料__…` |
| 审核页写明会一起公开的资料 / 五个场景 | web `blog-admin/Review.test.tsx`「审核页写明会一起公开的资料」、`language.test.tsx`、`authored.test.tsx`；e2e `blog-admin.spec.ts` 同名两条 |

### 反证

| 临时改动 | 结果（都已复原） |
|---|---|
| 公开署名改读 `proposed_name` | 出口测试按断言失败，首页、标签、归档、按作者、文章页出现新笔名 |
| 去掉同一人并发保存时的带锁重试 | 对应用例失败（200 而不是 400） |
| 通过文章时不锁资料行 | 4 个「改资料与通过同时到达」里 3 个失败 |
| 单独审资料时不锁资料行 | 4 个并发用例失败 |
| 站长改笔名不拿 `pen-names`；笔名没变也比 | 互换笔名、只改简介的用例各自失败 |

### 基线自检

| 条款 | 依据 |
|---|---|
| arch §3 分层 | `tests/unit/test_layering.py` 通过；SQL 只在 `repositories` |
| arch §3 迁移 | 只新增 `0020`，四个可空列与一个部分唯一索引；升降级往返有测试 |
| arch §3 对外标识、分页 | 用资料的随机编号，只放请求正文；列表分页同待审核列表 |
| arch §4 日志 | 只多一行固定的 `review_submitted`，不带笔名、简介、原因、编号 |
| arch §7 权限 | 三个新接口走站长守卫，身份与请求方法的现有测试覆盖到它们 |
| design 基线 §5–§9 | 状态带文字、读屏可读；e2e 覆盖键盘、320px、axe（只跑了浅色） |
| 依赖 | 没有新增 |

### 实施中定下、规划原来没写的

见 design 的 D19–D22、D27、D28、D30，以及 D11、D12 里标「Agent 自定」的补充。

### 合并与 Task 9（2027-01-02 早上，代码提交 `76ac199e`）

上面「范围」里写没做的合并 main 与 Task 9，在这里补做。先合 `origin/main`（PR 49、53），再合 `origin/feature/add-blog-admin-web`（PR 58，`4197622d`，还没有合进 main）。9 个文件有冲突：4 个是生成的，重新生成；其余两边的内容都留下，等锁和清洗原因的函数用 PR 58 抽出来的那一份。

PR 58 的测试有 5 条因为通过时没带看到的资料而失败，补上作者资料和 `profileSeen`，断言没有改。「列出全部」的测试有 3 条失败：`profile_rate` 没登记，`profile-reviews` 没列进只给站长的地址；看清守的是什么以后加进名单，比法没有放宽。这两处在只跑本块的文件时没有发现。

| 命令（在 `76ac199e` 的代码上） | 结果 |
|---|---|
| `uv run pytest tests/unit` | 1153 passed |
| `uv run pytest` review_{read,decide,while_busy}、site_admin_posts、profile_reviews、admin_access、owner_stats、author_and_reader | 第一次 393 passed、8 failed（原因见上）；改后重跑 review_read、site_admin_posts、author_and_reader：109 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过（258 个文件） |
| `pnpm --dir apps/web exec vitest run --maxWorkers=2` | 102 个文件，4110 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check .`、`make api-contract` | 通过 |
| `make e2e SCREENSHOTS=1`，只跑 blog-admin、profile-review、write-review、admin-hidden | 41 passed |
| `openspec validate --all --strict` | 25 passed |

合并 PR 58 之前，在只合了 main 的代码（`a78309bf`）上跑过：本块与「列出全部」的 12 个集成测试文件 495 passed，Vitest 3689 passed，单元测试 1153 passed。

先看到失败：Task 9 的 Vitest 在改页面之前 28 failed、400 passed，都因为页面还没有这一块、接口还没带 `profileSeen`。两条端到端是页面写好以后才第一次跑的，没有看到过它们失败；同样的行为由上面的 Vitest 先失败过。

截图另有 4 张：`review-page-profile-{zh,en}-{390,1280}.png`，打开看过，没有溢出和漏翻。

推送以后（`7b1fcf01` 之后）补了一处：「‼️ ⁉️ ℹ️ 〰️ 〽️」也是单个表情，原来会被拒绝，和「单个表情不能误伤」不符。新测试改代码前 5 failed，改后 `test_pen_names.py` 与 `test_reasons_registered.py` 183 passed。

### 独立复查以后的修改（2027-01-02 上午，改的是 `8d5988b1`）

`8d5988b1` 上 GitHub 的 make-check、e2e、security、check 都通过。独立复查没有严重问题，按协调者列的 8 处修改，来源和取舍见 design 的 D32–D35。

| 改了什么 | 先失败的测试 |
|---|---|
| 「ı 加点」「i 加点」当成 i；48 个像点和横线的字逐个分清 | `test_pen_names.py` 77 failed（连同下一行） |
| 少见文字的提示，接口字段 `uncommonLetters` | 同上；集成 6 条失败 |
| 文章全下线以后不写「现在公开的是」 | `test_审核页写明会一起公开的资料__文章全下线时不说现在公开的是什么` |
| 旧后端的答复没有资料这一项时页面照常；英文一律叫 author；混用字母那句的后半 | Vitest 10 failed |
| 原因和按钮之间留 16px | 只有端到端能量，没有先看到失败 |
| `confusables.py` 文件头写明「⻑→長」是自己定的 | 文档，没有测试 |

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/unit` | 1258 passed |
| `uv run pytest` review_{decide,read,privacy}、profile_reviews、profile_proposals、author_profiles | 307 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .`、`make api-contract` | 通过 |
| `pnpm --dir apps/web exec vitest run --maxWorkers=2` | 4120 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check .` | 通过 |
| `make e2e`，只跑 post-quality | 7 passed；文章页首屏脚本 153064 字节，和改之前一样 |

推送以后又合了一次 `origin/main`（`ae956957`，PR 47、50、51），因为 `main.py` 的一行导入冲突，GitHub 不跑检查。两边的导入都留下。合并后的代码上：后端单元 1288 passed；author_and_reader、admin_access、author_leave、author_export、migrations、profile_proposals、profile_reviews 319 passed；Vitest 4148 passed；类型、格式通过。

再合 `cf722aa4`（PR 52，含 main、PR 56、57、58、59、60、61 与中英文字表的检查）。冲突只在生成的客户端，重新生成；迁移仍是 `0020`。新加的文字都在 `blog-admin/messages.ts` 与 `post-authoring/messages.ts`，两份已在字表检查的名单里，没有新的字表文件。

| 命令（合并后的代码） | 结果 |
|---|---|
| Vitest 全部 | 109 个文件，3980 passed（含 `message-tables.test.ts`） |
| 后端 16 个集成测试文件 | 640 passed、3 failed：PR 59、60 带来的三条在通过文章时没有资料、没带 `profileSeen`。补上，断言没有改；两个文件重跑 73 passed |
| `make e2e`，blog-admin、profile-review、post-quality | 34 passed、1 failed：「还没有填笔名」和按钮之间实际是 0px，写作页的样式盖过了它。改好后 blog-admin 重跑 20 passed |
| 文章页首屏脚本 | 152903 字节，上限 153600 |
| 类型、lint、格式、接口契约 | 通过 |

审核页的截图重拍了 8 张：`review-page-profile-{zh,en}-{390,1280}.png`、`review-page-uncommon-{zh,en}-{390,1280}.png`。

### 留给人处理的

- 没有资料行的作者自己也建不了资料（`add-open-writing` 之前），「填好以后才能通过」在那之前做不到。
- 「周末」与「周未」按 D11 算同一个名字。

## OpenSpec Verify

时间：2027-01-02 08:30 +0800。对象：8d5988b1，只看 4197622d 之后本块自己的部分。新上下文：是（复查者没参与实现）。PR 58 还没有进 main，所以先不归档。

结论：**CRITICAL 0、WARNING 2、SUGGESTION 5。** 没有发现没通过的资料公开出去，也没有发现站长会通过没看过的资料。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 13/13。3.4 由复查者勾选，依据是下面 GitHub 的结果 |
| 正确性 | 增量规格的需求都有实现；「不能冒用的笔名」有两处漏拦，见 WARNING |
| 一致性 | 符合 design 的决定 |

### WARNING

- **W1 字母 i 上多一个点就绕过保留名和重名。** `app/content/authors/names.py:47`。把 admin 里的 i 换成「ı」（U+0131）加组合点 U+0307，看起来还是 admin，能保存，也没有混用字母的提示。实际试过：作者甲公开着「Lin…」，作者乙用这种写法存同一个名字，通过以后两个一起公开。建议：比较之前把「ı 加点」「i 加点」都当成 i；在内存里试过这个改法，能拦住，「İbrahim」「Işık」「Ismail」不受影响。
  处理：已改（1b68ce1d），见第二轮。
- **W2 有些点和横线没有忽略。** `names.py:37-39`。规格写「忽略空格、点、横线和下划线」，但中间夹 U+2E31、U+A78F、U+2500 这类字符的保留名能保存，也没有提示；按官方表查，这样的字符有 48 个，其中「一」「ー」这类本来就是文字，不该忽略。建议：补上看着就是点或横线的那些。
  处理：已改（1b68ce1d），见第二轮。

### SUGGESTION

- S1 整个名字都用少见文字（傈僳、切罗基等）或小型大写字母时，可以拼出像 curry 的样子，没有提示。建议在审核页加一句提示，见报告。处理：已改，见第二轮。
- S2 作者的文章全部下线以后，审核详情仍给出 `current`，审核页会写「现在公开的是「…」」，其实读者什么都看不到。`authors/service.py:310`。处理：已改，见第二轮。
- S3 `PublishedProfile.tsx:10` 的 `isPublishedToo` 只防 null。发布的那几分钟里，新页面若读到旧后端的答复（没有 `profile`），整页打不开；刷新能恢复。处理：已改，见第二轮。
- S4 作者没有资料时，那句原因紧贴着下面的按钮，没有间距。处理：已改，见第二轮。
- S5 英文里同一个人有时叫 writer，有时叫 author；混用字母的第二句不够自然。处理：已改，见第二轮。

### 实际试过的

- **出口**：等待、被退回时，55 个请求（接口、网页、页面内跳转用的数据、订阅源、站点地图、搜索、分享图地址）里都没有新笔名、新简介和退回原因；通过以后同样的找法在 17 个里找到，旧的一个也找不到。
- **看到的那一份**：`profileSeen` 缺、空、旧、别人的、大小写不同都被拒绝，文章不公开。同时到达 36 轮，没有一次公开了没看过的资料。三个通过同时到，每次只有一个成功。
- **主页**：没有公开文章的作者，和不存在的地址状态、正文一致，响应头除 `date`、`etag`、`content-length` 外一致；耗时交错量了 1500 对（接口）和 300 对（网页），分不出来。最后一篇下线后回到 404。
- **抢名**：已公开、等待中、没公开过三种都拦得住；同时存 10 轮，每次一成一败；绕过代码直接写数据库，也被两个唯一索引拦下（只拦大小写不同的同名，形近的靠锁和代码）。
- **别人访问审核接口**：读者、作者、停用的作者，十种方法和地址都和不存在的一样。没登录是 401，和文章审核相同（已接受的 D15）。
- **迁移**：站长那一行在升级、退回、再升级后逐字相同。旧版本在新数据库上读、改资料、退出都正常。
- **只有站长有资料时**：作者、文章、搜索、订阅源、站点地图 8 个接口的答复，与 main 的版本逐字节相同（`date` 不比）。
- **次数**：第 11 次是 429；存不成的和内容相同的不算；站长不限。
- **退出**：两种方式之后，全部数据表里都找不到那个笔名、简介和原因。注销看的是已有测试。
- **日志**：3634 行里没有笔名、简介、原因、资料编号、账号和令牌；提醒那一行的文字和原来一样。
- **页面**：中英文、390 与 1280 宽各看一遍，没有横向滚动；英文界面没有漏翻。
- **形近表与许可证**：291 行与官方 18.0.0 版逐行相同，没有多收漏收；另外 8 行里 7 行相同，`⻑→長` 是自定的。许可证与官网逐字节相同。

### 改坏试验

- 后端 26 处，网页 15 处，在副本里改。40 处有测试失败。「查重时不拿锁」单独去掉一处没有失败，因为调用的地方已经先拿过；五处都去掉后 7 个失败。
- 审核页两条端到端：改成「通过时不用页面上那一份」「确认框写旧笔名」后，两条各自在对应的断言上失败。

### 检查

- GitHub，8d5988b1：`make check` 后端 3119 条、网页 4110 条；`make e2e` 766 过、10 跳过；security、sdd-check 通过。文章页首屏脚本 153064 字节，上限 153600。

### 没有验证的

真手机、真实的登录服务、线上环境、Firefox；合入 main 之后的结果。

## OpenSpec Verify

第二轮。时间：2027-01-02 11:10 +0800。对象：fe58d99b，只看 1b68ce1d（按复查改的八处）和 d85cf84e（间距与三条测试的修正），再加复查者补的一行测试。新上下文：否，和第一轮是同一个复查者，没有参与实现。

结论：**CRITICAL 0、WARNING 0、SUGGESTION 1。可以归档。**

### 第一轮的问题

| 问题 | 结果 |
|---|---|
| W1 字母 i 上多一个点 | 已改。「ı 加点」「i 加点」和西里尔、希腊、全角、数学字母的同类写法都被拒绝 |
| W2 点和横线没有忽略 | 已改。官方表里的 48 个逐个分清：35 个忽略，2 个阿拉伯文的零看上下文，11 个是文字、不忽略 |
| S1 少见文字没有提示 | 已改。傈僳、切罗基、小型大写、方框和圆圈里的字母都有提示，不影响通过 |
| S2 文章全下线仍写「现在公开的是」 | 已改 |
| S3 读到旧后端的答复时整页打不开 | 已改。页面照常，写明网站正在更新，先不能通过 |
| S4 原因贴着按钮 | 已改，浏览器量到 16px |
| S5 英文用词 | 已改，一律用 author；混用字母那句也改了 |

### 这一轮发现的

- **圆圈里的字母没有测试管着**（WARNING，已处理）：去掉 `names.py` 里的那条规则，281 条测试仍全部通过。复查者补了一行测试，改坏后失败 —— 协调者同意由复查者补，2027-01-02。
- SUGGESTION：在「ı」上用少见的 U+0358、U+1DF8 代替普通的点，仍能保存，也没有提示。处理：记录，不在这里改；站长审核时看得到名字。

### 实现者自己定的几样

- 圆圈里的字母算少见文字：合理。
- 两个旗帜字母算一面旗、不提示：合理；别的个数会提示。
- 阿拉伯文的零：名字里有别的阿拉伯文字时是数字，没有时当作点。试过的名字都分对了。
- 泰文、阿拉伯文、希伯来文等正常名字也会出现「少见的文字」提示，只提示不拦：协调者接受，2027-01-02。

### 实际试过的

- 第一轮的 70 多个冒名写法重跑，另加 29 个带点、零和旗帜的写法；正常名字没有新的误伤，两两不撞。
- 审核页四种情形（少见文字、没有资料、文章全下线、旧后端），中英文，390 与 1280 宽：文字都对，没有横向滚动，没有页面错误。
- 端到端 `blog-admin`、`profile-review` 24 条在本机通过。
- 改坏试验 12 处：11 处有测试失败，没失败的 1 处就是上面补了测试的那处。

### 检查

- GitHub，fe58d99b：`make check` 后端 3334 条、网页 3980 条；`make e2e` 832 过、10 跳过；security、sdd-check 通过。文章页首屏脚本 152903 字节，上限 153600。
- 合 PR 52 的 6b318fd6 没有冲突，文件内容和 fe58d99b 相同。之后只加了一行测试和 openspec 里的文件；`test_pen_names.py` 282 条通过。归档提交的整套结果以 GitHub 为准。
- 归档时没有合入 main 的 PR 54（cbd40484，打开点赞收藏开关）：协调者决定，2027-01-02，合了以后 GitHub 会判成冲突。试合没有冲突。

## Baseline Compliance

| 基线 | 结果 |
|---|---|
| prod BR-1、BR-7：没通过的不公开 | 符合，逐个出口试过 |
| prod BR-9、arch §4：日志和网址不带作者内容与编号 | 符合，搜过日志 |
| prod BR-11：次数上限 | 符合 |
| prod BR-13、AC-7：中英文都有 | 符合，新加的每一句两种语言都有测试 |
| arch §3：分层、迁移只加可空列、对外不用账号编号、列表分页 | 符合 |
| arch §7：只有站长能审 | 符合 |
| design.md §5–§9：状态带文字、读屏读得到、不横向滚动 | 符合 |

没有 design 里没写明的偏离。

## Human Acceptance

未做。

可以在手机上这样试（要有一个作者账号）：
1. 站长打开「我的主页」，和以前一样；改简介保存，主页马上变。
2. 作者打开「我的主页」，看到「会在第一篇文章通过时一起公开」。
3. 作者提交第一篇；站长在后台打开，看到「会一起公开的资料」，点通过。
4. 不登录打开作者主页，能看到笔名和简介。
5. 作者改笔名，页面写「等待站长通过」；不登录看到的还是旧的。
6. 作者再提交一篇，站长在审核页看到新旧两个笔名，通过后一起变。
7. 切到 English，把 2、3、5、6 再看一遍。
