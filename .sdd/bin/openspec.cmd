@echo off
rem 内置 OpenSpec 的包装器（Windows）：固定仓库级配置，关闭遥测与更新检查，检查 Node 版本后启动内置 CLI。
setlocal
set "SDD_HOME=%~dp0.."
set "ENTRY=%SDD_HOME%\vendor\openspec\node_modules\@fission-ai\openspec\bin\openspec.js"

if not exist "%ENTRY%" (
  echo [openspec] 找不到内置 CLI：%ENTRY% 1>&2
  echo [openspec] 请确认仓库完整克隆；维护人可运行 .sdd/scripts/vendor.sh openspec ^<版本^> 重新内置。 1>&2
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 goto nonode

node -e "var v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=20)?0:1)"
if errorlevel 1 goto nonode

set "XDG_CONFIG_HOME=%SDD_HOME%\config"
set "OPENSPEC_TELEMETRY=0"
set "OPENSPEC_NO_UPDATE_CHECK=1"
node "%ENTRY%" %*
exit /b %errorlevel%

:nonode
echo [openspec] 需要 Node ^>= 22.20，但 PATH 上没有找到满足要求的 node。请安装或切换 Node 后重试。 1>&2
exit /b 1
