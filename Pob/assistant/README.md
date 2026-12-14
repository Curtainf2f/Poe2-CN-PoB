# 在对话里查国服 PoB

可以直接让助手查资料、评估换装或筛选辅助。比如「按我已保存的方案，分别用普通怪和剧情亚曼拉试算浸血之刃，比较库存里的单手剑」。

工具只读本地数据，无需启动网页、登录或联网。每次查询重新读取磁盘存档，试穿和换辅助只影响当次计算。浏览器的本机方案库、未保存编辑、当前技能选择、怪物和评分偏好不会自动同步。要分析网页上的新改动，请先保存或导出 JSON。

## 接入与调用

在客户端配置中注册 `pob_cn`。MCP 客户端用 Node.js 24 运行 [pob.mjs](../pob.mjs) 并传入 `--mcp`。服务通过标准输入输出通信，不监听端口。迁移电脑时需调整配置里的 Node 和脚本绝对路径，首次安装依赖在 `Pob/` 运行 `pnpm install --frozen-lockfile`。更新程序或数据快照后，重启 MCP 进程以加载新版本。存档更新不需要重启。

命令行和 MCP 使用相同的 JSON 参数与结果。MCP 工具名为下表命令加 `pob_` 前缀。以下 PowerShell 7 示例从项目根目录执行。参数也可用 UTF-8 JSON 从标准输入传入，将最后一个参数换为 `-`。失败时命令行向标准错误写入错误信息并返回非零退出码。

```powershell
node Pob/pob.mjs list
node Pob/pob.mjs build '{"passives":true}'
node Pob/pob.mjs search '{"category":"skill","query":"电弧"}'
node Pob/pob.mjs detail '{"key":"skill:ArcPlayer","level":5,"related":"快速施法"}'
node Pob/pob.mjs battle '{"file":"Pob/examples/技能对比示例.json","plan":2,"skill":"电弧"}'
node Pob/pob.mjs help swap
```

| 命令 | 用途 |
| --- | --- |
| `list` | 列出存档、方案、快照版本、目标、默认战斗条件和评分权重 |
| `search` | 用 `category` 选常规词缀 `mod`、特殊词条 `special`、基底 `base`、天赋 `passive`、主动 `skill`、辅助 `support`。关键词用空格分隔 |
| `detail` | 传入搜索所得 `key`。常规词缀可传 `pool` 和 `itemLevel`，如「手套（力智）」和 5。主动宝石用 `level` 选等级，用 `related` 筛选兼容宝石 |
| `build` | 读取角色、当前穿戴、技能组及形态。传 `passives: true` 展开节点和武器组归属 |
| `items` | 按 `query` 搜装备库，传 `item` 单查物品原文及未识别行 |
| `battle` | `panel` 对应单个形态，`rotation` 对应主目标实战循环，`phase` 给出分段伤害与魔力 |
| `gains` | `kind` 选 `trial` 试加单条属性或 `equipped` 反推当前词条贡献。各行独立计算，不可相加 |
| `supports` | 指定 `skill`，试加一个辅助或用 `replace` 指定要替换的辅助序号。支持 `maxTier`。传入 `query` 还会列出匹配但被排除的辅助及原因 |
| `swap` | 传 `item` 或一件装备的完整 `raw` 原文，逐槽比较。对已穿戴物品执行移位会腾空原槽 |
| `upgrades` | 逐槽扫描未穿戴的库存，按综合分列出单件正收益候选。过滤需求不满足、评分缺项和新增一击风险，保留有取舍的选项 |
| `tree` | 传入新增点数 `points`，按输出、生存、跑图配比和每点收益推荐，也能比较指定路线。只预览，不写入方案 |

## 对比时固定条件

存档范围为项目根目录、`saves/`、`Pob/` 和 `Pob/examples/` 直属的 JSON 文件，单文件最多 32 MiB。用 `list` 返回的 `file` 指定文件。根目录只有一份候选时可以省略。根目录没有候选时，默认选取 `saves/` 中唯一的存档。省略 `plan` 使用文件里的选中方案。方案、技能组、形态、装备和辅助编号从 1 开始。分页用 `offset` 和 `limit`，偏移量从 0 开始。文件变动后请重新核对装备编号。

以下命令使用仓库自带的双持测试方案。换成个人存档时，请按 `list`、`build` 和 `items` 返回的文件名、技能名和装备编号调整参数。

