# 内置组件清单（Vendored）

本仓库把 OpenSpec 与 Superpowers 直接放进版本库，成员 clone 后无需下载或安装。升级只能由维护人运行 `.sdd/scripts/vendor.sh` 完成，并经 PR 评审。不要手改这些目录。

固定版本见 `.sdd/versions.env`。

## OpenSpec CLI

| 项 | 值 |
|---|---|
| 版本 | 2.3.0 |
| 来源 | https://registry.npmjs.org/@fission-ai/openspec/-/openspec-2.3.0.tgz |
| 完整性 | `sha512-WhV/S7DBDKW0ukNjfIXV8nNpmUCK6u/1xGvpudWBgztnBNbwMsBCjuwL56InmIwhXQI9iEC8IWo9wrfrcLs6VQ==` |
| 许可证 | MIT（其 66 个依赖包各自的许可证随包保存在 `node_modules/<包名>/`） |
| 内置模式 | npm（纯 JS、跨平台），要求成员机器有 Node >= 22.20.0 |
| 位置 | `.sdd/vendor/openspec/`（`package.json`、`package-lock.json`、`node_modules/`） |
| 安装命令 | `npm install @fission-ai/openspec@2.3.0 --save-exact --omit=dev --ignore-scripts --no-audit --no-fund`（Node 24.16.0 / npm 11.13.0） |
| 体积 | 约 22 MB，2515 个文件 |
| 调用方式 | 只通过 `.sdd/bin/openspec`（Windows 为 `openspec.cmd`），它会固定仓库级配置 `.sdd/config/openspec/config.json`、关闭遥测与更新检查，并自动寻找满足版本要求的 Node（PATH、nvm、fnm、volta；也可用 `OPENSPEC_NODE` 指定） |

OpenSpec 生成的项目级技能位于 `.agents/skills/openspec*`，`.claude/skills/openspec*` 是指向它们的符号链接。它们会被 `openspec update` 覆盖，请勿手改。

## Superpowers

| 项 | 值 |
|---|---|
| 版本 | v7.0.2 |
| 来源 | https://github.com/obra/superpowers ，tag `v7.0.2` |
| tag 对象 | `c62ffea8267a70de07583e153544d355b6748a56` |
| commit | `22f0b463e7a5e579904dd6211a520321035526f7` |
| 源码包 sha256 | `a0bd5d862537ae2caa9a7b5546b7e597eeabda1b9ca8aa67abbbc967c9f2005e` |
| 许可证 | MIT（`.claude/skills/superpowers/LICENSE`） |
| 位置 | `.claude/skills/superpowers/`，作为 skills-directory 插件加载（`superpowers@skills-dir`） |
| 体积 | 约 768 KB，88 个文件，15 个技能 |

**保留**：`.claude-plugin/plugin.json`、`skills/`、`hooks/`、`LICENSE`、`README.md`、`RELEASE-NOTES.md`。其中 `skills/` 与 `hooks/` 和源码包逐文件一致，未做任何修改。

**去掉**：`.claude-plugin/marketplace.json`、`package.json`、`index.js`、`tests/`、`docs/`、`assets/`、`scripts/`、`.github/`，以及其他平台的打包目录（`.agents`、`.antigravity-plugin`、`.codex-plugin`、`.cursor-plugin`、`.devin-plugin`、`.hermes-plugin`、`.kimi-plugin`、`.muse-plugin`、`.opencode`、`.pi`）和仓库自身的配置文件。

**已知的细微差别**：去掉根目录 `package.json` 后，brainstorming 的可视化辅助页面显示的 Superpowers 版本号为 `unknown`，不影响功能。

插件内没有任何文件依赖插件目录之外的路径（已检查：无外指符号链接，`skills/` 与 `hooks/` 内的相对引用都停留在插件内）。

## 仓库侧的覆盖

- 项目级 `.claude/settings.json` 把 `superpowers@skills-dir` 设为启用，并把市场版本 `superpowers@claude-plugins-official`、`superpowers@superpowers-marketplace` 设为禁用。原因：同名的市场插件优先级高于 skills-directory 插件，成员各自安装的版本会遮蔽内置版本。
- **同名遮蔽（实测，Claude Code 2.1.212）**：成员在用户级装过同名的市场版 Superpowers 时，即使项目设置里把它设为 `false`，它仍占着 `superpowers` 这个名字，内置副本会显示 `Not loaded — the name "superpowers" is already taken by an installed plugin`，会话里没有任何 Superpowers 技能。`--plugin-dir` 的优先级高于已安装的市场插件，所以用 `.sdd/scripts/claude.sh`（等价于 `claude --plugin-dir .claude/skills/superpowers`）启动即可绕过；`doctor.sh` 检测到这种情况会给出提示。没装过市场版的成员直接运行 `claude` 就行。
- `.gitattributes` 为该目录设置 LF 行尾：`hooks/session-start` 和 `hooks/run-hook.cmd`（bash 与 cmd 的混合脚本）在 Windows 上被转成 CRLF 会无法运行。
