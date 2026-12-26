#!/usr/bin/env bash
# 离线模板检查：在不需要 AWS 凭证的情况下验证 deploy/cfn/*.yaml
# 和部署脚本的正确性。由 `make deploy-check` 调用，并入 `make check`。
#
# 工具版本（实施时核对 PyPI 最新稳定版后写死；不进项目依赖，只在开发时使用）：
#   cfn-lint 1.64.0  — CloudFormation 模板语法与规则检查，Apache-2.0
#   PyYAML   6.0.5   — 模板断言脚本依赖，MIT
#   jmespath 1.1.0   — 查询断言脚本依赖，MIT
#
# 前置条件：uv（模板断言与 cfn-lint）、Docker（镜像检查）
# 不需要 AWS 凭证。

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# ---------------------------------------------------------------------------
# 1. cfn-lint：模板语法检查（离线，第一次运行可能下载 CloudFormation 规范）
# ---------------------------------------------------------------------------
echo "--- cfn-lint ---"
uvx cfn-lint==1.64.0 "${REPO_ROOT}/deploy/cfn/"*.yaml

# ---------------------------------------------------------------------------
# 2. 模板断言
# ---------------------------------------------------------------------------
echo "--- assert_templates.py ---"
uv run --with pyyaml==6.0.5 python "${REPO_ROOT}/deploy/tests/assert_templates.py"

# ---------------------------------------------------------------------------
# 3. 工作流断言
# ---------------------------------------------------------------------------
echo "--- assert_workflow.py ---"
uv run --with pyyaml==6.0.5 python "${REPO_ROOT}/deploy/tests/assert_workflow.py"

# ---------------------------------------------------------------------------
# 3b. 查询断言：用真的 jmespath 执行部署脚本里的 --query（假 aws）
# ---------------------------------------------------------------------------
echo "--- assert_queries.py ---"
uv run --with jmespath==1.1.0 python "${REPO_ROOT}/deploy/tests/assert_queries.py"

# ---------------------------------------------------------------------------
# 4. 镜像检查（需要 Docker）
# ---------------------------------------------------------------------------
echo "--- check-web-image.sh ---"
bash "${SCRIPT_DIR}/check-web-image.sh"

# ---------------------------------------------------------------------------
# 5. bash -n：所有 deploy/**/*.sh 的语法检查（逐个报告，全部检查后才退出）
# ---------------------------------------------------------------------------
echo "--- bash -n syntax check ---"
find "${REPO_ROOT}/deploy" -name "*.sh" -print0 | xargs -0 -n1 bash -n

# ---------------------------------------------------------------------------
# 6. shellcheck（有则运行）
# ---------------------------------------------------------------------------
if command -v shellcheck >/dev/null 2>&1; then
  echo "--- shellcheck ---"
  find "${REPO_ROOT}/deploy" -name "*.sh" -print0 \
    | xargs -0 shellcheck --shell=bash --severity=warning
else
  echo "--- shellcheck：未安装，跳过 ---"
fi

# ---------------------------------------------------------------------------
# 7. actionlint（有则运行；优先用 .superpowers/bin/actionlint，其次系统 PATH）
# ---------------------------------------------------------------------------
ACTIONLINT_CMD=""
if [ -x "${REPO_ROOT}/.superpowers/bin/actionlint" ]; then
  ACTIONLINT_CMD="${REPO_ROOT}/.superpowers/bin/actionlint"
elif command -v actionlint >/dev/null 2>&1; then
  ACTIONLINT_CMD="actionlint"
fi
if [ -n "$ACTIONLINT_CMD" ]; then
  echo "--- actionlint ---"
  "$ACTIONLINT_CMD"
else
  echo "--- actionlint：未安装，跳过 ---"
fi

# ---------------------------------------------------------------------------
# 8. 部署脚本单元测试（使用假 aws，不访问真实 AWS）
# ---------------------------------------------------------------------------
echo "--- deploy/tests/run.sh ---"
bash "${REPO_ROOT}/deploy/tests/run.sh"

echo "deploy-check 通过"