```powershell
node Pob/pob.mjs items '{"file":"Pob/examples/双持测试.json","query":"戒指"}'
node Pob/pob.mjs battle '{"file":"Pob/examples/双持测试.json","combo":true,"conditions":{"seconds":30,"glory":100}}'
node Pob/pob.mjs swap '{"file":"Pob/examples/双持测试.json","item":4,"slot":"左戒","combo":[6,4,3,2]}'
node Pob/pob.mjs gains '{"file":"Pob/examples/双持测试.json","skill":"充能挥砍","part":"投射物","limit":5}'
node Pob/pob.mjs supports '{"file":"Pob/examples/双持测试.json","skill":"浸血之刃","maxTier":1,"limit":5}'
node Pob/pob.mjs tree '{"file":"Pob/examples/双持测试.json","points":2,"goal":"damage","skill":"浸血之刃","limit":3}'
```

- `mode` 默认取存档武器组。`swap`、`upgrades` 未指定技能时优先使用可用的沙暴斩连招预设。其他情况按单技能默认顺序选取第一个可计算的技能组。指定目标优先使用 `list` 返回的唯一 `key`。
- `battle`、`swap`、`upgrades` 支持 `combo:true` 使用[预设连招](../README.md#编辑技能连招)，也可传最多 16 个有序步骤。与顶层 `skill`、`part` 互斥。技能用组编号、名称或对象，`repeat` 是连续次数，`every` 是间隔轮数，`hold` 指长按，`frenzy` 假定每次有狂怒球。自定义效果支持伤害总增、攻击速度提高、敌人承伤提高、护甲完全粉碎。`amount` 为百分数，`seconds` 和 `cast` 为持续及施放秒数。战旗、威吓须作为步骤加入。网页本机保存的编排不会写进存档，查询自定义连招时要提供步骤。
- 默认按单目标普通怪、0 米、10 秒、未放战旗计算。`conditions` 可覆盖默认值。不同观察时间、耗球和姿态会影响结果。技能秒伤不能直接相加。
- `swap` 和 `upgrades` 沿用装备评估模型。默认输出、防御、跑图权重为 50、35、15。`resistGoal` 只影响四抗缺口显示。评分不代表价格。检查 `issues`、`notes`、`omitted` 及连带卸下的物品。旧存档未设置等级时只能做假设试穿。
- `supports` 一次只改变一个连接，按原组的循环秒伤计算差值。受当前模型覆盖范围限制，未完整计入的候选不参加排名。已有辅助、装备和天赋中未算全的效果仍会影响结论。实际孔位、需求、宝石来源和游戏机制需另行确认。详见[计算范围](../README.md#计算边界)与[数据说明](../data/README.md)。

## 预览接下来几步天赋

- `nodes` 可传节点 ID、`passive:ID`、中英文全名或职业替换名。每个目标独立从原方案出发。决斗者的「固守战场」和「无法触及」指向同一个节点 #56910，按当前职业实际效果计算。重名时用编号。
- 省略 `nodes` 按 `goal` 推荐。默认 `weighted` 综合考虑输出、生存和跑图。通过 `weights` 设置 `dps`、`defence`、`travel`，默认 50、35、15。各项为 0 到 100 的整数，按有效权重归一。承伤条件和跑图方式与 `swap` 共用参数，跑图默认按步行，可指定 `walk`、`dash`、`blink` 的配比。助手不读取浏览器设置。
- 单项目标可选 `damage` 主目标秒伤、`defence` 生存、`travel` 跑图，或用 `requirements` 补齐已穿装备的三维缺口 `attributeGaps`。自动推荐只比较附近有限数量的可达节点，跳过经过基石或特殊费用的路线。可以手动指定更远的目标。
- `sort` 可选 `perPoint` 每点收益优先或 `total` 总收益优先，默认每点收益优先，装备补缺默认总收益优先。指定目标按输入顺序返回。路线的 `cost` 为全程新增点数，包含过路点。`stage` 和 `full` 各自列出投入 `cost`、总收益 `score` 和每点收益 `perPoint`。收益用百分比表示，装备补缺用属性点表示。投入为零或无法评分时，每点收益为空。
- `allocation` 可选 `shared`、`weapon1`、`weapon2`、`ascendancy`。专用点按对应武器组比较。升华需要已有升华职业。沿途属性可用 `attribute` 指定力量、敏捷或智慧。单个节点用 `choices` 传节点 ID 到选项 ID 的映射。属性选项 0、1、2 分别对应力量、敏捷、智慧。
- `available` 为考虑原方案预算后本阶段能用的点数。`steps` 列出完整顺序，前 `availableSteps` 步是本阶段路线，收益见 `stage`。点数不足时还会返回缺少的点数 `shortfall` 和完整路线收益 `full`。两者均相对原方案计算。
