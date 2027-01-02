# 部署手册

博客站点 `blog.curryxu.com` 的部署脚本说明。
站点与后端（同一个 ECS 任务里的两个容器）运行在与「我的秘书」共用的 ECS 集群上，接入同一个共用 ALB，共享 HTTPS 证书的 SNI 扩展。

---

## 目录

- [前置条件](#前置条件)
- [首次部署](#首次部署)
- [上线后手工验收清单](#上线后手工验收清单)
- [启用博客后端的上线步骤](#启用博客后端的上线步骤)
- [账号功能下线的上线步骤](#账号功能下线的上线步骤)
- [启用写作接口的上线步骤](#启用写作接口的上线步骤)
- [启用图片上传的上线步骤](#启用图片上传的上线步骤)
- [图片桶](#图片桶)
- [机器人投递草稿](#机器人投递草稿)
- [作者账号编号](#作者账号编号)
- [待审核提醒](#待审核提醒)
- [本机联调写作页面](#本机联调写作页面)
- [急的时候先做什么](#急的时候先做什么)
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
- 凭证对应的 IAM 实体需要的最低权限：CloudFormation 完整权限、ECS/ECR/ELB/Route53/IAM/Budgets/CloudWatch Logs 写权限与安全组规则写权限（首次部署由具有管理员权限的 owner 执行）。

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
| `WEB_DESIRED_COUNT` | （可选）站点期望任务数；不写就取 `deploy/cfn/app.yaml` 里 `WebDesiredCount` 的默认值（目前 1）。只影响本机的发布，CI 读不到这个文件，见[规格与期望任务数](#规格与期望任务数) |

**重要**：`deploy/deploy.local.env` 已在 `.gitignore` 中，绝不能提交到仓库。

### 共用基础设施

「我的秘书」的 `mysecretary-base` 栈必须处于 `CREATE_COMPLETE`、`UPDATE_COMPLETE`、`UPDATE_ROLLBACK_COMPLETE` 或 `IMPORT_COMPLETE` 状态。

脚本会自动从该栈读取 ALB ARN、HTTPS 监听器 ARN、集群名等信息，后端另需它的 `DbEndpoint`、`BlogDbSecretArn`、`DbSecurityGroupId` 三个输出；不会修改「我的秘书」栈里的资源。博客 `base` 栈只在它的数据库安全组上加一条独立的入站规则（博客任务到 5432）。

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

### 1. 部署基础设施（首次约 5–10 分钟）

```bash
deploy/deploy.sh infra
```

脚本执行流程：
1. 只读查询「我的秘书」栈，获取共用 ALB、监听器、集群信息
2. 核查 80 监听器是 HTTP_301 到 HTTPS 443
3. 检查优先级、主机名规则、DNS 记录无冲突
4. 拍摄部署前监听器快照（默认动作、每张证书的 ARN 与是否默认证书、每条规则的优先级、条件与动作）
5. 部署 `curryxu-blog-base` 栈（ALB 规则、ACM 证书、目标组、DNS 记录、镜像仓库 `curryxu-blog-web` 与 `curryxu-blog-api`、日志组 `/ecs/curryxu-blog/web` 与 `/ecs/curryxu-blog/api`、执行角色与它读 `blog/db` 密钥的权限、私有图片桶与读写它的任务角色、到共用数据库的入站规则、[待审核提醒](#待审核提醒)的指标过滤器与告警、预算）
6. 拍摄部署后监听器快照，与部署前整体对比：默认动作与博客以外的每条规则完全一致，博客规则存在，已有证书都还在（首次部署只多 1 张，重复运行不多）

默认动作指向哪里不限（转发或固定响应都可以），博客不修改它。规则条件里含回源密钥，脚本只比较、不打印。

预期输出末尾是下面这一行（行首带 `[时:分:秒]` 时间戳）：

```
栈 curryxu-blog-base 部署完成。监听器快照正常（默认动作与已有规则未变，已有证书都在，新增 1 张）。
```

首次部署新增 1 张证书，重复运行为 0 张。

如失败：
- `UPDATE_ROLLBACK_FAILED`：参见[排错](#排错)。
- 监听器上已有匹配 `blog.curryxu.com` 的主机名规则，或托管区里已有它的 DNS 记录：先确认是不是本次之前的残留资源，若是请先[删除顺序](#删除顺序)后重跑。
- 优先级 100 已被另一条规则占用：按提示运行 `aws elbv2 describe-rules --listener-arn … --query 'Rules[].[Priority,RuleArn,Actions[0].TargetGroupArn]'` 查清是谁加的（不带 `--query` 会打印规则条件里的回源密钥）；确认与博客无关后，由 owner 决定新的优先级并改 `deploy/infra.sh` 里新栈的默认值（脚本没有为它提供配置项；监听器上现有「我的秘书」的规则 110、111，不占 100，正常遇不到）。
- 默认动作、已有规则或证书改变：脚本打印回退命令；博客规则缺失：脚本打印恢复办法。两种情况都见[接入共用 ALB 的回退](#接入共用-alb-的回退)。

### 2. 发布站点（首次约 3–5 分钟）

```bash
deploy/deploy.sh release
```

脚本执行流程：
1. 检查 `curryxu-blog-base` 栈就绪，且有后端需要的六个输出（`ApiRepositoryUri`、`ApiLogGroupName`、`DbHost`、`DbSecretArn`、`MediaBucketName`、`TaskRoleArn`）；缺任一项就在任何写操作之前退出
2. 计算镜像标签（`git rev-parse --short=8 HEAD`，工作区有 `apps/web` 或 `apps/api` 改动时带 `-dirty-<哈希>` 后缀）；站点与后端两个镜像用同一个标签
3. 构建前先查一次后端仓库权限：被拒（通常是跑了 `infra` 还没跑 `ci-role`）就停下并提示，什么都不构建、不推送。然后依次处理两个镜像：仓库里已有同标签镜像就跳过（幂等），否则 `docker build --platform linux/arm64` 并推送；两个都就绪后才动任何栈
4. 部署 `curryxu-blog-migrate` 栈（只有任务定义），用它运行一次性任务 `alembic upgrade head` 并等它停止；退出码不是 0 就停，应用不更新
5. 部署 `curryxu-blog-app` 栈（ECS Fargate 服务 + 任务定义 + 目标组注册）
6. 等待服务稳定（`aws ecs wait services-stable`）
7. 确认主部署使用这次发布的任务定义且状态为 COMPLETED；若断路器触发自动回滚则以非 0 退出

预期输出末尾是 `发布完成：镜像 <标签>，运行 1 / 期望 1 个任务`（行首带时间戳）。

如失败（断路器触发自动回滚）：脚本输出「回滚」字样与栈状态；运行 `deploy/deploy.sh status` 查看当前状态，或运行 `deploy/deploy.sh rollback <上一个稳定标签>` 回到已知好版本。

### 3. 查看状态

```bash
deploy/deploy.sh status
```

看这几点：基础栈、应用栈是 `CREATE_COMPLETE` 或 `UPDATE_COMPLETE`（CI 栈在运行 `deploy/deploy.sh ci-role` 之前显示 `NONE`，属正常）；`服务任务数：运行 1 / 期望 1`；`监听器快照：default=<类型>:<目标组 ARN 或状态码> certs=<n> rules=<m>`；`GET /healthz：200`。

### 4. 冒烟检查

在能连接 `blog.curryxu.com` 的网络上运行：

```bash
deploy/deploy.sh smoke
```

如本机无法连接：
- 在 GitHub Actions 里手动触发发布流水线（`workflow_dispatch`，`mode: smoke`）。
- 或在首次部署完成后，通过 `SKIP_SMOKE=1` 跳过本地冒烟，改由 CI 在下次推送时验证。

### 5. 全量部署（可选）

```bash
deploy/deploy.sh all
```

等同于依次运行 `infra → release → status → smoke`（幂等，可重复运行）。
若需跳过冒烟检查（例如在内网机器上运行），设置 `SKIP_SMOKE=1`：

```bash
SKIP_SMOKE=1 deploy/deploy.sh all
```

---

## 上线后手工验收清单

首次部署完成后，在能访问 `blog.curryxu.com` 的网络上进行以下验收，把结果记入 `verification.md`。不能连接 `blog.curryxu.com` 时参见[冒烟检查](#冒烟检查)。

### 自动冒烟（部署流水线已跑）

- [ ] `deploy/deploy.sh smoke` 7 项全部通过（或 CI `mode: smoke` 通过），含 `account-link`（首页有指向 `https://curryxu.com/account` 的链接）、`login-gone`（`/login` 返回 404）与 `api-readyz`（`/api/readyz` 返回 200）

### HTTPS 与基本访问

- [ ] `GET https://blog.curryxu.com/healthz` → 200，响应体含 `{"status":"ok"}`，含 `Cache-Control: no-store`
- [ ] `GET https://blog.curryxu.com/` → 200，首页内容正常显示，无 JS 报错
- [ ] 在浏览器中打开 `https://blog.curryxu.com/`，点击地址栏的锁图标，证书颁发给 `blog.curryxu.com`，有效期正常
- [ ] `GET http://blog.curryxu.com/` → 301，`Location` 指向 `https://blog.curryxu.com/`（由共用 ALB 的 80 监听器完成）
- [ ] 响应头含 `Strict-Transport-Security`，`max-age ≥ 31536000`，不含 `includeSubDomains` 或 `preload`
- [ ] 点页眉的「账号」→ 打开 `https://curryxu.com/account`，页面正常
- [ ] 点页脚的「用户协议」「隐私政策」→ 分别打开 `https://curryxu.com/legal/terms`、`https://curryxu.com/legal/privacy`，页面正常
- [ ] `GET https://blog.curryxu.com/login` → 404，没有 `Location`，页面显示中文 404 说明
- [ ] `GET https://blog.curryxu.com/api/readyz` → 200（后端在运行且连得上数据库）

### 任务网络隔离（站点任务只接受来自 ALB 的连接，后端端口不开放）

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

后端端口同样验证一次（把命令里的 3000 换成 8000）。

- [ ] `nc -w 10 <任务公网IP> 3000` 退出码非 0（连接不可达）
- [ ] `nc -w 10 <任务公网IP> 8000` 退出码非 0（连接不可达）

### 回滚演练

至少发布过两次才能做回滚演练；第一次部署后先小改动再发布一次，才有可回滚的前一版本。

用上一次发布的镜像标签执行回滚，确认旧版本仍可访问，然后再发布回最新版。回滚与再发布都是真正的滚动更新，正好用来验证「发布期间站点不中断」（新版本通过健康检查才接收流量）。**开始前**另开一个终端，每 5 秒请求一次 `/healthz` 并打印状态码，整个演练期间不要停：

```bash
while true; do
  curl -s -o /dev/null -m 5 -w '%{http_code}\n' https://blog.curryxu.com/healthz
  sleep 5
done
```

然后在原终端做下面的回滚与再发布；全部做完后回到轮询的终端按 Ctrl-C，检查它的输出。

```bash
# 1. 查可用镜像标签（取倒数第二个；若仓库只有一个镜像此命令返回空）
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
- [ ] 回滚与再发布期间，轮询输出的每一行都是 `200`（超时或连不上会输出 `000`；出现任何非 200 都算失败）

### 新版本起不来时保持旧版本（建议做一次）

验证「新版本起不来时，旧版本继续服务，发布以失败结束」。这会在线上产生一次失败的发布（旧版本一直在服务，约 5–10 分钟，失败的镜像留在 ECR，只保留最近 10 个），所以放在回滚演练之后做。不做的话，这个 Scenario 只由 `deploy/tests/assert_templates.py` 的断路器断言与 `deploy/tests/run.sh` 的失败路径用例离线证明，上线后以第一次真实的失败发布为准。

保持上一节的 `/healthz` 轮询开着（已经停了就重新开一个），然后：

1. 记下现在的镜像标签：`deploy/deploy.sh status` 里的「当前镜像标签」。
2. 把 `apps/web/Dockerfile` 最后一行 `CMD ["node", "server.js"]` 临时改成启动就退出的写法：

   ```
   CMD ["node", "-e", "process.exit(1)"]
   ```

   这会让镜像标签带 `-dirty-<哈希>`（脚本会提示工作区有未提交的改动），不会与任何干净提交的镜像混淆。

3. 发布：

   ```bash
   deploy/deploy.sh release
   ```

   预期：新任务反复启动失败，断路器在几分钟内触发自动回滚，脚本以**非 0** 退出，输出里有「发布失败」「服务没有在预期时间内稳定」「服务没有运行在这次发布的版本上」之一，通常还有「新版本没能通过健康检查，已自动回滚到上一版本」。

4. 立刻撤掉改动，免得误提交：

   ```bash
   git restore apps/web/Dockerfile
   ```

5. 确认线上没变：`deploy/deploy.sh status` 的「当前镜像标签」仍是第 1 步记下的那个，「服务任务数：运行 1 / 期望 1」，应用栈状态是 `UPDATE_ROLLBACK_COMPLETE`（脚本把它当作就绪，下一次发布照常进行）。

- [ ] 这次发布以非 0 退出，输出指出新版本没有通过健康检查或已被回滚
- [ ] 失败发布期间，轮询输出全是 `200`；`status` 显示线上镜像标签没变、运行 1 / 期望 1

### 「我的秘书」服务不受影响

- [ ] `curl -si https://mysecretary.curryxu.com/health | head -5` → HTTP 200（与部署前基线一致）
- [ ] `deploy/deploy.sh infra` 输出末尾是「监听器快照正常（默认动作与已有规则未变，已有证书都在，…）」

### 上线后第一周跟踪（非阻塞）

- [ ] 激活成本分配标签 `Project` 后满 24 小时：在「账单与成本管理 → 预算」中确认 `curryxu-blog-monthly` 出现并显示实际花费（激活后当天可能仍为 0，次日起有数据）
- [ ] 上线后 7 天内：在 CloudWatch 告警控制台确认 `MemoryUtilization` 与 `CPUUtilization` 告警无持续触发（若有，参见[排错](#排错)的规格升级路径）

---

## 启用博客后端的上线步骤

后端（FastAPI）作为站点任务里的第二个容器上线。这一节只在这次改动上线时做一次，做完后日常发布照旧。

这一步已经做过。当时 `production` 发布还要手动批准，下文的「批准」按当时的情况写；现在没有必需审批人（见 [CI 凭证](#ci-凭证)）。

**时机**：PR 合并之后、批准 `production` 发布之前。在电脑上、用管理员凭证做：

1. 在仓库主目录运行 `git switch main && git pull`。
2. 运行 `deploy/deploy.sh infra`，看到「监听器快照正常」。
3. 运行 `deploy/deploy.sh ci-role`（需要 `gh` 已登录），看到角色 ARN。两个 GitHub secrets 的值不变，不用重填。
4. 在手机或电脑打开 GitHub Actions 里停在审批的 `deploy` 运行，批准 `production`。冒烟 7 项通过后，用手机打开首页与 `https://blog.curryxu.com/api/readyz`。

`deploy/deploy.local.env` 已有 `infra` 需要的值。合并到批准之间不要批准别的发布。

### 停在任何一步线上是什么样

| 停在 | 线上 | 恢复 |
|---|---|---|
| 合并后未做任何事 | 旧版本（只有站点） | — |
| 没跑 `infra` 就批准 | 旧版本；发布在最前面报缺基础设施 | 跑第 2、3 步两条命令，重跑工作流 |
| 只跑了 `infra` | 旧版本；多了空仓库、日志组、入站规则。这时批准，发布会在构建任何镜像之前查询后端仓库时被拒绝，报错提示运行 `ci-role`，线上没有变化 | 跑 `ci-role` 后重跑工作流 |
| `infra` 中途失败 | 旧版本；CloudFormation 回滚 `base` | 看栈事件后重跑 |
| 两条都跑了，未批准 | 旧版本 | — |
| 镜像构建或推送失败（含基础镜像下载失败） | 旧版本 | 重跑工作流并重新批准 |
| 迁移失败或超时 | 旧版本；事务内的 DDL 回滚 | 见[排错](#数据库迁移失败或超时) |
| 应用栈更新失败 | 断路器回到旧版本；库已迁移（不影响旧版本） | 修复后重跑 |
| 冒烟失败 | 新版本在线，页面可用性按失败项判断 | 修复，或 `deploy/deploy.sh rollback <旧标签>`（旧版本没有后端，只剩站点，`api-readyz` 会失败，属预期） |

---

## 阅读量开关

后端配置项 `VIEW_COUNT_ENABLED`，应用默认仍是 `false`；`cfn/app.yaml` 后端容器的 `Environment` 里把它设为 `'true'`，线上是打开的（主人 2027-01-02 同意）。ALB 要把真实地址追加在 `X-Forwarded-For` 末尾（见 `openspec` 里 add-post-views 的验证记录）；打开前已核对 `routing.http.xff_header_processing.mode` 是 `append`，改 ALB 时不要改掉它。

关掉的办法：删掉 `cfn/app.yaml` 里这一项（同步改 `tests/assert_templates.py`），走一次发布。关掉后两个阅读量接口返回 404，文章页不显示阅读数，站长后台的全站阅读统计接口也返回 404。

回滚：这个值写在模板里，不是栈参数，`release.sh` 与 `rollback.sh` 都不用多传什么。`rollback.sh` 部署的是运行它的那份本地检出里的模板，所以回滚只换镜像，开关保持打开；从不含这项设置的旧检出运行回滚会把它关掉；反过来，本改动合并前就从含它的分支运行回滚，会提前打开。回滚到不认识这个开关的旧镜像，阅读量功能就没有了。

同一开关也管全站每天阅读总数（表 `site_view_days`，按北京时间分天）：从开关打开那天起记，此前的日子没有数据，也无法回填。

## 点赞与收藏开关

后端配置项 `REACTIONS_ENABLED`，应用默认 `false`，`cfn/app.yaml` 把它设为 `'true'`。打开后站长账号和其他登录读者都能使用。

要关掉：删掉 `cfn/app.yaml` 里这一项（同步改 `tests/assert_templates.py`），走一次发布。关闭后点赞与收藏的接口都返回 404，包括下线文章的单独取消点赞与单独取消收藏（`POST /api/v1/me/offline-reactions/cancel`）。已存数据保留；导出、删除自己的数据和账号注销后的清除不受它控制，关着也照常工作。

回滚与这个开关：值写在模板里，`rollback.sh` 用本地检出的模板，所以回滚只换镜像、开关仍开着；在没有这一项的旧检出里运行会把它关掉；反过来，合并前从含这一项的分支运行发布或回滚会提前打开。回滚到不认识这个开关的旧镜像，功能随之消失。

打开前，下面几条缺一不可：

- 带有读者数据清理（账号注销后清除点赞与收藏）的版本已经在开关关着时发布，旧任务全部换掉。否则旧任务收到注销通知也答 204，却什么都不删。
- 登录服务已经在向博客发账号注销通知。
- 「curryxu主页」已经对照隐私政策核对过，并确认线上的注销接收地址对不带令牌的 `POST /api/v1/internal/account-events` 返回 401（404 表示还没上线）。
- 主人同意。
- PR 57（update-reaction-requests）已经合并并发布成功。原因：在它之前，点赞收藏写接口的路径带文章地址，ALB 访问日志（已开启）会连客户端 IP 一起记下，隐私政策没有写明这一点。

打开之后：

- 不要回滚到 PR 57（update-reaction-requests）之前的镜像：否则文章地址又会进访问日志（开关仍开着，旧的写接口把它写在路径里）。确需回滚，先关掉这个开关并发布。
- 不得回滚到没有读者数据清理的版本，出问题优先向前修复。关掉开关不算回滚，清理照常进行。
- 登录服务不能重发博客已经答过 2xx 的通知。漏删只能人工对照：找出博客库里有、而登录服务的 `users` 表里没有的账号编号。这个办法没有演练过。

## 账号功能下线的上线步骤

博客不再自己提供账号，账号与协议页改到 `curryxu.com`。这一节只在这次改动上线时做一次，做完后日常发布照旧。

这一步已经做过。当时 `production` 发布还要手动批准，下文的「批准」按当时的情况写；现在没有必需审批人（见 [CI 凭证](#ci-凭证)）。

前置条件，缺一不可：

- 「curryxu-Login模块」已通知 `curryxu.com` 的登录页上线。
- 仓库改名（`blog`）的改动已合并，并已重跑 `deploy/ci-role.sh`，`blog` 仓库能发布。
- 在浏览器里打开过这三个地址，都正常：`https://curryxu.com/account`、`https://curryxu.com/legal/terms`、`https://curryxu.com/legal/privacy`。

**四步的顺序不能颠倒**：线上旧版本的任务还要读密钥，先收回权限或先删密钥，旧任务一旦重启就起不来。所以第 1 步完成之前也不要运行 `deploy/deploy.sh all` 或 `infra`，它们会先收回权限。

1. **合并并批准发布**，确认冒烟 7 项全部通过。这一步必须在「我的秘书」切换账号服务之前完成，否则线上旧的登录、注册、协议页会报错。合并后流水线停在 `production` 审批，合并不等于上线；到要发布时再合并，免得别的合并把它一起带上线。

   **发布或冒烟失败就停在这里，不要做第 2–4 步**：线上任务可能仍是旧版本，还要读密钥。回滚到旧镜像只能恢复公开页面；要让认证功能回来，得 revert 本次改动再发布（见下面的[回退](#回退)）。

2. **管理员收回密钥权限**。用已包含仓库改名与本次改动的最新 `main`，分两条运行，第一条成功再运行第二条：

   ```bash
   deploy/deploy.sh ci-role
   deploy/deploy.sh infra
   ```

   前者去掉 CI 角色查询密钥的权限，后者去掉执行角色读取密钥的权限。

3. **管理员删除密钥**，用默认恢复期（30 天，期间可以恢复），不要强制立即删除；再删掉本机的密钥文件：

   ```bash
   aws secretsmanager delete-secret --region ap-southeast-1 --secret-id curryxu-blog/auth-service-key
   rm -f deploy/auth-service-key.local
   ```

4. **通知「我的秘书」侧**从它的配置 `auth.trusted_client_ip_keys` 里去掉这个密钥的值。

### 回退

- **「我的秘书」切换之前**：可以 revert 本次改动并重新发布。已经做过第 3 步的，先恢复密钥；已经做过第 2 步的，用 revert 后的代码重新运行 `deploy/deploy.sh ci-role` 与 `deploy/deploy.sh infra` 把权限部署回去；已经做过第 4 步的，请「我的秘书」侧把值加回来。都完成后再发布。

  ```bash
  aws secretsmanager restore-secret --region ap-southeast-1 --secret-id curryxu-blog/auth-service-key
  ```

  回退时注意：

  - `restore-secret` 只在 30 天恢复期内有效。过期后密钥找不回来，要生成新密钥（`openssl rand -hex 32 > deploy/auth-service-key.local`），用 revert 带回来的 `secrets.sh`（`deploy.sh` 的 `secrets` 子命令）上传，并与「我的秘书」侧重新配对（把新值交给对方加进 `auth.trusted_client_ip_keys`）。
  - revert 后的第一次部署必须是发布（`release`），不能是 `rollback`：revert 后的 `rollback.sh` 要从线上的 app 栈读认证参数，而线上的栈已经没有这些参数。
  - revert 后不要运行 `deploy/deploy.sh all`：旧的 `all` 会运行 `secrets.sh`，它需要第 3 步已经删掉的本机密钥文件，会在发布之前失败。

- **「我的秘书」切换之后**：不回退认证功能，有问题就在现有版本上修。

---

## 启用写作接口的上线步骤

写作接口（`/api/v1/admin/`）上线要做一次基础设施部署。合并进 `main` 就直接发布，中间没有人工审批，所以**先运行 `infra`，再合并**。

1. PR 检查全部通过，验证（G2）通过。
2. 打开 `https://curryxu.com/legal/privacy`，看到「打开写作后台或在那里操作时，博客会读取它」的说明。**看不到就不合并**：接口一上线就会读登录 Cookie。
3. 按[查自己的编号](#查自己的编号)查到账号编号。
4. 合并之前，用管理员 AWS 登录，在本改动分支（`feature/add-author-api`）的 worktree 根目录运行下面这条。配置文件在主检出里，用 `DEPLOY_ENV_FILE` 指过去（worktree 在主检出的 `.worktrees/<名字>/` 下，所以是 `../../`）：

   ```bash
   DEPLOY_ENV_FILE=../../deploy/deploy.local.env deploy/deploy.sh infra
   ```

   提示时输入编号（输入时不显示）。预期看到「作者账号编号已写入 …」，末尾是「监听器快照正常（…，新增 0 张）」。只需要 `infra`，`ci-role` 不用重跑。
5. 合并 PR。`deploy` 工作流自动检查、迁移数据库、发布。
6. 上线后：首页与文章页照常；`curl -si https://blog.curryxu.com/api/v1/admin/posts`（不带 Cookie）返回 401。登录服务的两步验证已在 2026-12-28 上线：用开了两步验证的账号从 `https://curryxu.com/login?mfa=1&next=https://blog.curryxu.com/` 登录，再打开 `https://blog.curryxu.com/api/v1/admin/posts`，应得 200。得 403 `mfa_required`，说明这次登录没过两步验证，重新登录一次。得 403 `not_author`，说明编号写错了（见[改掉写错的编号](#改掉写错的编号)）。

### 停在任何一步线上是什么样

| 停在 | 线上 | 恢复 |
|---|---|---|
| PR 开着，还没运行 `infra` | 旧版本，没有写作接口 | — |
| 只运行了 `infra` | 线上表现不变；`base` 栈多了一个条件权限和一个条件输出，SSM 里多了一个参数 | — |
| `infra` 提示编号时直接回车 | 同上，但没有参数、权限和输出；这时合并，写作接口全部拒绝 | 重新运行 `infra` 输入编号；已经合并的，再重跑发布（见下） |
| `infra` 报「写入后查不到参数」 | 旧版本；`base` 栈还没部署 | 直接重新运行 `infra`，重跑是安全的：参数已经写进去就不再提示、继续部署；没写进去会再提示一次。已有的值不会被覆盖 |
| `infra` 在部署栈时失败 | 旧版本；CloudFormation 回滚 `base`，参数已经写入并保留 | 看栈事件后重新运行 `infra` |
| 运行过 `infra`，合并前又有人从 `main` 运行了 `infra` | 线上表现不变，但 `base` 栈里本次新增的权限和输出被撤掉了（参数还在） | 回到本分支的 worktree，按第 4 步重跑 |
| 没运行 `infra` 就合并了 | 发布照常成功，公开页面正常，写作接口全部拒绝 | 在更新后的 `main` 上运行 `deploy/deploy.sh infra`，再重跑发布 |
| 工作流里的检查、镜像构建或迁移失败 | 旧版本 | 修复后重跑工作流 |
| 应用栈更新失败 | 断路器回到旧版本；库已迁移（只加了表，不影响旧版本） | 修复后重跑 |
| 合并后冒烟检查失败 | **新版本已经在线**：冒烟在发布成功之后跑，失败只让工作流变红，不会自动回滚 | 看失败项。可能只是网络问题时，用 Run workflow、`mode` 选 `smoke` 再查一次；确是新版本的问题，在更新后的 `main` 上运行 `deploy/deploy.sh rollback <旧标签>`（见[回滚](#回滚)），修好之前别的合并触发的发布会把新代码再带上线 |
| `infra` 提示时输错了编号 | 发布照常成功；作者本人得到 403 `not_author` | 按[改掉写错的编号](#改掉写错的编号)；重跑 `infra` 改不了 |

**重跑发布**：GitHub 仓库的 Actions → `deploy` → **Run workflow**，分支选 `main`，`mode` 选 `release`。发布脚本会从 `base` 栈读到参数并传给应用栈。

回滚用 `deploy/deploy.sh rollback <旧标签>`：旧版本没有写作接口，也不读这个编号；新增的表保留。合并之后，不要再从不含本改动的旧分支运行 `infra`：它会收回读参数的权限，之后新任务起不来。

---

## 启用图片上传的上线步骤

顺序固定。前两步在合并**之前**由 owner 在自己的电脑上、用管理员凭证做，在本改动分支（`feature/add-image-upload`）的 worktree 根目录运行（配置文件在主检出里）：

1. `DEPLOY_ENV_FILE=../../deploy/deploy.local.env deploy/deploy.sh infra`：建图片桶、任务角色与输出。线上旧版本不受影响。
2. `DEPLOY_ENV_FILE=../../deploy/deploy.local.env deploy/deploy.sh ci-role`：允许 CI 角色读取任务角色、并把它传给 ECS。必须在第 1 步之后（模板引用第 1 步的导出）。
3. 合并 PR。发布流水线先迁移数据库，再让应用栈带上任务角色与 `MEDIA_BUCKET`。

| 漏掉 | 结果 | 恢复 |
|---|---|---|
| 第 1 步 | 发布在构建镜像之前停下，报缺基础设施；线上不变 | 跑第 1、2 步，重跑工作流 |
| 第 2 步 | 应用栈更新因无权传递任务角色而失败并回滚，线上仍是旧版本 | 跑第 2 步，重跑工作流 |

从做完第 1 步起，不要再从不含本改动的旧分支运行 `infra` 或 `ci-role`：旧分支的 `ci-role` 会撤掉传递任务角色的权限；旧分支的 `infra` 会把图片桶和任务角色从 `base` 栈里去掉（任务角色被删除；图片桶设了保留，桶和图片还在，但脱离了栈，之后直接运行 `infra` 会因重名失败，要按下面「[删掉 base 栈后重建](#删掉-base-栈后重建)」的导入步骤接回来）。

---

## 图片桶

上传的图片在私有 S3 桶 `curryxu-blog-media-<账号>-<区域>` 里，由 `base` 栈创建，站点任务的任务角色能读写对象；开了[机器人投递草稿](#机器人投递草稿)时，指定的 IAM 用户另有两项有限权限。删掉 `base` 栈（或栈更新要替换这个桶）时，桶和图片**保留**。

### 删掉 base 栈后重建

桶名是固定的，同名桶还在时，带着这个桶直接运行 `infra` 会因重名失败。要先建出不含图片桶的 `base` 栈，再用 CloudFormation 的「导入资源」把桶接回来。不要直接用导入去新建一个只含桶的 `curryxu-blog-base` 栈：`infra` 会把它当成已有的完整栈，读不到监听器规则而停止。

1. 在本机临时改 `deploy/cfn/base.yaml`（不提交）：删掉资源 `MediaBucket`、`MediaBucketPolicy`、`TaskRole` 和输出 `MediaBucketName`、`TaskRoleArn`。运行 `deploy/deploy.sh infra`。
2. 在同一个临时模板里只加回 `MediaBucket` 整段（含 `DeletionPolicy: Retain`）。
3. CloudFormation 控制台（区域 ap-southeast-1）打开 `curryxu-blog-base` 栈，选「堆栈操作」→「将资源导入堆栈」，上传第 2 步的模板，`BucketName` 填上面的桶名，执行导入。
4. 运行 `git restore deploy/cfn/base.yaml` 还原模板，再运行 `deploy/deploy.sh infra` 补回桶策略、任务角色与输出；之后按需运行 `ci-role` 与发布。

彻底不要图片时，清空并删除这个桶即可（不可恢复）。

---

## 机器人投递草稿

指定的 IAM 用户可以把一个投递包放进图片桶的 `inbox/`，后端把它存成草稿，结果写到 `inbox-results/`；发布仍由作者在写作页做。这个用户经桶策略只多两项权限：向 `inbox/` 放对象、读 `inbox-results/` 里的对象。收件处理完即删；两个前缀里的对象都在 7 天后自动过期。

**开**：在 `deploy/deploy.local.env` 里写 `AGENT_UPLOADER_USER=<用户名>`（本账号的 IAM 用户，不带路径），然后运行 `deploy/deploy.sh infra`。这个 IAM 用户要先建好，否则桶策略更新会失败。用户删掉重建后，要先清空这一行并运行 `infra`，再填回来运行一次（S3 把授权绑在旧用户的内部编号上）。在 worktree 里运行时，配置文件在主检出里：

```bash
DEPLOY_ENV_FILE=../../deploy/deploy.local.env deploy/deploy.sh infra
```

**关**：把这一行清空（`AGENT_UPLOADER_USER=`），重新运行 `deploy/deploy.sh infra`。

`infra` 部署前会打印一行「机器人投递：…」，写明这次开给哪个 IAM 用户，或者不开。看到不开而你本想开，就是配置文件里少了上面那一行。

`infra` 每次都按当前配置文件传这个值：用没有这一行的配置文件运行，授权会被撤掉。从不含本功能的旧分支运行 `infra`，授权和两条过期规则也会被撤掉；回到本分支或更新后的 `main` 重跑一次即恢复。

---

## 作者账号编号

写作接口只认一个账号。它的编号存在 SSM 加密参数 `/curryxu-blog/author-account-id` 里，ECS 任务启动时读进后端容器。参数不存在时发布照常成功，写作接口全部拒绝。编号不要写进仓库、日志或 issue。

### 查自己的编号

1. 浏览器打开 `https://curryxu.com/login` 登录。
2. **在同一浏览器的地址栏直接输入** `https://curryxu.com/api/auth/session` 回车。从别的网站点链接过去不会带登录 Cookie，会看到 `anonymous`。
3. 页面显示的 JSON 里 `status` 是 `active`，`user.id` 就是编号。内容含邮箱，不要截图外传。

### 改掉写错的编号

`infra` 只在参数不存在时提示输入，参数已存在时**不会覆盖**，重跑它改不了值。编号输错的表现是作者本人也得到 403 `not_author`。用管理员 AWS 登录，直接覆盖参数（不要先删参数）。本节的命令都在主检出的根目录运行。先**单独**运行这一条（和后面的命令一起粘贴的话，下一行可能被当成编号读进去），然后输入正确的编号（只有数字，不显示），回车：

```bash
read -r -s value
```

下面的 `aws` 命令是直接运行的，不经过脚本里的 `EXPECTED_ACCOUNT_ID` 检查，先确认当前账号：`aws sts get-caller-identity --query Account --output text` 的结果要和 `deploy/deploy.local.env` 里的 `EXPECTED_ACCOUNT_ID` 一致。

再在同一个终端里运行（写入失败就不会重启）：

```bash
printf '%s' "$value" | aws ssm put-parameter --region ap-southeast-1 \
  --name /curryxu-blog/author-account-id --type SecureString \
  --value file:///dev/stdin --overwrite &&
  deploy/deploy.sh restart
unset value
```

这样编号不会出现在命令行参数和 shell 历史里。命令不检查格式，自己确认是 1 到 20 位数字。任务启动时才读参数，所以改完必须 `restart`。想核对存进去的值，可以在自己的终端运行下面这条（会把编号打印出来，不要截图外传）：

```bash
aws ssm get-parameter --region ap-southeast-1 --name /curryxu-blog/author-account-id \
  --with-decryption --query Parameter.Value --output text
```

`restart` 只能让已经带着这个参数的版本读到新值。如果是发布之后才第一次写入参数，要按上一节「重跑发布」，`restart` 不够。

### 停用写作

**不要删这个参数**：线上任务定义还引用它时，新任务会起不来（发布由断路器回滚，任务重启会失败）。要停用，按上面的办法把值改成 `0`，再 `restart`。

---

## 待审核提醒

有人提交文章或资料等审核时，站长会收到一封主题里带 `curryxu-blog-review-waiting` 的告警邮件。**这是有内容等你审核，不是网站故障。** 邮件里的说明先中文后英文：「有人提交了文章或资料，等你审核。这不是网站故障。请打开 blog.curryxu.com/write/admin 查看。」“Someone submitted a post or a profile for your review. This is not an outage. Open blog.curryxu.com/write/admin to see it.”，没有标题、正文、笔名、简介和写作者的信息；邮件带有 AWS 告警固定的账号编号和控制台链接，不要转给别人。改笔名或简介需要站长通过时，发的也是这封邮件。

它由 `base` 栈里的两个资源实现：指标过滤器 `ReviewSubmittedFilter` 数后端日志里 `message` 恰为 `review_submitted` 的行，告警 `AlarmReviewWaiting` 发到其他告警共用的主题。只在告警响起时发信，恢复时不发。

### 启用

`base` 栈不会由流水线部署，所以**合并之前**用管理员 AWS 登录，在本改动分支（`feature/add-review-reminder`）的 worktree 根目录运行（`../../deploy/deploy.local.env` 要换成你的配置文件的实际位置）：

```bash
DEPLOY_ENV_FILE=../../deploy/deploy.local.env deploy/deploy.sh infra
```

没运行就合并了，只是没有邮件，提交、访问和发布都照常；之后在更新后的 `main` 上运行 `deploy/deploy.sh infra` 即可。从不含本功能的旧分支运行 `infra` 会把这两个资源删掉；本功能合并进 `main` 之前，从 `main` 运行 `infra` 也一样。回到本分支（合并后用更新后的 `main`）重跑一次即恢复。

### 改邮件的文字

邮件的文字写在 `base` 栈的告警说明里，流水线不部署它。文字改了以后（`add-profile-review-admin` 改成现在这一句），合并之后由站长用管理员 AWS 登录，在更新后的 `main` 上自己运行一次，夜里不做：

```bash
deploy/deploy.sh infra
```

没运行时邮件还是旧文字，别的都不受影响。运行以后，下一封提醒邮件（或 CloudWatch 控制台里这个告警的说明）应是新的这一句。要退回旧文字，得换回旧模板再运行一次。

### 多久到、几封

- 提交后 10 分钟内到。
- 与上一次提交相隔不到 3 分钟的一般合成一封；5 分钟以上的通常另发一封，但计数晚到 2 分钟或更久，或者两次提交之间有几分钟完全没有日志时，可能合成一封；介于两者之间的，看具体提交时刻与日志延迟。不断有人提交（每 3 分钟内至少一次）时告警一直不恢复，只有第一封。
- 一天最多 360 封；一个人提交文章和改资料各有 10 次，各自从第一次算起满 24 小时清零，两项合起来最多触发 20 封；清零前后连着操作时，任意 24 小时里最多 40 封；服务器重启也会清零。

邮件只是提醒，可能合并，日志没送到 CloudWatch 时也会漏掉。待审核的准确清单以博客后台为准。

### 验收

提交审核功能上线之前，没有这行日志，也就没有邮件。它上线后做一次：提交一篇文章审核，10 分钟内告警邮箱收到上面那封邮件，内容里没有这篇文章和写作者的信息。

另外，运行 `infra` 之后就可以在 CloudWatch 控制台（区域 ap-southeast-1）打开告警 `curryxu-blog-review-waiting`，看它的说明，确认中文显示正常。

### 关掉提醒

下面两条 `aws` 命令是直接运行的，不经过脚本里的 `EXPECTED_ACCOUNT_ID` 检查，先确认当前账号：`aws sts get-caller-identity --query Account --output text` 的结果要和 `deploy/deploy.local.env` 里的 `EXPECTED_ACCOUNT_ID` 一致。

临时静音（告警照常计算，只是不发信；停用期间的提交不会补发）：

```bash
aws cloudwatch disable-alarm-actions --region ap-southeast-1 --alarm-names curryxu-blog-review-waiting
```

恢复发信：

```bash
aws cloudwatch enable-alarm-actions --region ap-southeast-1 --alarm-names curryxu-blog-review-waiting
```

永久关掉：从 `deploy/cfn/base.yaml` 删掉 `ReviewSubmittedFilter` 和 `AlarmReviewWaiting` 两个资源，同时改掉 `deploy/tests/assert_templates.py` 里对它们的检查（否则检查不通过）。这个改动要经 PR 合并进 `main`，再在更新后的 `main` 上运行 `deploy/deploy.sh infra`；只在本机或分支上删掉的话，下次从 `main` 运行 `infra` 会把这两个资源重新建出来。

---

## 本机联调写作页面

本机把写作页面和真实的登录服务（`curryxu` 仓库）一起跑。全部用 `localhost`，不要混用 `127.0.0.1`，否则登录 Cookie 带不过去。

1. **先启动**登录服务与主页（`curryxu` 仓库），地址是 `http://localhost:5174`。博客取公钥、续期都经过它。登录服务里「博客的地址」填 `http://localhost:3001`。
2. 在本仓库根目录启动博客：

   ```bash
   AUTH_SERVICE_URL=http://localhost:5174 PUBLIC_SITE_URL=http://localhost:3001 \
   AUTHOR_ACCOUNT_ID=<本地登录库里的编号> WEB_PORT=3001 make dev
   ```

3. 在 `http://localhost:5174` 用开启了两步验证的账号登录，再打开 `http://localhost:3001/write`。

站点与后端读同名变量。线上的 `AUTH_SERVICE_URL` 和 `PUBLIC_SITE_URL` 都用默认值，不用改部署模板。

---

## 急的时候先做什么

有人发了不该发的内容：先在博客后台的「全部文章」里下线那篇，马上生效。

还要让那个人不能接着写：在博客后台的「作者」里停掉这个人，马上生效。已公开的文章不变，要撤掉仍到「全部文章」里逐篇下线。

要让所有人都不能写，就关[开放写作开关](#开放写作开关)，不是马上的：走 PR，从决定关到生效大约 50 到 70 分钟；管理员用现有镜像直接重发，大约 10 分钟。所以先做上面两件。

---

## 日常发布

合并进 `main` 就自动发布，不用手动运行命令：`deploy` 工作流先跑 `make check`，通过后运行 `deploy/release.sh`，再跑冒烟检查，中间没有人工审批。只有改到 `apps/web/`、`apps/api/`、`deploy/cfn/app.yaml`、`deploy/cfn/migrate.yaml`、`deploy/release.sh`、`deploy/smoke.sh` 或 `deploy/lib/` 的合并才触发。冒烟失败时新版本已经在线，工作流不会自动回滚。

要重跑时，在 GitHub 仓库的 Actions → `deploy` → **Run workflow**，分支选 `main`，`mode` 选 `release`。也可以改在本机手动发布（需要管理员 AWS 登录和 Docker，用更新后的 `main`；它不跑冒烟检查，发布后另跑 `deploy/deploy.sh smoke`）：

```bash
deploy/deploy.sh release
```

或等价的简写（不经 deploy.sh 分发）：

```bash
deploy/release.sh
```

每次发布都先运行数据库迁移，再更新应用（流程见[发布站点](#2-发布站点首次约-35-分钟)）。发布成功后脚本打印运行/期望任务数。

`deploy/cfn/base.yaml`、`deploy/cfn/ci.yaml` 的改动不会由流水线带上线，要管理员分别运行 `deploy/deploy.sh infra`、`deploy/deploy.sh ci-role`。

### 指定标签发布

需要固定标签时（例如在 CI 里传入 `$GITHUB_SHA`）：

```bash
deploy/release.sh --tag <标签>
```

### 作者资料功能开关

署名、作者主页与资料维护**已经打开**（以改默认值的 PR 合并并发布为准）：`deploy/cfn/app.yaml` 里 `AuthorProfilesEnabled` 的 `Default` 是 `'true'`，发布时显式传给应用栈。打开前对照隐私政策的核对已经做过（2027-01-01，来源：协调者转来的政策核对结论），政策这边可以打开。

**要一直开着**：curryxu.com 首页靠文章列表里的 `author` 分出哪篇是站长写的，开关关掉后它是 `null`。

**要关**：先告诉维护 curryxu.com 首页的「curryxu主页」和站长，再把 `Default` 改回 `'false'`，同一个 PR 里把 `deploy/tests/assert_templates.py` 的 `test_app_author_profiles_switch` 和 `deploy/tests/run.sh` 用例 26 期望的值也改成 `false`（否则 `make check` 和发布都过不了），发 PR 合并。回滚不改这个开关：回滚不传它，沿用线上栈里的值。

「开放写作」开着时，线上必须有「笔名审核」（`add-profile-review`，PR 62，已上线）。否则还没有公开文章的人，作者主页也打得开，与政策「第一篇文章通过以后才公开」不符。来源：协调者转来的政策核对结论。

### 开放写作开关

登录的人都能开始写作，线上**已经打开**（以改默认值的 PR 合并并发布为准）：`deploy/cfn/app.yaml` 里 `OpenWritingEnabled` 的 `Default` 是 `'true'`，发布时显式传给应用栈。只有 `OpenWritingEnabled`、`AuthorProfilesEnabled` 都开着并且配置了站长账号才生效，缺一样就当关着。回滚不改这个开关：回滚不传它，沿用线上栈里的值。应用自己的默认值仍是关。

**急着让某一个人停下**：不用关开关，在博客后台「作者」里停写，马上生效，见[急的时候先做什么](#急的时候先做什么)。

**关掉**（所有人都不能写）：同一个 PR 里改四处，前三处少一处 `make check` 和发布都过不了：

1. `deploy/cfn/app.yaml` 里 `OpenWritingEnabled` 的 `Default` 改为 `'false'`。
2. `deploy/tests/assert_templates.py` 的 `test_app_open_writing_switch` 期望的值改为 `'false'`（连同它上面说明里的「默认开启」）。
3. `deploy/tests/run.sh` 用例 26 的 `OpenWritingEnabled=true` 改为 `false`。
4. `deploy/tests/run.sh` 用例 29b3 里的两个 `false` 改为 `true`（`_set_template_default` 那行和最后的断言）。不改也能通过，但默认值已经是关，再改成关就证明不了发布会带上新值。

从决定关到生效大约 50 到 70 分钟：合并前等必过的检查约 30 到 40 分钟，合并后发布约 20 到 30 分钟。等不了就先做下面的「快一点的关法」。

**快一点的关法**（管理员，大约 10 分钟）：用线上正在跑的镜像重发一次，只把这个开关改成关。就是[手动发布](#日常发布)加[指定标签](#指定标签发布)，不构建镜像，跳过合并前后的检查。**没有在线上做过**：用假的 `aws`、`docker` 跑过 `release.sh`，时间按 2027-01-02 一次发布的日志估计（迁移和更新应用约 6 分钟）。要管理员 AWS 登录，Docker 要开着。

先看两件：

- **线上最近回滚过，或者说不准有没有，就不要用这个办法，走上面的 PR。** 回滚用的是当时本机检出里的模板，和镜像标签对应的那一份可能不同；照下面重发，点赞、阅读量的开关可能跟着变。
- **本机的 `deploy/deploy.local.env` 或环境变量里有没有 `WEB_DESIRED_COUNT`。** 有的话，任务数会一起改，先去掉再做。

1. 在 GitHub 的 Actions 里确认没有正在跑的 `deploy`，并且先不要合并任何 PR。
2. `deploy/deploy.sh status`，记下「当前镜像标签」。
3. 在没有未提交改动的主检出里 `git fetch origin`，再 `git switch --detach <标签>`。标签就是提交号，这样模板和线上一致，不会带上别的改动。
4. 只改 `deploy/cfn/app.yaml` 一处：`OpenWritingEnabled` 的 `Default` 改为 `'false'`，不用提交。
5. 运行 `git diff`，应该只有一行变化，而且这一行在 `OpenWritingEnabled:` 下面。**在 `AuthorProfilesEnabled:` 下面就是改错了**：那一行一模一样，只隔几行，改错了发布照样成功，线上所有署名和作者主页会都没了。不对就停下，`git restore deploy/cfn/app.yaml` 后从第 4 步重来。
6. `deploy/deploy.sh release --tag <标签>`。输出里两个镜像都应是「已在仓库里，跳过构建和推送」；出现「构建镜像」就是标签填错了，按 Ctrl-C 停下，这时线上还没有变化。
7. 看到「发布完成」后，打开 `https://blog.curryxu.com/write/guidelines`，应是「页面不存在」；再看一眼首页，文章下面还有作者的名字。名字没了就是第 4 步改错了行：马上改对，从第 5 步再做一遍。
8. `git restore deploy/cfn/app.yaml`，再 `git switch main`。

**做完马上补回代码**：照上面四处开 PR 合并。在它合并之前不要合并别的 PR，也不要重跑 `deploy`：`main` 里的默认值还是开，任何一次发布都会把它重新打开。`rollback` 关不掉它：回滚沿用线上的值。

关掉以后：

- 没开始过写作的人看到的和打开以前一样，「开始写作」和守则页是 404。
- 已开始过的人打开写作页，看到「写作暂时关闭」，不能写、传图、提交、改资料，仍能导出和退出。正在写的人没存上的字还在，但只留在那个人的浏览器里，导出里没有；重新打开以后能恢复。
- 已公开的文章和作者主页照常；站长照常写作，等待审核的文章和资料仍能处理。
- 存下的笔名、守则版本、账号编号都还在，本人退出写作或注销时删。

重新打开：把上面四处反过来改。

**打开过之后不得回滚到下面任何一项之前**，出问题优先向前修复，或先关开关（办法和怎么查见[回滚](#回滚)的「开放写作打开过之后的下限」）。

### 规格与期望任务数

每次 `release` 都把 `deploy/cfn/app.yaml` 里这几个参数的**默认值**显式传给 `curryxu-blog-app` 栈：`WebCpu`、`WebMemory`、`WebDesiredCount`、`AuthorProfilesEnabled`（见[作者资料功能开关](#作者资料功能开关)）、`OpenWritingEnabled`。必须显式传，因为 `aws cloudformation deploy` 更新已有栈时，没有传的参数会沿用栈里的旧值，只改模板默认值是不会生效的。所以要长期改（例如升规格，见[排错](#排错)），就改 `app.yaml` 里的 `Default` 再发布；CI 的发布（`app.yaml` 在它的触发路径里）也会带上。

临时多开几个任务，只对这一次本机发布有效，下一次不带变量的发布会改回默认值：

```bash
WEB_DESIRED_COUNT=2 deploy/deploy.sh release
```

也可以把 `WEB_DESIRED_COUNT` 写进 `deploy/deploy.local.env`，对本机的每次发布都生效。CI 读不到这个文件，用的是模板默认值，所以长期扩容要改 `app.yaml`。

---

## 回滚

```bash
deploy/deploy.sh rollback <标签>
# 例如：deploy/deploy.sh rollback abc12345
```

站点与后端的镜像用同一个标签。脚本会先确认目标标签在站点仓库 `curryxu-blog-web` 里存在，不存在就非 0 退出（不改线上）；再查后端仓库 `curryxu-blog-api`：

- 有同标签的后端镜像：两个容器一起换到这个版本。这时还要从 `base` 栈读后端日志组、数据库地址、密钥 ARN、图片桶名和任务角色 ARN，读不到就停止，不改线上。
- 没有（接入后端之前的版本，或后端仓库还不存在）：打印警告，只运行站点，`/api/` 下的地址不可用。

回滚**不运行迁移，也不降级数据库**；迁移按「扩展 / 收缩」保持向前兼容。

点赞与收藏打开过之后，不得回滚到没有读者数据清理的版本，见「点赞与收藏开关」。

点赞与收藏打开以后，不要回滚到 PR 57（update-reaction-requests）之前的镜像，否则文章地址又会进访问日志，见「点赞与收藏开关」。

**不要整体 revert 合并提交。** 发布出问题时用上面的 rollback 换回旧镜像。已经在线上执行过的迁移文件（`apps/api/alembic/versions/`）不能从仓库里删掉：线上数据库记着它的版本号，删掉后下一次发布会停在迁移这一步，线上仍是旧版本。确实要撤掉功能时，保留迁移文件，只撤其他代码。

其余参数（集群名、子网、期望任务数、规格）从线上的应用栈读出来再显式传入，不需要重新指定，所以回滚只换镜像，任务内存等规格保持线上现值，不会改回模板里的值。后端用的仓库地址、日志组、数据库地址和密钥 ARN 取自 `base` 栈输出。

**限制**：回滚到账号功能下线之前的镜像时，登录、注册、账号等认证页和协议页不可用，因为现在的模板不再给认证配置；公开页与 `/healthz` 不受影响。此时手动运行冒烟检查，`account-link` 与 `login-gone` 会失败，属于预期。回滚到没有后端的版本时，`api-readyz` 会失败，同样属于预期。

**开放写作打开过之后的下限**：有人开始写作以后，不要回滚到缺下面任何一项的版本。关掉开关不解除这条限制，因为已有的文章和账号编号还在。

| 改动 | 回滚到它之前会怎样 |
|---|---|
| `add-author-data-rights`（PR 35） | 收到账号注销通知仍回 204，但不处理作者内容。登录服务收到成功后不再重发，漏删只能[人工核对](#人工核对注销漏删的账号编号)。也不认匿名标记：保留匿名的文章丢掉「已注销的作者」署名，订阅源里写成 curry；删除内容的图片原文件停止移走 |
| `update-guest-post-display`（PR 39） | 没有资料的作者，文章在订阅源和结构化数据里可能署成站长或站点；别人文章里的外站图片会让读者的浏览器去连陌生网站 |
| `add-post-review`（PR 42） | 名单里开了两步验证的人不经审核就能直接公开文章；等待审核的文章没有页面能处理 |
| `add-open-writing` 自己 | 不认停写记录：被停写而开了两步验证的人又能写；注销通知不删停写记录，会留下账号编号 |
| `add-profile-review`（PR 62） | 作者改笔名和简介会立即公开，不经站长通过；等待通过的修改没有地方处理 |
| `update-author-data-for-review`（PR 66） | 导出里没有审核状态、站长写的原因和停写时间；退出或注销后，清空的行留着精确到秒的删除时间，能和已注销标记对上，看得出是谁的 |

回滚前逐项确认目标标签包含它们。标签就是提交号，打印「包含」或没有任何输出才算通过：前三条和最后一条打印「包含」，中间两条没有输出即包含：

```bash
git merge-base --is-ancestor 804567f4 <标签> && echo "包含 add-author-data-rights"
git merge-base --is-ancestor 3b35bfda <标签> && echo "包含 update-guest-post-display"
git merge-base --is-ancestor 45640519 <标签> && echo "包含 add-post-review"
git cat-file -e <标签>:apps/api/app/content/authors/start_service.py
git cat-file -e <标签>:apps/api/app/content/review/profiles_service.py
git merge-base --is-ancestor 4912854a <标签> && echo "包含 update-author-data-for-review"
```

打开开关之前，带这六项的版本要先发布完、旧任务全部换掉。

### 人工核对注销漏删的账号编号

什么时候做：误回滚到上表的版本之后，或怀疑某次注销通知没有处理。**这个办法没有在线上演练过**，仓库里也没有连线上数据库的脚本，由能连两个数据库的管理员做。下面的查询都只读。结果里是账号编号，只存在自己电脑的临时文件里，用完删掉；不要贴进日志、issue、PR 或聊天。

1. 连博客库，先设成只读，再核对保存账号编号的表是不是只有这 11 张。多出来的表要补进第 2 步的查询：

   ```sql
   SET default_transaction_read_only = on;
   SELECT table_name FROM information_schema.columns
   WHERE table_schema = 'public' AND column_name = 'user_id' ORDER BY table_name;
   -- author_profiles、authors、deleted_accounts、media、post_favorites、post_likes、
   -- post_reviews、post_working_copies、posts、readers、writing_stops
   ```

2. 把下面的查询存成 `blog-ids.sql`，用 `psql -qAt -f blog-ids.sql -o blog-ids.txt` 运行。每行是「账号编号|表名|行数」，不含已注销标记（`deleted_accounts`，它本来就是给已注销账号留的）：

   ```sql
   SET default_transaction_read_only = on;
   SELECT user_id, source, count(*) FROM (
     SELECT user_id, 'authors' AS source FROM authors
     UNION ALL SELECT user_id, 'writing_stops' FROM writing_stops
     UNION ALL SELECT user_id, 'author_profiles' FROM author_profiles
     UNION ALL SELECT user_id, 'posts' FROM posts
     UNION ALL SELECT user_id, 'post_working_copies' FROM post_working_copies
     UNION ALL SELECT user_id, 'post_reviews' FROM post_reviews
     UNION ALL SELECT user_id, 'media' FROM media
     UNION ALL SELECT user_id, 'readers' FROM readers
     UNION ALL SELECT user_id, 'post_likes' FROM post_likes
     UNION ALL SELECT user_id, 'post_favorites' FROM post_favorites
   ) AS held
   WHERE user_id IS NOT NULL AND user_id NOT IN ('removed', 'departed')
   GROUP BY user_id, source ORDER BY user_id, source;
   ```

   空的编号是站长的内容，`removed`、`departed` 是退出后留下的标记，都不是账号编号，所以排除。
3. **然后**连登录服务的库（先后不能反，否则刚注册的人会被当成漏删），同样先设成只读，用 `psql -qAt` 把 `users` 表的全部账号编号导出成 `user-ids.txt`，一行一个。表和列以 `curryxu` 仓库为准。
4. 找出博客有、登录库没有的编号，再看它们在哪几张表：

   ```bash
   comm -23 <(cut -d'|' -f1 blog-ids.txt | sort -u) <(sort -u user-ids.txt) > missed.txt
   wc -l < missed.txt
   awk -F'|' 'NR == FNR { missed[$1]; next } $1 in missed' missed.txt blog-ids.txt
   ```

   0 行就是没有漏删。有结果时先过几分钟重做一遍，排除两次导出之间刚好注销的人；仍在的才是漏删。
5. 这里只核对、不删除。确有漏删时告诉主人，另外定删除办法。最后删掉 `blog-ids.txt`、`user-ids.txt`、`missed.txt`。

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

输出 base、app、ci 三个栈的状态（不含迁移栈 `curryxu-blog-migrate`）、当前镜像标签、任务运行/期望数、监听器快照（默认动作、证书数、规则数）、访问地址及 `/healthz` 状态码。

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
| `http-redirect` | HTTP `/healthz?from=smoke` → 301，Location 与 HTTPS 地址一致；https 默认端口 `:443` 写不写都算（共用 ALB 的 80 监听器会写出 `:443`），其余部分必须完全一致 |
| `hsts` | `Strict-Transport-Security` 头存在，`max-age ≥ 31536000`，不含 `includeSubDomains` 或 `preload` |
| `account-link` | `GET /` 的正文含 `href="https://curryxu.com/account"` |
| `login-gone` | `GET /login` → 404（旧登录页已下线） |
| `api-readyz` | `GET /api/readyz` → 200（经站点转给后端，后端连得上数据库） |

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
   - 用 `gh api repos/CurryXuXiaoGang/blog` 取账号与仓库的数字 ID，渲染信任策略里的 `sub`：`repo:CurryXuXiaoGang@<账号 ID>/blog@<仓库 ID>:environment:production`
   - 部署 `curryxu-blog-ci` 栈（`CAPABILITY_NAMED_IAM`）
   - 打印要写入 GitHub 的 secrets

   `sub` 用带数字 ID 的不可变格式，与「我的秘书」的 CI 角色一致：仓库改名或转让后，信任不会漂移到别人注册的同名仓库。但 `sub` 里含仓库名且整串匹配，账号名和仓库名在 `deploy/ci-role.sh` 里是写死的：改名或转让后，要先改脚本里的名字（`gh api` 路径、报错文案、`GITHUB_SUBJECT`）和 `deploy/tests/run.sh` 用例 46、47，再重新运行 `deploy/deploy.sh ci-role`，否则 CI 发布会被 STS 拒绝。GitHub 对 2026-07-15 之后创建的仓库默认签发这种 `sub`；如果首次 CI 发布被 STS 拒绝，见[排错](#排错)。

3. 在 GitHub 上建好 `production` Environment（见下一节），再把脚本输出的两个值写进去：
   - `AWS_ROLE_ARN`：CI 角色的 ARN
   - `EXPECTED_ACCOUNT_ID`：AWS 账号 ID（防止在错误账号里操作）

### production Environment（「只信 main」靠它）

IAM 信任策略只匹配 `environment:production`，**没有分支条件**。「只有 `main` 能发布」靠 GitHub 上 `production` Environment 的部署分支限制来保证；不设的话，任何有仓库写权限的人从别的分支手动触发 `deploy.yml`（`workflow_dispatch`）都能让流水线扮演这个 AWS 角色。

**必需审批人**：owner 已在 2026-12-28 去掉，现在没有，合并进 `main` 就直接发布。想恢复时：Settings → Environments → `production`，勾选 **Required reviewers** 并加上你自己（单人仓库不要勾「Prevent self-review」，否则你批准不了自己触发的发布）。恢复后每次发布都停在那里等批准，本手册和 `docs/baseline/arch.md` 里「没有手动批准」的说法要一起改。

在仓库的 Settings → Environments 里设置：

1. 点 **New environment**，名字写 `production`。
2. **Required reviewers** 不勾（见上）。
3. 在 **Deployment branches and tags** 里选 **Selected branches and tags**，添加规则 `main`。
4. 在这个 Environment 的 secrets 里写入 `AWS_ROLE_ARN` 与 `EXPECTED_ACCOUNT_ID`，命令行写法（运行后按提示粘贴值）：

   ```bash
   gh secret set AWS_ROLE_ARN --env production --repo CurryXuXiaoGang/blog
   gh secret set EXPECTED_ACCOUNT_ID --env production --repo CurryXuXiaoGang/blog
   ```

5. 只读核对：

   ```bash
   gh api repos/CurryXuXiaoGang/blog/environments/production --jq '.protection_rules[].type, .deployment_branch_policy'
   gh api repos/CurryXuXiaoGang/blog/environments/production/deployment-branch-policies --jq '.branch_policies[].name'
   ```

   第一条不应出现 `required_reviewers`（部署分支限制本身会显示为 `branch_policy`），且 `custom_branch_policies` 为 `true`；第二条应输出 `main`。

**进 `main` 的代码靠 `main` 的保护规则**：只能经 PR 合并，不能强推与删除，`e2e`、`security`、`make-check` 三项检查必须通过（PR 的分支里要有作业改名为 `make-check` 之后的 `main`，这一项才会出现在 PR 上），需要的审批人数是 0，无人可绕过。`make check` 在 `deploy` 工作流里发布前还会跑一次，不过就不发布。只读核对：

```bash
gh api repos/CurryXuXiaoGang/blog/rules/branches/main --jq ".[].type"
```

应输出 `deletion`、`non_fast_forward`、`pull_request`、`required_status_checks`。必须通过哪些检查、审批人数和绕过名单，在仓库 Settings → Rules 里看。审批人数是 0，所以工作流改动合并进 `main` 不经第二个人确认就能使用 CI 角色。

**仓库变成私有时的退路**：这个仓库现在是公开的，部署分支限制、必需审批人和分支保护规则都可用。私有仓库在 GitHub 免费版上可能没有 Environment 的保护规则（以 GitHub 当时的文档为准）。将来仓库变成私有而账号套餐不支持时，「只信 main」就不成立了。这时先用 `gh workflow disable deploy.yml` 停用流水线，改用本机的管理员凭证发布（`deploy/deploy.sh release`）；要恢复自动发布，要么升级到支持 Environment 保护规则的套餐，要么另开一个 OpenSpec 变更，把信任策略的 `sub` 改成 `…:ref:refs/heads/main` 一类的分支条件，并同步改 `deploy.yml` 与断言。

### CI 角色权限说明

CI 角色仅授予发布站点所需的最小权限，严格排除以下危险操作：

| 权限类别 | 策略 |
|---|---|
| IAM 写操作（Create/Put/Attach/Update/Delete） | 禁止 |
| Secrets Manager 的任何操作 | 禁止 |
| ELB 写操作 | 禁止（仅允许 Describe*） |
| 修改 `curryxu-blog-base` 栈 | 禁止 |
| 修改「我的秘书」任何资源 | 禁止（在共用集群里只能更新 `curryxu-blog-web` 服务、运行并查询迁移任务） |

允许的操作：

- ECR 登录，推送与查询 `curryxu-blog-web`、`curryxu-blog-api` 两个仓库的镜像。
- CloudFormation：对 `curryxu-blog-app`、`curryxu-blog-migrate` 两个栈执行变更集并打栈标签（`cloudformation:TagResource`，部署带 `Project` 标签）；查询这两个栈与 `curryxu-blog-base`；删除仅限迁移栈（首次创建失败后清理重建）。
- ECS：任务定义注册、注销（`ecs:DeregisterTaskDefinition`）与打标签，`curryxu-blog-web` 服务更新与停止部署（`ecs:StopServiceDeployment`）；`ecs:RunTask` 只限任务定义族 `curryxu-blog-migrate` 且只在集群 `mysecretary`；查询该集群里的任务；只在 RunTask 时给任务打标签。没有 `ecs:StopTask`。
- 只读 IAM（读取执行角色与任务角色）、执行角色与任务角色 PassRole、EC2/ELB Describe*。

CI 角色不读共用栈，也不读日志内容。

---

## 接入共用 ALB 的回退

博客通过在「我的秘书」共用的 HTTPS 443 监听器上增加一条 host-header 规则（优先级 100）和一张 ACM 证书接入。**监听器的默认动作指向哪里由「我的秘书」侧决定，博客不会修改它。**

每次部署脚本都会在部署前后拍快照并整体对比。默认动作或博客以外任一规则的条件、动作变了，规则少了或多了，博客规则缺失，已有证书少了或被换掉，或新增证书数不对，脚本会以非 0 退出并打印回退命令（博客规则缺失时打印恢复办法）。对比的内容里有回源密钥，脚本不打印它；要查哪里变了，由 owner 在本机查看监听器，不要把输出贴到日志或 issue 里。

### 秒级回退（只删博客规则）

如果需要快速撤掉博客的分流，只需删除博客添加的监听器规则：

```bash
# 从 curryxu-blog-base 栈输出里取 ListenerRuleArn
RULE_ARN=$(aws cloudformation describe-stacks \
  --stack-name curryxu-blog-base \
  --query "Stacks[0].Outputs[?OutputKey=='ListenerRuleArn'].OutputValue | [0]" \
  --output text)

aws elbv2 delete-rule --rule-arn "$RULE_ARN"
```

删除规则后，`blog.curryxu.com` 的 HTTPS 请求走监听器的默认动作（结果取决于默认动作当时的配置），**不会影响「我的秘书」的正常访问**。

删掉的规则**重跑 `deploy/deploy.sh infra` 补不回来**（模板没变，CloudFormation 不会动它），脚本会以「找不到博客的规则」失败。要恢复：按[删除顺序](#删除顺序)删掉 app、migrate、ci、base 栈，[把保留的图片桶导入回来](#图片桶)，再运行 `deploy/deploy.sh all` 重建（用 CI 发布的话再运行 `deploy/deploy.sh ci-role`）。重建期间博客下线，两个 ECR 仓库里的旧镜像随 base 栈一起删除。

### 完整回退（删博客所有资源）

如需彻底删除博客资源，按下面的顺序（与[删除顺序](#删除顺序)一致）：

```bash
# 1. 先删 app 栈（如果尚未部署可跳过）
aws cloudformation delete-stack --stack-name curryxu-blog-app
aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-app

# 2. 再删迁移栈（发布过后端才有；没有就跳过）
aws cloudformation delete-stack --stack-name curryxu-blog-migrate
aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-migrate

# 3. 再删 ci 栈（只有运行过 deploy/deploy.sh ci-role 才有；没部署过就跳过）
aws cloudformation delete-stack --stack-name curryxu-blog-ci
aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-ci

# 4. 最后删 base 栈（会同时删除 ALB 规则、证书、Route 53 记录、两个镜像仓库和里面的镜像；图片桶保留）
aws cloudformation delete-stack --stack-name curryxu-blog-base
aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-base
```

**注意**：app 栈和 ci 栈都通过 `Fn::ImportValue` 引用 base 栈的导出。只要其中一个还在，base 栈就删不掉（导出被引用），所以 base 栈必须最后删。ci 栈存在时漏删它，删 base 栈会失败，先删 ci 栈再重试即可。

### 核查「我的秘书」服务健康

回退后确认「我的秘书」服务正常：

```bash
curl -si https://mysecretary.curryxu.com/health | head -5
```

---

## 费用

### 月度成本估算

以下估算基于 2026-12 新加坡区按需价，1 个任务 24 × 7 常驻（任务里是站点与后端两个容器）。

| 项目 | 月费（美元） | 说明 |
|---|---|---|
| Fargate ARM 任务 0.25 vCPU / 1 GB | 10.6 | 24 × 7 常驻，1 个任务 |
| 站点任务的公网 IPv4 × 1 | 3.65 | 每个 0.005 美元/小时；没有 NAT，任务要靠它拉镜像、写日志 |
| CloudWatch Logs（站点日志，估算低于 1 GB/月） | 约 0.3 | 保留 14 天 |
| CloudWatch 告警 × 4 | 0–0.4 | 账号内前 10 条标准告警免费，超出每条 0.10；不含[待审核提醒](#待审核提醒)那一条 |
| 预算 × 1 | 0–0.6 | 账号内前 2 个预算免费，超出每个约 0.6 |
| ECR 存储（约 1 GB） | 约 0.1 | 每 GB 0.10 美元 |
| Route 53 记录与查询 | 低于 0.1 | 托管区已存在，记录本身不收费 |
| ALB（共用）增量 | 约 0 | 小时费已含在「我的秘书」里；博客流量极小，新增 LCU 可忽略 |
| ACM 证书、ECS 集群、SNS 邮件、共用的告警主题 | 0 | |
| 数据传输 | 约 0 | 账号每月前 100 GB 出站免费 |
| 后端的日志与镜像（增量） | 不超过 0.2 | 日志组 `/ecs/curryxu-blog/api` 保留 14 天；仓库 `curryxu-blog-api` |
| **合计** | **约 15.8** | 对比全部单建约 84 美元 |

### 预算口径

预算只统计带标签 `Project=curryxu-blog` 的资源：Fargate 10.6、日志、告警、ECR（含后端的增量）合计约 **11.8 美元**，在上限 20 之内。

**不在这条预算里**：站点任务的公网 IPv4（3.65）和共用 ALB（已在「我的秘书」的账号级预算覆盖）。

### 激活成本分配标签

预算按标签筛选。首次部署前，到「账单与成本管理 → 成本分配标签」激活用户定义的标签 `Project`（激活后最长 24 小时开始统计）。未激活时脚本仍可正常部署，以 `CreateBudget=false` 跳过预算创建；激活后重跑 `deploy/deploy.sh infra` 即可建立预算。

### 更省的选项（均未采纳）

| 选项 | 节省 | 代价 |
|---|---|---|
| Fargate Spot | 约 −6 美元 | 要独立集群并配置容量提供者；任务可能被回收，造成数分钟中断 |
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

### 首次 CI 发布被 STS 拒绝

GitHub Actions 的日志里出现 `Not authorized to perform sts:AssumeRoleWithWebIdentity`。信任策略只接受带数字 ID 的 `sub`（`repo:CurryXuXiaoGang@<账号 ID>/blog@<仓库 ID>:environment:production`），常见原因：

- 仓库签发的 `sub` 不是这种不可变格式（比如仓库创建得早于 GitHub 默认启用它的日期，也没有选用）。在 CloudTrail 里找被拒绝的 `AssumeRoleWithWebIdentity` 事件，核对请求里的 `sub`；如果是按名字的 `repo:CurryXuXiaoGang/blog:…`，要在仓库的 OIDC 设置里选用不可变格式（GitHub 文档：Settings 页面或 REST API），再重新触发。
- 作业没有在 `production` Environment 里运行，或 `sub` 里的 `environment:production` 对不上。
- 仓库转让到了别的账号：账号名和账号的数字 ID 都变了。要先改 `deploy/ci-role.sh` 里的账号名（`gh api` 路径、报错文案、`GITHUB_SUBJECT`）和 `deploy/tests/run.sh` 用例 46、47，再重新运行 `deploy/deploy.sh ci-role`，让栈里的 `sub` 换成新的名字和 ID。
- 仓库改了名：数字 ID 不变，但 `sub` 里含仓库名并整串匹配。要先改 `deploy/ci-role.sh` 里的仓库名（`gh api` 路径、报错文案、`GITHUB_SUBJECT`）和 `deploy/tests/run.sh` 用例 46、47，再重新运行 `deploy/deploy.sh ci-role`；只重跑不改脚本，渲染出的仍是旧名字。

### MemoryUtilization 告警 / OutOfMemoryError

收到 `MemoryUtilization` 超过 80% 的告警，或 ECS 停止原因含 `OutOfMemoryError`。

任务内存由站点与后端两个容器共用，告警按整个任务统计。

**升级路径（按 D6）**：
1. `WebMemory` 默认已是 `'1024'`（1 GB）。仍不够时，把 `deploy/cfn/app.yaml` 里 `WebMemory` 的默认值改为 `'2048'`，然后运行 `deploy/deploy.sh release` 重新部署服务；
2. 若 `CPUUtilization` 持续超过 70% 或首页响应明显变慢，把 `WebCpu` 改为 `'512'`（0.5 vCPU / 1 GB 时约 18 美元/月），再运行 `deploy/deploy.sh release`。

注意：`deploy/cfn/app.yaml` 的修改必须通过 `deploy/deploy.sh release` 才能生效（部署 `curryxu-blog-app` 栈）；`release` 每次都把这些默认值显式传给栈，所以改完再发布一定生效，见[规格与期望任务数](#规格与期望任务数)。`deploy/deploy.sh rollback` 则沿用线上现值，只换镜像。
`deploy/deploy.sh infra` 部署的是 `deploy/cfn/base.yaml`，不影响服务规格。

### 数据库迁移失败或超时

应用没有更新，线上保持旧版本。按发布输出里的报错处理：

| 报错 | 带任务 ID | 先看什么 |
|---|---|---|
| 迁移栈 `curryxu-blog-migrate` 部署失败 | 否 | CloudFormation 里这个栈的事件；任务还没启动 |
| 启动迁移任务失败 | 否 | `run-task` 调用本身失败，看它上面 AWS CLI 打印的错误（常见是权限或参数） |
| 迁移任务没能启动 | 否 | 报错里带的原因（ECS 返回的 `failures`） |
| 等待迁移任务停止失败或超时 | 是 | 任务可能还在运行：脚本不停止任务，先在 ECS 控制台确认它已经停止，再重跑 |
| 读不到迁移任务的结果 | 是 | `describe-tasks` 调用失败；到 ECS 控制台看这个任务是否已经停止、退出码是多少 |
| 迁移任务没有退出码 | 是 | 容器没有跑起来，没有日志可查。看报错里打印的 `stoppedReason` 或 ECS 控制台，检查镜像能否拉取、执行角色能否读 `blog/db` 密钥、任务的网络 |
| 数据库迁移失败，退出码 … | 是 | 迁移日志 |

迁移日志（只有容器跑起来过才有）：

```bash
aws logs tail /ecs/curryxu-blog/api --since 30m   # 迁移任务的日志流前缀是 migrate
```

修复后重跑工作流（或本机 `deploy/deploy.sh release`）。连接超时 10 秒、等锁 30 秒、单条语句 300 秒，超过就失败，事务内的 DDL 回滚。库里若有与迁移同名的旧表，迁移也会失败。

### 迁移报 blog_app 没有建表权限

迁移日志里出现 `permission denied for schema public`。PostgreSQL 15 起，非属主账号默认不能在 `public` 里建表；建库脚本应已把库 `blog` 的属主设为 `blog_app`。

**解决**：库与账号归「我的秘书」管，请管理员在那一侧确认库 `blog` 的属主是 `blog_app`（或授予它在 `public` 建对象的权限），然后重跑发布。期间线上保持旧版本。

### 基础镜像下载失败

`check` 或 `release` 任务在 `docker build` 拉基础镜像时失败（例如 `429 Too Many Requests` 或网络超时）。线上不受影响。

**解决**：在 GitHub Actions 里重跑这个工作流（现在没有必需审批人，重跑后直接发布）。本机手动发布遇到 Docker Hub 匿名下载限量时，等一段时间再试。

### 后端反复原地重启

页面正常，但 `/api/readyz` 时好时坏。后端进程运行满 60 秒后退出时，ECS 只原地重启这个容器，不换任务；这种版本不触发断路器，发布可能显示成功。运行不到 60 秒就退出的，仍按任务故障处理（发布时由断路器回滚）。

**解决**：查后端日志，再回滚到上一个稳定标签：

```bash
aws logs tail /ecs/curryxu-blog/api --since 30m
deploy/deploy.sh rollback <上一个稳定标签>
```

---

## 删除顺序

如需完整删除博客所有资源，**按以下顺序操作**：

1. **删除 app 栈**（ECS 服务与任务定义）：

   ```bash
   aws cloudformation delete-stack --stack-name curryxu-blog-app
   aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-app
   ```

2. **删除 migrate 栈**（数据库迁移任务定义；发布过后端才有）：

   ```bash
   aws cloudformation delete-stack --stack-name curryxu-blog-migrate
   aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-migrate
   ```

3. **删除 ci 栈**（GitHub OIDC 角色）：

   ```bash
   aws cloudformation delete-stack --stack-name curryxu-blog-ci
   aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-ci
   ```

4. **删除 base 栈**（ALB 规则、ACM 证书、目标组、DNS 记录、执行角色、任务角色、两个日志组、到共用数据库的入站规则、预算，以及 `curryxu-blog-web`、`curryxu-blog-api` 两个镜像仓库；仓库里的镜像会一起删除。图片桶和里面的图片保留，见[图片桶](#图片桶)）：

   ```bash
   aws cloudformation delete-stack --stack-name curryxu-blog-base
   aws cloudformation wait stack-delete-complete --stack-name curryxu-blog-base
   ```

作者账号编号的 SSM 参数 `/curryxu-blog/author-account-id` 是 `infra.sh` 直接写的，不属于任何栈，删完栈后要删它得单独删（先用 `aws sts get-caller-identity --query Account --output text` 确认当前账号是 `deploy.local.env` 里的 `EXPECTED_ACCOUNT_ID`）：

```bash
aws ssm delete-parameter --region ap-southeast-1 --name /curryxu-blog/author-account-id
```

博客自己不建 Secrets Manager 密钥；后端用的 `blog/db` 密钥和数据库属于「我的秘书」，删博客的栈不会动它们。如果 `curryxu-blog/auth-service-key` 还在，按[账号功能下线的上线步骤](#账号功能下线的上线步骤)第 3 步删除。

### 顺序的原因

- app 栈和 ci 栈都通过 `Fn::ImportValue` 引用 base 栈的导出（app 栈：执行角色、日志组、目标组、任务安全组、仓库地址；ci 栈：执行角色、任务角色）。导出被引用时 base 栈删不掉，所以 app、ci 要先删，base 最后删。
- app 栈与 ci 栈互不引用，它们之间的先后无所谓；migrate 栈不引用任何导出。上面写成 app、migrate、ci 只是习惯。
- base 栈删除后，ALB 监听器恢复到博客接入前的状态，「我的秘书」流量不受影响。

### 对「我的秘书」的影响

删除 base 栈会同时删除博客添加的监听器规则与证书，**不影响「我的秘书」的默认动作**。
删除后确认「我的秘书」服务正常：

```bash
curl -si https://mysecretary.curryxu.com/health | head -5
```

**注意**：关闭「我的秘书」（运行它的 `teardown.sh`）之前，先按上面的顺序删掉博客的栈。集群里有博客服务、ALB 安全组被博客任务安全组引用，所以直接删 `mysecretary-base` 会失败；但 CloudFormation 的删除不是原子的，失败之前，ALB、数据库（它会先留最终快照）、DNS 记录等可能已经被删掉了，所以不要把这个失败当成安全网，顺序要自己守。
