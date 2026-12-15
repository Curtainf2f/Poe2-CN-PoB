param([string]$OutputPath = (Join-Path $PSScriptRoot '..\装备解析器.exe'))
$ErrorActionPreference = "Stop"
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /optimize "/out:$OutputPath" "$PSScriptRoot\Launcher.cs"
if ($LASTEXITCODE) { throw 'Compilation failed' }

