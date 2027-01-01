# Verification: fix-slow-machine-tests

## Implementation Evidence

2027-01-02，本机，测试容器里的真实 PostgreSQL，电脑同时很忙（负载 30 至 90）。

### 失败的原因

发布运行 53170176107：两个请求的 408 分别在 17:09:59.403 和 17:09:59.408，差 5 毫秒。等位置的时间没算进去的话会差约 1 秒，所以不是产品代码多等了一轮。测试从开始到结束 2.54 秒，其中时限占 1 秒，多出的约 1.5 秒在第一个请求到达后端之前。**为什么停这么久没有证实**：同一条在前几次发布都通过；本机单独跑这一段只有 0.01 至 0.02 秒，进程里多放 400 万个对象也没有量到垃圾回收落在这一段。

### 不怕慢

让每个请求在被认出之前随机停 0 至 1.5 秒（整个进程停住），各连跑 30 次：

| 测试 | 结果 |
|---|---|
| 新的「等位置的时间算进时限」 | 30 passed |
| 旧的同一条 | 30 failed，都是超过 1.7 秒 |

### 仍然抓得到

各改一处产品代码（在副本里改，仓库里没有动），对应的测试都失败：

| 去掉的行为 | 失败的测试 |
|---|---|
| 等位置的时间算进时限 | `等位置的时间算进时限` |
| 写请求与注销通知先来先得 | `本人后来的写请求排在通知后面` |
| 写请求的名额 | `有注销在等时读者连着写`（4 条） |
| 站长与别人分开的锁 | `站长不排在别人后面` |
| `/readyz` 自己的 2 秒上限 | `数据库挂起时2秒内返回503` |
| 同时读桶至多 8 个（改成 9 个） | `同时读桶至多8个` |

### 查过的短上限

| 处理 | 位置 |
|---|---|
| 改成看回答或先后 | `test_request_bodies.py`「等位置的时间算进时限」；`test_account_places.py`「本人后来的写请求排在通知后面」（原「本人一直在传图和删图也轮得到」）；`test_readyz.py`；`test_storage.py`「同时读桶至多8个」 |
| 1 至 5 秒放宽到 20 秒，只用来结束永远等不到的请求 | `test_request_bodies.py`、`test_account_places.py`、`test_leave_while_busy.py`、`test_media_in_flight.py`、`test_review_while_busy.py`、`test_write_places.py` |
| 卡住的请求自己的上限由 10、40 秒放到 60 秒，长过上一行 | `test_media_in_flight.py` |
| 不用改：只等本机内存里的事件或一条查询，5 至 30 秒有宽裕 | `test_agent_inbox.py`、`test_author_and_reader.py`、`test_media_library.py`、`test_media_upload.py`、`test_post_views.py`、`test_reactions.py`、`test_reader_auth.py`、`test_reader_erasure.py`、`test_search_index.py`、`test_search_privacy.py`、`test_logging.py`、`overlap.py` |
| 不用改：断言「至少过了多久」，机器慢只会更久 | `test_request_bodies.py` 的 9 秒与 14.5 秒 |
| 不用改：已按同机现量换算 | `test_search_text.py` |

### 命令与结果

| 命令 | 结果 |
|---|---|
| `uv run pytest`：上面改到的 8 个文件 | 188 passed；之后只改了两处测试，相关文件另跑一遍，结果见 PR |
| `ruff check .`、`ruff format --check .`、`mypy .` | 通过（244 个文件） |
| 整套 `make check` 与 `make e2e` | 由 GitHub 在 PR 上跑 |
