# Tasks

## 1. 点选分类标签

- [x] 1.1 加八个分类的固定名单与写法对照（Req: 点选分类标签；Verify: Vitest 覆盖大小写、全角、空白与不是分类的名称）
- [ ] 1.2 标签区加八个开关按钮，已选的不再重复列出，写法以分类为准（Req: 点选分类标签、编辑标签；Verify: `TagField.test.tsx`，原有用例只改占位文字与按组查找两处）
- [ ] 1.3 端到端走一遍：选上、保存、重开、取消、320px、键盘、axe（Req: 点选分类标签；Verify: `write-tags.spec.ts`）
- [ ] 1.4 让编辑页里打开不点不变、点完马上发布不漏、保存失败重试不少、按钮不被推走（Req: 点选分类标签；Verify: `Editor.test.tsx`）
- [ ] 1.5 端到端验证没加完的字不丢、三种宽度下按钮不换位置（Req: 点选分类标签、编辑标签；Verify: `write-tags.spec.ts`）

## Workflow follow-up

- 请主人给旧文章补上分类标签
