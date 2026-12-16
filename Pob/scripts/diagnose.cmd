@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
echo ===== 装备解析器启动诊断 =====
echo 请在尝试启动后 30 分钟内运行。此工具不会启动服务或更改系统设置。
ver
echo 系统架构 %PROCESSOR_ARCHITECTURE% %PROCESSOR_ARCHITEW6432%
for %%F in ("装备解析器.exe" "装备解析器.html" "runtime\node.exe" "runtime\server.mjs") do (
  if exist "%%~F" (echo 找到 %%~F  %%~zF 字节) else (echo 缺少 %%~F)
)
echo ===== 启动器进程 =====
tasklist /fi "imagename eq 装备解析器.exe" /fo list
echo ===== 启动器日志 =====
if exist "%LOCALAPPDATA%\Poe2CN\launcher.log" (
  powershell.exe -NoProfile -Command "Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'Poe2CN\launcher.log') -Encoding UTF8 -Tail 8"
) else (echo 尚未找到 launcher.log)
echo ===== 最近 30 分钟的 Windows 应用错误 =====
powershell.exe -NoProfile -Command "try { $events = Get-WinEvent -FilterHashtable @{LogName='Application';StartTime=(Get-Date).AddMinutes(-30);Level=1,2,3} -ErrorAction Stop | Where-Object { $_.Message -match '装备解析器|Poe2CN' } | Select-Object -First 3; if ($events) { $events | Format-List TimeCreated,ProviderName,Id,Message } else { '没有相关记录' } } catch { $_.Exception.Message }"
popd
echo 请截图反馈以上结果，可遮住用户名及私人路径。
pause
