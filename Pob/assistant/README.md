# 在对话里查国服 PoB

地炼试算看 `combo.oilBurn`。按完整循环时间折算，`sourceDps` 是油面存在期间生效的来源点燃，`bonusDps` 是油面自身附伤，`totalDps` 是两项合计，已包含在连招 DPS 中。各步骤 `sourceIgniteOnOil` 和 `oilDamage` 是对应累计伤害。主目标沿用单池最强点燃和原铺油时长。

独立假设分支 `combo.oilBurn.connectedFirstIgnite` 估算未被直接击中、始终只踩最新一片油的旁怪。按主目标成功点燃的时间和概率接火，假定第一份火种锁定、此后每池均与前池接触、接火刷新持续时间、只传来源强度、每池只加本池附伤。未模拟独立引爆、地图地火或空间距离。返回抗性和承伤修正前的来源、附加、总秒伤 `sourceRawDps`、`bonusRawDps`、`totalRawDps` 和覆盖率 `uptime`。不计入主目标、装备评分或总伤。不能据此证明实用军械的游戏内结算顺序。

装备条件与天赋条件共用战斗设置。`lowLife20s` 表示过去 20 秒达到过低血，需要有相应装备效果。`bleedEntered` 表示流血目标已进入在场范围。`fireInterval`、`coldInterval`、`lightningInterval` 和 `freezeInterval` 分别指定火焰、冰霜、闪电击中和冻结的发生间隔，单位为秒，0 表示不发生。

单技能 `battle` 的 `phase.life` 和 `phase.mana` 列出消耗、击中回复和偷取，`phase.supplies` 给出药剂与咒符触发估算，`rotation.corruptedBlood` 单列腐化之血贡献。`omitted.gear` 列出尚未处理的装备行，成品面板已计算的局部词条与未激活的羁绊不在此列。

天赋条件可在 `pob_context`、`pob_battle` 的 `passiveConditions` 查看，含来源节点、条件键、数值和当前生效值。`pob_list` 的 `conditions`、`ranges`、`passiveLabels` 分别列出可写条件、范围和中文名称。例如 `{"conditions":{"ambush":true,"highAlert":true,"fullLife":true}}` 假设每次攻击都伏击，目标全程高度戒备且自身满血。`stealth` 单独控制潜行期属性，`stealthBroken` 表示近期已破潜。未点亮或不属于当前武器组的天赋不生效。距离、手动曝露等派生条件沿用首领设置。手填的天赋伤害总增另列在战斗结果的 `manualPassives`。

可以直接让助手查资料、评估换装或筛选辅助。比如「按我已保存的方案，分别用普通怪和剧情亚曼拉试算浸血之刃，比较库存里的单手剑」。

本地计算无需联网或登录。`pob_trade` 的连接检查、自动汇率和在线搜索会访问本机市集服务。写入个人存档的工具有 `pob_save_plan` 和 `pob_save_weights`。

单件 `pob_swap` 的 `results[].diagnostics` 和「装备评估 → 计算核对」按相同逻辑列出刷图与首领战的目标、技能、武器组、秒伤和提示。缺少有效的已存输出技能时仍可查看防御。明确指定技能、形态或连招时仍会校验输入。默认按角色各自的抗性上限计算缺口，传入 resistGoal 可改为统一目标。在线挂牌估价在「装备评估」使用，独立于买入搜索与评分。

## 启动和重启本机服务

