# Verification: add-post-covers

## Implementation Evidence

### Pillow

- 用途：现场把已发布文章里的图缩成列表小图（只在 api 进程里）。
- 许可证：MIT-CMU。版本 13.1.0（`uv.lock`；开始时是 13.0.0，2027-01-02 升级），是唯一新增的依赖。
- 大小：下载约 7 MB，装好约 22 MB。

### Task 1: 缩图与内存缓存

- 提交：deee4224
- 失败测试：`uv run pytest tests/unit/test_thumbnails.py` 收集即报错 `ImportError: cannot import name 'thumbnails'`（模块还没有）。
- 评审返修的失败测试：10 failed / 31 passed（超限的样本仍进了解码库；`MemoryError` 被当作解不开；4 条是新接口还没有）。
- 通过：`uv run pytest tests/unit/test_thumbnails.py` → 41 passed（实现者与复审者各跑一次）；`test_images.py` 130 passed；`test_layering.py` 1 passed；`uv run mypy .`、`uv run ruff check .` 无问题。
- 不是先写测试的：WebP 符号上限那一条测试写在代码之后。
- 评审：第一轮 1 Critical、2 Important（解码前的检查没有总量限制；分组上限数错了对象；测试注释说得过多），返修后复审通过。

### Task 2: 小图的公开地址

- 提交：1aa332fd
- 失败测试：`test_media_thumbnails.py` 15 failed / 2 passed（地址还不存在，得到 404 而不是 200 / 503 / 429）；`test_review_privacy.py` 3 failed（通过审核的图没有小图）。
- 一开始就通过、没见过失败的两条：「草稿里的图」「超过 800 万像素 404」（功能没有时本来就是 404，用来守住它）。
- 通过：`test_media_thumbnails.py` 17 passed（实现者与评审者各跑一次）；`test_media_serving.py`、`test_media_in_flight.py`、`test_review_privacy.py` 合计 101 passed；`tests/unit/test_thumbnails.py` 41 passed；`uv run mypy .`、`uv run ruff check .` 无问题；`make api-contract` 无改动。
- 评审：通过，无 Critical / Important。

### Task 3: 列表接口给出 coverImageUrl

- 提交：4956fcad
- 失败测试：`test_cover_candidates.py` 收集即报 `ImportError`（`cover_candidates` 还没有）；`test_post_covers.py` 6 failed / 2 passed（`coverImageUrl` 是 null，或没有语句读图片表），含「太大的图片换下一张」。
- 一开始就通过、没见过失败的两条：「没有合格的」「等待审核的改动里的图」（功能没有时本来就是 null / 404，用来守住它）。
- 不是先写测试的：很长正文的用时测试写在代码之后。`test_review_privacy.py` 的 `_SHOWN` 是实现之后才改的，没单独看它失败。
- 改过一条测试的输入：「两种写法按位置合在一起」原来把图片写法紧贴在一行 `<img>` 下面；用前端的 remark 解析过，那几行整个是一个 HTML 块，图片写法照原样显示，所以在中间加了空行。
- 通过：`test_cover_candidates.py` 105 passed；`test_layering.py` 1 passed；`test_post_covers.py`、`test_post_list_api.py`、`test_post_detail_api.py`、`test_review_privacy.py` 合计 86 passed；`uv run ruff format --check .`、`uv run ruff check .`、`uv run mypy .` 无问题；`make api-contract` 无改动。
- 用时：很长的正文也量过，用时有测试守住上限。
- 整套 `make check`、`make e2e` 在本机没跑（见文末「没跑」）。

评审返修（按列表项找图）：

- 失败测试：`uv run pytest tests/unit/test_cover_candidates.py` → 12 failed / 117 passed：引用块里列表记号上开的围栏马上被当作结束；列表下缩进 4 格的围栏、空行之后的地址被选中；列表项后面段落里的图找不到；句子里提到的没闭合标签挡掉后面所有的图。
- 一开始就通过的几条代码用例留着守住行为；很深的列表的用时测试是一起写的，改之前就通过。
- 通过：`test_cover_candidates.py`、`test_layering.py`、`test_post_covers.py` 合跑通过；`uv run ruff format --check .`、`uv run ruff check .`、`uv run mypy .` 无问题。
- 用时：很长的正文也量过，用时有测试守住上限。

### Task 4: 列表每项显示小图

