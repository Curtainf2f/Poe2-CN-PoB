---
name: pob-cn
description: 使用本项目国服 PoB 的 pob_cn MCP 或命令行查询本地资料、读取角色存档、试算 BD 和装备、比较天赋路线、搜索市集或保存方案与权重。
---

# 国服 PoB 使用手册

装备打造使用 [poe2-crafting](../poe2-crafting/SKILL.md) 和只读 `pob_craft`。可查白底、词缀池、精华及预兆路线，或从实物开始推演。CLI 为 `node Pob/pob.mjs craft -`。

制作或调整 BD 时先按[通用规划规则](../poe2-bd/references/通用规划.md)设置评分权重和战斗场景，规划核心大点，并在点出条件天赋后核对实际生效值。

查询本地资料、分析存档和给出 BD 建议时，优先用本项目的 `pob_cn` MCP。当前会话没有加载该服务时，在项目根目录运行 `node Pob/pob.mjs help`，用同名命令去掉 `pob_` 前缀直接查询。两者共用计算逻辑，无需操作网页。用法见 [查询说明](../../../Pob/assistant/README.md)。

- 规划 BD 先用 `pob_context` 核对同步时间、角色、权重、目标和连招。用 `pob_simulate` 同时试算天赋和技能。用户要求保存时用 `pob_save_plan` 传入原试算参数和校验值，追加独立命名的方案。指定 file 可直接读取磁盘并复核新方案。
- 对照已有方案用 `pob_compare`，用 `candidates` 传方案编号、名称或带 file、plan、mode 的对象。省略候选只核对基准。各方案沿用自己的编排，按基准的刷图和首领战条件计算。检查 issues、rating.missing 和两场景的 counts，需追查原因时传 `details:true`。
- 查资料用 `pob_search`、`pob_detail`。用 `pob_list`、`pob_build`、`pob_items` 核对磁盘存档、方案和编号。这三个查询不读取草稿。只找存档可用 `pob_list {"sections":["saves"]}`，支持 query 筛选。只核对草稿来源和方案可用 `pob_context {"sections":[]}`。
- 试算用 `pob_battle`、`pob_gains`、`pob_supports`、`pob_swap`、`pob_upgrades`。比较时明确技能组、形态、武器组、目标和战斗条件。区分模型估算和实测，说明穿戴限制、抗性缺口、未计入效果和明显取舍。
- 用 `pob_tree` 规划天赋。按实际预算区分当前可点的步骤和完整路线。多个目标各自从原方案出发，不能合并收益。核对职业替换后的节点名称和未计入效果。
- 搜索市集按[国服市集技能](../poe2-market/SKILL.md)使用 `pob_trade`，先检查连接状态并预览条件。可换币时优先用崇高石等价物，按用户汇率复核。每次查价、估价、比价或找装后，按国服市集技能总结经验，改进 PoB 查价系统并补充回归测试。会话凭据只在本机网页设置。
- 仅在用户要求修改共享权重时使用 `pob_save_weights`。先用 `pob_context` 指定 `file` 读取最新 `diskRevision`，只提交需要修改的字段。磁盘写入不会更新网页草稿。
- 本项目服务端修改需要生效时，直接调用 `pob_restart_service {}` 并检查 `healthy`。工具列表尚未刷新时使用 `node Pob/pob.mjs restart_service`。重启会中断当前查询，保留市集冷却计时。
