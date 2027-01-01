# Verification: add-post-review

## Implementation Evidence

初稿，由实施会话写。测试都在本机跑，只跑受影响的部分；`make check` 与完整的 `make e2e` 由 GitHub 在 PR 上跑，还没有跑。

### 提交

| 提交 | 说明 |
|---|---|
| 55a00ce0 | docs(spec): approve add-post-review |
| 260b5ca8 | feat(api): add the table of posts waiting for review |
| 19512d51 | docs(spec): tick the review table of add-post-review |
| 08c1150b | docs(spec): merge two test tasks of add-post-review |
| 2a284ccb | feat(api): let writers submit a post for review and take it back |
| 40c66ca9 | docs(spec): correct what the site owner gets for submit and withdraw |
| 6e70a093 | docs(spec): ask who submits and whether anything changed first |
| 8c956cba | fix(api): ask who submits and whether anything changed first |
| 94df6a82 | docs(spec): tick submitting and its log line |
| 0e568059 | feat(api): keep a post as submitted while it waits for review |
| 1a2c97d0 | docs(spec): tick locking a post under review |
| ecb77b3d | chore: merge origin/main (add-post-reactions) into feature/add-post-review |
| a90b725a | docs(spec): cover likes and favorites in add-post-review |
| 9b803c83 | docs(spec): erase the reviews of a writer whose account is deleted |
| ff6c5eb8 | feat(api): erase the reviews of a deleted account |
| 4413fe37 | docs(spec): tick erasing the reviews of a deleted account |
| c78a931d | feat(api): let only the site owner publish directly |
| 2a79d844 | docs(spec): tick owner-only publishing and the submission limits |
| 410f4b73 | feat(api): show the site owner what waits for review |
| ba340713 | docs(spec): write down the answers of the review API |
| 380703ab | feat(api): publish exactly what the site owner approved |
| 11b442bb | refactor(api): tidy the review code after its reviews |
| f3f6f139 | docs(spec): tick approving and returning |
| b81f6cb0 | test(api): pin that nothing unreviewed is public |
| 5d1d4099 | test(api): close small gaps in the review decision tests |
| 127a7749 | docs(spec): count submissions from the first one of 24 hours |
| 7a5a7314 | test(api): count what a reader sees and fix the month in the privacy tests |
| 424c5852 | chore: merge origin/main (add-review-reminder) into feature/add-post-review |
| 51a52abd | test(deploy): require the exact log line of a submission |
| d705d027 | docs(deploy): say how many reminders one writer can cause |
| bbc88e1d | feat(web): submit posts for review from the editor |
| 36cb78dd | fix(web): keep other windows' text and let a waiting post go offline |
| 7c075290 | docs(spec): erase the reviews of a writer who leaves |
| 86b9d19f | fix(web): count a submission as done only once it was sent |
| 9324dbf6 | docs(spec): tick submitting from the editor |
| 6fc5bc47 | chore: merge origin/main (add-author-data-rights) into feature/add-post-review |
| a9bebb38 | docs(spec): show why a post was returned before it is submitted again |
| a1bc44da | feat(api): erase the reviews of a writer who leaves |
| 6c2ff08c | test(api): fail when overlapping requests wait for each other |
| 6f738e76 | docs(spec): record the order of locks and why a backend test hung |
| a3d8b562 | fix(api): forget the submission count of a writer who leaves |
| 3180a21c | docs(spec): hide the submissions of an account that is off the list |
| af3faa5e | docs(spec): tick erasing the reviews of a writer who leaves |
| 315d5e07 | feat(api): hide the submissions of an account that is off the list |
| a84fa51c | docs(spec): note how the list query starts from the reviews |
| e826cb33 | docs(spec): tick hiding the submissions of an account off the list |
| 994e97da | feat(web): show writers where their posts are in review |
| cfd3ccd0 | docs: add post-review to the capability map |
| eec61971 | fix(web): keep a waiting post's images locked and name changes made elsewhere |
| 2b96dc19 | feat(web): show why a post was returned before it is submitted again |
| 6c069458 | docs(spec): tick what writers see in the list and the editor |
| 08a7307c | fix(web): show this return's reason while two versions wait for a choice |
| f2e6774d | docs(spec): tell writers what submitting, withdrawing and discarding do |
| 3f25d3d9 | docs(spec): tick showing the reason first and record the evidence so far |
| 2dc3335c | docs(spec): note how long the site owner may wait for a leaving writer |
| 67dbb75e | feat(web): tell writers what submitting, withdrawing and discarding do |

合并 main 三次：ecb77b3d（点赞、收藏、读者数据）、424c5852（待审核提醒）、6fc5bc47（作者数据）。迁移最后是 0017，接在 0016（作者数据）后面，只有一个头。6fc5bc47 之前有 58 项 main 的测试失败，原因都是作者不能再直接发布，或者「有账号的表」多了 `post_reviews`；用例没有去掉，断言没有放宽，改动经评审逐项核对。

### 检查

| 内容 | 提交 | 命令（后端在 `apps/api`，都带卡住就退出的两个选项） | 结果 |
|---|---|---|---|
| 全部集成测试，按组分开跑 | a1bc44da | `uv run pytest tests/integration/…` | 1495 passed，另外四个文件见下面 |
| 单元测试 | a1bc44da | `uv run pytest tests/unit` | 968 passed |
| 用到 `overlapped` 的 15 个文件 | 6c2ff08c | 同上，分两组 | 306 passed；336 passed |
| 退出后清掉提交次数 | a3d8b562 | `test_author_leave.py test_account_events.py` | 132 passed |
| 不在名单里的作者 | 315d5e07 | 所有 `test_review_*` 与 `test_author_leave.py` | 353 passed |
| 类型与格式 | 315d5e07 | `uv run mypy .`、`uv run ruff check .`、`uv run ruff format --check .` | 通过 |
| 接口客户端与后端一致 | a1bc44da | `make api-contract` | 通过 |
| 部署模板 | 51a52abd | `deploy/tests/assert_templates.py` | 63 passed，改前改后相同 |
| 写作页的单元与组件测试 | 994e97da | `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring src/app` | 2768 passed |
| 前端类型与格式 | 994e97da | `tsc --noEmit`、`eslint .`、`prettier --check .` | 通过 |
| 端到端：会打开写作页的全部文件 | 994e97da | `make e2e E2E_ARGS="…"` 分三次 | 119 passed、6 skipped；7 passed；128 passed |
| 写作页的单元与组件测试（Task 13） | 2b96dc19 | 同上 | 2801 passed |
| 端到端（Task 13） | 2b96dc19 | `make e2e E2E_ARGS="e2e/write-review.spec.ts e2e/write-images.spec.ts e2e/write-list.spec.ts"` | 38 passed，含真的开两个窗口的一条 |
| 两版冲突时显示这一次的原因 | 08a7307c | Vitest 同上；`make e2e` 跑 write-review、write-conflict | 2814 passed；17 passed |
| 写作页的单元与组件测试（最终代码） | 67dbb75e | 同上 | 2876 passed；tsc、eslint、prettier 通过 |
| 端到端（最终代码） | 67dbb75e | `make e2e` 跑 write-review、write-quota、authors、write-list | 45 passed |
| 端到端：其余会打开写作页的文件（最终代码） | 67dbb75e | `make e2e` 跑另外 15 个 write-* 与 author-data | 215 passed、6 skipped |
| 之前没跑的四个集成测试文件（最终代码） | 67dbb75e | `uv run pytest` 跑 cleanup_fixture、readyz、session_dependency、working_copy_schema | 11 passed |
| 单元测试、类型、格式、接口客户端（最终代码） | 67dbb75e | `uv run pytest tests/unit`、`mypy`、`ruff check`、`ruff format --check`、`make api-contract` | 968 passed，其余通过 |

