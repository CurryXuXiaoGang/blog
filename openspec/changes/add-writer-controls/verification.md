# Verification

时间：2027-01-02。代码：提交 `3833aa4c` 加同一次提交里 `apps/web/e2e/blog-admin.spec.ts` 停写提示匹配的一行。已含 `feature/add-blog-admin-web` 的 `4197622d`、`feature/add-open-writing` 的 `b3d3ea79`。

## 结果

| 检查 | 结果 |
|---|---|
| 后端 `ruff check app tests`、`mypy .`（在 `703d5bfe`，之后的合并没有改后端） | 通过；260 个源文件无问题 |
| 后端 `pytest`：单元，加后台、权限、审核、写作、开始写作、开放写作、作者与读者、退出、账号事件、站长统计等集成测试（同上） | 1956 passed |
| `make deploy-check`（同上） | 通过 134 / 失败 0 |
| `make api-contract`（`703d5bfe`，之后接口没有变） | 通过 |
| 网页 `tsc --noEmit`、`eslint .`、`prettier --check e2e src` | 通过 |
| 网页 `vitest run --maxWorkers=2` | 110 个文件，4278 passed |
| `make e2e E2E_ARGS="e2e/blog-admin.spec.ts e2e/admin-hidden.spec.ts"` | 31 passed |
| `.sdd/scripts/check.sh`、`openspec validate add-writer-controls --strict` | 58 passed, 0 failed；valid |

截图 12 张在 `.superpowers/shots/authors-*`（不入库，名字是编的）；看过中文 320、英文 390 确认框、英文 1280 三张，没有横向滚动和截断。

之后只改了「作者」一栏的两处间距（样式）：Writers 单元测试 17 passed，`eslint .`、`tsc --noEmit`、`prettier --check src` 通过；上表其余结果和截图是改之前的。

## 先红后绿

- 接口：先写的测试 19 个按预期失败（接口不存在），实现后通过。
- `writer_busy`：2 个新用例先失败（答的是旧代码），2 个对照用例通过；实现后全部通过。

## 过程中发现并处理

- 合入开放写作后，后台端到端里原有的 14 个用例因开关默认关着答 `writing_paused`；在该文件里开跑前打开、结束后关掉，断言没有放松。
- 两个合并带来的问题（限速计数缺字段、注销后留下停写记录）在 `add-open-writing` 上修好后合入。

## 没有验证

- 完整的 `make check` 与 `make e2e`（待 GitHub）。
- 阶段 4（新上下文的 `/openspec-verify-change`）与 Baseline Compliance 核对还没做。
- 传图卡住时停写最长约 30 秒是按超时设置算的，没有实测。

## OpenSpec Verify

待做。

## Baseline Compliance

待做（设计层面的对照见 design.md）。
