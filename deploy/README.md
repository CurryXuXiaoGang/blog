# 部署手册

博客站点 `blog.curryxu.com` 的部署脚本说明。
站点运行在与「我的秘书」共用的 ECS 集群上，接入同一个共用 ALB，共享 HTTPS 证书的 SNI 扩展。

---

## 前置条件

### AWS 凭证与权限

- 安装 AWS CLI v2（`aws --version` 输出 `aws-cli/2.*`）。
- 凭证配置好并能访问 `ap-southeast-1`（`aws sts get-caller-identity` 返回正确账号）。
- 凭证对应的 IAM 实体需要的最低权限：CloudFormation 完整权限、ECS/ECR/ELB/Route53/IAM/Budgets/Secrets Manager 写权限（首次部署由具有管理员权限的 owner 执行）。

### 本地文件

复制配置文件模板并填写：

```bash
cp deploy/deploy.example.env deploy/deploy.local.env
# 编辑 deploy/deploy.local.env：填写 EXPECTED_ACCOUNT_ID、BUDGET_EMAIL
```

生成 auth-service-key：

```bash
openssl rand -hex 32 > deploy/auth-service-key.local
```

**重要**：`deploy/deploy.local.env` 和 `deploy/auth-service-key.local` 已在 `.gitignore` 中，绝不能提交到仓库。

### 共用基础设施

「我的秘书」的 `mysecretary-base` 栈必须处于 `CREATE_COMPLETE` 或 `UPDATE_COMPLETE` 状态。

脚本会自动从该栈读取 ALB ARN、HTTPS 监听器 ARN、集群名等信息；不会修改「我的秘书」栈的任何资源。

### 成本分配标签（可选但推荐）

预算功能依赖 AWS 成本分配标签 `Project`。在首次部署前，到「账单与成本管理 → 成本分配标签」激活用户定义的标签 `Project`（激活后最长 24 小时开始统计）。

未激活时脚本仍可正常部署，但会以 `CreateBudget=false` 跳过预算创建，并打印激活提示。激活后重新运行一次即可建立预算。

---

## 首次部署

### 1. 准备密钥

在同步密钥到博客之前，先将**同一个密钥**写入「我的秘书」的信任配置并上传、重启「我的秘书」，以确保两个服务在密钥轮换时保持兼容。

然后把密钥上传到 Secrets Manager：

```bash
deploy/deploy.sh secrets
```

### 2. 部署基础设施

```bash
deploy/deploy.sh infra
```

脚本执行流程：
1. 只读查询「我的秘书」栈，获取共用 ALB、监听器、集群信息
2. 核查 443 监听器默认动作仍指向「我的秘书」目标组
3. 核查 80 监听器是 HTTP_301 到 HTTPS 443
4. 检查优先级、主机名规则、DNS 记录无冲突
5. 拍摄部署前监听器快照
6. 部署 `curryxu-blog-base` 栈（ALB 规则、ACM 证书、目标组、执行角色、预算）
7. 拍摄部署后监听器快照，核对只新增 1 条规则和 1 张证书，默认动作不变
8. 确认「我的秘书」目标组仍有健康目标

首次部署约需 5–10 分钟。之后重复运行若没有变化，几秒即返回 0。

### 3. 发布站点

```bash
deploy/deploy.sh release
```

脚本执行流程：
1. 计算镜像标签（`git rev-parse --short=8 HEAD`，工作区有 `apps/web` 改动时带 `-dirty-<哈希>` 后缀）
2. 若 ECR 仓库已有同标签镜像，跳过构建与推送（幂等）
3. 否则 `docker build --platform linux/arm64` 并推送
4. 部署 `curryxu-blog-app` 栈（ECS Fargate 服务 + 任务定义 + 目标组注册）
5. 等待服务稳定（`aws ecs wait services-stable`）
6. 确认主部署使用这次发布的任务定义且状态为 COMPLETED；若断路器触发自动回滚则以非 0 退出

### 4. 全量部署（可选）

```bash
deploy/deploy.sh all
```

等同于依次运行 `infra → secrets → release → status → smoke`（幂等，可重复运行）。
若需跳过冒烟检查（例如在内网机器上运行），设置 `SKIP_SMOKE=1`：

```bash
SKIP_SMOKE=1 deploy/deploy.sh all
```

---

## 日常发布

每次推送新功能后只需运行一条命令：

```bash
deploy/deploy.sh release
```

或等价的简写（不经 deploy.sh 分发）：

```bash
deploy/release.sh
```

发布成功后脚本打印运行/期望任务数。

### 指定标签发布

需要固定标签时（例如在 CI 里传入 `$GITHUB_SHA`）：

```bash
deploy/release.sh --tag <标签>
```

---

## 回滚

```bash
deploy/deploy.sh rollback <标签>
# 例如：deploy/deploy.sh rollback abc12345
```

脚本会先确认目标标签在 ECR 仓库里存在，不存在就非 0 退出（不改线上）。
存在时使用现有栈参数（集群名、子网、密钥 ARN、期望任务数）直接部署，不需要重新指定。

查看仓库中可用的镜像标签：

```bash
aws ecr describe-images \
  --repository-name curryxu-blog-web \
  --query 'imageDetails[].imageTags[]' \
  --output text
```

---

## 重启

不换镜像、滚动重启服务（新任务健康检查通过后替换旧任务；若健康检查失败自动回滚）：

```bash
deploy/deploy.sh restart
```

---

## 查看状态

```bash
deploy/deploy.sh status
```

输出三个栈的状态、当前镜像标签、任务运行/期望数、监听器快照、「我的秘书」目标组健康目标数、访问地址及 `/healthz` 状态码。

---