- 提交：d8920180
- 失败测试：`pnpm --dir apps/web exec vitest run src/features/post-listing/PostList.test.tsx --maxWorkers=2` → 3 failed / 2 passed：列表里没有 `img`，也没有 `<source>`。
- 一开始就通过、没见过失败的两条：「没有合格的」「不放小图」（功能没有时本来就没有图，用来守住它）。
- 空白图：换之前新加的断言失败 1 failed / 4 passed（plan 给的 GIF 缺结尾）；无头 Chromium 直接读它得到 error，换后是 load（design D31）。
- 通过：`vitest run src/features/post-listing src/app/page.test.tsx src/styles --maxWorkers=2` → 7 个文件、111 passed；`tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e` 退出 0。
- 版面抽查（无头 Chromium，静态页套用真实样式表，不是端到端）：320 与 375 下框不占位、没有请求小图；640 与 1280 下框 120×80、靠右，没有横向滚动。
- e2e：`apps/web/e2e/post-covers.spec.ts` 已写，通过类型与 lint 检查；浏览器里的运行见下面「浏览器与镜像核对」。

### 缩图耗时与内存（容器 `--cpus 0.25 --memory 1g`，本机）

- plan 指定的两种源图（1600×5000 的 PNG 与 JPEG）没有超过 plan 写的停止线。
- 各格式在上限处的样本也量过，最慢的三种各 14 次。一张图的用时有上限，超过就停；多占的内存都在 120 MB 以内。用时的结果协调者看过，接受（2027-01-02，design D34）。
- 做小图时同时请求文章列表：列表照常返回，变慢的程度协调者看过，可以接受（2027-01-02）。
- 是电脑忙的时候量的，线上没有量过；网站容器没有一起限在这 0.25 个 CPU 里。
- 解到上限被停下的那种只占一次名额，之后记住编号不再解（design D12、D17、D26）。
- 动图只有 GIF 能上传；会动的 PNG 与 WebP 在上传检查时就被拒。
- 这部分内存在原图读取的内存额度之外；没有对照线上网站与后端合起来的实际占用。

### 镜像与启动时间

- 镜像（`docker images`）：加 Pillow 前 427 MB（`feature/add-list-details` 520bf25c），加后 456 MB，多 29 MB。
- Task 2 接上以后重量：457 MB，多 30 MB。
- 启动到 /healthz（容器 `--cpus 0.25 --memory 1g`，前后交替各 5 次，本机负载 28–42）：

| 镜像 | 5 次（秒） | 中位数 |
|---|---|---|
| 加 Pillow 前 | 12.91、14.96、12.29、12.60、12.45 | 12.60 秒 |
| 加 Pillow 后 | 11.87、13.63、13.02、12.22、11.05 | 12.22 秒 |

看不出差别。

### 浏览器与镜像核对

实施会话运行，2027-01-02，Task 4 之后的代码，自己起的一套 compose（项目名 covers-shots，单独的端口；没有用 `make e2e`）。

- Playwright：`post-covers.spec.ts`、`post-listing.spec.ts`、`post-quality.spec.ts` → 75 passed、4 skipped（截图用例）。
  本机之前几次失败出在这套环境自己：假登录服务每次启动换一把密钥而 api 还拿着旧的（401）；要重启 api 的用例用仓库的 compose 文件，起来的是另一个工作树的镜像；合并出来的 compose 文件把开关值固定住了。改用一份写明自己镜像的 compose 文件副本后全部通过。
- 文章页首屏脚本：改网页前 152088 字节，改后 152088 字节（上限 153600）。
- `scripts/check-web-image.sh curryxu-web:covers`（拿着共用锁，端口 3500–3503）：第一次 ①–④ 通过，⑤ 处退出码 7（curl 连不上，本机忙）；第二次 ①–⑦ 全部通过。网页探测的峰值内存 87 MB。
- 截图（不提交）：1280 与 390、中文与英文、亮与暗，1280 下图片打不开的情形，320 与 640：没有横向滚动；图 120×80 靠右、标签在它左边，手机上没有图，打不开时是纯底色。

### 终审返修

- 改动：列表找图用自己的单线程池（读桶占满默认线程时列表照常返回）；空列表项后空一行、列表项里的分隔线这两种写法下，缩进代码里的地址不再被选中；小图记流量时重新取时间；生成任务留一个引用直到结束；手机用例先断言图在页面里。
- 失败测试：`uv run pytest tests/unit/test_cover_candidates.py tests/unit/test_thumbnails.py` → 10 failed / 180 passed（8 条缩进代码用例、默认线程池占满、排队跨过零点）。
- 一开始就通过、没见过失败的：两条「列表项后面段落里的图算」用例；「原图记成 png、桶里是超过上限的 WebP → 404 且不解码」（现有检查按实际内容判断，用来守住它）。
- 没有单独测试的：生成任务的引用（看不出行为差别）。
- 通过：上面两个文件加 `test_layering.py` → 191 passed；`test_post_covers.py`、`test_media_thumbnails.py` → 27 passed；`uv run mypy .`、`uv run ruff check .`、`uv run ruff format --check .` 无问题；`tsc --noEmit`、`eslint e2e`、`prettier --check e2e` 退出 0。
- 手机用例改过以后没有在浏览器里重跑。
- 代码提交：419fa508。

