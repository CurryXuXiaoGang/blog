# Spec Delta

## Purpose
<!-- New capabilities only: 一两句话说明这个能力用来做什么，至少 50 个字符（中文按字符计，约 50 个汉字）。已有能力的 delta 删除本节。归档时它会被复制进主规格，缺失或过短会让 `openspec validate --all --strict` 失败。 -->

## ADDED Requirements

### Requirement: <!-- requirement name：能力内唯一、稳定、简短，不含冒号；归档时用作匹配键 -->
<!-- requirement text：只描述一个可观察行为，必须含 SHALL 或 MUST，不超过 300 字。不出现组件名、源码路径、库名。 -->

#### Scenario: <!-- scenario name：主路径 -->
- **GIVEN** <!-- 前置：谁、处在什么状态（可选） -->
- **WHEN** <!-- 操作：做了什么 -->
- **THEN** <!-- 观察点 + 期望值：在哪里看、看到什么；写具体的内容、数量或状态，不写「顺畅」「基本」这类程度词 -->

#### Scenario: <!-- scenario name：边界或异常 -->
- **GIVEN** <!-- 前置：谁、处在什么状态（可选） -->
- **WHEN** <!-- 操作：做了什么 -->
- **THEN** <!-- 观察点 + 期望值：在哪里看、看到什么；写具体的内容、数量或状态，不写「顺畅」「基本」这类程度词 -->

<!--
每条需求至少 2 个 Scenario：1 个主路径 + 至少 1 个边界或异常。
MODIFIED：先完整复制原需求（含所有仍然有效的 Scenario）再修改，漏掉的 Scenario 会在归档时被删除。
REMOVED：写 **Reason** 与 **Migration**。RENAMED：用 `- FROM: ### Requirement: 旧名` 与 `- TO: ### Requirement: 新名` 成对书写。
结构标题（## ADDED Requirements、### Requirement:、#### Scenario:）以及 SHALL / MUST / GIVEN / WHEN / THEN / AND 保持英文，正文用简体中文。
-->