跳过的 6 项是 `write-quality.spec.ts` 里仓库原有的截图用例，只在设了 `SCREENSHOTS` 时跑，本块没有改它。

### Scenario → 测试

后端测试在 `apps/api/tests/integration/`，测试名以 Requirement 名开头，表里只写后半段。缩写：S = `test_review_submit`，L = `test_review_locks`，D = `test_review_decide`，R = `test_review_read`，P = `test_review_privacy`，O = `test_review_off_list`，X = `test_review_author_left`，A = `test_review_account_deleted`，G = `test_agent_drafts`，B = `test_admin_publish`。网页测试在 `apps/web/src/features/post-authoring/`，端到端是 `apps/web/e2e/write-review.spec.ts`。

#### post-review

| Requirement / Scenario | 测试 |
|---|---|
| 提交审核 / 提交新文章 | S `提交新文章`、`同时提交两次只有一次`、`响应丢失后重发得到同一次提交` |
| 提交审核 / 缺字段 | S `缺字段` |
| 提交审核 / 地址已被用过 | S `地址已被用过` |
| 提交审核 / 没有修改与站长 | S `没有修改与站长`、`站长没写完的草稿也是同一个答复` |
| 提交的图片必须都在 / 先写编号后传图 | S `先写编号后传图`、`已删除的与别人的不算`、`尺寸写错的也不行` |
| 提交的图片必须都在 / 提交后删图 | D `提交后删图`、`通过与删图同时到达` |
| 图片编号不换内容 / 通过后再传同一编号 | P `通过后的每一步`（逐字节比较） |
| 图片编号不换内容 / 删除后再传与恢复 | P `通过后的每一步` |
| 图片编号不换内容 / 别人用同一编号 | P `通过后的每一步`；X `作者退出后由别人上传` |
| 等待审核时不能改 / 等待审核时保存 | L `等待审核时保存`、`放弃修改与删除`、`提交先到_同时到的改动被拒绝`、`保存先到_提交的只会是新内容`；Editor.review `写明要先撤回；输入框、标签、语言与图片都只读` |
| 等待审核时不能改 / 撤回后修改 | S `撤回后修改`；Editor.review `撤回并确认后可以修改` |
| 等待审核时不能改 / 重复撤回 | S `重复撤回`、`已退回的不能撤回且原因还在` |
| 等待审核时下线 / 下线后站长通过 | D `下线后站长通过`、`通过与下线同时到达`；L `下线成功并结束审核` |
| 等待审核时下线 / 下线后再公开 | L `下线后再公开` |
| 等待审核时下线 / 草稿等待审核时下线 | L `草稿等待审核时下线` |
| 待审核列表 / 列出两种提交 | R `列出两种提交`、`分页与同一时刻的次序` |
| 待审核列表 / 没有待审核 | R `没有待审核` |
| 不在名单里的作者 / 移出名单再加回 | O `移出名单再加回` |
| 不在名单里的作者 / 藏起一条后的分页 | O `藏起一条后的分页` |
| 不在名单里的作者 / 名单还在就照常审核 | O `名单还在就照常审核_以后停写也不能藏` |
| 查看提交的那一版 / 读取图片 | R `读取图片` |
| 查看提交的那一版 / 撤回后读取 | R `撤回后读取` |
| 查看提交的那一版 / 退回后接着改 | R `退回后接着改`、`不是提交时的工作稿就读不到` |
| 通过的就是看到的那一版 / 看的时候作者改了 | D `看的时候作者改了`、`找到之后加锁之前变了`、`通过时保存` |
| 通过的就是看到的那一版 / 两个窗口同时审 | D `两个窗口同时审`、`同时通过两次只有一次` |
| 通过的就是看到的那一版 / 通过与撤回同时到达 | D `通过与撤回同时到达`、`通过与撤回修改再提交同时到达` |
| 作者退出写作时删除审核记录 / 退出后通过 | X `退出后通过` |
| 作者退出写作时删除审核记录 / 修改在等待审核时保留并匿名 | X `修改在等待审核时退出` |
| 作者退出写作时删除审核记录 / 退出与通过或提交同时到达 | X `退出与站长处理同时到达`、`退出与提交同时到达` |
| 作者注销时删除审核记录 / 注销后通过 | D `注销后通过`；A `已注销标记被清掉以后仍没有记录` |
| 作者注销时删除审核记录 / 注销后用旧令牌 | A `注销后用旧令牌` |
| 作者注销时删除审核记录 / 注销与提交同时到达 | A `注销与提交同时到达`；D `注销与站长处理同时到达` |
| 通过并发布 / 通过新文章 | D `通过新文章` |
| 通过并发布 / 通过修改 | D `通过修改`、`首次发布时间在第二次通过后不变`、`旧地址仍指向这篇` |
| 通过并发布 / 地址被占用 | D `地址被占用`、`与站长用同一地址发布同时到达` |
| 退回并写原因 / 退回后再提交 | D `退回后再提交`、`只留最近一次` |
| 退回并写原因 / 空原因 | D `空原因`、`500字不算首尾空白` |
| 退回并写原因 / 别人看不到原因 | D `别人看不到原因`、`太长的原因不回显也不进日志` |
| 再次提交前先看到退回原因 / 另一个窗口不知道被退回 | Editor.review `没有提交，显示原因并把焦点移过去；再点一次就提交`、`改了正文：先存上…`；端到端 `两个窗口：旧窗口只看过第一次的原因…` |
| 再次提交前先看到退回原因 / 又被退回一次 | Editor.review `只看过第一次的原因：不提交，显示第二次的`；同一条端到端 |
| 再次提交前先看到退回原因 / 读不到最新状态 | Editor.review `没有提交，写提交失败的原因，内容都在`；saveController 同名用例 |
| 再次提交前先看到退回原因 / 别处已经提交、通过、下线或放弃修改 | 见下面 D19 的表 |
| 审核接口只对站长开放 / 各种身份 | R `各种身份`；test_admin_access `没配置站长时谁都一样`、`不查作者名单`、`写请求的检查次序` |
| 审核接口只对站长开放 / 猜编号 | R `各种身份`、`别的请求方法也像没有这个地址` |
| 没通过的内容不公开 / 新文章等待审核或被退回 | P `新文章等待审核或被退回` |
| 没通过的内容不公开 / 收藏过的文章下线后再提交 | P `收藏过的文章下线后再提交` |
| 没通过的内容不公开 / 已发布的文章改过 | P `已发布的文章改过`；每个公开接口都查到：P `每个公开接口都在出口表里` |
| 提交次数上限 / 第四篇 | S `第四篇`、`被退回的和别人的不占位置` |
| 提交次数上限 / 反复撤回再提交 | S `反复撤回再提交`、`因别的原因没成功的不计次数` |
| 提交留下一行记录 / 提交成功 | S `提交成功`；`deploy/tests/assert_templates.py` 的 `test_review_log_wording` |
| 提交留下一行记录 / 提交失败 | S `提交失败`、`数据库没有提交成功时不记` |
| 代存的草稿不进审核 / 代存后发布 | G `代存后发布` |
| 代存的草稿不进审核 / 作者碰不到代存草稿 | G `作者碰不到代存草稿` |