### 没跑

- 整套 `make check`、`make e2e`（任务书：交给 GitHub）；`pip-audit`（CI 跑）。

### 返修之后在最终代码上重跑（2027-01-02，代码 419fa508）

- 端到端（自己那套 compose，不是 `make e2e`）：`post-covers`、`post-listing`、`post-quality` → 75 passed、4 skipped（截图用例），含改过的手机用例；文章页首屏脚本 152088 字节。上面「改过的手机用例没在浏览器里跑过」之类的说法以这一条为准。
- 后端相关测试 10 个文件一起跑：385 passed、6 failed。6 条都是「开关关着」的用例，原因是那个 shell 里带着我起环境用的开关变量；不带这些变量重跑那两个文件 → 72 passed。
- `uv run mypy .`、`uv run ruff check .` 无问题；`make api-contract` 无改动。

### 合并 PR 52 的 cf722aa4 与 main 之后（2027-01-02，代码 6623e0e4）

- cf722aa4 带来 main 和 PR 56–61；之后再合 origin/main（PR 56、57 的合并提交），文件没有变化。三处冲突（`app/main.py`、`test_review_privacy.py`、`PostList.tsx`）两边都留：隐私测试里「最热」「排行榜」的接口回答也算进图片。
- MODIFIED「公开文章列表接口」与归档后的主规格比过，只差 coverImageUrl，没有重写。
- 没有新的界面文字，所以没有新字表要补进「中英文有没有漏」的检查。
- 新加两条测试：排行榜页不放小图（一开始就通过，用来守住它）；同样的正文只找一次图（先失败：`AttributeError: _scanned`，design D33）。
- 后端一份一份跑：`test_layering` 1、`test_thumbnails` 50、`test_cover_candidates` 141、`test_post_covers` 8、`test_media_thumbnails` 19、`test_review_privacy` 6、`test_media_serving` 36、`test_media_in_flight` 59、`test_post_list_api` 48、`test_post_list_sort_api` 25、`test_post_detail_api` 24，全部通过。`mypy`、`ruff check`、`ruff format --check` 无问题。
- 网页：`vitest run src/features/post-listing src/app/page.test.tsx src/app/ranking/page.test.tsx src/app/tags src/styles --maxWorkers=2` → 9 个文件、251 passed；`tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e` 退出 0。
- 浏览器（自己那套 compose，design D33 之前的代码）：`post-covers`、`post-listing`、`post-quality`、`ranking` → 94 passed、4 skipped（截图用例）。
- 文章页首屏脚本：改前 152902 字节（GitHub 在 cf722aa4 上量的），改后 152902 字节（本机），上限 153600。
- 截图在合并后的代码上重拍 13 张：中文、英文、深浅色、1280、640、390、320、图打不开、排行榜。都没有横向滚动；390 与 320 没有请求小图，排行榜也没有。
- `scripts/check-web-image.sh` 在合并之后没有在本机重跑，由 GitHub 的 `make check` 跑。

### 推送之后（2027-01-02，PR 67，第一次推送的提交 09bc88c8）

- GitHub 的 `security` 没通过：`pip-audit` 报 Pillow 13.0.0 有 CVE-2026-137940，没有修好的版本。按 design D35 没有豁免，后来升到 13.1.0（见「升级 Pillow 与最后一次合并」）。
- 这一项停下以后，后面的步骤在 GitHub 上没有跑。本机补跑：gitleaks 扫要推送的提交，没有发现；`pnpm audit --audit-level=high` 没有高危，有 4 个中等的（本次没改网页依赖）。`actionlint` 没有补跑，本次没改工作流。
- 新加测试「缩图不加载图片运算模块」：一开始就通过，用来守住它；临时让代码导入 ImageMath，1 failed，复原后通过。`uv run pytest tests/unit/test_thumbnails.py` → 51 passed。

### 复查后的修改（2027-01-02，和 Pillow 升级一起推）

