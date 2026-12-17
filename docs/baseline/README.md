# 项目基线索引

> 注意：docs/baseline/design.md（设计基线）与 openspec/changes/<id>/design.md（change 级技术设计）是两回事，引用时一律写完整路径。

| 基线 | 管辖范围 | 作用的 OpenSpec 产物 / 阶段 | 强制方式 | 维护人 |
|---|---|---|---|---|
| docs/sdd/sdd-standard.md | 流程与产物格式 | 全部 | schema 模板 + rules + `validate --strict` + 门禁 | SDD 维护人 |
| docs/baseline/prod.md | 定位、用户、业务规则、术语、能力地图 | proposal、specs | rules + G1 评审 | 产品负责人 |
| docs/baseline/arch.md | 技术栈、分层、编码与测试规范、NFR、命令 | design、tasks、plan、apply、verify | rules + operations + Baseline Compliance + 代码评审 / CI | 架构负责人 |
| docs/baseline/design.md | 视觉与交互、组件、可访问性 | 涉及界面的 specs、design、apply、verify | rules + Baseline Compliance + 设计走查 | 设计负责人 |

> 当前状态：`chore-bootstrap-site` 已回填 `arch.md` §2 的命令与「本地环境前置」（2026-12-17）。命令均已定义并在干净检出上实测通过（`make check` 的后端镜像构建与 `make e2e` 的完整端到端实跑受当前 Docker VM TLS 受阻暂未完成，待修复后补跑确认，确认后「落地状态」改为「已落地」）。`arch.md` 中其余遗留事项（成本上限、AI 供应商等）不影响当前 apply 与 verify 阶段的使用。基线维护人评审中。

## 使用规则
1. Agent 生成或评审产物前先读本索引，只读与当前产物相关的基线。
2. 基线之间冲突时，停下来问人，不要自行取舍。
3. 偏离基线须写进 design.md 的 Decisions 与 Baseline Compliance，并由该基线的维护人在 G1 批准。
4. 修改基线走 PR。合并后，进行中的 change 要在 apply 前对比 x-baseline-rev。
