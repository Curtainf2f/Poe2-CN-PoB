# 国服 PoB · 流放之路 2 配装工具

用国服装备文本或 WeGame 公开角色创建配装，比较换装、辅助宝石和天赋路线对伤害、生存与移动速度的影响。计算在本机完成，实战秒伤是模型估算，部分技能和条件词条尚未覆盖。

## 快速开始

**[打开在线静态版](https://curtainf2f.github.io/Poe2-CN-PoB/)** · [下载 Windows 免安装版](https://github.com/Curtainf2f/Poe2-CN-PoB/releases/latest)

在线静态版和离线网页都支持手动粘贴装备、读写 JSON 存档、比较配装和规划天赋。**WeGame 角色导入与更新、剪贴板监听、向本机助手同步草稿**需要启动本机服务。想在网页上使用 WeGame 角色，可先在本机版导入角色，点「导出全部方案」，再到网页点「打开存档」。

在 GitHub 点击 **Code → Download ZIP**，解压后打开 `Pob` 文件夹。推荐使用 Edge 或 Chrome。

| 使用方式 | 启动步骤 | 适合的场景 |
| --- | --- | --- |
| 在线静态版 | [浏览器直接打开](https://curtainf2f.github.io/Poe2-CN-PoB/) | 无需下载，手动粘贴装备或打开 JSON |
| 离线网页 | 双击 [装备解析器.html](Pob/装备解析器.html) | 无需安装，手动粘贴装备、打开 JSON、规划天赋 |
| Windows 本机服务 | 安装 [Node.js 24](https://nodejs.org/)，双击 [装备解析器.exe](Pob/装备解析器.exe) | 支持 WeGame 角色导入和可选的剪贴板监听 |

也可以在仓库根目录运行 `node Pob/server.mjs`，然后访问 [本机页面](http://127.0.0.1:18742/)。请保留解压后的目录结构。在线静态版、离线网页和本机服务的浏览器存储相互独立，切换时先「导出全部方案」，再到另一入口「打开存档」。

## 第一次比较两件装备

1. 点击「导入方案」，选择 [手套对比示例.json](Pob/examples/手套对比示例.json)。导入会把方案追加到当前方案库。
2. 选择「手套对比 · 原件」，在装备库选中「暴风 灵掌 · 生命与火抗」。查看换装差值，生命上限应增加 8 点。
3. 换成自己的装备时，在游戏中悬停物品并按 **Ctrl+C**，回到「装备评估」按 **Ctrl+V**。预览不会自动换装。
4. 比较输出前先确认角色等级、武器组、技能形态和目标。留意穿戴条件、抗性缺口及未计入的词条。

也可以在本机服务中打开「WeGame 导入」，粘贴完整的公开分享链接，点击「导入角色」。此操作需要联网访问 WeGame。导入后核对技能、天赋和精魂。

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

访问 [开发页面](http://127.0.0.1:5173/)。修改源码后先执行 `pnpm build` 生成单文件网页，再执行 `pnpm test` 运行测试。Windows 启动器可用 `powershell -File scripts/build-launcher.ps1` 重新生成。

安装依赖后，在 `Pob/` 中执行 `node pob.mjs list` 列出存档，或执行 `node pob.mjs help` 查看查询命令。接入 MCP 时用 Node.js 运行 `Pob/pob.mjs --mcp`。

[完整操作手册](Pob/README.md) · [命令行与 MCP](Pob/assistant/README.md) · [数据来源与计算边界](Pob/data/README.md)