- GitHub 在 7334d94d 上：`make-check` 通过；`e2e` 832 passed、10 skipped，文章页首屏脚本 152902 字节；`security` 当时因 CVE-2026-137940 没通过（design D35）。09bc88c8 的 `make-check`、`e2e` 也通过。
- 提前加载 WebP 的读取代码（design D36）。先写测试「缩图只加载用得到的格式」：1 failed（多出几十种格式），改后通过。样本含一张要摆正方向的照片。
- `uv run pytest tests/unit/test_thumbnails.py` → 52 passed；`tests/integration/test_media_thumbnails.py` → 19 passed；`uv run mypy .`、`uv run ruff check .`、`uv run ruff format --check .` 无问题。
- 用时的实测数字从记录里去掉，只写有上限、超过就停（协调者要求）。
- 复查的改坏试验发现两处没有测试管着，代码本身是对的，补了测试（都是一开始就通过，用来守住它）：
  - 「小图不带拍摄地点与设备」：JPEG、PNG、WebP 三种原图里放上地点与设备。临时把原图的信息写进小图 → 3 failed，别的照常通过；复原后通过。
  - 「同一页提到同一张图只有图的主人有」：两位作者和站长的文章在同一页，提到同一张图。临时去掉 `cover_urls` 里的归属判断 → 1 failed、8 passed；复原后通过。
  - 补完以后 `tests/unit/test_thumbnails.py` 55 passed，`tests/integration/test_post_covers.py` 9 passed；`mypy`、`ruff check`、`ruff format --check` 无问题。

### 升级 Pillow 与最后一次合并（2027-01-02）

- Pillow 13.0.0 → 13.1.0，最低版本写成 13.1.0。Python 3.14 的 linux arm64（后端镜像）与 amd64（GitHub）的轮子都已发布，装的是轮子，没有从源码编译；镜像里 `PIL.__version__` 是 13.1.0。漏洞库（OSV、PyPI）里 13.1.0 没有已知漏洞，`security` 在 GitHub 上已通过（`844035a6`）。
- 更新说明里和这里有关的：缩小、渐进式 JPEG、读取与保存 JPEG、静态 WebP、GIF 都只有安全与省内存的修正，用法没有变；不兼容的一处是减色的默认算法，这里不用。
- 缩图最慢的三种样本，新旧两版交替着量（容器 `--cpus 0.25 --memory 1g`，同一份代码，各 6 次，其中一种另加 12 次）：没有明显变慢；个别特别慢的几次两版都有，是电脑忙。小图都做得出来，多占的内存仍在 120 MB 以内。
- 后端镜像 458 MB → 459 MB。
- 合并 origin/main（先 a61260fb，再到最新），没有冲突。MODIFIED「公开文章列表接口」仍只差 coverImageUrl。没有新的界面文字。
- 合并后失败过一条：「等待审核的改动里的图」，先是 403「写作暂时关闭」，再是审核时没有资料。原因是 main 新加了写作开关和「作者要有资料才能通过」，测试里照别的测试的做法打开开关、建资料后通过；临时去掉「要被已发布的文章引用」这个条件，它会失败（得到 200），复原后通过。
- 后端一份一份跑：`test_layering` 1、`test_thumbnails` 55、`test_images` 130、`test_cover_candidates` 141、`test_post_covers` 9、`test_media_thumbnails` 19、`test_review_privacy` 6、`test_media_serving` 36、`test_media_in_flight` 59、`test_post_list_api` 48、`test_post_list_sort_api` 25、`test_post_detail_api` 28，全部通过。`mypy`、`ruff check`、`ruff format --check` 无问题。
- 网页：相关 9 个文件 255 passed；`tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e` 退出 0。
- 浏览器（自己那套 compose）：`post-covers`、`post-listing`、`post-quality`、`ranking` → 93 passed、4 skipped（截图用例）。比上次少一条，是 main 删掉的「文章页上的作者名不在例外内」。
- 截图重拍 13 张，和样图比过：小图位置、大小、标签都没变，没有横向滚动，手机上没有请求小图。
- 文章页首屏脚本：main a61260fb 在 GitHub 上 153301 字节，合并后本机 153483 字节，多 182，上限 153600。逐个比过文章页加载的代码模块：两边都是同样的 134 个，没有小图的代码；差别来自打包时分进的文件不同。

## OpenSpec Verify

2027-01-02，复查的人没有参与编写；会话不是新开的，之前复查过别的 PR。先后看了 `7334d94d`、`a71dfb4a`、`844035a6`，最后以 `844035a6` 为准。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 4/4；新增要求 3 条、修改 1 条，都已实现 |
| 正确性 | 每个场景都有测试；改坏试验见下 |
| 一致性 | design 的决定都照做，偏离基线的一处已批准（e4697） |