#### post-authoring

| Requirement / Scenario | 测试 |
|---|---|
| 发布与更新 / 首次发布草稿 | B `首次发布草稿` |
| 发布与更新 / 缺字段不能发布 | B `缺字段不能发布` |
| 发布与更新 / 更新已发布文章 | B `更新已发布文章__发布修改后更新时间变晚` |
| 发布与更新 / 下线后再发布 | B `下线后再发布` |
| 发布与更新 / 站长以外的作者直接发布 | B `站长以外的作者直接发布`、`…_答复不透露文章的情况` |
| 文章管理列表 / 三种状态、审核状态、超过一页 | PostTable `三种状态`、`审核状态`、`超过一页`；端到端 `提交、撤回、退回、再提交、通过` |
| 文章管理列表 / 只列自己的 | test_admin_ownership `只列自己的` |
| 按文章状态提供操作 / 已发布文章保存后读者看不到 | Editor.review `提示站长通过后才换`；端到端 `已发布文章的修改在等待审核…` |
| 按文章状态提供操作 / 没有修改时 | Actions.review `其他作者：「提交审核」「放弃修改」不可用，原因不提更新`；站长：ownerPages `站长的编辑页：已发布` |
| 按文章状态提供操作 / 其他作者的草稿 | Editor.review `草稿 / 新文章：有「提交审核」「预览」「保存草稿」，没有「发布」` |
| 按文章状态提供操作 / 等待审核时 | Editor.review `写明要先撤回…`、`撤回并确认后可以修改`；端到端 `只用键盘提交与撤回` |
| 按文章状态提供操作 / 被退回后 | Editor.review `上方写「需要修改」与原因…`、`保存修改不去掉原因` |
| 按文章状态提供操作 / 其他作者的确认框 | confirmText `其他作者的确认框 / …`；Editor.review `修改被退回：提交写原因会删掉，放弃写原因一起删掉`；端到端 write-review |
| 写作页显示我的额度 / 等待审核到上限 | QuotaCard `等待审核到上限`（8、10、11 篇与英文）；端到端 `write-quota.spec.ts` |
| 写作页显示我的额度 / 显示与提示、额度读取失败 | QuotaCard 同名用例；端到端 `write-quota.spec.ts` |

#### author-profile

| Requirement / Scenario | 测试 |
|---|---|
| 编辑页说明署名 / 打开编辑页 | 作者：Editor.review `写通过后署名与谁能看到；确认框写笔名，资料只读一次`，端到端 `authors.spec.ts`；站长：Editor.test 与 ownerPages 快照 |
| 编辑页说明署名 / 资料读不出来 | Editor.review `不写笔名一行，确认框仍写会署名` |

**点「提交审核」时，这个窗口还不知道的变化（design D19 的表）**，用例在 `Editor.review.test.tsx` 的「再次提交前先看到退回原因」里：

| 别处发生了什么 | 测试 |
|---|---|
| 被退回，这个窗口没显示过原因 | 见上表第一行 |
| 已经提交，内容相同 | `已经提交，内容相同：换成等待审核，不再提交，不说成这次提交的` |
| 已经提交，内容不同 | `已经提交，内容不同：…写明别处改过`、`…这里有没保存的字：都留着…` |
| 站长已经通过 | `已经通过：…不说已提交`、`已经通过，这里有没保存的字：…请作者选，没有提交` |
| 已下线 | `已下线：…`、`已下线，这里有没保存的字：…` |
| 已放弃修改 | `已放弃修改：…`、`已放弃修改，这里有没保存的字：…` |

站长的发布、下线，以及放弃修改和撤回都不多读一次：saveController `不多读一次：只有一个请求`。

站长的写作页没有变：改代码之前录了 18 份快照，改后相同；评审又拿旧代码单独核对过一次，也相同。

### 反证：去掉检查，测试会失败

每次只改一处，跑完改回，再核对产品代码没有留下改动。

**没通过的内容不公开**（跑 `test_review_privacy.py`，e1 另跑 `test_search_api.py`）

