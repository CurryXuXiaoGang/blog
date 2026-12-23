# 部署手册

博客站点 `blog.curryxu.com` 的部署脚本说明。
站点运行在与「我的秘书」共用的 ECS 集群上，接入同一个共用 ALB，共享 HTTPS 证书的 SNI 扩展。

---

## 目录

- [前置条件](#前置条件)
- [首次部署](#首次部署)
- [上线后手工验收清单](#上线后手工验收清单)
- [日常发布](#日常发布)
- [回滚](#回滚)
- [重启](#重启)
- [查看状态](#查看状态)
- [冒烟检查](#冒烟检查)
- [CI 凭证](#ci-凭证)
- [接入共用 ALB 的回退](#接入共用-alb-的回退)
- [费用](#费用)
- [排错](#排错)
- [删除顺序](#删除顺序)

---

## 前置条件

### AWS 凭证与权限

- 安装 AWS CLI v2（`aws --version` 输出 `aws-cli/2.*`）。
- 凭证配置好并能访问 `ap-southeast-1`，自检：

  ```bash
  aws sts get-caller-identity
  ```

  预期输出含正确的 `Account`、`UserId`、`Arn`；若出现 SSL 错误，参见[排错](#排错)。
- 凭证对应的 IAM 实体需要的最低权限：CloudFormation 完整权限、ECS/ECR/ELB/Route53/IAM/Budgets/Secrets Manager 写权限（首次部署由具有管理员权限的 owner 执行）。

### Docker 与工具

- Docker 正在运行（`docker info` 无报错）。
- `gh` 已登录（`gh auth status` 显示已认证的账号）；部署 CI 角色栈时需要。

### 网络

- 公司网络可能在 `aws` 命令上出现 SSL 错误，请换用手机热点或其他非企业网络。
- Owner 本机可能无法解析 `blog.curryxu.com`；冒烟检查须在能连接的网络上运行，或在 GitHub Actions 里做（见[冒烟检查](#冒烟检查)）。

### 本地文件

复制配置文件模板并填写所有变量：

```bash
cp deploy/deploy.example.env deploy/deploy.local.env
```

`deploy/deploy.local.env` 的每个变量说明：

| 变量 | 说明 |
|---|---|
| `EXPECTED_ACCOUNT_ID` | AWS 账号 ID，防止在错误账号里操作 |
| `BUDGET_EMAIL` | 超预算时的邮件告警收件人 |
| `BUDGET_LIMIT_USD` | 预算上限，默认 `20`，只统计博客（见[费用](#费用)） |
| `AUTH_KEY_FILE` | auth-service-key 文件路径，默认 `deploy/auth-service-key.local` |

生成 auth-service-key：

```bash
openssl rand -hex 32 > deploy/auth-service-key.local
chmod 600 deploy/auth-service-key.local
```

**重要**：`deploy/deploy.local.env` 和 `deploy/auth-service-key.local` 已在 `.gitignore` 中，绝不能提交到仓库。

### 共用基础设施

「我的秘书」的 `mysecretary-base` 栈必须处于 `CREATE_COMPLETE` 或 `UPDATE_COMPLETE` 状态。

脚本会自动从该栈读取 ALB ARN、HTTPS 监听器 ARN、集群名等信息；不会修改「我的秘书」栈的任何资源。

### 成本分配标签（首次部署前激活）

预算功能依赖 AWS 成本分配标签 `Project`。在首次部署前：

1. 登录「账单与成本管理 → 成本分配标签」。
2. 在「用户定义的标签」里找到 `Project`，点击「激活」。
3. 激活后**最长 24 小时**开始统计；未激活时脚本仍可正常部署，但会以 `CreateBudget=false` 跳过预算创建并打印激活提示，激活后重新运行一次即可建立预算。

---

## 首次部署

**建议在「我的秘书」访问量较低的时段（工作日深夜）执行，以减少万一需要紧急回退时的影响。**

### 0. 自检

```bash
aws --version          # 应输出 aws-cli/2.*
aws sts get-caller-identity
docker info            # Docker 正在运行
gh auth status         # gh 已登录
```

如果 `aws sts get-caller-identity` 返回 SSL 错误，换用手机热点后重试。

**记录「我的秘书」服务健康基线**（部署前），并保留输出用于上线后对比：

```bash
curl -si https://mysecretary.curryxu.com/health | head -5
```

预期输出首行为 `HTTP/2 200`；若无法访问，换用手机热点或其他非企业网络。

### 1. 将密钥加入「我的秘书」

**必须先将新密钥写入「我的秘书」的信任配置，上传并重启「我的秘书」，然后再执行后续步骤。** 这样两个服务在密钥轮换窗口内都能接受请求。

操作步骤请参考「我的秘书」仓库的部署文档；操作完成后「我的秘书」服务正常运行后再继续。

### 2. 部署基础设施（首次约 5–10 分钟）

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

预期输出末尾包含：`[INFO] infra 部署完成` 以及监听器快照对比（规则与证书数）。

如失败：
- `UPDATE_ROLLBACK_FAILED`：参见[排错](#排错)。
- `已有 blog.curryxu.com 记录或规则`：先确认是不是本次之前的残留资源，若是请先[删除顺序](#删除顺序)后重跑。
- 默认动作改变：脚本打印回退命令，参见[接入共用 ALB 的回退](#接入共用-alb-的回退)。

### 3. 上传密钥到 Secrets Manager

```bash
deploy/deploy.sh secrets
```

预期输出：`[INFO] 密钥已上传：arn:aws:secretsmanager:ap-southeast-1:...`

如失败：检查 AWS 凭证与 `deploy/auth-service-key.local` 是否存在；密钥文件权限须为 `600`。

### 4. 发布站点（首次约 3–5 分钟）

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

预期输出末尾包含运行/期望任务数（如 `1/1`）。

如失败（断路器触发自动回滚）：脚本输出「回滚」字样与栈状态；运行 `deploy/deploy.sh status` 查看当前状态，或运行 `deploy/deploy.sh rollback <上一个稳定标签>` 回到已知好版本。

### 5. 查看状态

```bash
deploy/deploy.sh status
```

验读要点：三个栈均为 `CREATE_COMPLETE` 或 `UPDATE_COMPLETE`；`tasks: 1/1`（运行/期望均为 1）；「我的秘书」目标组健康目标 ≥ 1；`/healthz` 状态码 `200`。

### 6. 冒烟检查

在能连接 `blog.curryxu.com` 的网络上运行：

```bash
deploy/deploy.sh smoke
```

如本机无法连接：
- 在 GitHub Actions 里手动触发发布流水线（`workflow_dispatch`，`mode: smoke`）。
- 或在首次部署完成后，通过 `SKIP_SMOKE=1` 跳过本地冒烟，改由 CI 在下次推送时验证。

### 7. 全量部署（可选）

```bash
deploy/deploy.sh all
```

等同于依次运行 `infra → secrets → release → status → smoke`（幂等，可重复运行）。
若需跳过冒烟检查（例如在内网机器上运行），设置 `SKIP_SMOKE=1`：

```bash
SKIP_SMOKE=1 deploy/deploy.sh all
```

---

## 上线后手工验收清单

首次部署完成后，在能访问 `blog.curryxu.com` 的网络上进行以下验收，把结果记入 `verification.md`。需要能正常收邮件的网络与邮箱；不能连接 `blog.curryxu.com` 时参见[冒烟检查](#冒烟检查)。

### 自动冒烟（部署流水线已跑）

- [ ] `deploy/deploy.sh smoke` 7 项全部通过（或 CI `mode: smoke` 通过）

### HTTPS 与基本访问

- [ ] `GET https://blog.curryxu.com/healthz` → 200，响应体含 `{"status":"ok"}`，含 `Cache-Control: no-store`
- [ ] `GET https://blog.curryxu.com/` → 200，首页内容正常显示，无 JS 报错
- [ ] 在浏览器中打开 `https://blog.curryxu.com/`，点击地址栏的锁图标，证书颁发给 `blog.curryxu.com`，有效期正常
- [ ] `GET http://blog.curryxu.com/` → 301，`Location` 指向 `https://blog.curryxu.com/`（由共用 ALB 的 80 监听器完成）
- [ ] 响应头含 `Strict-Transport-Security`，`max-age ≥ 31536000`，不含 `includeSubDomains` 或 `preload`
- [ ] `GET https://blog.curryxu.com/account` → 3xx，`Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头
- [ ] `GET https://blog.curryxu.com/login` → 200，登录表单显示正常
- [ ] `GET https://blog.curryxu.com/register` → 200，注册表单显示正常

### 任务网络隔离（站点任务只接受来自 ALB 的连接）

取得站点任务的公网 IP（只读查询，不调用写接口）：

```bash
TASK_ARN=$(aws ecs list-tasks \
  --cluster mysecretary \
  --service-name curryxu-blog-web \
  --query 'taskArns[0]' --output text)

aws ecs describe-tasks \
  --cluster mysecretary \
  --tasks "$TASK_ARN" \
  --query 'tasks[0].attachments[0].details[?name==`networkInterfaceId`].value | [0]' \
  --output text
```

再用上一步输出的 ENI ID 查公网 IP：

```bash
aws ec2 describe-network-interfaces \
  --network-interface-ids <eni-id> \
  --query 'NetworkInterfaces[0].Association.PublicIp' \
  --output text
```

验证公网直连不可达（`nc` 应超时或拒绝，不能连通）：

```bash
nc -w 10 <站点任务公网IP> 3000
# 预期：超时或 connection refused，退出码 1
echo "nc 退出码：$?"
```

- [ ] `nc -w 10 <任务公网IP> 3000` 退出码非 0（连接不可达）

### 账号流程（需能收验证邮件的网络；结果记入 verification.md）

以下三步组成一次完整的测试账号生命周期验收：

1. **注册**：填写一个测试邮箱与密码，收到验证邮件，点击链接后账号激活
2. **登录**：用该账号登录，访问 `/account` → 200，账号页正常显示
3. **注销**：在账号页点击注销，确认：
   - 首页显示注销成功提示（或跳转登录页）
   - 再次用同一邮箱和密码登录，失败（提示邮箱或密码错误）

- [ ] 注册 → 登录 → 注销 三步流程通过，注销后原账号无法再登录

### 访客 IP 通道与限流归属（D21）

在能访问博客站点的网络上，在同一分钟内通过浏览器登录表单或 curl 对 `/login` 发送 11 次请求，使用**不存在**的测试邮箱，每次请求伪造不同的 `X-Forwarded-For` 头（模拟不同来源 IP）：

- 前 10 次：响应含「邮箱或密码错误」（限流未触发，来自不同伪造 IP）
- 第 11 次：响应含限流提示（说明博客服务器自己的真实出口 IP 被限流，`AUTH_API_SERVICE_KEY` 配对失败时的降级行为）

**注意**：此测试不需要在请求里放 `AUTH_API_SERVICE_KEY`；通过浏览器正常填表即可。要求 `AUTH_API_SERVICE_KEY` 已正确添加到「我的秘书」的 `auth.trusted_client_ip_keys` 中——若未配对，来自博客服务器的所有请求都会按同一出口 IP 计数，10 次即触发限流（无需伪造 `X-Forwarded-For`，第 11 次就会是限流）。

- [ ] 伪造 `X-Forwarded-For` 的 11 次请求中，第 11 次触发限流（或未配对时第 11 次即触发）

### 回滚演练

用上一次发布的镜像标签执行回滚，确认旧版本仍可访问，然后再发布回最新版：

```bash
# 1. 查可用镜像标签（取倒数第二个）
aws ecr describe-images \
  --repository-name curryxu-blog-web \
  --query 'sort_by(imageDetails, &imagePushedAt)[-2].imageTags[0]' \
  --output text

# 2. 回滚
deploy/deploy.sh rollback <上一个标签>

# 3. 验证旧版本正常
curl -si https://blog.curryxu.com/healthz | head -3   # 应为 200

# 4. 恢复最新版
deploy/deploy.sh release
```

- [ ] `deploy/deploy.sh rollback <标签>` 成功，`/healthz` 返回 200
- [ ] `deploy/deploy.sh release` 恢复最新版，`/healthz` 返回 200

### 「我的秘书」服务不受影响

- [ ] `curl -si https://mysecretary.curryxu.com/health | head -5` → HTTP 200（与部署前基线一致）
- [ ] `deploy/deploy.sh status` 输出「我的秘书」目标组健康目标数 ≥ 1

### 上线后第一周跟踪（非阻塞）

- [ ] 激活成本分配标签 `Project` 后满 24 小时：在「账单与成本管理 → 预算」中确认 `curryxu-blog-monthly` 出现并显示实际花费（激活后当天可能仍为 0，次日起有数据）
- [ ] 上线后 7 天内：在 CloudWatch 告警控制台确认 `MemoryUtilization` 与 `CpuUtilization` 告警无持续触发（若有，参见[排错](#排错)的规格升级路径）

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

---

## 费用

### 月度成本估算

以下估算基于 2026-12 新加坡区按需价，1 个任务 24 × 7 常驻。

| 项目 | 月费（美元） | 说明 |
|---|---|---|
| Fargate ARM 站点 0.25 vCPU / 0.5 GB | 9.0 | 24 × 7 常驻，1 个任务 |
| 站点任务的公网 IPv4 × 1 | 3.65 | 每个 0.005 美元/小时；没有 NAT，任务要靠它拉镜像、连认证服务 |
| Secrets Manager × 1（`auth-service-key`） | 0.4 | 每个密钥 0.40 美元/月 |
| CloudWatch Logs（站点日志，估算低于 1 GB/月） | 约 0.3 | 保留 14 天 |
| CloudWatch 告警 × 4 | 0–0.4 | 账号内前 10 条标准告警免费，超出每条 0.10 |
| 预算 × 1 | 0–0.6 | 账号内前 2 个预算免费，超出每个约 0.6 |
| ECR 存储（约 1 GB） | 约 0.1 | 每 GB 0.10 美元 |
| Route 53 记录与查询 | 低于 0.1 | 托管区已存在，记录本身不收费 |
| ALB（共用）增量 | 约 0 | 小时费已含在「我的秘书」里；博客流量极小，新增 LCU 可忽略 |
| ACM 证书、ECS 集群、SNS 邮件、共用的告警主题 | 0 | |
| 数据传输 | 约 0 | 账号每月前 100 GB 出站免费 |
| **合计** | **约 14（13.6–14.6）** | 对比全部单建约 84 美元 |

### 预算口径

预算只统计带标签 `Project=curryxu-blog` 的资源：Fargate 9.0 + 密钥 0.4 + 日志 0.3 + 告警 ≤ 0.4 + ECR 0.1 约 **10 美元**，在上限 20 之内。

**不在这条预算里**：站点任务的公网 IPv4（3.65）和共用 ALB（已在「我的秘书」的账号级预算覆盖）。

### 激活成本分配标签

预算按标签筛选。首次部署前，到「账单与成本管理 → 成本分配标签」激活用户定义的标签 `Project`（激活后最长 24 小时开始统计）。未激活时脚本仍可正常部署，以 `CreateBudget=false` 跳过预算创建；激活后重跑 `deploy/deploy.sh infra` 即可建立预算。

### 更省的选项（均未采纳）

| 选项 | 节省 | 代价 |
|---|---|---|
| Fargate Spot | 约 −6 美元 | 要独立集群并配置容量提供者；任务可能被回收，造成数分钟中断 |
| SSM SecureString 代替 Secrets Manager | 约 −0.4 美元 | 偏离 arch.md §7「密钥放 Secrets Manager」 |
| 不建博客预算 | 约 −0.6 美元 | 由「我的秘书」的账号级预算覆盖，失去博客单独的用量可见性 |

---

## 排错

### 公司网络出现 SSL 错误

`aws` 命令报 `x509: certificate signed by unknown authority` 或类似 SSL 错误。

**解决**：换用手机热点或其他非企业代理网络后重试。

### 栈卡在 UPDATE_ROLLBACK_FAILED

CloudFormation 栈停在 `UPDATE_ROLLBACK_FAILED` 状态时，无法直接更新。

**解决**：

```bash
aws cloudformation continue-update-rollback \
  --stack-name <栈名>
```

如仍失败，到 CloudFormation 控制台查看失败事件，手动修复阻塞的资源（例如安全组仍被引用），再重试 `continue-update-rollback`。

### 首次 CI 发布被 AccessDenied

首次真实发布时，CI 角色可能因遗漏的隐含权限被 IAM 拒绝（`AccessDeniedException`）。

**解决**：
1. 在 CloudTrail 里查找被拒绝的操作名（`eventSource`、`eventName`、`errorCode=AccessDenied`）。
2. 由管理员在 `curryxu-blog-ci` 栈的 CI 角色策略里补充对应的权限。
3. 重新运行 `deploy/deploy.sh ci-role` 更新栈，之后在 GitHub Actions 里重新触发发布。

### 密钥与「我的秘书」配对与轮换

轮换 `auth-service-key` 时，**必须先加后删**，以避免两端不兼容的时间窗：

1. 生成新密钥：`openssl rand -hex 32 > deploy/auth-service-key.local`
2. 将新密钥加入「我的秘书」的信任配置（`auth.trusted_client_ip_keys` 增加新值）并上传、重启「我的秘书」，确认服务正常。
3. 运行 `deploy/deploy.sh secrets` 上传新密钥到 Secrets Manager（此时旧密钥已被覆盖）。
4. 重启博客服务让新密钥生效：`deploy/deploy.sh restart`。
5. 从「我的秘书」的信任配置里移除旧密钥，上传、重启「我的秘书」。

### MemoryUtilization 告警 / OutOfMemoryError

收到 `MemoryUtilization` 超过 80% 的告警，或 ECS 停止原因含 `OutOfMemoryError`。

**升级路径（按 D6）**：
1. 先修改 `deploy/cfn/app.yaml` 的 `WebMemory` 参数默认值为 `'1024'`（0.25 vCPU / 1 GB，约 10.6 美元/月），然后运行 `deploy/deploy.sh release` 重新部署服务；
2. 若 `CpuUtilization` 持续超过 70% 或首页响应明显变慢，再修改 `WebCpu` 为 `'512'`（0.5 vCPU / 1 GB，约 18 美元/月），再运行 `deploy/deploy.sh release`。

注意：`deploy/cfn/app.yaml` 的修改必须通过 `deploy/deploy.sh release` 才能生效（部署 `curryxu-blog-app` 栈）。
`deploy/deploy.sh infra` 部署的是 `deploy/cfn/base.yaml`，不影响服务规格。

---

## 删除顺序

如需完整删除博客所有资源，**按以下顺序操作**：

1. **删除 app 栈**（ECS 服务与任务定义）：

   ```bash
   aws cloudformation delete-stack --stack-name curryxu-blog-app
   aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-app
   ```

2. **删除 ci 栈**（GitHub OIDC 角色）：

   ```bash
   aws cloudformation delete-stack --stack-name curryxu-blog-ci
   aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-ci
   ```

3. **删除 base 栈**（ALB 规则、ACM 证书、目标组、DNS 记录、执行角色、日志组、预算）：

   ```bash
   aws cloudformation delete-stack --stack-name curryxu-blog-base
   aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-base
   ```

4. **手动删除密钥**（CloudFormation 不管理密钥内容，需手动删除）：

   ```bash
   aws secretsmanager delete-secret \
     --secret-id curryxu-blog/auth-service-key \
     --force-delete-without-recovery
   ```

### 顺序的原因

- app 栈的任务安全组引用了 base 栈的 ALB 安全组，必须先删 app 栈，否则 base 栈会因安全组被引用而删除失败。
- ci 栈独立，可与 base 栈顺序互换，建议先删。
- base 栈删除后，ALB 监听器恢复到博客接入前的状态，「我的秘书」流量不受影响。

### 对「我的秘书」的影响

删除 base 栈会同时删除博客添加的监听器规则与证书，**不影响「我的秘书」的默认动作**。
删除后确认「我的秘书」服务正常：

```bash
curl -si https://mysecretary.curryxu.com/health | head -5
```

**注意**：如果先尝试删除「我的秘书」的 `mysecretary-base` 栈（例如在关闭「我的秘书」时），因为集群里有博客服务、ALB 安全组被博客任务安全组引用，会**删除失败**——这是保护机制。请先按上述顺序删除博客所有资源，再操作「我的秘书」。
