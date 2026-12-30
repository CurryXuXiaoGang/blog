# Tasks

## 1. 投递包与本地检查

- [x] 1.1 增加读取图片拍摄方向的检查（Req: 图片按现有规则处理；Verify: `tests/unit/test_images.py`）
- [x] 1.2 实现解包、格式与字段检查、内容编号和占位名替换（Req: 投递包必须完整且合格；Verify: `tests/unit/test_draft_package.py`）

## 2. 存成草稿

- [x] 2.1 把合格包经现有上传与新建逻辑存成草稿，处理重复、删后重传与地址占用（Req: 投递的文章存成草稿、地址被占用时不覆盖、重复投递不产生第二份；Verify: `tests/integration/test_agent_drafts.py`）
- [x] 2.2 保存前核对整包额度，中途失败可重试复用（Req: 用量上限与半途失败；Verify: 同上文件的额度与存储故障用例）
- [x] 2.3 按要求替换没人改过的代存草稿，删旧与存新同一事务（Req: 按要求替换没人改过的代存草稿；Verify: 同上文件的替换用例）

## 3. 收件处理

- [x] 3.1 给存储适配器加列举收件与限长读取（Req: 收件处理不影响读者和写作；Verify: `tests/integration/test_storage.py`）
- [x] 3.2 处理一轮收件：写结果、删包、暂时失败保留（Req: 投递方得到结果、收件内容按期清除；Verify: `tests/integration/test_agent_inbox.py`）
- [ ] 3.3 在 lifespan 里每 60 秒运行一轮，错误不外溢、不停止（Req: 收件处理不影响读者和写作；Verify: 同上文件）

## 4. 权限与部署

- [ ] 4.1 在 base 模板加参数、授权、两条过期规则与任务角色的列举权限（Req: 通道权限最多只能存草稿、收件内容按期清除；Verify: `make deploy-check`，记录 cfn-lint 结果）
- [ ] 4.2 让 `infra.sh` 每次传调用方参数，更新示例配置与部署说明（Req: 通道权限最多只能存草稿；Verify: `make deploy-check`）

## 5. 投递工具与说明

- [ ] 5.1 写投递命令：试跑、身份核对、上传、等结果（Req: 投递工具只用指定的登录、投递方得到结果；Verify: `tests/unit/test_agent_draft_tool.py`）
- [ ] 5.2 写用法页，更新能力地图与架构基线的偏离记录（Req: 投递的文章存成草稿；Verify: 按用法页的示例文件夹试跑通过，`make check` 与 `make e2e` 通过）

## Workflow follow-up

- owner 按 design.md 的 Migration Plan 在合并前运行 `infra`。
- 上线后用真实登录投递一篇，核对草稿、预览与发布；核对同一登录经通道拿不到图片前缀（实际结果写入 verification.md 的 Human Acceptance）。