| 去掉或改坏什么 | 失败的测试 | 怎么失败 |
|---|---|---|
| `_published()` 不看状态 | 收藏过的文章下线后再提交 | 12 个公开位置出现旧内容 |
| 图片公开查询不看状态 | 同上 | 图片地址能打开 |
| 收藏列表不看状态 | 同上 | 收藏列表里有标题和地址 |
| 读者的数据导出不看状态 | 同上 | 导出里有标题和地址 |
| 搜索取内容时不看状态（e1） | test_search_api 取内容时已下线的文章跳过 | 多出一篇 |
| 作者主页的查询不看状态 | 收藏过的文章下线后再提交 | 作者被列出，数出 1 篇 |
| 点赞按任何地址找文章 | 同上 | 出现 200、204，应当全是 404 |
| 文章总数不看状态 | 同上 | 数出 3，应为 2 |
| 收藏总数不看状态 | 同上 | 数出 1，应为 0 |
| 同一编号再次上传时换掉原图 | 图片编号不换内容 | 公开的字节变了 |
| 删除后再上传时换掉原图 | 图片编号不换内容 | 得到 200，应为 409 |
| 订阅源的标题取自工作稿 | 已发布的文章改过 | 订阅源里有新标题 |
| 工作稿提到图片就公开图片 | 三种情况都失败 | 图片地址能打开 |
| 多一个公开接口 | 每个公开接口都在出口表里 | 多出 `GET /api/v1/latest` |

前七行只有「下线后再提交」会失败：从没通过的文章在公开表里没有行，已发布又改过的那一行仍是旧版，所以只有它靠状态挡住。另外两种由「取自工作稿」的两行证明抓得到。

**通过与退回**（`test_review_decide.py`）：去掉编号核对 2 项失败，去掉「等待审核」核对 1 项，去掉版本核对 2 项，通过时没删到记录也放行 1 项，不提交数据库 1 项，不核对图片 1 项，退回时没改到行也放行 1 项。去掉审核记录的行锁没有测试失败：删不到行的那一处检查也挡得住。

**审核读取与权限**：错误的请求方法回 405、先读正文再查权限、四个条件（等待审核、版本、作者、没删）、图片要被正文提到、同一时刻的次序，逐个去掉都有 1 到 3 项失败。

**退出与注销**：不删记录 30 项失败；通过与退回不拿名单行 6 项失败（真的死锁）；不换成 review_gone 12 项失败；没拿到排它锁就删 2 项失败。

**提交记录**：日志写成 `review submitted`、删掉、少一个字母、多带 `extra`，四种都让模板检查失败。

**不在名单里的作者**：旧代码会列出、计数并给出详情和图片；只在列表里藏、不在总数里藏，分页测试失败。

**作者看到的文字**：把给作者的 9 处文案换成站长的，18 项测试失败。

**再次提交前先看到退回原因**：在加这个功能之前的代码上，打开一篇草稿，在别处把它退回，再点一次「提交审核」。应当是「页面显示了原因，服务器上仍是 returned」，实际是「发出提交，服务器上的审核状态：pending」，原因从没显示过（1 failed）。

**给其他作者的文字**（Task 15）：新测试放到改之前的代码上，43 failed、831 passed。另外故意改坏三处，分别有 1、1、5 项失败。

### Task 9「先失败」的证明（2027-01-01 重跑）

`apps/web/src` 临时换成改动之前的 e826cb33，放上 994e97da 的七个测试文件与站长的快照；`isOwner.ts` 与 `ReviewNote.tsx` 那时还没有，放了什么都不做的空壳。跑完已还原。

`CI=1 pnpm --dir apps/web exec vitest run src/features/post-authoring/{Actions.review,Editor.review,PostTable,ReviewNote,ownerPages,confirmText,messages}.test`

```
Test Files  5 failed | 2 passed (7)
     Tests  67 failed | 693 passed (760)
失败的文件：Actions.review 42，Editor.review 12，confirmText 6，ReviewNote 5，PostTable 2
最多的原因：
  16  Unable to find an accessible element with the role "button" and name "提交审核"
  11  Unable to find an accessible element with the role "button" and name "撤回"
   4  TypeError: submitConfirm is not a function
   1  expected [ '发布', '保存草稿', '删除草稿' ] to deeply equal [ '提交审核', '保存草稿', '删除草稿' ]
```

没有失败的两个文件：ownerPages 是站长的快照，在旧代码上通过，说明站长的页面没有变；messages 的给作者的文字另有上面的反证（换成站长的文字，18 项失败）。

### 独立复查查出的几处（Task 16，2027-01-01）

W1、W2、S1、S2 已改，S3 写进 design 的风险（已知情况）。

| 内容 | 先失败 | 改好以后 |
|---|---|---|
| W2 存库失败不算一次（07fd1a34） | 4 项：存库失败两次以后只能再成功 8 次，第 9 次得到 429；计数器没有「还回去」 | `test_window_counter`、`test_review_submit` 62 passed；mypy、ruff 通过 |
| W1 确认框的笔名、S2 几点以后能再提交 | 10 项：没有资料或没读出来时仍写「会写着你的笔名」，有笔名时没写是哪个；次数用完只写「满 24 小时后恢复」 | `vitest run src/lib src/features/post-authoring src/app` 2881 passed；tsc、eslint、prettier 通过；`make e2e` 跑 write-review，13 passed |

- 「只剩一次时同时提交两篇」改之前就通过：上限由同一位作者的提交排队守住，这条是防以后改坏。
- write-review 的端到端原来用没有资料的作者，却断言写着「会写着你的笔名」，正好把 W1 的错当成对的。改成：有资料的写出「林一」；没有资料的不写，通过以后公开接口的 `author` 也是空。

### 与 PR 36、39、38 接在一起（Task 17，2027-01-01，只在本机，没有推送）

依次合入 a07f7e24（每天阅读总数）、dee882e6（别人文章的显示）、ef08d98b（别人的各种上限）。迁移改为 0019，接在 0018 后面，只有一个头。

**在 c007da29 上跑的整套**（排锁）

| 内容 | 命令 | 结果 |
|---|---|---|
| 后端整套 | `uv run pytest -v --durations=10`，带卡住 150 秒就退出的两个选项 | 2657 passed，11 分 13 秒，最慢的一条 15 秒 |
| 网页整套 | `pnpm --dir apps/web exec vitest run` | 3543 passed；站长的 18 份快照没有变 |
| 写作页端到端 | `make e2e` 跑全部 `write-*`、author-data、authors | 277 passed，6 skipped（仓库原有，设了 `SCREENSHOTS` 才跑） |
| 类型、格式、接口、模板 | mypy、ruff、tsc、eslint、prettier、`make api-contract`、`assert_templates.py` | 通过 |

