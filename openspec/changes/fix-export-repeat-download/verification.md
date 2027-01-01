# Verification: fix-export-repeat-download

## Implementation Evidence

时间：2027-01-01 深夜（Asia/Shanghai）。代码 commit：dc7958cf（已合入 origin/main ea6f24dd）。

**本机未跑 `make check`、整套后端与 e2e**（协调者决定：机器负载过高）。整套证据以 GitHub 检查为准，结果在归档前补记到此处。

| 命令 | 结果 |
|---|---|
| `uv run pytest`（合并后：export 单元、window counter、author export、admin access、admin ownership、author and reader、request bodies、leave while busy） | 281 passed |
| `uv run pytest tests/unit/test_reasons_registered.py tests/integration/test_author_export.py`（dc7958cf） | 31 passed |
| 合并前 `uv run pytest tests/unit tests/integration`（7cd0bdab，仅作参考） | 2247 passed |
| `uv run mypy .` / `ruff check .` / `ruff format --check .` | 227 文件无问题 |
| `vitest run` author-data 与 reasons | 114 passed |
| `tsc --noEmit` / `eslint .` / `prettier --check .` | 退出码 0 |
| `make api-contract` | Contract check PASSED |
| gitleaks（origin/main..HEAD） | no leaks found |

**改代码前的重现**（本机整套环境，经站点代理，约 7.5 MB）：按线上次序重放，电脑一次 200，手机两次中途断开后第 3、4、5 次请求得到 429。iPhone 模拟器 Safari 与电脑 Chrome 现状各只请求 1 次并完整存下。

| Scenario | 自动化测试 |
|---|---|
| 导出内容；超过次数与未登录；图片存储故障 | tests/integration/test_author_export.py、test_admin_access.py |
| 下载程序多次索要；次数用完仍能重下；不能无限重新打包；内容变了或过了时限 | tests/integration/test_author_export.py（test_同一份导出只算一次__*） |
| 分段取得；内容已变的续传；范围超出文件 | tests/integration/test_author_export.py（test_导出可续传__*）、tests/unit/test_export_download.py；经站点代理：e2e/author-data.spec.ts（待 GitHub） |
| 点下载之后；没下成再点；这一份的请求次数用完 | src/features/author-data/DataPanel.test.tsx、test_author_export.py |

**基线自检**：design.md 的 Baseline Compliance 各条无偏离；分层：状态在内容模块、路由只解析请求；个人数据：仍要求登录与两步验证，内存状态随退出、注销清除。

**尚未验证**：经站点代理的修复后重放与 iPhone 模拟器（待补）；安卓模拟器（本机无镜像，不安装）；真的安卓手机；Mac 上的 Safari。
