# Verification

Change: `add-site-deployment`

---

## Task 10：文档收尾与基线修订（2026-12-23）

Commit base: `98701d1` (pre-commit)；新上下文（本次记录在提交前运行）。

### 1. `bash deploy/tests/run.sh`

```
通过 54 / 失败 0
```

54 个用例全部通过，包括新增用例 49「（支撑）README 引用的脚本与文件都存在」。
RED 阶段：失败 1（README 缺少章节：费用），符合预期。
GREEN 阶段：补全三个章节后全部通过。

### 2. gitleaks

未安装（`gitleaks` not found in PATH）。跳过。
密钥扫描由 CI 在每个 PR 上运行（`apps/api/tests/unit/test_gitleaks_config.py` 通过）。

### 3. `.sdd/scripts/check.sh`

```
✓ spec/account
✓ change/add-site-deployment
✓ spec/site-shell
✓ config/lifecycle
Totals: 4 passed, 0 failed (4 items)
✓ 规格校验全部通过
```

### 4. `git diff --stat docs/baseline`

```
 docs/baseline/arch.md | 35 +++++++++++++++++------------------
 docs/baseline/prod.md |  1 +
 2 files changed, 18 insertions(+), 18 deletions(-)
```

只含 `arch.md` 和 `prod.md`，符合预期。

### 5. `make check`

命令：`make check`（exit 0）

包含：api-contract ✓、lint ✓、typecheck ✓、pytest 77 passed ✓、vitest 464 passed ✓、`pnpm build` ✓、`docker build api` ✓、`docker build web` ✓、`deploy-check`（cfn-lint ✓、assert_templates.py ✓、assert_workflow.py ✓、check-web-image.sh ✓、shellcheck ✓、actionlint ✓、`bash deploy/tests/run.sh` 54/0 ✓）。

### 变更文件汇总

| 文件 | 变更内容 |
|---|---|
| `deploy/README.md` | 添加 TOC；扩充前置条件（Docker/gh/网络）；详化首次部署步骤；新增上线后手工验收清单、费用、排错、删除顺序章节 |
| `README.md` | 新增「部署」章节指向 `deploy/README.md` |
| `deploy/tests/run.sh` | 新增用例 49：README 引用的脚本与文件都存在 |
| `docs/baseline/arch.md` | v1.1→v1.2；§1 IaC/CDN/计算/密钥配置/CI-CD 行；§2 make build/check/deploy-check 行与落地状态句；§3 目录树；§8 发布回滚；§9 删 Terraform 排除项；§10 变更集描述；已确认的默认值；遗留事项 |
| `docs/baseline/prod.md` | §3 能力地图加 `site-deployment` 行 |

---

## OpenSpec Verify

（待 /openspec-verify-change 运行后填写）

---

## Baseline Compliance

（待 /openspec-verify-change 运行后填写）