没有跑：整套 `make e2e`、`make build`、镜像检查，交给 GitHub。

**先失败**
- 站长等锁的上限：图片真的卡在存储里、作者的退出或注销在等，站长通过与退回 4 项都一直等；工作稿行被占着的那条到 150 秒由 faulthandler 结束。
- 提交或撤回第一次没有回音、第二次得到「操作太快」：2 项，页面当成确定没做成。

**合并后第一次跑有 11 项没过**，都是 update-guest-limits 的测试不认识本块新加的表和接口：准备数据时没有审核记录（8 项）；审核接口对作者是 404，不计次数、也没有声明 429（2 项）；作者直接发布先得到 403（1 项，改用撤回）。用例没有减少；站长以外的人对审核接口仍逐个断言 404。

**改坏试验**（在临时副本里）：不设等锁上限 4 项失败；等不到时说成别的原因 4 项；存库失败不还次数 1 项；退出时不删审核记录 2 项。

### 与 main 接在一起（Task 18，2027-01-01）

先合 3b35bfda（PR 36、37、39、41、43），再合 ea6f24dd（PR 38、40）。迁移是 0019，接在 0018 后面，只有一个头；PR 37、40 没有带迁移。

**总后台的统计（PR 37）**：核对过，没通过的都不算，原来的查询不用改。新测试 `没通过的内容不公开__总后台的统计只算通过了的` 走完新文章、已发布又改过、下线后再提交三种情况，每种都经过提交、撤回、再提交、退回；三个接口里没有没通过的标题，篇数不变。逐个去掉三处「已发布」条件，都有测试失败。
`pending` 接上等待审核的提交时间（D23）：先看到 3 项失败（一直是空），改好后通过；逐个去掉「等待审核」「版本一样」「在名单里」三个条件，都有测试失败。

**PR 40 的接口**：下线文章上的点赞与收藏记录进了公开出口表，没通过的三种状态都查过，只有类型和时间；两个取消接口不看文章，登记为不透露文章的接口。

| 内容 | 提交 | 结果 |
|---|---|---|
| 后端单元测试 | dd815dd8 | 977 passed |
| 后端集成测试后一半文件 | dd815dd8 | 659 passed；前一半跑到一半，因为 main 又有新内容而停掉，没有失败 |
| 网页整套 | dd815dd8 | 3542 passed，1 failed，见下面 |
| 写作页端到端 | dd815dd8 | 没有跑到，交给 GitHub |
| 权限表、全部审核、迁移 | af5791b5 | 340 passed |
| 点赞收藏、读者、总后台、注销、退出、请求体 | af5791b5 | 418 passed |
| 网页：样式、点赞收藏、写作、`src/lib`、`/me` | af5791b5 | 2823 passed |
| 接口一致性、tsc、mypy、ruff、部署模板与工作流检查 | af5791b5 | 通过 |

**失败过的一项**：`src/styles/no-hardcoded-values.test.ts` 的「去掉下划线的地方只有清单里的几处」超过 5 秒上限。那时电脑的平均负载在 230 以上，整份网页测试用了 205 秒，平时不到 30 秒；没有断言失败，本块也没有改它。在 af5791b5 上单独随相关测试重跑，通过。

本机没有在最后的提交上跑整套，以 GitHub 的结果为准。

### 评审时误改过 `apps/web/node_modules`

2027-01-01 17:03，Task 9 的评审子代理在 `.superpowers/` 里放了一份旧代码核对站长的快照，把真的 `node_modules` 链接了进去；`pnpm exec` 自动安装时经这个链接改写了真的目录，31 个链接绕到了那份临时目录，仍然指向同样的包。当时写作页的 10 个端到端文件正在跑，结果是 128 项通过。测试结束后用 `pnpm --dir apps/web install --frozen-lockfile` 按锁文件装回，确认没有链接再经过临时目录，然后删掉它；之后 `tsc` 与 Vitest 2768 项通过。锁文件和仓库没有变。因此页面和端到端以 GitHub 上整套跑的结果为准。

### 基线自检

按 design.md 的 Baseline Compliance 核对，偏离只有那里写明的三处：站长的待审核查询不带 `user_id`；审核记录的导出由 ⑦ 接上；新表没有 `created_at`、`updated_at`（D13）。能力地图已加 `post-review`。

### 没有验证

- `make check` 与完整的 `make e2e`（任务 3.4），等 PR 上的 GitHub 检查；页面和端到端以它为准。
- 没有在真实的手机和读屏软件上试过，只有自动检查。
- 两种很少见的先后，评审读代码发现、没有实际跑过，都不会误提交、不丢字：前一次提交没有回音、随后那次读取也失败，再点一次时发现被退回，页面写「刚才没有提交」，指的是这一次点击，前一次可能已经送到；停下以后在别的窗口又提交并被退回，自动保存带回新的原因时，「刚才没有提交」那一句还留着。
- 两版内容要选、别处那一版又在等待审核时，页面写「要修改请先撤回」，选完以后才有「撤回」按钮。
- 停写还不存在，守着它的测试只试了「名单还在」的作者（D20）。
- 「站长读取之后、加锁之前，作者被手工移出名单」没有单独的测试；退出和注销走同一处拒绝，都有测试。
- 读最新状态和发出提交之间有很短的间隔；作者在别处的提交和站长的退回都正好落在这中间时，那次的原因没人看到。接口不变，接受（协调者决定，design 的风险里写明）。
- Task 13 的保存控制器用例是写完代码以后补的，没有先看到它们失败；主要的一条有上面的反证。

### 卡住的后端测试

**现象**：2027-01-01 约 14:46 起的一份后端测试（合并 804567f4 之后的第二组：test_migrations、test_agent_drafts、test_review_submit、test_review_account_deleted、test_review_decide、test_review_privacy）不再往前走，16:20 由实施会话停掉，结果作废。停的时候没有留下停在哪条测试的记录。停之前的数据库快照：注销通知在等作者名单行的排它锁；拿着这一行共享锁的事务停在 `idle in transaction`，没有在等锁。

