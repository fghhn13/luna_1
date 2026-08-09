@echo off
setlocal
cd /d "%~dp0"

rem 默认新开一个终端窗口跑启动脚本并看日志。
rem 用法:
rem   start.bat              启动 NapCat + bridge，本窗口看日志
rem   start.bat -NoNapCat    只启动 bridge
rem   start.bat -BridgeOnly  同上
rem   start.bat -Detached    NapCat 后台，bridge 再开一个窗口

set "ARGS=%*"
start "Luna Bridge" powershell -NoExit -ExecutionPolicy Bypass -File "%~dp0start.ps1" %ARGS%
endlocal
