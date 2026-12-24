# 国服 PoB · 流放之路 2 配装工具

用国服装备文本或 WeGame 公开角色创建配装，比较换装、辅助宝石和天赋路线对伤害、生存与移动速度的影响。计算在本机完成，实战秒伤是模型估算，部分技能和条件词条尚未覆盖。

## 快速开始

**[打开在线静态版](https://curtainf2f.github.io/Poe2-CN-PoB/)** · [下载 Windows 免安装版](https://github.com/Curtainf2f/Poe2-CN-PoB/releases/latest)

在线静态版和离线网页都支持手动粘贴装备、读写 JSON 存档、比较配装和规划天赋。**WeGame 角色导入与更新、剪贴板监听、向本机助手同步草稿**需要启动本机服务。想在网页上使用 WeGame 角色，可先在本机版导入角色，点「导出全部方案」，再到网页点「打开存档」。

下载 [纯离线版](https://github.com/Curtainf2f/Poe2-CN-PoB/releases/download/v0.22.0/Poe2-CN-PoB-v0.22.0-offline.zip)，解压后双击 **装备解析器.html**。此包不含 Node.js，无需启动本机服务。

下载 [Windows x64 免安装版](https://github.com/Curtainf2f/Poe2-CN-PoB/releases/download/v0.23.0/Poe2-CN-PoB-v0.23.0-win-x64.zip)，右键选择「全部解压」，进入解压后的文件夹，双击 **装备解析器.exe**。包内已带 Node.js 和运行依赖。请保留 `runtime` 文件夹和 `装备解析器.html`。推荐使用 Edge 或 Chrome。

| 使用方式 | 启动步骤 | 适合的场景 |
| --- | --- | --- |
| 在线静态版 | [浏览器直接打开](https://curtainf2f.github.io/Poe2-CN-PoB/) | 无需下载，手动粘贴装备或打开 JSON |
| Windows 本机服务 | 双击免安装包中的 `装备解析器.exe` | 支持 WeGame 角色导入和可选的剪贴板监听 |
| 离线网页 | 双击 [装备解析器.html](Pob/装备解析器.html) | 手动粘贴装备、打开 JSON、规划天赋 |

GitHub 的 **Code → Download ZIP** 提供源码，包含离线网页。要从源码启动本机服务，请先[安装项目依赖](#从源码运行)。在线静态版、离线网页和本机服务的浏览器存储相互独立，切换时先「导出全部方案」，再到另一入口「打开存档」。

## 第一次比较两件装备

1. 点击「方案管理 → 导入方案」，选择 [手套对比示例.json](Pob/examples/手套对比示例.json)。导入会把方案追加到当前方案库。
2. 选择「手套对比 · 原件」，在装备库选中「暴风 灵掌 · 生命与火抗」。查看换装差值，生命上限应增加 8 点。
3. 换成自己的装备时，在游戏中悬停物品并按 **Ctrl+C**，回到「装备评估」按 **Ctrl+V**。预览不会自动换装。
4. 比较输出前先确认角色等级、武器组、技能形态和目标。留意穿戴条件、抗性缺口及未计入的词条。

也可以在本机服务中打开「方案管理 → WeGame 导入」，粘贴完整的公开分享链接，点击「导入角色」。此操作需要联网访问 WeGame。导入后核对技能、天赋和精魂。

## 按属性收益搜市集

在[本机市集](http://127.0.0.1:18742/#trade)点「POESESSID 设置」，按浮窗教程设置本人的国服会话。选部位和预算，点「一键搜索并排名」。自适应搜索按实物试穿结果选择后续查询，可指定换装后不能下降的指标和抗性下限。网页和 [pob_trade](Pob/assistant/README.md#搜索国服市集) 共用本机服务的连接，Windows 下会加密保存会话并在重启后自动恢复，MCP 无需会话值。静态和离线页面只提供链接及手动导入。详见[市集使用说明](Pob/README.md#市集加权搜索)。

## 分享存档

在「方案管理 → 分享存档」选择 dpaste.com（30 天）或 paste.gg（7 天）。默认仅分享当前方案及穿戴装备，包含各武器组和已镶嵌珠宝。选「全部方案和装备库」会包含备用方案和未穿戴装备。点击「上传并生成链接」，再点「复制链接」。

接收者可以直接打开 PoB 分享链接，或在「导入分享」粘贴 PoB 链接、dpaste.com 或 paste.gg 原站链接，网站会自动识别。预览后点「追加到当前存档」才会合并，沿用当前库的战斗条件和权重。

分享需联网，单份存档最多 1 MiB。上传前会移除 WeGame 关联和本地方案标识，方案名、装备原文及存档内的战斗设置仍会发给所选第三方。任何获得链接的人都能读取，请先核对内容并自行保留备份。

## 保存角色

- **Ctrl+S** 保存，**Ctrl+Shift+S** 另存为，**Ctrl+O** 打开已有存档。建议在仓库根目录新建 `saves/`，将个人 JSON 存到这里。该目录已加入 Git 忽略规则。
- 「导出全部方案」可备份装备库和方案。浏览器中的未保存修改不会同步给命令行或助手。
- 请勿用个人存档覆盖 `Pob/examples/` 中的示例文件，这些文件会随仓库发布。

## 从源码运行

使用 Node.js 24 和 pnpm，在仓库根目录打开终端。

```sh
cd Pob
pnpm install --frozen-lockfile
pnpm dev
```

访问 [开发页面](http://127.0.0.1:5173/)。也可在 `Pob/` 中运行 `pnpm start`，访问 [本机页面](http://127.0.0.1:18742/)。修改源码后先执行 `pnpm build` 生成单文件网页，再执行 `pnpm test` 运行测试。Windows 启动器可用 `powershell -NoProfile -ExecutionPolicy RemoteSigned -File scripts/build-launcher.ps1` 重新生成。

安装依赖后，在 `Pob/` 中执行 `node pob.mjs list` 列出存档，或执行 `node pob.mjs help` 查看查询命令。接入 MCP 时用 Node.js 运行 `Pob/pob.mjs --mcp`。

## 制作 Windows x64 免安装包

在 Windows 上安装依赖后，在 `Pob/` 中运行 `pnpm run package:win`。脚本会构建网页和启动器，从 Node.js 官网下载并校验固定版本的 Windows x64 运行时，打包后在独立目录解压自检。首次下载需要联网，后续可复用 `.tmp/node-dist/` 中已校验的缓存。

分发仓库根目录 `outputs/` 下的 `国服PoB-v*-win-x64.zip` 即可。包内包含示例，个人存档、开发工具和 MCP 命令行工具不随包分发。

[完整操作手册](Pob/README.md) · [命令行与 MCP](Pob/assistant/README.md) · [数据来源与计算边界](Pob/data/README.md)