## 冒烟检查

```bash
deploy/deploy.sh smoke
```

发布完成后对 `https://blog.curryxu.com` 执行 7 项匿名检查（不登录、不写入），输出「通过 <名称>」或「失败 <名称>：<原因>」，全部通过退出码 0，任一失败退出码 1。

| 检查项 | 说明 |
|---|---|
| `healthz` | `GET /healthz` → 200，含 `Cache-Control: no-store` |
| `home` | `GET /` → 200 |
| `http-redirect` | HTTP `/login?next=%2Faccount` → 301，Location 完整匹配 HTTPS 地址 |
| `hsts` | `Strict-Transport-Security` 头存在，`max-age ≥ 31536000`，不含 `includeSubDomains` 或 `preload` |
| `account-redirect` | `GET /account` → 3xx，Location 以 `${BASE_URL}/login?next=%2Faccount` 开头，不含 `0.0.0.0` 或端口号 |
| `login-page` | `GET /login` → 200 |
| `register-page` | `GET /register` → 200 |

域名解析失败（curl 退出码 6）时自动重试，间隔 15 秒，最多等待 300 秒，超时报告 `失败 dns：域名解析失败`。

**注意**：博客域名 `blog.curryxu.com` 解析到公网 IP，本地内网机器（包括 owner 自己的网络）可能无法解析此域名，建议在 CI 环境中运行冒烟检查，或通过 `SKIP_SMOKE=1` 跳过。
若需测试其他环境，可传入地址参数：

```bash
deploy/smoke.sh https://staging.curryxu.com
```

---

## CI 凭证

博客通过 GitHub OIDC 让 GitHub Actions 扮演一个最小权限 IAM 角色（`curryxu-blog-github-deploy`），无需长期密钥。

### 首次搭建

1. 确认账号里已有 GitHub OIDC 身份提供商（`token.actions.githubusercontent.com`）。
   如没有，到「IAM → 身份提供商 → 添加提供商」创建：
   - 类型：OpenID Connect
   - URL：`https://token.actions.githubusercontent.com`
   - Audience：`sts.amazonaws.com`

2. 部署 CI 角色栈（需要管理员凭证；`gh` 已登录的情况下运行）：

   ```bash
   deploy/deploy.sh ci-role
   ```

   脚本会：
   - 自动查找账号里的 OIDC 提供商 ARN
   - 用 `gh api` 判断该仓库的 OIDC `sub` 格式
   - 部署 `curryxu-blog-ci` 栈（`CAPABILITY_NAMED_IAM`）
   - 打印要写入 GitHub 的 secrets

3. 把脚本输出的两个值写入 GitHub 仓库的 `production` Environment：
   - `AWS_ROLE_ARN`：CI 角色的 ARN
   - `EXPECTED_ACCOUNT_ID`：AWS 账号 ID（防止在错误账号里操作）

### CI 角色权限说明

CI 角色仅授予发布站点所需的最小权限，严格排除以下危险操作：

| 权限类别 | 策略 |
|---|---|
| IAM 写操作（Create/Put/Attach/Update/Delete） | 禁止 |
| 读取密钥内容（`GetSecretValue`） | 禁止 |
| ELB 写操作 | 禁止（仅允许 Describe*） |
| 修改 `curryxu-blog-base` 栈 | 禁止 |
| 修改「我的秘书」任何资源 | 禁止（ECS 操作限定在 `curryxu-blog-web` 服务） |

允许的操作：ECR 登录与推送 `curryxu-blog-web` 镜像、CloudFormation 对 `curryxu-blog-app` 栈的变更集与查询、ECS 任务定义注册与 `curryxu-blog-web` 服务更新、只读 IAM（执行角色 PassRole 与读取）、EC2/ELB Describe*、DescribeSecret。

---

## 接入共用 ALB 的回退

博客通过在「我的秘书」共用的 HTTPS 443 监听器上增加一条 host-header 规则（优先级 100）和一张 ACM 证书接入。**监听器的默认动作始终指向「我的秘书」的目标组，博客不会修改它。**

每次部署脚本都会在部署前后拍快照，如果默认动作改变或证书数/规则数不符预期，脚本会以非 0 退出并打印回退命令。

### 秒级回退（只删博客规则）

如果需要快速将流量恢复到「我的秘书」独占状态，只需删除博客添加的监听器规则：

```bash
# 从 curryxu-blog-base 栈输出里取 ListenerRuleArn
RULE_ARN=$(aws cloudformation describe-stacks \
  --stack-name curryxu-blog-base \
  --query "Stacks[0].Outputs[?OutputKey=='ListenerRuleArn'].OutputValue | [0]" \
  --output text)

aws elbv2 delete-rule --rule-arn "$RULE_ARN"
```

删除规则后，`blog.curryxu.com` 的 HTTPS 请求将由默认动作转发到「我的秘书」（返回 404 或正常响应，取决于「我的秘书」的路由配置），**不会影响「我的秘书」的正常访问**。

### 完整回退（删博客所有资源）

如需彻底删除博客基础资源：

```bash
# 1. 先删 app 栈（Task 7 部署；如果尚未部署可跳过）
aws cloudformation delete-stack --stack-name curryxu-blog-app
aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-app

# 2. 再删 base 栈（会同时删除 ALB 规则、证书和 Route 53 记录）
aws cloudformation delete-stack --stack-name curryxu-blog-base
aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-base
```

**注意**：先删 app 栈，再删 base 栈。base 栈里有 app 栈依赖的目标组和执行角色，顺序不能反。

### 核查「我的秘书」服务健康

回退后确认「我的秘书」服务正常：

```bash
curl -si https://mysecretary.curryxu.com/health | head -5
```