修改服务端代码后，助手可直接调用 `pob_restart_service {}`。命令行等价用法是 `node Pob/pob.mjs restart_service`。它只操作当前项目的 [18742 服务](http://127.0.0.1:18742/)，不接受路径、进程号、端口或命令参数。服务未启动时会尝试启动。已运行时先加载新版模块，再切换服务实例。返回 `action`（`started` 或 `restarted`）、`healthy` 和地址，重启成功需核实实例已经更换。

托盘或终端仍管理原进程。重启会中断正在执行的请求并清空分页、报价缓存和传送入口。市集限流计时会传给新实例，Windows 下会重新读取已加密保存的会话。不会改动存档或自动刷新浏览器。开发端口 5173 和其他项目副本不受影响。旧服务第一次升级需先切换到支持重启的版本。若当前助手尚未重新发现工具，可直接使用上述命令行入口。

## 搜索国服市集

助手与网页各模块、独立购买页和后台查价共用[本机市集频率](../README.md#市集限流与续读)。`action:"status"` 的 `traffic` 给出本机服务档位 `mode`、是否正在查询 `active`、等候数 `queued` 和共用间隔剩余秒数 `wait`。市集另有策略窗口和冷却。若 `mode` 为 `paused`，需在网页顶部恢复后再搜索。助手不能修改全局开关。

`pob_trade {"action":"status"}` 中的 `pacing.search` 和 `pacing.fetch` 分别显示提交筛选与取详情的等待秒数 `wait`，以及最近一次响应的窗口计数 `windows`。每个窗口内 `seconds` 为周期秒数，`max` 为限额，`used` 为已用次数，缺少上游计数时按本地请求估计。市集未提供限额时省略对应信息。

角色、装备、珠宝和整套搜索都支持 `equivalent:true` 或 `currency:"equivalent"`。上限 `price` 以 E 计，整套也可用 `equivalent:true,currency:"divine"` 以 D 填总预算。手动汇率 `rate` 和 `chaosRate` 分别为每 D 和每 C 折多少 E。先用 `status` 检查区服与连接，预览后将 `action` 改为 `search`。

用 `pob_trade {"action":"rates"}` 单独查汇率，无需角色和市集登录。整套选装或等价物预览、搜索会自动读取同一份行情，一次搜索的所有轮次固定使用同一份汇率。查看 `rates`、`rateSource`、`rateTimes`（各币种采集时间和下次更新，UTC）与 `rateWarning`。可只指定一种通货，另一种仍默认自动获取。传 `rate` 并同时传 `chaosRate` 数值或 `null` 即可完全离线预览。网页手动修改只影响该页面，MCP 按本次参数覆盖。

当前支持普通赛季「瓦尔克拉斯征服者」。本机服务按采集时间更新 [poecurrency.top 公开 OCR 买入价](https://poecurrency.top/api.html#price)，仅限个人非商业参考。旧服务未提供接口或未启动时，MCP 可自行核对腾讯公开交易区并读取社区行情，进程内按需缓存至下一轮报价，缺价或落后时 5 分钟后复查，不传角色或会话。市集搜索缺少有效报价时，神圣石沿用参考值 380E，混沌石不计入，并标明原因。过滤器分档只使用有效报价。

```powershell
node Pob/pob.mjs trade '{"action":"rates"}'
# 国服普通赛季同类物品最多 12 件。quickSell 按币种分别列出有效收购价，从高到低排列，零量和异常报价不参与。sell 是玩家直接卖出的报价，null 表示无有效报价。按北京时间和单位复核。
node Pob/pob.mjs trade '{"action":"bulk","bulk":{"category":"符文","names":["费努姆斯的痛苦符文","费努姆斯的流失符文","费努姆斯的飞旋符文"]}}'
node Pob/pob.mjs trade '{"action":"preview","searchMode":"item","slot":"鞋子","price":375,"equivalent":true}'
node Pob/pob.mjs trade '{"action":"preview","searchMode":"item","slot":"鞋子","price":375,"equivalent":true,"rate":415,"chaosRate":25,"requiredAffixes":{"移速":35}}'
node Pob/pob.mjs trade '{"action":"preview","searchMode":"outfit","slots":["鞋子","右戒"],"price":777,"currency":"equivalent","rate":415,"chaosRate":25,"minSpeed":35,"lockAttributes":true}'
```

等价物请求省略 `price.option`，由市集按站内汇率初筛。单件结果的 `price` 保留原币标价，`cost` 为按本次汇率复核的 E 值。`outside` 统计各轮中超限或无法折价的记录次数。显式提供汇率可覆盖自动行情，传 `chaosRate:null` 可跳过混沌石。若行情与站内汇率差距大，可用原币补搜。

剔骨整套多轮搜戒指时额外取样带物理攻击魔力偷取的挂牌，兼顾魔力、回蓝和抗性。`ringManaLeech` 仅统计待购戒指的物理攻击魔力偷取百分比。启用连招且可完成模拟时，`manaTrial` 单独给出当前场景开启魔力限制后的 30 轮平均秒伤 `dps` 和累计等蓝秒数 `wait`。原综合分不变。`limit` 至少为 3 时，会从通过试穿且戒指带偷取的搭配中保留受限秒伤最高的一套。

`pob_swap` 传入珠宝编号或原文后，按每个已点亮的珠宝孔分别给出镶嵌或替换评分。已镶嵌的库内编号只试算原孔拆卸。查看 `hole`、`action`、`affected` 和未计入的 `unknown`。尚无孔位时仅按假设空孔试算，不扣开孔点数。`pob_upgrades` 传 `slot:"珠宝"` 可筛选实际孔位的正收益候选。

`pob_trade` 的 `searchMode:"jewel"` 优先按共享空孔试算非传奇珠宝，默认限价 30 崇高石，无需传 slot。先检查连接，再预览和搜索。只指定预算时可省略 `base` 和 `requiredAffixes`，由角色收益决定词缀权重。快速、默认、深搜首轮分别最多取 10、30、100 件。按崇高石等价物深搜且预算达到 1D 时，追加一轮直接标价神圣石的查询，沿用原筛选条件和汇率，按原预算复核并去重。两轮共用本机 150 件取样上限。返回的刷图与首领秒伤为百分比增幅，`unknown` 中的效果未计入。没有孔时开孔成本需另算，孔位全满时 `note` 会注明扣除的原珠宝。

`pob_context` 的 gear 栏目和 `pob_build` 返回 `jewels`，列出孔号、从 1 开始的装备库编号和词条。试算替换天赋树时，省略 `jewels` 会保留仍然点亮的孔内珠宝。传入完整的 `route.jewels` 时沿用天赋树原始格式，键为珠宝孔编号，值可为普通备注或 `{"item":0,"note":"可选备注"}`。这里的 `item` 是下标，0 对应装备库 #1。各组同一孔必须使用同一颗珠宝。同一件不能重复镶嵌。删除映射项可拆下，装备库记录保留。旧版「计入珠宝」备注会在读取时自动转入装备库。

```powershell
node Pob/pob.mjs trade '{"action":"status"}'
node Pob/pob.mjs trade '{"action":"preview","searchMode":"jewel","base":"红玉","price":30,"requiredAffixes":{"近战伤害":10,"护甲":17}}'
node Pob/pob.mjs trade '{"action":"search","searchMode":"jewel","base":"红玉","price":30,"requiredAffixes":{"近战伤害":10,"护甲":17},"scope":"deep"}'
```

`pob_trade` 的 `searchMode:"outfit"` 按整套试穿。先用 `action:"status"` 核对区服，再预览。以下示例在项目根目录执行。

```powershell
node Pob/pob.mjs trade '{"action":"preview","searchMode":"outfit","price":2,"currency":"divine","rate":380,"minSpeed":30}'
node Pob/pob.mjs trade '{"action":"search","searchMode":"outfit","price":2,"currency":"divine","rate":380,"minSpeed":30,"limit":3}'
node Pob/pob.mjs trade '{"action":"preview","searchMode":"outfit","slots":["主手","副手"],"mode":1,"price":100,"currency":"exalted","keepWeapons":true}'
node Pob/pob.mjs trade '{"action":"preview","searchMode":"outfit","slots":["主手","副手","胸甲","项链","左戒","右戒"],"weaponType":"双手剑","lockAttributes":true,"price":500,"rate":400}'
node Pob/pob.mjs trade '{"action":"preview","searchMode":"outfit","slots":["主手","副手","胸甲","头盔","手套","鞋子","腰带","项链","左戒","右戒"],"mode":1,"weaponType":"双手剑","lockAttributes":true,"price":1000,"rate":420,"chaosRate":23,"equivalent":true,"dualLeech":true,"minSpeed":35}'
```

省略 `slots` 时补空缺防具与首饰。未选槽位锁定。预算 `price` 必填，默认单位 E，用 D 时按本次汇率换算。附加限制 `perItem`、`weaponBudget` 分别按每件 E 和两把武器合计 E。勾选双手时 `keepWeapons:true` 可保留已有武器，保留部分不计支出。默认各组四抗封顶，可用 `minResists` 覆盖个别下限。快速取样用 `scope:"quick"`，其余模式多轮补搜。各轮按顺序请求，限流时会保留已取回的结果。

仅选武器时，`weaponLifeLeech` 分手列出武器物理伤害生命偷取百分比，不作筛选条件。使用元素军械的双手剑多轮搜索会分别查近战等级 +5 搭配高元素伤显式词缀、元素伤符文或额外元素伤害，也会补查攻击等级 +3 搭配额外元素伤害。

只换一把时，传 `slots:["主手"]` 或 `slots:["副手"]` 锁定另一手，按单把预算逐件复核取回的候选，不按武器面板提前截断。两手都换时，大样本会利用原双持的单手试算补充组合，`allPairs:false` 表示没有穷举所有排列。`checked` 只统计最终复核的数量。

整套搜索轮次较多时，先预览并查看 `rounds[].number`。可用 `roundNumbers:[2,4]` 单独预览或搜索完整列表中的第 2、4 轮。每种待购装备类型至少选择一轮，结果只比较本次取回的挂牌。调整方案、部位、汇率或预算后请重新预览。省略该参数时仍搜索全部轮次。

指定 `weaponType` 时，选中的主副手按该类型取样，允许从空手起步，仍需满足双持规则。指定 `lockAttributes:true` 时，预估缺口和试穿均不切换属性点。原武器失效或选中空武器位时，按首套能穿的方案计算相对评分。

`equivalent:true` 使用国服崇高石等价物筛选，再用本次汇率复核各轮限价和总价。没有可用的混沌石汇率时忽略该币种报价。选中手套时可用 `dualLeech:true` 强制同时带物理攻击生命和魔力偷取，未指定时保留常规取样。

`lifeArmour:true` 只用于整套选装。按当前护盾耗尽计算基准与换装生存，保留闪避的平均承伤收益。多轮时补搜高生命与成品护甲，并在缺混抗时补搜生命混抗首饰。结果中的 `defenceModel` 给出当前组物理一击线、对火焰生效的护甲和闪避率。实穿面板仍保留护盾上限。

`need` 按 `dimensions` 顺序列出预估所需固定值。最终以 `rows[].modes` 为准，含未截断抗性、上限及剩余精魂。原装备失效时，`referenceCost` 表示评分所用首套可穿方案的价格。未达标的双持样本只列缺口，不计入输出排名。`rows[].shopping` 是本机购买清单链接，含装备原文与标价。重新定位、传送由用户在网页点击，MCP 不接收传送参数。

市集角色试穿、整套选装、`pob_swap` 和 `pob_upgrades` 会在属性不足时尝试切换已点亮的过路属性点，每点 5 属性。结果有 `attributeShift` 时，评分已包含调整，向玩家说明 `note` 中的方向和数量。`changes` 逐组列出 `from`、`to` 和节点 `ids`，`mode` 为 0 表示共享，1 至 3 表示各组专属。试穿不写存档，单件建议不能叠加。读取当前角色和校验指定天赋方案仍按原分配。

只看装备可用 `node Pob/pob.mjs trade '{"searchMode":"item","slot":"鞋子","price":30,"requiredAffixes":{"移速":30}}'`。不读取角色，主副手需传 `weaponType`，默认不限等级。用 `itemScore` 和 `breakdown` 查看总分和明细。默认分轮各取 30 件，快速只取前 10 件。省略 `searchMode` 时使用角色试穿。两种模式均可传 `"potential":true` 模拟满品质并补孔，或传 `"potential":"冰川"` 等指定符文。原始挂牌和预测面板分别返回，预算不计材料。

角色试穿和只看装备可用 `{"slot":"鞋子","potential":"身躯","replaceRunes":true}` 估算替换防具符文。先扣除原有的生命、单属性、单抗或可回算防御的钢铁符文，再填入同一种所选符文。腐化防具仅使用已有孔并维持品质，镜像、绑定、孔位不明或无法安全扣除的镶嵌跳过替换。查看 `potential.note` 确认模拟结果。原文、挂牌定位和材料费口径不变。

「只看装备」可同时设置多项面板下限，例如 `{"searchMode":"item","slot":"胸甲","floors":{"ar":800,"ev":700}}`。市集初筛可能包含按满品质预估的结果。PoB 先按挂牌原件逐项复核，缺项或低于下限的候选计入 `belowFloor`，再按所选潜力排名。

物理剑示例 `node Pob/pob.mjs trade '{"searchMode":"item","slot":"主手","weaponType":"双手剑","price":50,"weaponSort":"pdps","floors":{"pdps":400}}'`。预算按单件计算。`weaponSort` 支持 dps、pdps、edps，优先按所选面板取样和排名，同分低价优先。省略时沿用综合装备分。DPS 下限按挂牌当前品质复核，`belowFloor` 统计低于下限或面板不完整的候选，开启潜力时按预测值排名。`attacksPerSecond` 和 `criticalChance` 为原始挂牌值。

双持换剑时可加 `"compareWeapon":true`，按需指定 file、plan、mode。此时读取角色，仍按装备本身排名。先按现有单把物理 DPS 和可接受降幅设下限，再比较不同基底的价格和整套装备缺口。comparison 用挂牌原件与当前武器组比较，即便未满足穿戴也保留面板差值。另一手可能决定属性下限，单把降低需求未必能减少整套缺口。matchesOtherHand 仅提示原文相同，需核对是否有两件。最后另用角色试穿核对技能、攻速与整轮输出。

传 `"maxLevel":null` 同时取消市集和试穿的候选装备等级限制，保留原角色数值与属性要求。返回的 `requiredLevel` 仍是实际穿戴等级。省略时按当前等级筛选。

使用源码版本机服务的默认地址 [127.0.0.1:18742](http://127.0.0.1:18742/#trade)。在网页点「POESESSID 设置」，按浮窗教程连接一次，可关闭网页并保持托盘运行。MCP 只调用状态、交易区、公开汇率、搜索和翻页，不能读取、设置或清除凭据。请勿向对话、命令或配置文件粘贴会话值。Windows 下重启服务后自动恢复加密保存的会话，过期或主动清除后需重新设置。

```powershell
node Pob/pob.mjs trade '{"action":"status"}'
node Pob/pob.mjs trade '{"action":"preview","slot":"主手","price":1}'
node Pob/pob.mjs trade '{"action":"preview","slot":"主手","goal":"score","weights":{"attackSpeedAffix":0}}'
node Pob/pob.mjs trade '{"slot":"手套","goal":"score","excludeAffixes":["攻速"],"affixWeights":{"生命上限":1.5}}'
node Pob/pob.mjs trade '{"slot":"主手","price":1,"minGain":5,"minDefenceGain":0,"raw":true}'
node Pob/pob.mjs trade '{"slot":"左戒","goal":"score","minDpsGain":0,"minResists":{"火焰":30,"闪电":30}}'
node Pob/pob.mjs trade '{"slot":"鞋子","minTravelGain":0,"noLethal":true,"limit":3}'
```

- 先用 `pob_context` 核对同步时间和选择。搜索沿用同一草稿、技能形态或连招、武器组、目标、条件和全局权重。显式 `file` 读取磁盘。可以用 `skill` 和 `part` 或 `combo` 指定输出。`mode` 仍表示武器组。
- 所有部位默认按综合提升 `goal:"score"` 排名，包括主、副手。`weights.affixWeights` 按词条标识设置 0–200 的贡献百分比，例如 `{"maximum_life":150,"fire_resistance":0}`。未设置时按 100 计算。攻速沿用独立字段，`weights.attackSpeedAffix` 控制攻速词条的综合评分贡献，100 默认，200 加倍。设为 0 时，市集跳过攻速加权和自动 DPS 排序、下限，综合和单项排名均忽略攻速词条。基础攻速保留，其他属性带来提升的装备仍可入榜。单项排名采用调整后的秒伤时，原始秒伤见 `actualDps`。手填 `floors` 仍按市集面板筛选。
- 连招设置 rageEnabled=true、dynamicRage=true 时，rage 是初始怒火。combo.rage 返回攻击起手平均层数 average、结束层数 end 和预计回怒次数 gains。每步 cooldown 和 cooldownWait 分别是冷却与累计冷却等待秒数。
- 首领战默认单轮，刷图默认 10 轮。单轮自动结算延迟击中和余伤，`cycle.afterSeconds` 为收招后额外耗时，已计入总用时。多轮时 `trade`、`swap` 和 `upgrades` 各自预热 2 轮，再按指定轮数的总伤害除以实际总耗时计算换装秒伤。用 `cycle.averageDamage` 和 `cycle.averageSeconds` 核对平均每轮伤害和耗时。`trade` 的当前与候选分别见 `cycle` 和 `rows[].cycle`，试穿见 `combo.cycle` 和 `results[].damage.cycle`。`battle` 从首轮开始统计。`conditions.rounds` 指整套连招的循环次数，取 1 至 300 的整数。`conditions.seconds` 用于单技能。
- `minDpsGain`、`minDefenceGain`、`minTravelGain`、`noLethal` 及 `minResists` 使用原属性试穿结果。`minGain` 使用自定义目标分。归零词条不会放宽穿戴要求或上述原属性门槛。
- 网页按部位保存的市集设置不向 MCP 同步。用 `affixWeights` 指定词条倍率，0 为归零，1 为原值，上限 10。返回的 `preference` 为调整排序后的偏好分。用 `excludeAffixes` 排除含任一指定词条的候选。可用「攻速」、词条原名或市集编号，同一属性各来源共用设置。前往藏身处仅可在网页手动点击。
- `action` 默认 `search`。用 `status` 查看连接、交易区和通货，用 `rates` 查汇率，用 `preview` 预览条件和链接。自适应模式只能提前确定第一轮。默认交易区取国服列表第一项，失联回退至标明日期的快照。使用专家区、永久区时请显式传 `league`。
- 默认限 1 崇高石、立即购买、非传奇、当前等级。`currency` 支持中文名或编号，`price:null` 不限价。`weaponType` 指定主副手类型，`base` 限定所有轮次的中文基底，`floors` 指定市集面板下限，例如 `{"dps":130,"pdps":75}`。最终逐件检查整套穿戴需求。
- 每轮必选词条用 `{"slot":"鞋子","price":30,"requiredAffixes":{"移速":30,"生命上限":100}}`。中文名匹配显式词条，其他来源用准确市集编号。各项同时满足，不能与排除条件冲突。用 `action:"preview"` 核对查询中的 `and` 组。
- `scope` 默认 `adaptive`，按[实际试穿反馈](../README.md#自适应搜索)选择下一轮，最多 5 轮各 30 件。传统策略 `quick`、`normal`、`deep` 每轮最多读取 10、30、100 件。快速上限 10 件，其余模式合计最多 150 件或 15 批，重复与跳过也占用名额。深搜可能需数分钟，客户端超时较短时改用快速或自适应。限流时 `status` 可返回剩余冷却秒数 `retryAfter`。新版服务提示等待不超过 90 秒时，每批自动续读一次。再次遇限流或等待更长时，已有候选会保留并标注 `partial`。
- `goal` 支持 `dps`、`output`、`score`、`defence`、`travel`。`minGain` 和各项 `min…Gain` 是百分比，0 表示不允许下降。`minResists` 是换装后的整套面板底线。只返回符合全部限制且目标有正收益的装备，`limit` 默认 5。查看 `excluded` 了解各项首个排除原因。
- `rows[].source` 对应 `rounds[].name`，`rounds[].url` 为该轮查询链接。重开市集时需按名称、基底、属性和价格复核。装备原文用 `raw:true` 获取。对照 `pob_swap` 时需显式对齐磁盘角色、条件、技能与连招。结果为单件换装模型估算，挂牌会变化。

## 按需查询与方案对照

只想确认当前方案或找存档时，可以缩小返回范围。旧调用省略 `sections` 时仍返回全部栏目。

```powershell
node Pob/pob.mjs context '{"sections":[]}'
node Pob/pob.mjs context '{"sections":["skills","weights","issues"]}'
node Pob/pob.mjs list '{"sections":["saves"],"query":"电弧"}'
node Pob/pob.mjs list '{"sections":["targets"],"query":"剧情 亚曼拉"}'
node Pob/pob.mjs list '{"sections":["conditions"],"query":"高度戒备"}'
```

- `pob_context` 始终返回来源、同步时间、方案列表、选中方案和场景。可选 `stats` 属性、`gear` 装备、`skills` 技能、`tree` 天赋、`combat` 战斗、`weights` 权重和 `issues` 需求与遗漏。指定文件后始终返回 `diskRevision`。权重栏目中的 `diskWeights` 取自磁盘，`weights` 为本次试算使用的配置，可能来自同步草稿。
- `pob_list` 可选 `saves`、`targets`、`conditions`、`weights`、`snapshots`。前三项支持 `query`，空格分隔的关键词须全部匹配。命中文件或方案名会返回该文件的完整方案列表，保留原编号。

`pob_compare` 只读对照已有方案。只传基准时返回该方案两场景的计算核对。下例分别对照同一存档里的方案、另一武器组和另一存档。

```powershell
node Pob/pob.mjs compare '{"file":"Pob/examples/技能对比示例.json","plan":1,"candidates":[2]}'
node Pob/pob.mjs compare '{"file":"Pob/examples/双持测试.json","candidates":[{"mode":2}],"details":true}'
node Pob/pob.mjs compare '{"file":"Pob/examples/双持测试.json","candidates":[{"file":"Pob/examples/技能对比示例.json","plan":2}],"boss":{"target":"剧情 亚曼拉"},"mapping":{"conditions":{"targets":7}},"weights":{"mappingShare":70}}'
```

- 基准的 `file`、`plan` 与 `pob_context` 一致，省略文件优先读取草稿。一次可传 1 至 10 个候选。编号或完整名称从同一方案库选择，`{"mode":2}` 仅改变基准方案的起手武器组。候选显式传 `file` 时使用该磁盘文件及其技能编排，省略方案取文件选中项。可据此对照草稿和磁盘版本。
- 两个场景分别固定基准的怪物等级与条件，保留各方案角色等级、技能选择和连招。可用 `boss` 与 `mapping` 分别覆盖 `target` 和 `conditions`。连招从首轮开始计算，生存取首领战，跑图取刷图。所有方案共用基准评分权重，临时覆盖时 `area` 用于首领战，`mappingArea` 用于刷图。整套比较不调整单件换装的词条贡献。
- `base` 为基准，`rows` 按传入顺序逐个与基准相比。`rating.dps` 是两场景秒伤变化百分比，`rating.scenes` 另计范围，`rating.score` 综合输出、生存、跑图。无法计算的场景留空，缺项时总分可能只含部分指标。先检查 `issues`、`rating.missing`、`rating.lethal` 和场景内的 `reason`、`counts`。传 `details:true` 展开条件和 `findings`，核对条件未满足、数据缺失、手填及尚未模拟的效果。

## 规划整套 BD

1. 调用 `pob_context {}`。先核对 `origin`、`syncedAt`、`boundFile`、当前方案、战斗条件和权重。新版本机服务页面会在设置或方案变化后将完整方案库草稿、文件名与原文摘要、权重、技能形态、连招和战斗条件同步到用户主目录下的 `.poe2-cn-pob/<项目路径摘要>/context.json`。只保留最近一次同步，多个标签页以最近同步的可见页面为准。离线 HTML 不同步。升级时先保留旧页面草稿，重启本机服务并加载新版页面一次，重连 MCP。以后关闭页面仍可使用快照。
2. 调用 `pob_simulate`。不传文件时优先使用快照，没有快照时按唯一存档规则读取磁盘。显式传 `file` 始终读磁盘，匹配同步文件时沿用战斗条件和权重，匹配原方案时也沿用输出选择。用 `before` 和 `after` 各自指定 `skill` 和 `part` 或 `combo`，覆盖同步选择。用 `{}` 选择首个可计算技能。追加方案会保存候选方案在所选场景使用的连招或单技能，保留另一场景的编排。试算临时覆盖的战斗条件和权重不会写入。原方案和候选方案分别计算，固定同一目标等级。留意 `issues`、`omitted`、`notes` 和评分缺项，模拟数值仍需游戏内验证。
3. 需要保存时，调用 `pob_save_plan`，传入 `trial`（完整原试算参数）、`validation`（试算返回的校验值）、`destination`（返回的 `boundFile`）和新方案 `name`。仅允许项目根目录或 saves/ 的既有个人存档。会重新试算，检查版本和重名，保留旧方案、当前选中项和原角色绑定。新方案不绑定 WeGame。若校验值为空，先检查 `blocked`。没有关联文件、文件已变化或装备库不同，可指定磁盘文件重新试算。用返回的 `file`、`plan` 直接查新方案。打开的旧页面不会自动切换，写回前先保留草稿并重新读取存档。

以下示例用内置只读方案测试 26 点预算和每组两颗辅助的限制。可用 `route` 替换整条路线，`groups` 替换全部主动与精魂技能，`links` 单独替换指定组的辅助。天赋 ID 和选项可从 `context` 的 `route` 获取。未传的整项沿用原方案，传入空数组会清空对应项目。

```powershell
node Pob/pob.mjs context
node Pob/pob.mjs simulate '{"file":"Pob/examples/双持测试.json","budget":26,"limits":{"sockets":2,"maxTier":2,"tier2":1},"before":{"skill":6},"after":{"skill":6},"links":{"6":["SupportManaLeechPlayer"]}}'
```

## 接入与调用

在客户端配置中注册 `pob_cn`。MCP 客户端用 Node.js 24 运行 [pob.mjs](../pob.mjs) 并传入 `--mcp`。服务通过标准输入输出通信，不监听端口。迁移电脑时需调整配置里的 Node 和脚本绝对路径，首次安装依赖在 `Pob/` 运行 `pnpm install --frozen-lockfile`。更新程序或数据快照后，重启 MCP 进程以加载新版本。存档更新不需要重启。

命令行和 MCP 使用相同的 JSON 参数与结果。MCP 工具名为下表命令加 `pob_` 前缀。以下 PowerShell 7 示例从项目根目录执行。参数也可用 UTF-8 JSON 从标准输入传入，将最后一个参数换为 `-`。失败时命令行向标准错误写入错误信息并返回非零退出码。

```powershell
node Pob/pob.mjs list
node Pob/pob.mjs build '{"passives":true}'
node Pob/pob.mjs search '{"category":"skill","query":"电弧"}'
node Pob/pob.mjs search '{"category":"rune","first":"单手剑","second":"符文","tag":"镶嵌效果","query":"风暴符文","maxLevel":16}'
node Pob/pob.mjs search '{"category":"unique","query":"短剑 低血","second":"武器"}'
node Pob/pob.mjs detail '{"key":"unique:Redbeak"}'
node Pob/pob.mjs detail '{"key":"skill:ArcPlayer","level":5,"related":"快速施法"}'
node Pob/pob.mjs battle '{"file":"Pob/examples/技能对比示例.json","plan":2,"skill":"电弧"}'
node Pob/pob.mjs filter '{"file":"Pob/examples/双持测试.json","preset":"开荒","watch":["黄玉戒指"],"preview":true}'
node Pob/pob.mjs help swap
```

| 命令 | 用途 |
| --- | --- |
| `context` | 读取最近同步的方案和配置，指定 file 可读磁盘 |
| `compare` | 对照已有方案、武器组或不同存档，固定刷图与首领战条件，列出分项变化和缺项 |
| `trade` | 查询国服汇率和挂牌，按当前 BD 逐件试穿并筛选升级 |
| `restart_service` | 启动或重启当前项目的本机服务并检查健康状态，无参数 |
| `simulate` | 在内存中替换天赋和技能，比较两套 BD 并返回校验值 |
| `save_plan` | 复核试算，追加命名方案 |
| `save_weights` | 按磁盘版本修改指定个人存档的共享评分权重 |
| `list` | 列出存档、方案、快照版本、目标、默认战斗条件和评分权重 |
| `search` | 用 `category` 选常规词缀 `mod`、特殊词条 `special`、渎灵词缀 `desecrated`（按 `first` 装备部位和 `second` 来源名称筛选）、符文词条 `rune`、传奇装备 `unique`、基底 `base`、天赋 `passive`、主动 `skill`、辅助 `support`。关键词用空格分隔 |
| `detail` | 传入搜索所得 `key`。常规词缀可传 `pool` 和 `itemLevel`，如「手套（力智）」和 5。主动宝石用 `level` 选等级，用 `related` 筛选兼容宝石 |
| `build` | 读取角色、当前穿戴、技能组及形态。传 `passives: true` 展开节点和武器组归属 |
| `items` | 按 `query` 搜装备库，传 `item` 单查物品原文及未识别行 |
| `filter` | 按磁盘方案生成物品过滤器。`text` 是完整的 UTF-8 文件内容，`targets` 是推荐理由。传 `preview: true` 附带模拟命中，不写文件 |
| `battle` | `panel` 对应单个形态，`rotation` 对应主目标实战循环，`phase` 给出分段伤害与魔力。默认按魔力充足估算输出，传入 `conditions.manaLimited=true` 可计入缺蓝影响 |
| `gains` | `kind` 选 `trial` 试加单条属性或 `equipped` 反推当前词条贡献。各行独立计算，不可相加 |
| `supports` | 指定 `skill`，试加一个辅助或用 `replace` 指定要替换的辅助序号。`sort: "score"` 按方案综合分推荐，默认按单技能输出排序。支持 `weights`、`maxTier` 和起手武器组 `mode`（1、2、3）。传入 `query` 还会列出匹配但被排除的辅助及原因 |
| `swap` | 传 `item` 或一件装备的完整 `raw` 原文，逐槽比较。对已穿戴物品执行移位会腾空原槽 |
| `upgrades` | 逐槽扫描未穿戴的库存，按综合分列出单件正收益候选。过滤需求不满足、评分缺项和新增一击风险，保留有取舍的选项 |
| `tree` | 传入点数 `points`，默认推荐加点或比较指定路线。用 `action: "rank"` 比较核心和基石，或用 `action: "refund"` 比较退点损失。只预览，不写入方案 |

符文与传奇均可用 `first` 指定部位（如单手剑、手套或胸甲），`maxLevel` 过滤明确超出角色等级的记录。未标等级时 `level` 为空。符文的 `second` 可选符文、灵核、雕像、遗产或其他增幅器，`tag` 可选镶嵌效果或羁绊效果。搜索只列筛选范围内的效果，详情返回所有部位。传奇的 `second` 可选武器、防具、副手、首饰、药剂、咒符或珠宝。详情将原版词条、隐藏字段和独立变体分列。估算试穿仍需使用装备库实物或完整原文。

## 生成物品过滤器

`pob_filter` 按磁盘方案生成文本，可指定 `file`、`plan`、`mode`、`skill`，省略技能时沿用方案连招或启用的输出技能。助手可用该存档内上次采集的行情、价格门槛、提示样式与关注列表。不会额外联网或读取浏览器未保存的设置。`prices:false` 跳过存档行情，`minPrice`、`minStack` 分别覆盖装备单件和全站行情满堆门槛，填 0 关闭对应门槛。`marketItems` 返回命中的站内报价数，`preview` 包含样式及提示音。

- `preset` 支持自动、开荒、成型。开荒默认找替换，成型默认只看价值。用 `replace` 控制总开关。开启时可传 `upgrade:{"2":"不换","3":"自动"}`，可选自动、找替换、不换。自动按手跳过实装传奇。返回 `sets` 列出可用武器组的判断，`loot.replace` 决定是否实际推荐。
- `profile` 为 0–6 的整体严格度，`strategy` 单独覆盖装备策略。可传 `minSkill`、`minSpirit`（1–20）、`minWaystone`（1–16）、`minGold`（0–5000）和 `salvage`。省略跟随自动门槛。`minGearTier` 默认沿用方案，0 关闭，1–5 保留达标未鉴定蓝黄装备，隐藏无阶和低阶装备，优先于关注、换装与回收。超品质、多孔、高阶未鉴定、热门底材和传奇独立保护。用 `sound:false` 关闭提示音。
- `watch` 和 `skip` 使用目录中的完整中英文基底名。前者优先，后者只取消推荐。用 `minLevel` 指定最低物等（1–100），`preview:true` 返回首条命中和原因。

成型预设按各基底的最高阶有效词缀计算装备物等，手填值只能提高门槛。返回的 `targets` 和 `watchLevels` 逐项给出实际 `minLevel`，装备的 `tier` 列出词缀门槛、依据和决定门槛的词缀。顶层 `minLevel` 汇总当前装备基底中的最低门槛。成型各档默认隐藏非传奇药剂，严格档还隐藏非传奇咒符，手动关注可保留。开荒非严格档按实装分槽筛选药剂，空槽全显。所有档位均隐藏与实装同阶及以下的非传奇药剂，包括手动关注。

导出时只把 `text` 的值写入新的 `.filter` 文件。返回的 JSON 外壳、引号和转义序列不属于过滤器。带 `Continue` 的价值规则继续匹配紧随其后的类别规则，预览返回叠加后的样式。命中无 `Continue` 的规则后停止。国服客户端加载效果待实测。

## 对比时固定条件

魔卫复苏和魔侍焚焰使按在场数量估算直击，`minions` 列出已计入总秒伤的分项。默认 `includeMinions=true`，选角色技能时合计角色和召唤物，选召唤技能时合计召唤物。要单看某组，在 `conditions` 传 `includeMinions:false` 并指定 `skill`。连招不需添加召唤物步骤。可选 `painOffering`、`danseMacabre` 和 `hits:SummonSkeletalArsonistsPlayer` 分别指定奉献开启、额外献祭和每次命中主目标的平均炸弹数。献祭后数量减少时可改用手动模式。

多重保留技能的 `skills[].count` 是当前配置的有效数量，另列 `autoCount`、`spiritEach`、`spiritTotal`。原始 `loadout.groups[].count` 保留手动值。试算提供 `count` 时默认固定数量，传 `autoCount:true` 则在扣除固定保留后按技能组顺序分配剩余精魂，不能同时指定整组 `override`。没有指定模式、只有一组启用的多重保留技能且数量为 1 时默认自动计算。

存档范围为项目根目录、`saves/`、`Pob/` 和 `Pob/examples/` 直属的 JSON 文件，单文件最多 32 MiB。用 `list` 返回的 `file` 指定文件。根目录只有一份候选时可以省略。根目录没有候选时，默认选取 `saves/` 中唯一的存档。省略 `plan` 使用文件里的选中方案。方案、技能组、形态、装备和辅助编号从 1 开始。分页用 `offset` 和 `limit`，偏移量从 0 开始。文件变动后请重新核对装备编号。

以下命令使用仓库自带的双持测试方案。换成个人存档时，请按 `list`、`build` 和 `items` 返回的文件名、技能名和装备编号调整参数。

```powershell
node Pob/pob.mjs items '{"file":"Pob/examples/双持测试.json","query":"戒指"}'
node Pob/pob.mjs battle '{"file":"Pob/examples/双持测试.json","combo":true,"conditions":{"simple":false,"rounds":30,"glory":100}}'
node Pob/pob.mjs battle '{"file":"Pob/examples/双持测试.json","combo":true,"conditions":{"banner":2,"intimidate":true,"rageEnabled":true,"rage":15}}'
node Pob/pob.mjs gains '{"file":"Pob/examples/双持测试.json","combo":true,"weights":{"area":30},"limit":5}'
node Pob/pob.mjs swap '{"file":"Pob/examples/双持测试.json","item":4,"slot":"左戒","combo":[6,4,3,2]}'
node Pob/pob.mjs gains '{"file":"Pob/examples/双持测试.json","skill":"充能挥砍","part":"投射物","limit":5}'
node Pob/pob.mjs supports '{"file":"Pob/examples/双持测试.json","skill":"浸血之刃","maxTier":1,"limit":5}'
node Pob/pob.mjs tree '{"file":"Pob/examples/双持测试.json","points":2,"goal":"damage","skill":"浸血之刃","limit":3}'
node Pob/pob.mjs tree '{"file":"Pob/examples/双持测试.json","action":"refund","points":2,"skill":"浸血之刃","keep":[28370]}'
```

- `mode` 默认取存档武器组，可传 1、2，点出多面大师后可传 3，同时切换主副手及分组天赋。`build` 和 `context` 的 `weaponSets` 列出已解锁各组的主副手编号，`legacyShared` 表示仍沿用旧方案的同一对主副手。`gear` 列出当前组全部装备。`swap` 和 `upgrades` 试穿武器时只替换选中组，其他部位共用。
- `build` 和 `context` 的 `points.budget` 为按等级、剧情和升华计算的总点数。`points.shared` 为共享点，`points.total` 为共享加最多的一组专属点。`points.sets` 分组列出已用专属点 `used`、界面显示的剩余额度 `remaining` 和受总点数限制后可新增的 `left`。节点的 `owners` 用 0 表示共享，用 1、2、3 表示对应组。旧存档的 `route.budget` 仅用于兼容。`simulate` 仍接受显式规划上限 `budget`，核对实际可用点请看返回的 `budget` 和 `pointNotes`。
- `build` 和 `context` 的 `skills[].requirements` 列出原始需求、施放组和各武器组的可用属性、减需估算及缺口。天赋授予技能单列在 `grantedSkills`，按该项的 key 在 `simulate` 传入 `"grantLinks":{"grant/WeaponmasterBloodLossReservationPlayer":["物理专精"]}`，空数组清空。切换天赋选项保留原技能的辅助配置并暂停计入。
- `build` 和 `context` 返回 `weaponSkills`（武器自带技能、独立孔数、辅助、实际计数）及 `supportCounts`（red、green、blue）。在 `simulate` 中按 `key` 指定连接，例如 `"weaponLinks":{"3/主手/MeleeCrossbow":["快速攻击 I","多重射击 I"]}`，空数组清空该技能。第三组可用 `"weapon3":{"主手":7}` 试装库内 7 号武器，省略的副手留空。普通技能组的 `links` 编号不变。
- `context` 的 `route` 对应当前组，`trees` 返回分开的普通天赋树。在 `simulate` 中只传 `route` 时用 `treeSet` 选组，默认当前组。同时替换时传 `route`（Ⅰ组）和 `route2`（Ⅱ组），省略 `treeSet`，各传完整 ids、choices、jewels，职业和升华须一致，预算只在顶层传 budget。有第三组时可同时传 `route3`，或用 `treeSet:3` 单独修改。结果 `treeBudgets` 按武器组顺序排列。原样传 trial 与 validation 给 `save_plan` 可追加一个独立方案。
- 普通节点只能归单组或全部启用组。共享路径必须连通，属性选择一致。免费武器专精可重复。旧方案的重复节点编号在 `points.conflicts` 中，修复前无法取得保存校验值。将专属节点改为共享时请同时提交各组完整路线。
- 仅在用户要求保存共享评分权重时，先调用 `context` 指定 file 获取 diskWeights 与 diskRevision，再调用 `save_weights` 传同一 file、diskRevision 和要改的 weights，例如 `{"area":60}`。词条权重按键合并。此操作只更新磁盘，打开的页面若有旧草稿需避免覆盖存档。版本变化后重新读取再比较。
- `groups` 中各技能可带 `weaponSet: 1`、`weaponSet: 2` 或已解锁的 `weaponSet: 3`。模拟时限定组优先于连招步骤，单技能结果的 `skill.mode` 是施放组，`skill.swapTime` 是起手换组耗时。旧技能省略限定时可在任意组使用。
- `combo` 的未限定技能步骤可指定 `mode`，省略则沿用当前组，传 followCurrent:false 回到起手组。例如 `{"mode":1,"combo":[{"skill":6,"mode":1},{"skill":3,"mode":2}],"conditions":{"swapSeconds":0.2}}` 从 Ⅰ 组开始，分别在 Ⅰ、Ⅱ 组使用第 6、3 组技能，每次切换计 0.2 秒。`swapSeconds` 为估算参数，范围 0–10，默认 0。`rotation.rows`、`timeline` 记录实际武器组，`swaps` 和 `swapTime` 记录换组次数和总耗时。
- `scene` 可选 `mapping`（刷图）或 `boss`（首领战）。省略时随指定目标或存档场景。刷图的 `conditions.targets` 含主目标，默认 5，范围 1–100。首领固定 1 个。刷图的 `dps` 为群体合计，`mainDps` 为主目标。可试算 `{"scene":"mapping","conditions":{"targets":6,"rounds":1,"banner":2,"bannerEffect":60}}`。
- 输出选择优先采用显式参数，其次采用该方案在当前场景保存的选择。旧存档缺少配置时，`swap`、`upgrades` 优先使用可用的沙暴斩或地炼连招预设。指定目标优先使用 `list` 返回的唯一 `key`。
- `build` 只取常驻属性，`context` 计入当前场景。两者的 `panelDefences` 列出参考等级、物品护甲与闪避、各伤害类型的生效护甲、闪避与偏转几率和实际计入的风舞者层数。战斗试算可传 `{"conditions":{"windDancerStages":0}}` 核对刚受击时的防御。可选 0～3 层，默认 3，技能未启用、当前武器组不符或精魂不足时按 0 层。该设置不改变精魂占用。
- 地炼可传 `"combo":["黏油榴弹","燃烧射击"]`，或在燃烧射击前加入 `{"skill":"快速射击","repeat":5}` 攒热。用 `conditions` 下的 `hits:IncendiaryShotAmmoPlayer` 指定主目标每发融合碎片数，默认全中。单技能 `rotation.ammo` 给出装填、持续射速和观察期内的实际发数。连招的 `rotation.ignite` 已包含 `oilDps`，每步 `damage` 已含本步点燃贡献。
- 输出步骤可用 `untilReady` 代替 `repeat`，值为前面同轮启用的冷却技能组编号、名称或 ID。例如 `"combo":[1,{"skill":2,"untilReady":1}]` 表示第 1 组施放后反复使用第 2 组，直到第 1 组恢复可用。第 2 组至少施放一次。多次使用的技能按剩余次数判断。技能专属条件见[计算说明](../data/README.md#匕首技能联动)。
- `battle`、`gains`、`swap`、`upgrades`、`tree` 支持 `combo:true` 使用[预设连招](../README.md#编辑技能连招)，也可传最多 16 个有序步骤。与顶层 `skill`、`part` 互斥。技能用组编号、名称或对象，`repeat` 是连续次数，`every` 是间隔轮数，`hold` 指长按，`frenzy` 假定每次有狂怒球。自定义效果支持伤害总增、攻击速度提高、敌人承伤提高、护甲完全粉碎。`amount` 为百分数，`seconds` 和 `cast` 为持续及施放秒数。简化模式会跳过战旗和威吓步骤，详细模式按步骤施放。网页保存的编排随方案写入存档，两个场景独立。
- 新存档默认同级首领、0 米、简化模式，单技能观察 10 秒。用 `conditions` 覆盖条件。`banner:2` 开启全程战旗，`banner:0` 关闭。`intimidate:true` 让威吓全程生效，`empowered` 指定震波强化占比（0–100，默认 0）。战旗和威吓需要对应技能已启用。`bannerEffect`、`intimidateEffect`、`berserkEffect`、`offeringEffect` 可分别把战旗、威吓、盛怒、苦痛奉献的效果缩放至 0–100%，默认 100%。`simple:false` 恢复详细模式。单技能指定 `banner:1` 自动转为详细模式并按满荣耀放置。
- `rageEnabled:true` 启用固定怒火值 `rage`（默认 30），`berserk:true` 启用已装备的盛怒。`battle` 和 `simulate` 的 `rage` 摘要给出上限 `cap`、实际层数 `stacks`、攻击伤害总增 `attackMore`（同 `rageMore`）、狱火的火焰伤害提高 `fireIncreased`、延后比例 `delayedLifePercent` 和分摊秒数 `delaySeconds`。连招摘要显示起始组，各步按实际使用的武器组计算。
- 武器大师「防御架势」节点 `57008` 的选项 `60964` 对应按怒火延后生命损失。`simulate` 的 `before.survival` 和 `after.survival` 按当前组计算平均承伤 `mean` 和最低一击线 `weakest.limit`。按测试原伤 `hit` 和最低一击线的伤害类型，`weakest` 还列出即时生命损失 `instantLife`、延后总量 `delayedLife` 和每秒扣除量 `delayedPerSecond`。
- `dashInterval` 为撕裂冲刺的最短间隔，单位为秒。其他没有专属条件的技能可按技能 ID 填写 `hits:ArcPlayer` 等命中段数倍率（0.1–100），或用 `more:技能ID`、`area:技能ID`、`speed:技能ID`、`taken:技能ID` 手填满效果的伤害总增、效果区域提高、攻击速度提高、敌人承伤提高（-99 至 500 的整数百分比）。`enabled:技能ID` 设为 0 或 1 关闭或开启，`effect:技能ID` 指定生效比例（0–100）。同名技能只计一次。
- 试算时 `weights.area` 覆盖当前场景的范围权重，取 0 到 100 的整数。`save_weights` 中 `area` 表示首领战范围权重（默认 10），`mappingArea` 表示刷图范围权重（默认 60）。填 0 只看秒伤，填 100 只看范围。`battle` 的 `area` 是相对基础效果区域的倍率，1 表示 100%。换装的 `rating.area` 和 `rating.dps` 为当前场景的百分比变化。`rating.scenes.mapping`、`rating.scenes.boss` 分别为刷图和首领战输出收益。`weights.mappingShare` 设定刷图在综合输出中的占比（默认 60，取 0–100 的整数），余下为首领战。`rating.output` 仅合并两项输出。缺项时由有权重且有数据的一项计分。
- `swap` 和 `upgrades` 沿用装备评估模型。默认输出、防御、跑图权重为 50、35、15。`resistGoal` 只影响四抗缺口显示。评分不代表价格。检查 `issues`、`notes`、`omitted` 及连带卸下的物品。旧存档未设置等级时只能做假设试穿。
- `detail` 的 `requiredAttributes` 列出指定等级的技能三维需求。`simulate` 校验原始宝石等级对应的属性需求，缺口见 `attributeGaps`。`battle` 的单技能结果在 `rotation.poison` 列出蝮蛇打击的中毒秒伤。
- `supports` 每次只改变一个连接。`rating.score` 是方案综合分变化百分比，`rating.scenes` 分别给出刷图和首领输出收益，`rating.recommended` 表示是否推荐。使用 `sort: "score"` 时优先列出推荐项。指定的 `skill` 决定修改哪个技能组，综合分保留两套场景各自的单技能或连招。`dps`、`output` 和耗魔单独描述所选技能与形态。解锁第三组后可传 `mode: 3`，技能限定组仍优先。单技能试算未完整计入的候选不参加排名。已有辅助、装备和天赋中未算全的效果仍会影响结论。实际孔位、需求、宝石来源和游戏机制需另行确认。详见[计算范围](../README.md#计算边界)与[数据说明](../data/README.md)。

## 预览接下来几步天赋

`tree` 自动推荐默认返回 20 条，可用 `limit` 指定每次 1 到 80 条。核心点规划和退点规划支持 `offset` 跳过前面若干条。`total` 为本次搜索有效组合数，`hasMore` 表示后面还有结果。保持其他条件不变，将 `offset` 增加本次返回条数即可继续。

### 核心点规划

```sh
node Pob/pob.mjs tree '{"file":"Pob/examples/双持测试.json","action":"rank","points":3,"limit":3}'
```

`rank` 默认用 `sort: "branch"`，按 `branch.perPoint` 比较从最近属性主干到目标的整条支路，入口不计费，已点节点也算在支路成本中。等长时取收益最高的一条。可改用以下排序。

- `crossing` 按 `crossing.perPoint` 比较接通两侧并顺取目标的每点收益。`path` 包含两端属性点，`spur` 首点是穿行路径上的分叉口，`ids` 是去掉两端且不重复计费的实际比较节点。`bypass` 和 `bypassScore` 给出纯属性绕行及收益。
- `single` 按 `single.score` 比较单点价值，已点亮看仅移除该点的损失，其他节点保留。未点亮看仅加入该点的收益。`single.state` 取值为 `allocated`、`available` 或 `locked`。
- `perPoint` 仅比较可新增的核心和基石，按从当前方案出发的完整路线每点收益降序排列，含过路点。

只有可新增的目标有实际步骤。超出 `points` 时完整结果见 `full`，顶层评分及 `stage` 只计预算内步骤。不可指定目标、升华、核心需求或总收益排序。请核对未计入效果。

### 退点规划

传 `action: "refund"`，`points` 为要退回的点数（1–999）。沿用加点的 `allocation`、`goal`、`weights`、`limit` 和战斗条件。可用 `keep` 列出当前分组必须保留的节点编号或唯一名称。退点不使用 `nodes`、`attribute`、`choices` 或 `sort`。

只返回恰好退足点数的组合，按 `stage.score` 从高到低排列，负数表示损失。`requirements` 的负数表示装备属性缺口扩大。按 `steps` 顺序逐步退回，免费子选项计 0 点。其他分组、强制保留和特殊费用节点不退。武器组退回的点数与普通总占用减少量可能不同，可比较 `budget.used.total` 和 `stage.counts.total`。请核对 `issues`、`omitted` 和 `notes`。

`search.compared` 为比较过的最终组合数。`search.bounded` 为真时采用有限搜索，不能保证全局最优。无匹配方案时请看 `notes`。

### 加点规划

- `nodes` 可传节点 ID、`passive:ID`、中英文全名或职业替换名。每个目标独立从原方案出发。决斗者的「固守战场」和「无法触及」指向同一个节点 #56910，按当前职业实际效果计算。重名时用编号。
- 普通树自动加点支持 `core`（单个大点编号或名称），默认完整路线必须包含该点。传 `preferCore: true` 改为优先排列。
- 省略 `nodes` 按 `goal` 推荐。默认 `weighted` 综合考虑输出、生存和跑图。通过 `weights` 设置 `dps`、`defence`、`travel`，默认 50、35、15。各项为 0 到 100 的整数，按有效权重归一。承伤条件和跑图方式与 `swap` 共用参数，跑图默认按步行，可指定 `walk`、`dash`、`blink` 的配比。助手不读取浏览器设置。
- 单项目标可选 `damage` 综合输出（`weights.area:0` 只看秒伤）、`defence` 生存、`travel` 跑图，或用 `requirements` 补齐已穿装备的三维缺口 `attributeGaps`。自动推荐只比较附近有限数量的可达节点，跳过经过基石或特殊费用的路线。可以手动指定更远的目标。
- `sort` 可选 `perPoint` 每点收益优先或 `total` 总收益优先，默认每点收益优先，装备补缺默认总收益优先。指定目标按输入顺序返回。路线的 `cost` 为全程新增点数，包含过路点。`stage` 和 `full` 各自列出投入 `cost`、总收益 `score` 和每点收益 `perPoint`。收益用百分比表示，装备补缺用属性点表示。投入为零或无法评分时，每点收益为空。
- `allocation` 可选 `shared`、`weapon1`、`weapon2`、`weapon3`、`ascendancy`。专用点按对应武器组比较。升华需要已有升华职业。沿途属性可用 `attribute` 指定力量、敏捷或智慧。单个节点用 `choices` 传节点 ID 到选项 ID 的映射。属性选项 0、1、2 分别对应力量、敏捷、智慧。
- 珠宝插槽与基石只能分配给 `shared`。武器组可从已有共享节点继续加点。指定不合法的目标时，`pob_tree` 跳过目标并在 `notes` 中说明。使用 `pob_simulate` 或 `pob_save_plan` 替换独立天赋树时，所有启用组必须保留同一条连通的共享路径，沿途的属性选择也须一致。
- 普通天赋的 `available` 等于本阶段填写的 `points`，升华另受剩余点数限制。`steps` 列出完整顺序，前 `availableSteps` 步是本阶段路线，收益见 `stage`。点数不足时还会返回缺少的点数 `shortfall` 和完整路线收益 `full`。两者均相对原方案计算。

## 装备打造

只读 MCP `pob_craft` 与 CLI `node Pob/pob.mjs craft` 共用页面的离线规则。运行 `node Pob/pob.mjs help craft` 读取完整输入。首次注册工具后，旧 stdio 连接要重新连接才能发现新工具。当前连接没有刷新时可直接用 CLI。

```powershell
node Pob/pob.mjs craft '{"action":"bases","query":"沙誓鞋履"}'
node Pob/pob.mjs craft '{"base":"沙誓鞋履","level":81,"goal":"35移速"}'
node Pob/pob.mjs craft '{"action":"materials","query":"结晶预兆"}'
node Pob/pob.mjs craft '{"action":"pool","base":"沙誓鞋履","level":81,"query":"移速"}'
$raw = Get-Content Pob/src/craftExamples.txt -Raw -Encoding utf8
@{raw=$raw;limit=2} | ConvertTo-Json -Compress | node Pob/pob.mjs craft -
$helmet = ($raw -split '(?m)(?=^物品类别:)')[2]
$argsForCraft = @{raw=$helmet;mode='自用';goal='生命';keep='火抗';budget=5;prices=@{'强效身躯精华'=2}}
$plan = $argsForCraft | ConvertTo-Json -Depth 6 -Compress | node Pob/pob.mjs craft - | ConvertFrom-Json
$route = $plan.items[0].routes.rows | Where-Object { $_.tools[0] -eq '强效身躯精华' } | Select-Object -First 1
if ($route.preview) {
  $argsForCraft.path = @(@{material=$route.tools[0];id=$route.targets[0].id})
  $argsForCraft | ConvertTo-Json -Depth 6 -Compress | node Pob/pob.mjs craft -
}
```

示例价格仅演示输入。也可指定 `file` 和一基 `item` 读磁盘装备。不要混用 raw、item 和 base。plan 返回每件的占位、可达上限、注意事项和路线摘要。单件 action 选 routes、pool、sockets，分别查具体材料组合、常规词缀、插槽。query 支持中文关键词，offset 从 0 起；路线只预览前几条目标，可用 pool 查其余常规编号。仅 preview 为真的单步新增允许 path，保持原始 raw 和数据版本，最多六步。成本 stepCost 为已推演步骤之和，路线 cost 为下一步。售卖用 sale 与 alternative 填裸卖和成品替代价，未传入价格时不推断利润。预算按单件处理，共用预算先扣减此前支出。

材料来源和所属分类用 materials 查询。国服材料价格通过 `pob_trade` 的 bulk 操作读取后手动传 prices，见[国服装备打造技能](../../.codex/skills/poe2-crafting/SKILL.md)。
