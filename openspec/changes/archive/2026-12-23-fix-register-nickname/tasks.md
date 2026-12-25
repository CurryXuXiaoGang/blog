# Tasks

## 1. 注册请求带上合格的昵称

- [x] 1.1 新增昵称规则（去首尾空白、按码点计 1 至 20、禁用控制字符与行段分隔符）并让 `validateRegister` 按协议、邮箱、验证码、昵称、密码的顺序检查（Req: 注册输入校验；Verify: `pnpm --dir apps/web exec vitest run src/features/account/validation.test.ts`，表驱动用例先红后绿）
- [x] 1.2 让 `registerAction` 在服务端再校验昵称并只发送去掉首尾空白的昵称，认证客户端的注册入参加 `nickname`（Req: 邮箱验证码注册并自动登录；Verify: `pnpm --dir apps/web exec vitest run src/features/account/actions/register.test.ts src/lib/auth-api/client.test.ts`，替身收到的请求体含昵称）
- [x] 1.3 在注册页的验证码与密码之间加「昵称」输入框，提示挂在昵称框下并聚焦，注册失败与发送验证码失败时保留昵称（Req: 邮箱验证码注册并自动登录、注册输入校验、发送注册验证码、认证服务异常时的表现；Verify: `pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx`，`pnpm --dir apps/web exec tsc --noEmit` 无输出）

## 2. 认证服务拒绝昵称时就地提示

- [x] 2.1 让注册操作识别认证服务的昵称错误（数组、字符串、英文三种形态），`ApiError` 带 `field: 'nickname'` 与页面自己的文案「昵称需要 1 到 20 个字符，不能包含换行」，`registerAction` 透传（Req: 认证服务拒绝昵称时就地提示；Verify: `pnpm --dir apps/web exec vitest run src/lib/auth-api/errors.test.ts src/features/account/actions/register.test.ts`，其他 400 不带 `field`）
- [x] 2.2 让注册页把带 `field: 'nickname'` 的失败显示在昵称框下并聚焦，其他失败仍显示在表单上方（Req: 认证服务拒绝昵称时就地提示；Verify: `pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx`）

## 3. 测试替身同步

- [x] 3.1 让认证服务替身要求昵称，用独立实现按真实规则校验（顺序为昵称、密码、验证码，400 的 `message` 为数组），账号昵称取自请求而不是邮箱前缀（Req: 认证服务拒绝昵称时就地提示、注册输入校验；Verify: `pnpm --dir apps/web exec vitest run src/testing/auth-stub`，缺昵称、空昵称、21 个汉字、含 U+2028 都得到 400）

## 4. 端到端用例与操作文档

- [x] 4.1 在 `register.spec.ts` 里给已有的注册用例补上昵称，并新增昵称为空、20 个表情、替身注入 400 后改正重提的用例（Req: 邮箱验证码注册并自动登录、注册输入校验、认证服务拒绝昵称时就地提示；Verify: `make e2e E2E_ARGS="e2e/register.spec.ts"`）
- [x] 4.2 在 `login.spec.ts`、`credentials.spec.ts`、`rate-limit-headers.spec.ts`、`keyboard.spec.ts` 填写注册表单的步骤里补上昵称（Req: 邮箱验证码注册并自动登录；Verify: `make e2e`）
- [x] 4.3 在 `deploy/README.md` 账号流程第 2 步补上昵称（Req: 邮箱验证码注册并自动登录；Verify: `bash deploy/tests/run.sh` 末行失败数为 0）

## 5. 全量验证

- [x] 5.1 在最终树上跑全量检查并记录证据（Req: 全部；Verify: `make check`、`make e2e`、`gitleaks git .`（与 CI 同一调用）通过，命令、输出摘要与 commit SHA 写入 verification.md）

## Workflow follow-up

- owner 决定发布后重新发布站点，再用一次性测试邮箱按 `deploy/README.md` 的账号流程手工走一遍：填昵称注册、退出、登录、注销（注销会同时注销该邮箱在「我的秘书」的账号）。
- 另开新会话运行 `/openspec-verify-change fix-register-nickname`。
