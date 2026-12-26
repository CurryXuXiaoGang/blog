# Spec Delta

## ADDED Requirements

### Requirement: 不存在的地址显示中文说明页
访问不存在的地址时，站点 MUST 返回状态 404 并显示中文说明页：页眉、页脚照常，正文有一个说明页面不存在的标题和回到首页的链接。

#### Scenario: 打开不存在的地址
- **WHEN** 访客打开 /no-such-page
- **THEN** 响应状态是 404，页面唯一的一级标题是「页面不存在」，正文有指向 / 的链接「回到首页」

#### Scenario: 两种外观下的可访问性
- **GIVEN** 系统偏好分别为浅色与深色
- **WHEN** 访客打开 /no-such-page，对页面运行自动化无障碍检查
- **THEN** 两次检查都报告 0 项 serious 或 critical 问题

## MODIFIED Requirements

### Requirement: 页面正文与页眉对齐
站点每个页面的正文 MUST 与页眉共用同一套左右边距：正文的左边缘与页眉站名的左边缘对齐，且不贴视口边缘。边距在视口宽 1024px 及以上为 24px，640px 至 1023px 为 16px，640px 以下为 12px；内容区最宽 1200px 并居中。

#### Scenario: 桌面宽度下正文不贴边
- **GIVEN** 视口宽 1280px，高 800px
- **WHEN** 访客打开首页
- **THEN** 标题「curryxu」的左边缘与页眉站名「curryxu」的左边缘位置相同（相差不超过 1px），且距视口左边缘不少于 24px

#### Scenario: 平板宽度下正文不贴边
- **GIVEN** 视口宽 768px，高 1024px
- **WHEN** 访客打开首页
- **THEN** 标题「curryxu」的左边缘与页眉站名「curryxu」的左边缘位置相同（相差不超过 1px），且距视口左边缘 16px

#### Scenario: 手机宽度下正文不贴边
- **GIVEN** 视口宽 320px，高 640px
- **WHEN** 访客打开首页
- **THEN** 标题「curryxu」的左边缘与页眉站名「curryxu」的左边缘位置相同（相差不超过 1px），且距视口左边缘 12px，页面没有横向滚动条

#### Scenario: 其他页面同样对齐
- **GIVEN** 视口宽 1280px，高 800px
- **WHEN** 访客打开 /no-such-page
- **THEN** 页面标题的左边缘与页眉站名「curryxu」的左边缘位置相同（相差不超过 1px）
