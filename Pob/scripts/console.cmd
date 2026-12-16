@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
echo ===== 装备解析器 · 控制台启动 =====
if not exist "runtime\node.exe" goto missing
if not exist "runtime\server.mjs" goto missing
if not exist "装备解析器.html" goto missing
echo 本窗口会检查现有服务，必要时启动本机服务。不会结束其他进程。
powershell.exe -NoProfile -Command "$log=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Poe2CN\launcher.log'; Write-Host '日志路径' $log '存在' (Test-Path -LiteralPath $log); Write-Host '当前会话' (Get-Process -Id $PID).SessionId; Get-CimInstance Win32_Process -Filter 'Name = ''装备解析器.exe''' | ForEach-Object { Write-Host 'PID' $_.ProcessId '会话' $_.SessionId '启动时间' $_.CreationDate; Write-Host '路径' $_.ExecutablePath; if ($_.CommandLine -match '--watch-gear') { Write-Host '剪贴板监听进程' } }"
echo 正在检查 http://127.0.0.1:18742/health
powershell.exe -NoProfile -Command "try { $r=[Net.WebRequest]::CreateHttp('http://127.0.0.1:18742/health'); $r.Proxy=$null; $r.Timeout=5000; $r.ReadWriteTimeout=5000; $r.AllowAutoRedirect=$false; $s=$r.GetResponse(); if ($s.ContentLength -eq 11 -and (New-Object IO.StreamReader($s.GetResponseStream())).ReadToEnd() -ceq 'poe2-cn-pob') { exit 0 }; exit 2 } catch { if ($_.Exception.InnerException.Status -eq 'ConnectFailure') { exit 1 }; Write-Host $_.Exception.GetBaseException().Message; exit 2 }"
if errorlevel 2 goto unavailable
if errorlevel 1 goto run
echo 已确认装备解析器服务正在运行，请在浏览器中打开 http://127.0.0.1:18742/
goto done
:run
echo 正在启动。出现下方网址后，请在浏览器打开该网址，使用期间保留此窗口。
set "NODE_OPTIONS="
set "NODE_PATH="
"runtime\node.exe" "runtime\server.mjs" --portable
echo 服务已退出，退出码 %errorlevel%
goto done
:missing
echo 请将本文件放到解压后的装备解析器.exe 旁边，保留 runtime 文件夹和装备解析器.html。
goto done
:unavailable
echo 无法确认端口 18742 的服务状态，请截图反馈。
:done
popd
pause