**原因（已重现）**：是测试自己锁住自己，不是产品代码。`test_作者注销时删除审核记录__没有记录可删时不算通过` 的旧写法在站长「通过」的请求里等注销通知做完；合并后这个请求已经拿着名单行，注销要等这一行，请求又在等注销。其中一半的等待在 Python 里，数据库看不到环，死锁检测不会结束它。
- 重现：把旧写法（9324dbf6 的版本）放回合并后的代码，只跑这一条，上限 40 秒。结果同样卡住，数据库里是同样的两句 SQL，到 40 秒由 faulthandler 结束。
- 现在的写法直接删掉那一行，不再等另一个请求（6fc5bc47）。

**产品代码**：逐个核对了提交、撤回、保存、通过、退回、退出、注销通知等动作的加锁次序，表在 design D16。没有环，也没有哪个动作拿着锁等另一个请求。没有查出要改的产品代码。

**以后卡住会自己失败**：
- `tests/integration/overlap.py` 的 `overlapped` 加了 30 秒上限，超时就取消全部请求并失败（6c2ff08c）。
- 「通过、退回与注销」「通过、退回与退出」「提交与退出」「提交与注销」的两种先后都经过它。
- 证明：临时让「注销与通过同时到达」互相等，站长在前的那条在 30.12 秒失败，写着 `the requests wait for each other: not done after 30 seconds`；另一种先后照常通过。临时改动已去掉。
- 每条后端测试命令都带 `-o faulthandler_timeout=150 -o faulthandler_exit_on_timeout=true`。没有写进仓库的 pytest 配置。

**加上限后重跑**：全部 15 个用到 `overlapped` 的测试文件，分两组：306 passed；336 passed。没有失败，没有跳过。

**那一组有没有完整重跑过**：有。最终代码（a1bc44da）上六个文件都完整跑过并通过：test_migrations 16 项、test_agent_drafts 78 项、test_review_submit 44 项、test_review_account_deleted 19 项、test_review_decide 92 项、test_review_privacy 5 项，共 254 项。

**没查到的**：Task 4 有一次 1264 项跑了 37 分 22 秒。它最后全部通过，自己锁住自己的测试不会自己结束，所以不是同一个原因。真正的原因没有查到。

## OpenSpec Verify

### 第 1 轮：2027-01-01 19:23，提交 79bac375，新上下文（没有参与写代码的会话）

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 20/21 勾选（3.4 见 W3）；新增与修改的需求都找到实现；「每日发布上限」已经去掉 |
| 正确性 | 73 个场景都有对应的测试，名字不逐字相同的 6 个由同一需求下的多步测试覆盖 |
| 一致性 | D1–D21 与代码一致；D16 的表少写两处，见 S1 |

**CRITICAL 0，WARNING 3，SUGGESTION 3。** 没有找到任何一条路能让没通过的内容公开。

**WARNING**
- **W1 没有作者资料的人，提交确认框仍写「会写着你的笔名」，其实文章没有署名。** `BylineNote.tsx:9` 的 `isUnsigned` 只认「功能关着」，不认「还没有资料」；`confirmText.ts:98`。重现：资料接口回 `profile_missing`，点「提交审核」。后端这时不给署名（`content/services.py:73`）。处理：未处理，登录就能写之前要改。
- **W2 存库失败也扣次数，而且点一次可能扣两次。** `admin_service.py:583` 先扣后提交；页面收到 500 后读一次、没成就自动再发一次（`saveController.ts:1122`）。实际试过：存库失败一次以后重试成功，计数是 2；页面遇到 500 时发出 2 次请求。规格写的是「成功提交」10 次、从第一次成功提交算起，design 没有写这个例外。作者看到「没确认成功，请重试。」，没有说已提交，字都在。处理：未处理，改代码或把例外写进规格，由协调者定。
- **W3 任务 3.4 还没勾。** 条件已经满足（能力地图已加，GitHub 两项整套检查在这个提交上通过，见下）。技能的默认分级是 CRITICAL，这里只差勾选，所以记 WARNING。归档前由写代码的人勾。

**SUGGESTION**
- **S1 D16 的加锁表补两处**：改作者资料（名单行共享，再写资料行）；收 AI 草稿在拿着 `agent-inbox` 时，另一个会话还会拿 `media`（`inbox/service.py:189`）。拿 `media` 的都不再要 `agent-inbox`，所以没有环。
- **S2 次数用完时页面不写几点恢复**：接口给了 Retry-After，页面只写「满 24 小时后恢复」（`messages.ts:70`）。
- **S3 前一次提交没有回音、读取也失败、别处又改过并被退回时，再点一次会写「刚才没有提交」**，而前一次可能已经送到（`saveController.ts:1175` 每次点击都清掉标记）。不会误提交，也不丢字。

### 实际试过的

自己写的试验放在工作区的临时目录里，没有进仓库；数据库是真实的 PostgreSQL 16。

| 内容 | 结果 |
|---|---|
| 站长以外直接发布：改标题、摘要、地址、标签、语言、正文后各试一次，下线、放弃、提交、撤回后再试，开关全开和全关各一遍 | 全部 403 `review_required`，公开接口里没有新内容 |
| 两个请求重叠：16 种写入分别对全部删除退出、保留并匿名退出、注销、通过、退回，两种先后，分别卡在名单行和工作稿行，共 520 轮 | 没有互相等死，没有 5xx，公开的只有旧版或站长读到的那一版 |
| 站长与退出、注销之间两两重叠，共 32 轮；随机 3 到 5 个请求同时到，共 160 轮 | 同上；两个窗口同时通过恰有一个 200、一个 409 `review_gone` |
| 10 种图片写法先写编号，能提交的就通过，再传图 | 大写带尺寸、完整网址、不带尺寸、注释、代码、反斜杠提交得到 400；大写不带尺寸、百分号编码、HTML 实体、带连字符的能提交，但之后传的图公开地址都是 404 |
| 8 种身份逐格试写作与审核接口 | 与 design 的表相同；站长以外的人得到的 404，状态、正文、响应头与不存在的地址逐字节相同。「没有配置站长」一行由仓库里的测试试过 |
| 站长读取之后、加锁之前，作者被手工移出名单 | 409 `review_gone`，没有公开 |
| 两个请求在数据库外互相等 | `overlapped` 在 30.1 秒失败 |
| 迁移 0016 → 0017 → 0016 → 0017，中间有数据 | 工作稿还在，表干净 |
| main 的代码跑在有新表的库上 | 502 passed |
| main 的测试跑在本分支代码上（写作、发布、下线、图片、代存） | 358 passed，21 failed：10 项因为回答多了 `review` 字段，11 项因为作者不能直接发布或每日上限已取消；没有一项是站长的行为变了 |
| 站长页面的 18 份快照放到 main 的代码上 | 18 passed，站长的页面没有变 |
| 写代码的人只读过代码的两种先后 | 都没有误提交，字都在；措辞见 S3。停下后又被退回一次的，会换成新的原因 |