### 发现

**CRITICAL 0，未处理的 WARNING 0。**

- **W1（WARNING，已改）** 把原图的拍摄信息写进小图，当时没有测试失败。`a71dfb4a` 补了「小图不带拍摄地点与设备」。
- **W2（WARNING，已改）** 去掉「图要归这篇文章的作者」的判断，当时没有测试失败。`a71dfb4a` 补了「同一页提到同一张图只有图的主人有」。
- **S1（SUGGESTION，已改）** 遇到 WebP 或 GIF 时会加载用不到的格式，见 design D36。
- **S2（SUGGESTION，不用现在改）** `PostList` 的 `withCovers` 现在没有页面用。做「喜欢」页时要传 false，并加一条测试。
- 另有一条建议不影响现在，已单独告诉协调者。

### 升级与合并（`a71dfb4a` 到 `844035a6`）

- `uv.lock` 和 main 比，只多出 Pillow 13.1.0，别的依赖没有变；许可证 MIT-CMU，和 PyPI 上写的一致。
- 两次合并都和 git 自动合并的结果逐字相同。本 change 自己的改动逐行对过：只有 Pillow 的版本、补了两步的测试，以及 main 已经有的一行 import 不同，没有丢东西。`PostList.tsx` 用上了 main 新抽出来的标签组件，其余不变。
- 「等待审核的改动里的图」补了两步以后仍然有用：去掉「要被公开的文章引用」的判断，它得到 200 而失败。

### 实际试过的（本机，真实的接口与数据库，Chromium）

1. **首页：** 宽 320、390、639、640、768、1024、1280、1920，深浅色、中英文，共 32 种情况：没有横向滚动，版面不跳，axe 没有问题，读屏读不到图。640 起小图 120×80 靠右；更窄时不显示，也没有请求小图。触屏手机滚到底没有下载，横过来变宽才下载。
2. **和样图比：** 小图的位置、大小，没有图时标签靠到最右，都一样；标签与小图的间距比样图窄一点，不用改。图打不开时留一块底色。分类页、归档页有小图，排行榜和搜索没有。
3. **Pillow 13.1.0：** 同一批 11 张样本（四种格式），和 13.0.0 做出的小图逐字节相同。44 个特意做的边界与坏文件结果一致，在限 0.25 个 CPU、1 GB 的容器里没有崩；随机改坏的约 2 万个文件也没有崩。拍摄信息没有带进小图。
4. **不该公开的图（`7334d94d`）：** 草稿、别人的草稿、等待审核、被退回、没用到、下线、已删除、只被别人提到的，小图都是 404，和不存在的地址分不出来，服务器也没有解码。

### 改坏试验

后端 15 处、网页 6 处，都有测试失败（W1、W2 是补了测试以后）。包括：草稿里的图也给小图、不查像素与时间上限、同时做很多张、解不开的反复重试、不计流量、手机上也下载。`844035a6` 上重做了公开判断的两处，都有测试失败。

### 安全复查

小图和原图同一条公开规则；解码前有格式、像素、时间的限制；有漏洞的 ImageMath 不加载，也已升到修好的版本。没有密钥，提交邮箱都是 noreply。

### 没有验证的

线上的内存与 CPU 占用；真手机；Chromium 以外的浏览器。

## Baseline Compliance

| 条款 | 核对 | 结论 |
|---|---|---|
| arch.md §3 重计算交 worker | 在 api 进程里做，一次一张，有上限 | 偏离，已批准（e4697） |
| arch.md §4 不阻塞 | 缩图和找图都在线程里 | 符合 |
| arch.md §6 首屏脚本 | 本机 153483 字节（编写的人量的），上限 153600 | 符合，余量很小，协调者知道 |
| arch.md §7 依赖与输入 | Pillow 已批准，扫描没有放宽，`security` 通过 | 符合 |
| design.md §5、§7、§8 | 位置留好、标为装饰；320px 没有横向滚动 | 符合 |
| prod.md BR-1 | 没公开的图打不开：试过，改坏也抓得到 | 符合 |
| prod.md BR-11 | 小图计入每天的流量上限 | 符合 |
| prod.md BR-13、AC-7 | 没有新文字；中英文都看过 | 符合 |

## Human Acceptance

未做。上线以后主人可以这样试：

1. 在电脑上打开博客首页：正文里有图的文章，右边应有一张小图；没有图的和以前一样。
2. 刚发布完第一次打开时，小图可能晚一点出来，文字不应跳动。
3. 在手机上打开首页：应该没有小图，样子和以前一样。
4. 切到英文再看一遍。
