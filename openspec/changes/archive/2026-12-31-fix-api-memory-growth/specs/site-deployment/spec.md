# Spec Delta

## ADDED Requirements

### Requirement: 后端容器里的进程不写编译缓存
后端容器里启动的 Python 进程（包括健康检查每次新起的进程）MUST NOT 尝试把编译结果写入文件系统。

#### Scenario: 容器里新起的进程不写编译缓存
- **GIVEN** 后端容器在运行
- **WHEN** 在容器里新起一个 Python 进程，读取它的 `sys.dont_write_bytecode`
- **THEN** 值为 `True`

#### Scenario: 不写编译缓存时健康检查仍通过
- **GIVEN** 后端容器按任务定义的启动命令运行（只监听回环地址）
- **WHEN** 在容器里新起进程请求 `/healthz`
- **THEN** 该进程以 0 退出