上面第三行里有一条试验第一次失败，是试验脚本把两个同名请求记成了一个，改正后重跑通过。

**37 分钟那一次**：把当时的提交 c78a931d 的集成测试整套重跑，1189 passed，303 秒，最慢的一条 7.9 秒，没有等锁的迹象；那段时间的系统记录里也没有找到睡眠。没有重现，原因仍然不知道。

**只读代码得出的**：加锁次序没有环；公开查询都带 `status = 'published'`，没有一处读工作稿；把文章变成已发布的写入只有 `_publish_locked` 一处。

### 改坏试验

每次只改一处，在副本里改，跑完还原。26 处都有测试失败。

| 改坏什么 | 失败的测试 |
|---|---|
| 提交时不锁工作稿 | 8 项，`提交先到_同时到的改动被拒绝` 等 |
| 提交时不排队数篇数 | `第四篇` |
| 通过时不比版本号 | 2 项，`找到之后加锁之前变了` |
| 通过时不比提交编号 | 2 项，同上 |
| 下线时不撤回审核 | 3 项，`下线成功并结束审核`、`通过与下线同时到达` 等 |
| 图片编号只认窄写法 | 7 项，`先写编号后传图` 等 |
| 站长以外也能直接发布 | 8 项，`站长以外的作者直接发布` 等 |
| 审核接口对别人回 403 | 5 项，`各种身份` 等 |
| 日志多一个空格 | `提交成功`；`assert_templates.py` 的「日志约定」也失败 |
| 等待审核时也能保存 | 7 项，`等待审核时保存` |
| 退出时不删审核记录 | 12 项，`退出后通过` 等 |
| 名单外的提交照样显示 | 3 项，`移出名单再加回` 等 |
| 公开列表、公开图片、收藏列表、读者导出、作者主页不看状态（五处各一次） | 每次都是 `收藏过的文章下线后再提交` |
| 搜索取内容不看状态 | `取内容时已下线的文章跳过` |
| 站长能读到退回后又改的 | `退回后接着改` |
| 不先显示退回原因 | 15 项 |
| 读不到最新状态当作没被退回 | 3 项 |
| 看过上一次的原因就算看过 | 8 项 |
| 给作者用站长的文字 | 19 项 |
| 提交确认框提到 curryxu.com | 6 项 |
| 撤回不写次数不退 | 2 项 |
| 不写撤回以后才能保存 | 6 项 |

### GitHub 检查

对 79bac375 的 PR 检查（与 main 804567f4 合并后的结果，复查时 main 仍是这个提交），四项都通过：check；security；make-check（后端 2479 passed，网页 3364 passed）；e2e（660 passed，10 skipped，仓库里只有「设了 `SCREENSHOTS` 才跑」这一种跳过）。

### 没有验证

- 真实的手机和读屏软件。
- 停写还不存在，由 add-open-writing 补测。
- 2027-01-01 失败过一次的那条公开列表测试，这一轮没有再失败，原因仍不知道。
- 本机没有重跑整套 make check 和 make e2e，以 GitHub 的结果为准。

### 第 2 轮：2027-01-01 23:22，复查第一轮的修改和接上 main 以后的结果

同一个复查会话。先后看了四处：3c294bd3（第一轮查出的几处改好以后）、1682bf3b（在本机接上 PR 36、38、39）、dd815dd8（接上 PR 37，总后台的 `pending`）、323b92bb（再接上 PR 38、40 的正式合并；它和前一个提交 af5791b5 的代码相同）。

**CRITICAL 0，WARNING 0，SUGGESTION 3。可以合并，仍要主人同意。**

第一轮各条的处理结论：

| 条目 | 结论 |
|---|---|
| W1 确认框的笔名 | 已改，试过：读到笔名才写，并写出是哪个；没有资料、功能关着、读取失败、还没读到都不写 |
| W2 存库失败也扣次数 | 已改，用上次的试法再试，另加真的切断数据库连接：失败 4 次以后次数是 0，24 小时也没有开始算；之后同时提交 3 次只算 1 次，日志 1 行 |
| W3 任务 3.4 没勾 | GitHub 两项整套检查通过以后勾上 |
| S1 加锁表、S2 几点恢复 | 已改，核对过 |
| S3 很少见时写「刚才没有提交」 | 写进 design 的风险，接受 |

**SUGGESTION（都不拦合并）**
- 某位作者的图卡在存储里、退出或注销又在等时，站长对他的提交同时发出 13 个以上的通过或退回，数据库连接（一共 15 个）会占满，首页要等约 4.9 秒，之后恢复；12 个时首页 0.02 秒。每位作者最多 3 篇在等审核，平时碰不到。建议后台页面点一次就禁用按钮（`content/review/service.py` 的 `_decided_soon`）。
- `saveController.ts` 的 `schedule()` 里「等待审核」和「操作太快」两个判断，各去掉一个都没有测试失败；真正挡住自动保存的是 `saveNow()` 里的同样判断，去掉有测试失败。
- 「提交审核失败：操作太快」的提示，在字自动存好以后还留着，直到作者再点。与 update-guest-limits 的 D14 一致，不用改。

**实际试过的**（真实的 PostgreSQL 16；写明在哪个提交上跑的）

