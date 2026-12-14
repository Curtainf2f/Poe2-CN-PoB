$ErrorActionPreference = "Stop"
$output = Join-Path $PSScriptRoot '..\装备解析器.exe'
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /optimize "/out:$output" "$PSScriptRoot\Launcher.cs"
if ($LASTEXITCODE) { throw 'Compilation failed' }

