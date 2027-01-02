# Verification

命令在本机运行；代码基于 00e303ce。

## 改前能通过、改后能失败（RED）

临时把最后一项检查换到作者本人的窗口：先跑旧的两行，再跑加了等待的两行。
`E2E_ARGS="e2e/open-writing-acceptance.spec.ts" scripts/e2e.sh` → exit 1，1 failed / 3 passed。
旧的两行通过；新的停在 `expect(writer.getByRole('main').getByText('还没有文章')).toBeVisible()`（element(s) not found）。

## GREEN

换回乙的窗口，同一命令 → exit 0，4 passed (52.4s)。

## 静态与规格检查

- prettier --check、eslint（该文件），tsc --noEmit -p apps/web → 通过
- `openspec validate fix-four-window-check --strict` → valid；`.sdd/scripts/check.sh` → 74 passed, 0 failed

## 未做

整套测试没有在本机跑（只跑这一个文件）。OpenSpec Verify、Baseline Compliance 核对与归档尚未进行。