| 内容 | 提交 | 结果 |
|---|---|---|
| 两两重叠 552 轮；每轮 5 到 12 个请求同时到，混着退出、注销、通过、退回、保存、提交、传图和名额，180 轮 | 1682bf3b | 没有公开站长没看过的内容，没有互相等死，没有 5xx，名额和连接每轮归零 |
| 绕过审核（开关全开、全关）、8 种身份、迁移 0018 → 0019 → 0018 → 0019 | 1682bf3b、dd815dd8 | 直接发布全部 403；权限表和第一轮相同；迁移正常 |
| 通过与写入、退出、注销两两重叠，挑一部分重跑，另加 60 轮随机 | dd815dd8 | 同第一行 |
| 站长等锁，用真的 5 秒：作者的图卡住，退出或注销在等 | 1682bf3b、323b92bb | 4.6 到 5.2 秒得到 `writer_leaving`；323b92bb 上只重跑这一种 |
| 工作稿行、审核记录行、地址被占着时 | 1682bf3b | 4.9 到 5.2 秒得到 `review_busy`，不说作者在退出；库里一行没变，连接都还了 |
| 1 个和 3 个作者各连发 15 次提交和撤回，没有人退出、有退出在等、有注销在等各一遍 | 1682bf3b、323b92bb | 首页、站长列表、待审核列表最慢 0.06 秒，站长照常通过别人的文章 |
| 站长以外的人访问审核接口，576 种请求（请求体、来源、两步验证、名额占满、次数用完、超过 1 MB） | 1682bf3b、323b92bb | 与不存在的地址逐字节相同 |
| 提交、撤回受统一名额和每分钟次数管；站长的通过、退回不受限 | 323b92bb | 提交和撤回得到 429 `too_fast`，不扣提交次数；站长的退回照常成功 |
| 总后台的 `pending`：提交、撤回、退回、通过、下线、两种退出、注销、移出名单再加回，每一步都和站长的待审核列表比 | dd815dd8 | 始终一致，只有时间，没有标题、地址、原因；9 种不合格的令牌都得到 401 或 403 |
| 读者列出下线文章上点赞和收藏的接口：从没公开过的、公开后改过的、下线的，各经过提交、撤回、退回 | 323b92bb | 每个阶段的响应逐字节相同，只有类型和时间 |
| 页面：名额满了、断网后自动再发又太快、等待审核和太快同时发生 | 1682bf3b | 说的都是真的，不多提交，字都在 |

**合并有没有丢东西**：另写脚本，把 PR 36、37、38、39、40、43 和本块新增的行逐行去合并结果里找，也查删掉的行有没有回来。不在的都看过：改名、两边合成一行、有意改写、重新生成的接口客户端，或随「每日发布上限」去掉。没有丢失。

**改坏试验**：1682bf3b 上 9 处有测试失败（不设等锁上限、两种原因互相说错、存库失败不还次数、第二次太快当作确定没做成、等待审核时和太快时不停自动保存、没有资料也写笔名、次数用完不写几点），2 处没有，见上面的 SUGGESTION。dd815dd8 上 6 处都有测试失败：`pending` 不看状态、不看名单、算上所有人的，热门文章、篇数、发布时间不看已发布。

**本机跑过的仓库测试**：1682bf3b 上后端相关的 18 个文件 572 passed，网页整套 3543 passed；dd815dd8 上总后台、公开出口两个文件连同自己的试验 77 passed。整套以 GitHub 为准。

**GitHub 检查**，提交 323b92bb：与 main ea6f24dd 合并后的结果，四项都通过：check；security；make-check（后端 2745 passed，网页 3571 passed）；e2e（679 passed，10 skipped，仓库里只有「设了 `SCREENSHOTS` 才跑」这一种跳过）。

**没有验证**：真实的手机和读屏软件；停写还不存在，由 add-open-writing 补测；真实的 S3 变慢和登录服务发来的通知；有人提交以后，站长真的收到提醒邮件（只核对过日志那一行和模板检查）。

## Baseline Compliance

核对时间 2027-01-01 19:23，提交 79bac375。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2 绿灯 | GitHub make-check、e2e 通过 | 符合 |
| arch §3 分层 | `content/review/` 四层；SQL 只在 repositories；`core` 没有导入 `content` | 符合 |
| arch §3 个人数据与登记制 | 有 `user_id` 与索引；退出与注销都删；导出未接 | 偏离，design 已写明 |
| arch §3 时间两列 | 新表没有 | 偏离，D13 |
| arch §3 接口约定 | 分页、problem+json 沿用 | 符合 |
| arch §4 日志 | 只有一行固定文字，不带编号、标题、原因 | 符合 |
| arch §5 测试 | 真实 PostgreSQL；并发真正重叠 | 符合 |
| arch §7 | 两步验证与来源检查没有放宽，逐格试过 | 符合 |
| docs/baseline/design.md §5–§7 | 状态带文字，确认框写明后果，焦点与读屏由 Vitest 和 e2e 的 axe、键盘、320px 用例守着 | 符合；真机未试 |
| prod BR-1、AC-1 | 逐个出口试过，改坏有测试失败 | 符合 |
| prod BR-7、AC-2 | 权限表逐格试过 | 符合 |
| prod BR-8、AC-5 | 删除已接；导出由 update-author-data-for-review 接 | 偏离，打开总开关前必须上线 |
| prod BR-11、AC-4 | 上限有效；W2、S2 | 基本符合 |
| prod AC-3 | 提交失败时字都在 | 符合 |

没有 design 里没写明的偏离。

第 2 轮（2027-01-01 23:22，提交 323b92bb）重新核对，上表的结论不变，另外：

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §3 用量 | 提交次数存库失败会还回去；提交和撤回受统一名额管 | 符合 |
| prod BR-11、AC-4 | W2、S2 已改，页面写明几点以后能再提交 | 符合 |
| prod BR-7、AC-2 | 总后台的 `pending` 只有时间，只认站长查询令牌 | 符合 |
| sdd-standard §2 规模上限 | 24 条任务、18 个 Task、4 个能力，超过 15 条、10 个、3 个；多出来的是合并别的 PR 和复查以后补的 | 例外，协调者决定（2027-01-01），design D23 |

## Human Acceptance

未做。

**主人同意合并**（由协调者转告，2027-01-01 23 时 20 多分，待办 171）：
- 问（e4686）：「把「提交审核」（PR 42）合并到 main 并上线，不等人工看代码，可以吗？」
- 答（e4693）：「可以，合并 PR 42 并上线」

这是同意合并和上线，不是验收：真机没有试过，也没有真的收到过提醒邮件。

主人可以在手机上这样试（现在没有别的作者，也还没有后台页面，所以只能试自己的写作没有变）：
1. 打开博客的写作页，列表、按钮和以前一样，没有「提交审核」，也没有「我的额度」。
2. 新建一篇，插一张图，点「发布」：确认框和以前一样，发布后读者马上能看到。
3. 改标题，点「更新」；再点「下线」，文章地址打开是「页面不存在」；再点「发布」，又能打开。
4. 看首页、标签、归档、搜索，旧文章都在。

别人提交、站长退回和通过，等后台页面（add-blog-admin）和登录就能写做好以后再验收。
