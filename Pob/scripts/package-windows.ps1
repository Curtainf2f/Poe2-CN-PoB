$ErrorActionPreference = 'Stop'
# pnpm 从 pwsh 启动时可能把 PowerShell 7 模块传给 Windows PowerShell 5.1。
$env:PSModulePath = "$PSHOME\Modules"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$pob = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $pob
$version = (Get-Content -LiteralPath "$pob\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
$name = "国服PoB-v$version-win-x64"
$outputDir = (New-Item -ItemType Directory -Force -Path "$repo\outputs").FullName
$cache = (New-Item -ItemType Directory -Force -Path "$repo\.tmp\node-dist").FullName

# 更新 Node 时一并更新对应版本的 https://nodejs.org/dist/v24.24.0/SHASUMS256.txt 中的校验值。
$nodeVersion = 'v24.24.0'
$nodeDist = "node-$nodeVersion-win-x64"
$nodeHash = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$archive = "$cache\$nodeDist.zip"
if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $nodeHash) {
    & curl.exe --fail --show-error --silent --location --retry 2 --output $archive "https://nodejs.org/dist/$nodeVersion/$nodeDist.zip"
    if ($LASTEXITCODE) { throw 'Node.js 下载失败' }
}
if ((Get-FileHash -LiteralPath $archive).Hash -ne $nodeHash) { throw 'Node.js 发行包 SHA-256 校验失败' }

$temp = (New-Item -ItemType Directory -Path "$repo\.tmp\win-$([guid]::NewGuid())").FullName
$app = "$temp\$name"
$runtime = "$app\runtime"
$zip = "$temp\$name.zip"
try {
    foreach ($dir in 'assistant','src','data','node_modules\zod','licenses') {
        New-Item -ItemType Directory -Path "$runtime\$dir" -Force | Out-Null
    }
    & "$PSScriptRoot\build-launcher.ps1" -OutputPath "$app\装备解析器.exe"
    Copy-Item -LiteralPath "$pob\装备解析器.html" -Destination $app
    Copy-Item -LiteralPath "$PSScriptRoot\portable.txt" -Destination "$app\使用说明.txt"
    $diagnostic = Get-Content -LiteralPath "$PSScriptRoot\diagnose.cmd" -Encoding UTF8
    [IO.File]::WriteAllLines("$app\启动诊断.cmd", $diagnostic, [Text.UTF8Encoding]::new($false))
    $consoleScript = Get-Content -LiteralPath "$PSScriptRoot\console.cmd" -Encoding UTF8
    [IO.File]::WriteAllLines("$app\控制台启动.cmd", $consoleScript, [Text.UTF8Encoding]::new($false))
    New-Item -ItemType Directory -Path "$app\examples" | Out-Null
    foreach ($example in '手套对比示例','技能对比示例','天赋对比示例','双持测试') {
        Copy-Item -LiteralPath "$pob\examples\$example.json" -Destination "$app\examples"
    }

    # 只取官方运行时和许可证。不要带上 npm、开发环境、用户存档或 pnpm 的目录链接。
    $dist = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        foreach ($file in 'node.exe','LICENSE') {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($dist.GetEntry("$nodeDist/$file"), "$runtime\$file")
        }
    } finally { $dist.Dispose() }
    Copy-Item -LiteralPath "$pob\server.mjs","$pob\wegame.mjs","$pob\market.mjs","$pob\marketSession.mjs" -Destination $runtime
    Copy-Item -LiteralPath "$pob\assistant\snapshot.ts" -Destination "$runtime\assistant"
    $modules = @(
        'affixes','affixWeights','assessment','battle','battleRules','campaign','character','combo','comboHits','comboSteps',
        'comboCooldowns','comboRage','importedMinions','passiveRules','crossbow','ignite','daggerCombo','weaponTrees','weaponSkills','craft','damage','encounter','equipment','gems','mechanics','monster','output','parser','passiveConditions','passives',
        'equipmentEffects','plans','rating','shades','skillRotation','totals','tradeScoring'
    )
    foreach ($file in $modules) {
        Copy-Item -LiteralPath "$pob\src\$file.ts" -Destination "$runtime\src"
    }
    Copy-Item -LiteralPath "$pob\src\batch.txt","$pob\src\gloves.txt" -Destination "$runtime\src"
    foreach ($file in 'gems','weaponSkills','filterBases','mechanics','minions','monsters','passives','references','special','trade','workbench') {
        Copy-Item -LiteralPath "$pob\data\$file.json" -Destination "$runtime\data"
    }
    '{"type":"module"}' | Set-Content -LiteralPath "$runtime\package.json" -Encoding Ascii
    $zod = "$pob\node_modules\zod"
    $dest = "$runtime\node_modules\zod"
    Copy-Item -LiteralPath "$zod\index.js","$zod\package.json","$zod\LICENSE" -Destination $dest
    Copy-Item -LiteralPath "$zod\v4" -Destination "$dest\v4" -Recurse -Filter '*.js'
    Copy-Item -LiteralPath "$pob\data\source\LICENSE.txt" -Destination "$runtime\licenses\PathOfBuilding.txt"
    Copy-Item -LiteralPath "$pob\node_modules\react\LICENSE" -Destination "$runtime\licenses\React-ReactDOM-Scheduler.txt"

    [IO.Compression.ZipFile]::CreateFromDirectory($app, $zip, 'Optimal', $true, [Text.Encoding]::UTF8)
    # 使用刚解压的文件验证，避免读到工作区的 node.exe 和 node_modules。
    $check = "$temp\解压 测试"
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $check)
    $env:Path = "$env:SystemRoot\System32;$env:SystemRoot"
    $env:USERPROFILE = $check
    $env:NODE_OPTIONS = $null
    $env:NODE_PATH = $null
    & "$check\$name\runtime\node.exe" --no-global-search-paths "$PSScriptRoot\check-windows.mjs" "$check\$name"
    if ($LASTEXITCODE) { throw '免安装包自检失败' }
    $hash = (Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant()
    Copy-Item -LiteralPath $zip -Destination $outputDir -Force
    Write-Host "$outputDir\$name.zip  SHA-256 $hash"
} finally {
    if ((Split-Path -Parent $temp) -eq "$repo\.tmp" -and (Split-Path -Leaf $temp) -match '^win-[a-f0-9-]{36}$') {
        Remove-Item -LiteralPath $temp -Recurse -Force
    }
}
