# Proposal

<!-- 全文不超过 500 字（docs/sdd/sdd-standard.md §3.1）。章节顺序固定：Why、What Changes、Capabilities、Impact、Non-goals。正文用简体中文，章节标题保持英文。 -->

## Why

<!-- Explain the motivation for this change. What problem does this solve? Why now? -->

## What Changes

<!-- Describe what will change. Be specific about new capabilities, modifications, or removals. Mark breaking changes with **BREAKING**. -->

## Capabilities

### New Capabilities
<!-- Capabilities being introduced. Name each capability for a cohesive system
     behavior that can own related requirements as the system evolves. Do not name
     implementation tasks or proposal sections. Avoid broad catch-all names. Use
     kebab-case for path segments you introduce (e.g., user-auth or identity/user-auth)
     that follow the project's existing spec organization. Each creates
     specs/<capability-path>/spec.md. 名称优先取自 docs/baseline/prod.md 的能力地图。 -->
- `<capability-path>`: <brief description of what this capability covers>

### Modified Capabilities
<!-- Existing capabilities whose REQUIREMENTS are changing (not just implementation).
     Only list here if spec-level behavior changes. Each needs a delta spec file.
     Use the exact existing path under openspec/specs/. Leave empty if no requirement
     changes. A change with no capabilities at all (pure refactor, tooling, docs)
     must set `skip_specs: true` in its .openspec.yaml - openspec validate rejects
     a zero-delta change without that marker. Do not invent a requirement just to
     satisfy validation. -->
- `<existing-capability-path>`: <what requirement is changing>

## Impact

<!-- 逐项回答（docs/sdd/sdd-standard.md §3.1）；没有影响写「无」。 -->
- 用户可见行为：
- 数据与内容兼容：
- 性能：
- 安全与隐私：
- 可访问性：
- 可观测性：
- 构建、部署与运维：
- 项目基线追加的条目（见 docs/baseline/README.md 各基线的「影响清单追加项」）：

## Non-goals

<!-- 本次明确不做什么。 -->
