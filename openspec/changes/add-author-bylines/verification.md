# Verification

## Implementation Evidence

2027-01-01。代码提交 b4a724ea、6bedc383、376593d5、1d99b45a；其间合入 origin/main 296d16a3（额度批），无冲突，`make api-client` 重新生成后工作区无差异。无数据库迁移（最后一个仍是 0013）。

### 命令与结果（主会话在 1d99b45a 的内容上重跑）

| 命令 | 结果 |
|---|---|
| `uv run pytest` 搜索、相关、订阅源、站点地图、详情的单元与集成测试（9 个文件） | 116 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过 |
| `pnpm exec vitest run`（前端全量） | 76 个文件、2734 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check .` | 通过 |
| `make e2e E2E_ARGS="e2e/sharing.spec.ts e2e/authors.spec.ts e2e/post-search.spec.ts e2e/post-quality.spec.ts"`（排锁） | 51 passed、4 skipped |

后端全量测试、整套 `make check`、整套 `make e2e`：本机没跑，由 GitHub 在草稿 PR 上跑。

实施过程中各 Task 先看到失败再改（子代理记录，例如 Task 2 先红 7 条）。例外：开关关闭的「不变」测试与本来已有的作者页元信息测试一开始就通过；e2e 新测试写在实现之后，没看到过失败；「站长的文章」是补写的测试。

### 文章页首屏脚本（gzip，上限 153600 B）

改前（6dcf154）151226 B；改后（含合入的额度批）151235 B。没有新增客户端代码。

### Scenario → 测试

| Scenario | 开关开 | 开关关 |
|---|---|---|
| 搜索结果与相关文章署名 | 后端 `test_搜索结果与相关文章署名__*`；Vitest `SearchResults`（app/search/page.test）、`RelatedPosts.test`；e2e authors.spec | 后端 `__开关关闭`（搜索、相关各一）；Vitest 无署名两例 |
| 订阅源内容 | `test_订阅源内容__别的作者的条目`、`__归属账号没有资料`、`__笔名含标记字符`、`__改笔名后`；e2e sharing.spec | `__开关关闭`、`__条目字段` |
| 站点地图 | `test_站点地图__作者主页`、`__作者最后一篇下线后`；e2e sharing.spec | `__作者主页_开关关闭`、`__已发布文章与首页` |
| 文章结构化数据 | `test_文章结构化数据__归属账号没有资料`、`__有资料时不带无署名标记`；Vitest articleJsonLd、posts/[slug]；e2e authors.spec | `test_文章结构化数据__开关关闭`；Vitest「开关关闭」 |
| 作者主页的元信息 | Vitest authors/[handle] page.test | Vitest 与后端 404；e2e「不存在或关闭」只覆盖不存在的地址 |

### 基线自检

| 条款 | 依据 |
|---|---|
| arch §3 分层 | 新增 SQL 只在 `content/repositories.py` |
| arch §3 接口 | 只加可缺省字段；客户端由 `make api-client` 生成 |
| arch §6 | 见上「首屏脚本」 |
| arch §7、§10 | 测试断言账号编号不在响应里；无迁移、无新日志 |
| design.md §7 | 署名链接 44×44 与 320px 由 e2e 断言 |

### 未做与未验证

- 人工验收：未做。
- 开关关闭状态没有浏览器测试（测试栈开着开关），只有单元与集成测试。
- 「关闭时一字不差」：接口、订阅源、站点地图按响应内容；页面按渲染出的标记。页面内联的框架数据是否多一个空占位是推断，未实测（design D15）。
- 第 1 次本机 e2e 与另一个工作目录正在跑的测试共用了同名容器组，清理步骤删掉了对方的测试容器与卷（只是测试数据）。
- 终审建议「笔名含标记字符」页面测试补一条断言：未补（同一行为在 articleJsonLd 测试里已断言）。
