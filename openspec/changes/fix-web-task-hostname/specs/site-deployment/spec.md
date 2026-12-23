# Spec Delta

## ADDED Requirements

### Requirement: 站点监听所有网络接口
站点进程 MUST 监听容器的所有网络接口，包括回环地址 127.0.0.1 与容器的内网地址；该行为 MUST NOT 取决于运行环境给容器设置的主机名，因此容器自带的健康检查在站点启动后 MUST 通过。

#### Scenario: 任务运行配置显式要求监听所有接口
- **GIVEN** 站点的部署模板
- **WHEN** 作者检查站点任务的运行配置
- **THEN** 站点容器的环境变量 `HOSTNAME` 由任务定义直接给出，值为 `0.0.0.0`

#### Scenario: 容器自带的健康检查通过
- **GIVEN** 用站点镜像启动容器，容器主机名为 `cwi-host`，环境变量 `HOSTNAME` 为 `0.0.0.0`
- **WHEN** 在该容器内请求 `http://127.0.0.1:3000/healthz`
- **THEN** 响应状态为 200，正文是 `{"status":"ok"}`

#### Scenario: 经容器的内网地址也能连上
- **GIVEN** 与上一场景相同的容器，3000 端口映射到本机的某个端口 P
- **WHEN** 在容器外 GET `http://127.0.0.1:P/healthz`
- **THEN** 响应状态为 200
