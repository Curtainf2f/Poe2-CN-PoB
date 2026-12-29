# 绳索袖带数据快照

2026-12-13 采集。社区版 PoB 的数据版本以 manifest.json 中的提交为准，游戏补丁和国服样本客户端版本未知。客户端实物原文保存在 ../src/gloves.txt。

- [社区 PoB 基底](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Bases/gloves.lua#L1552) 和 [词缀](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/ModItem.lua) 的原始节选在 source/。社区项目采用 MIT 许可，见 source/LICENSE.txt。物品数据原文件标注版权归 Grinding Gear Games。
- [PoE2DB 基底](https://poe2db.tw/cn/Rope_Cuffs) 的护甲 13、能量护盾 6、等级 5、力量和智慧各 6 已作为脚本核对值。[力智手套](https://poe2db.tw/cn/Gloves_str_int) 的四组共 29 个等阶的候选摘录在 source/poe2db.json，去除 HTML 并保留词缀组、等级、类型、中文名和描述。
- 基底标签按顺序匹配词缀的 weightKey 和 weightVal。脚本处理这四组单属性词缀，按上游 ID 映射解析器 statId，再按词缀组和等级与中文候选核对。sourceLevel 来自上游，sampleTier 来自国服原文，均不能单独证明国服最低物等。未收录项仍待确认。

tiers.json 保存生命 9 阶、击败获得生命 8 阶、攻速 4 阶、火抗 8 阶。minLevel 取社区数据与 PoE2DB 一致的等级，tier 由每组物等降序排列得出。sampleVerified 仅代表国服样本名称、类型、标签、显示等阶和区间一致。mods.json 单独保留四条实物对应记录。筛选只判断基底、标签和物等，尚未涉及稀有度及组合冲突。

在 Pob 目录用 Python 3.10 以上执行以下命令。常规构建直接读取已生成的数据，无需 Python 或联网。

~~~powershell
python scripts/catalog.py
python scripts/catalog.py --check
python tests/test_catalog.py
pnpm build
pnpm test
~~~

更新快照时同步修改脚本中的来源提交、日期和核对值。转换出现冲突时检查 report.json，修正后再构建。

## V0.2.8 目标装备目录

[workbench.json](workbench.json) 是编辑器实际使用的离线快照。原有的 bases、mods、tiers 及 manifest 文件保留给绳索袖带样本核对页。两个目录共用同一上游提交和许可，提交及采集日期也记在新目录中。

| 数据范围 | 参考页 | 收录基底数 |
| --- | --- | ---: |
| 力智手套 | [Gloves](https://poe2db.tw/cn/Gloves_str_int) | 6 |
| 戒指 | [Rings](https://poe2db.tw/cn/Rings) | 6 |
| 项链 | [Amulets](https://poe2db.tw/cn/Amulets) | 5 |
| 敏智鞋子 | [Boots](https://poe2db.tw/cn/Boots_dex_int) | 6 |
| 力敏胸甲 | [Body Armours](https://poe2db.tw/cn/Body_Armours_str_dex) | 8 |
| 力量头盔 | [Helmets](https://poe2db.tw/cn/Helmets_str) | 11 |
| 短剑 | [One Hand Swords](https://poe2db.tw/cn/One_Hand_Swords) | 1 |

[scripts/workbench.py](../scripts/workbench.py) 从社区 PoB 的 Bases 和 ModItem.lua 提取基底 ID、属性需求、面板、标签、词缀 ID 及适用权重。PoE2DB 提供中文名、描述、标签及各类型的常规词缀池。只转换脚本明确列出的属性。候选须按词缀组、等级、前后缀、数值及基底权重唯一匹配。显示等阶按各池物等降序排列，同一词缀 ID 在不同池的 T 级可能不同。21 组共 168 个独立词缀 ID，基底与可用等阶共有 3817 个组合。skipped 记录纳入转换范围却无法匹配的条目。

[稀有度](https://poe2db.tw/cn/Item_Rarity)按常规装备检查前后缀数量，特殊机制尚未接入。物品等级与穿戴需求分开显示。短剑只核对了原始 6–9 和附加 1–5 后为 7–14 的样本。对应局部物伤按基底与附加值分别相加，面板不符时保留原值。护甲、能量护盾、闪避或武器攻速的局部修正不开放编辑。再生量步长暂按 0.1。数据来自不同来源，不能据此确认国服可制作性或推断未收录的词缀。

常规运行和测试使用 JSON，无需重新下载。更新时用 Python 3.10 以上运行以下命令。第一条会拉取固定提交及当时的中文页面，缓存放在项目根目录的 .tmp/craft。第二条使用这份缓存复查。重新采集时请同步更新目录的采集日期和数据版本，复核来源差异与 skipped，再更新示例和测试。

~~~powershell
python scripts/workbench.py --fetch
python scripts/workbench.py --check
pnpm build
pnpm test
~~~

实物存档沿用 v1 格式，包含模拟装备时自动输出 v2。每件模拟装备均保留可重新解析的文本快照、原始实物原文（如有）、草稿数值、目录版本和校验状态。导入时若遇历史版本或失效 ID，按历史快照展示并要求复核。如果移除或更改规则，务必更新数据版本。

## V0.3.0 天赋数据

[passives.json](passives.json) 由 [passives.py](../scripts/passives.py) 生成，采集日期为 2026-12-13，目录版本为 1.0-20261213。原始文件的 SHA-256 指纹见快照 sources。使用与装备数据相同的[社区 PoB 提交](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/TreeData/1_0)核对节点 ID、内部名称及变体前置，参考 [PassiveSpec](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Classes/PassiveSpec.lua) 的连通性和计点方式。社区项目许可见 [LICENSE.txt](source/LICENSE.txt)。游戏基础数据归 Grinding Gear Games 所有。

[PoE2DB 天赋树](https://poe2db.tw/cn/passive-skill-tree/)的 1.0 数据用于坐标、连接、职业替换和词条。当前 data_cn.json 为英文，data_tw.json 提供繁中。职业及升华按[简中职业页](https://poe2db.tw/cn/Ascendancy_class)核对。[核心天赋](https://poe2db.tw/cn/Notable)和[基石天赋](https://poe2db.tw/cn/Keystone)按英文名称与数值匹配，唯一命中时采用简中条目。其他节点采用繁中转简，少量描述按英文翻译，并在界面注明。树版本号不能证明国服同步。点数分组参考[武器组天赋点](https://poe2db.tw/cn/Weapon_Set_Passive_Skill_Points)。

快照共 4960 个节点，含 32 个起点、3220 个小型、1304 个核心、305 个属性、61 个珠宝孔和 38 个基石。保留 5665 条双向连接。忽略未开放职业占位、装饰性中心节点、仅涂油的孤立节点和已由变体替代的空白节点。为避免穿越其他职业或升华，不在图上连通不同升华与普通天赋。

`passives.py` 同时从原始节点的 `keystonesInRadius` 保存 [基石范围表](passiveRadius.json)，检查时与原始数据逐项比较。范围关系沿用源数据，避免坐标取整影响边界。

更新天赋授予和替代品质参数时，将对应[社区技能快照](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Skills)中的 `act_str.lua`、`act_dex.lua`、`act_int.lua`、`other.lua` 和 `minion.lua` 放到项目根目录的 `.tmp/passive3/`。在项目根目录运行 `node Pob/scripts/passive-grants.mjs` 更新 [授予技能](passiveGrants.json)和[替代品质](passiveQuality.json)。脚本只解析文本，更新前需核对源文件版本与 manifest 的提交一致。检查控制台列出的未匹配技能，当前 [Queen's Procession](https://poe2db.tw/us/Queens_Procession) 由天赋模块单独处理。

~~~powershell
python scripts/passives.py --fetch
python scripts/passives.py --check
pnpm build
pnpm test
~~~

第一次执行会使用网络，缓存放在项目根目录的 .tmp/tree。已有缓存时可省略 --fetch。Windows 使用系统繁简转换，其他系统需要 Python 的 OpenCC，结果可能有异体字差异。更新时先核对来源与版本、更新快照版本和示例并安排旧 ID 迁移，再发布单文件。

### 装备涂油

[涂油目录](anointments.json)按 [PoE2DB 英文树](https://poe2db.tw/data/passive-skill-tree/1.0/data_us.json?25) 的有序配方和[简中树](https://poe2db.tw/data/passive-skill-tree/1.0/data_cn.json?25)的名称匹配，校验技能编号与内部名称。当前收录 963 条配方，其中 5 组简中重名须用编号区分。配方来源的指纹保存在目录中。涂油不消耗天赋点，同一节点不叠加，参考 [Liquid emotion](https://www.poe2wiki.net/wiki/Liquid_emotion)。

树上已有天赋沿用本项目快照的数值和条件。补充的 20 个树外条目只参与效果计算，不能用来连通或分配路线。未建模效果保留在未计入列表中，包括额外技能栏、特殊珠宝孔等。通灵魔符转移的项链涂油暂不模拟。新数据的「普洛斯彼罗契约」#9609 对应本地 #27417，复用此编号的新版「爆破专家」陷阱分支保留版本冲突提示。

在 Pob 目录运行 `node scripts/anointments.mjs --fetch` 刷新，原始文件存入项目根目录的 `.tmp/tree`。运行 `node scripts/anointments.mjs --check` 离线复核，再按上面的顺序构建和测试。

## V0.5.0 技能和面板数据

[gems.json](gems.json) 由 [gems.py](../scripts/gems.py) 生成。保留社区 PoB 的 [Gems.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Gems.lua) 中有明确等阶、能匹配[技能数据](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Skills)和中文条目的记录。只读取数据字段，不执行外部 Lua。未收录没有等阶的特殊条目。社区项目许可见 [LICENSE.txt](source/LICENSE.txt)，游戏基础数据归 Grinding Gear Games 所有。

名称和标签参考 PoE2DB 的[技能宝石](https://poe2db.tw/cn/Skill_Gems)、[辅助宝石](https://poe2db.tw/cn/Support_Gems)和[精魂宝石](https://poe2db.tw/cn/Spirit_Gems)。6 个法术使用各自简中页面等级表的第一组击中伤害，并逐级交叉检查魔力消耗。数据日期为 2026-12-13，URL 及 SHA-256 在快照 sources 内。中文页面可能与客户端存在差异。

[技能需求](../src/gems.ts)使用上述快照的力量、敏捷、智慧权重和宝石基础等级对应的角色等级。按 [CalcTools.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/CalcTools.lua) 计算各非零权重的属性，保留[充能挥砍](https://poe2db.tw/cn/Charged_Slash)及[幽影](https://poe2db.tw/cn/Shroud)等级表中的 4 和 7 点低等级需求。一级宝石的角色等级字段为 0，界面显示角色至少 1 级。另以[紧急时刻](https://poe2db.tw/cn/Time_of_Need)核对非等分需求。未推断特殊需求减免或替代属性。

属性常量、表达式筛选与精魂算法参考相同提交的 [Misc.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Misc.lua) 和 [CalcSetup、CalcPerform、CalcTools、CalcDefence](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules)。初版实现范围见 [V0.5 计算约定](../../Pob计划/归档/V0.4-技能与V0.5-属性计算.md)，当前范围见[计算边界](../README.md#计算边界)。

首次下载用 `python scripts/gems.py --fetch`，已有缓存时运行 `python scripts/gems.py --check` 复查结构化数据和版本。缓存位于项目根目录的 .tmp/skills。站点 HTML 可能变化，指纹只记录生成当日的原始来源。若语义发生变化，更新版本、迁移和示例，再构建离线文件并执行测试。

## WeGame 剧情奖励及召唤物

2026-12-18 只读核对国服客户端 `Data/Balance/Simplified Chinese/PassiveSkills.datc64`（SHA-256 `eb5614c1efcb0dce8eaccf25ab27effeef0938a8f4456619f81fb3a72d0c7ad0`）。本次表宽 500 字节，按偏移 48 的无符号 16 位编号匹配 `QuestFlagRewardPassive` 行，用 Stats 表核对属性。其他版本需重查结构。导入时用 [wegame.mjs](../wegame.mjs) 中的映射分离奖励和可分配节点。

| 编号 | 国服名称 | 效果 |
|---|---|---|
| 14354 | 宝石枯朽徽记 | 精魂 +30 |
| 17386 | 烛火精华 | 生命上限 +20 |
| 34570 | 冬狼之首 | 冰霜抗性 +10% |
| 46213 | 宝石盛放徽记 | 精魂 +30 |
| 49123 | 烈焰之核 | 火焰抗性 +10% |
| 49308 | 格鲁坎的姐妹 | 闪电抗性 +10% |
| 52660 | 剧毒饮剂 | 选择入口。51539、1322、23584 分别对应晕眩阈值、元素异常状态阈值和魔力再生率。只返回入口时无法判断选项。 |

[恶魔术士](https://poe2db.tw/cn/Demon_Magus)按 [other.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Skills/other.lua) 的 DemonMagusPlayer 处理。无固定精魂保留，每种不同镶嵌技能提供 15% 总增。法术取分享中的镶嵌等级和本地 mechanics 数据。精华吸取击中可暴击，两种持续伤害分别按持续时间与轮转周期计算覆盖率。同名减益刷新。假设有足够魔力，未从角色循环扣除术士耗魔。

[混沌狂热者电火花变体](https://poe2spectrewiki.com/chaos-zealot-spark/)取 [Spectres.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Spectres.lua) 的 VaalFlayedSpearLightningUltimatium_ 及 [spectre.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Skills/spectre.lua) 的 VaalZealotLightningSpark。按 CalcTools 的第 3 类插值和 CalcActiveSkill 的友军等级修正估算。以分享的单只实际保留为准，不再套保留效能。狂野碎片额外投射物不保证单体重复命中，穿透后的伤害惩罚不作用于首个目标。只模拟连续电火花，不推断怪物行为或新星频率。上述结果均未经国服战斗实测。

## 召唤物常规攻击

在 `Pob/` 运行 `node scripts/minions.mjs` 可从 [manifest.json](manifest.json) 指定的社区 PoB 版本重建 [minions.json](minions.json)。也可传入含 `Misc.lua`、`Minions.lua`、`minion.lua` 和 `act_int.lua` 的缓存目录。前两份来自 [Data](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data)，后两份来自同一目录下的 Skills。保留表沿用 gems.json 的 1–20 级，另取有数据的多重保留技能 21–40 级。

按 [CalcActiveSkill.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/CalcActiveSkill.lua) 将有效宝石等级映射到召唤物等级，取友军基础伤害向下取整，乘怪物伤害系数，按上下浮动分别向下取整。按 [CalcPerform.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/CalcPerform.lua) 估算必定命中和基础暴击伤害加成。魔卫取 MinionMeleeStep，焚焰使取 FireBombSkeletonMinion 的 70% 物理转火焰和 1.6 米半径。只读取召唤物专属属性与已支持的辅助。普通和暴击分别计算护甲，火焰直击计穿透。苦痛奉献按提高伤害和速度计算，光环覆盖与死亡之舞额外消耗需手动确认。以上为持续在场的模型估算，未经国服实测。

## V0.6.0 分类词条库

[references.py](../scripts/references.py) 生成独立的 [references.json](references.json)，[reference.ts](../src/reference.ts) 将其与已有天赋、装备、宝石快照关联。参考数据不能扩大模拟器可用的词缀或伤害计算范围。

- [PoE2DB 词缀目录](https://poe2db.tw/cn/Modifiers)下的 59 个装备及属性分类只读取常规前后缀。按生成类型、词缀组与简中数值模板分为 348 组。8,315 条部位与等阶记录含重复出现的词缀。生命药剂、魔力药剂和咒符的普通池都未提供正权重，保留参考记录并提示，不能据此推断可获得性。附魔、腐化等特殊池尚未收录。
- 只有部位、前后缀、词缀名称、最低物等、数值均能对应现有做装目录的记录可试做。21 组、168 条可模拟等阶在各部位共匹配 600 次。试做使用所选基底和已验证等阶。未映射的记录展示来源数值，不推算 T 级。
- 天赋取本地 1.0 快照的 4,928 个非起点节点，以节点编号区分同名效果，职业和升华替换单列。天赋树仍包含 32 个起点。
- [全副武装](https://poe2db.tw/us/Heavy_Armour) 读取当前组生效的头盔、手套、鞋子，装备力量需求扣除通用减免后向下取整，每件按 150% 向上取整，合计后再计角色护甲增幅。取整参考社区 PoB2 的 [需求计算](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Modules/CalcPerform.lua#L2076-L2078)、[分部位词条](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Modules/ModParser.lua#L2667-L2671)及 [PercentStat](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Classes/ModStore.lua#L627-L674)。国服实测取整仍待核对。
- [剔骨](https://poe2db.tw/us/Eviscerate) 等必耗狂怒球的技能自动启用消球附伤，可选消耗技能读取当前动作的勾选。多条附伤取同一个原始伤害池。[双翠绿獠牙](https://poe2db.tw/us/Greentusk) 连招在迅猛突刺命中后给主目标施加[被招架](https://poe2db.tw/us/Parried)，按施加组数值和命中概率估计后续批次，手动被招架不叠加。
- 同时启用迅猛突刺和剔骨，且有双翠绿獠牙或手动被招架时，连招按供球组的[能量球时长](https://poe2db.tw/us/Charges)维护一组狂怒球。再次获得会刷新时限，切组不会自动补球。剔骨消耗后或过期后无球则跳过。分别计算普通与[强化能量球](https://poe2db.tw/us/Heightened_Charges)双倍分支的打击数、递增伤害和动作时间，再取期望。设置手动命中次数或缺少上述供球条件时仍按有球估算。未追踪任意其他来源供球、逐个敌人的存活和逐刀转移。
- 剔骨和迅猛突刺的基础打击对主目标只算一次，[溅射](https://poe2db.tw/us/Splash_Damage)假定其余指定目标在范围内。按武器组与触发间隔处理[吸血强化](https://poe2db.tw/us/Vampirically_Boosted)。[吸纳](https://poe2db.tw/us/Recoup)按单次受击的实际承伤和阻挡量分别计算，基础时长 8 秒，不加入单发最大承伤。
- 晕眩和元素异常阈值的基础值参考社区 PoB 的[防御计算](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Modules/CalcDefence.lua#L2610-L2628)及[初始化](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Modules/CalcSetup.lua#L64-L68)。成长岁月选择[竞技场之血](https://poe2db.tw/us/Blood_of_the_Arena)后展示预计技能等级和开启后的效果，角色未自动开启该保留技能。
- 简中宝石卡片与已有[主动宝石](https://poe2db.tw/cn/Skill_Gems)和[辅助宝石](https://poe2db.tw/cn/Support_Gems)快照按条目链接和中文名匹配。燃烧铭文和钙质碎片缺少中文卡片描述，按配套社区 PoB 数据翻译。部分辅助常数按已知内部属性转换为中文，其余留空。兼容列表按单独一对宝石初筛，将辅助连接到当前方案时还会检查已有连接。
- 收藏使用单独的浏览器存储键，不改动存档格式。在线条目仅在主动点击对应链接时打开。

基础快照日期为 2026-12-13。核对终局基底时单独更新了[塔盾](https://poe2db.tw/cn/Tower_Shields)、[圆盾](https://poe2db.tw/cn/Targes)、[纹章盾](https://poe2db.tw/cn/Crest_Shields)的常规词缀池。原始词缀目录与各分类页面的 SHA-256 见快照 hashes。重新生成时先准备上文的宝石和做装缓存，运行 `python scripts/references.py --fetch` 补齐缺失的分类页面。缓存位于项目根目录 .tmp/codexlib。已有缓存时运行 `python scripts/references.py --check` 校验结构化内容。刷新某个来源需先另行保留旧快照并替换对应缓存。生成新数据后运行 `pnpm build` 和 `pnpm test`。

## V0.7.0 装备识别和技能扩展

[extended.py](../scripts/extended.py) 延用现有 1.0 快照和上游许可，补充页面采集日期为 2026-12-14。先准备 references 和 gems 的缓存，再运行 `python scripts/extended.py --fetch`。新增缓存保存在项目根目录 .tmp/extended。运行 `python scripts/extended.py --check` 可离线复核结构化结果，页面指纹用于溯源。发布前运行 `pnpm build` 和 `pnpm test`。

- [special.json](special.json) 收录 [PoE2DB 词缀目录](https://poe2db.tw/cn/Modifiers) 59 个分类中有数据的其他词缀池及物品卡，另补充 [手套](https://poe2db.tw/cn/Gloves)、[鞋子](https://poe2db.tw/cn/Boots)、[头盔](https://poe2db.tw/cn/Helmets)、[护甲](https://poe2db.tw/cn/Body_Armours)、[珠宝](https://poe2db.tw/cn/Jewels)。按来源类型、名称、文本、来源等级和词缀组合并相同记录并保留分类，18,615 条合为 5,742 条。其中 2,411 条来自传奇显式效果，1,336 条来自固有属性。含部分未翻译或隐藏的来源字段，不代表国服可以获得或模拟制作。
- [affixes.ts](../src/affixes.ts) 使用常规与特殊目录的完整行模板，不凭数字猜等阶。高级词缀中的实值和范围分开保存，零数值或多参数效果保留全文。只把有明确作用域的属性用于合计，其他条目可查阅。国服「咒符栏」和数据库「咒符位」统一匹配。
- [mechanics.json](mechanics.json) 从 [社区 PoB 技能数据](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Skills) 提取主效果、附加效果、形态、每级倍率、消耗、冷却、常数、品质字段、标记与直接数值列。省略的单级基础倍率按 100% 补全。旧版六法术逐级对照原命中表。中文技能说明补充参考 [充能挥砍](https://poe2db.tw/cn/Charged_Slash)、[闪电协调](https://poe2db.tw/cn/Lightning_Attunement)、[元素军械 I](https://poe2db.tw/cn/Elemental_Armament_I)、[战旗](https://poe2db.tw/cn/War_Banner) 等页面。数据库详情、原始字段和实际计算分开显示。
- [damage.ts](../src/damage.ts) 以每个形态的单次直接击中为单位，按成品面板、额外点伤、转化与额外获得、提高与总增、暴击期望计算。双持规则参考 [双持](https://poe2db.tw/cn/Dual_Wielding)。当前精度约定见下文。
- [extended.test.mjs](../tests/extended.test.mjs) 覆盖两类词条的原文、上下限和高级显示格式、两份 WeGame 示例、未知文字保留、双持截图、技能变更、形态和离线界面。

### 装备战斗效果

- [装备规则](../src/equipmentEffects.ts)按整行匹配，区分固定限制、单手局部、属性换算和条件效果。羁绊的开关来自[众神之智](https://poe2db.tw/us/Wisdom_of_the_Maji)（42253）。[伤害转化](https://poe2db.tw/us/Damage_Conversion)先处理技能，再同时分配装备转化。
- [偷取](https://poe2db.tw/us/Leech)按实际击中伤害和怪物等级估算，生命和魔力分别取有效实例。每级怪物偷取抗性和单击基数上限与技能数据使用同一份 [Misc.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Misc.lua)，抗性原值除以 10000。单技能按持续使用估算，连招按命中时点更新回魔。
- [腐化之血](https://poe2db.tw/us/Corrupted_Blood)在连招中保留来源，后续符合条件的伤害才能消耗。单技能按施加量、可消耗的伤害与储量上限估算。模型未追踪护盾耗尽的时点，有护盾的目标暂不折算该项额外生命损失。

## V0.7.1 国服双持面板校准

后续校准例外：暗夜之刃普通打击按两把武器的平均每秒攻击次数推算基础间隔。国服 12 级技能样本中，双匕首攻速为 1.70 和 1.80，乘 1.19、0.8 和 1.3 后显示每秒 2.17 次，满血平均击中 528.26，秒伤 1146.32。该推算只验证了这个形态。

- [浸血之刃](https://poe2db.tw/cn/Bloodied_Blade) 的 90% 基础攻速来自技能表。锁定的社区 PoB 数据缺少[演示版技能提示](https://lockit.gg/poe2/1-0/duelist/)中的额外攻击时间，生成脚本仅对打击补入 500 毫秒。先给武器间隔加上额外时间，再应用速度倍率。双持的武器间隔取两把武器每秒攻击次数的倒数的平均值。
- 每只手先将各伤害类型的上下限四舍五入到整数，再相加并按面板暴击率算该手期望。各手期望分别保留两位小数后才取平均。攻击频率保留两位小数，攻击时间取其倒数并保留两位，秒伤乘法也使用该频率。以上为样本推定，国服等级 16 双持的浸血之刃打击、裂地斩裂缝、充能挥砍基本形态分别复现平均击中 59.98、36.15、80.88。技能表要求只显示平均伤害的形态不列每秒伤害。触发和隐藏使用数据的独立形态不推算频率。
- 生成数据还需同一提交的 [Misc.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Misc.lua)，由 extended.py --fetch 下载到 .tmp/skills。提取同级普通怪物闪避和异常门槛、命中及点燃常量。命中值基础取 (等级 − 1) × 6 + [敏捷](https://poe2db.tw/cn/Dexterity) × 6，武器局部固定命中仅计入对应手。按[命中距离惩罚](https://poe2db.tw/cn/Accuracy)与 [CalcDefence](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/CalcDefence.lua) 估算几率。近战展示 0 与 2.3 米，其他攻击展示 0 与 9 米，均为举例距离。
- [点燃](https://poe2db.tw/cn/Ignite)面板以单次非暴击火伤为基准，计入已识别的强度、速度和持续时间修正。基础易燃百分比为火伤除以异常门槛再乘 20，点燃基础每秒为火伤的 20%，基础持续 5 秒。战弩射击观察期和连招将每次[易燃](https://poe2db.tw/cn/Damage_Contributing_to_Ailments)独立保留 8 秒，含当次易燃，按普通和暴击两种均值计算最强有效点燃的期望。抗性、曝露与承伤只应用一次，穿透仅作用于击中。此前浸血之刃的实测不涵盖战弩。

### 战弩与黏油地面

- 黏油榴弹和黏油炮弹按初始油面面积参与范围评分。烧毁、日耀之矛和火焰灌注形态的天雷之珠按点燃地面计分。每次施放只计一次范围。「伤口凝结」的地面效果区域总增 20% 与普通范围加成相乘，半径按面积倍率的平方根折算并向下取到 0.1 米。榴弹爆炸半径、命中数和单目标秒伤不随此词条变化。未模拟侵蚀地面的逐秒扩张、条件触发的鲜血地面或流血强度转化。

- [战弩装填](https://poe2db.tw/cn/Crossbow_Reloading)优先读取成品面板，缺失时回退到 [基底数据](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Bases/crossbow.lua)和局部攻速，未知基底提示按 0.8 秒估算。攻速提高与装填速度提高加算，技能基础射速倍率只影响开火。持续射速为匣容量 ÷（匣容量 × 射击间隔 + 装填时间）。连招按弹种和武器组保留余弹，换另一弹种后达到装填时长才自动补满。当前弹种下一发前补计装填，装填与投榴弹不并行。高效装填按期望耗时。射击消耗和品质取自附加攻击数据。
- [燃烧射击](https://poe2db.tw/cn/Incendiary_Shot)先[融合](https://poe2db.tw/cn/Merging)同一发的碎片再算护甲和异常。易燃 ×4，技能点燃速度 ×3，另乘被动与辅助的加速合计。点燃每秒伤害乘速度，时长除以速度。每枚命中碎片提供 30% 持续时间总增，普通品质按每枚每品质 0.75% 延长。[快速射击](https://www.poe2wiki.net/wiki/Rapid_Shot)每发加 1 热度，4 秒没有获得或消耗后每秒衰减 10 层，燃烧射击消耗 5 层时点燃强度翻倍。
- [黏油榴弹](https://poe2db.tw/cn/Oil_Grenade)按接触时立即铺油 6 秒、目标留在油上建模。[黏油地面](https://poe2db.tw/cn/Oil_Ground)附带的 30% 全元素曝露计入首领减效，与其他曝露取较强值。连招以敌人身上有效的点燃引燃油面，按油面形态物理全转火后的平均火伤额外附加 150%，该部分不再乘点燃强度或速度，计在榴弹步骤并包含在点燃小计中。按最强有效点燃可延续至该油面结束估算，不把附加值带入下一滩油。单独试算榴弹仅显示击中和自身异常。未逐帧验证散射、地面继承与覆盖，未模拟跨油池传火、额外榴弹落点和拾取废料。

## V0.8.0 移动速度、击中与击败效果

- [基础移动速度](../src/character.ts)优先按 422 个中文基底匹配，未知基底按需求、防御和类别推定。胸甲与盾牌的基础惩罚先相加，忽略惩罚的装备或天赋可免除两项。依据 [护甲移动速度惩罚](https://poe2db.tw/cn/Armour_Movement_Penalties)、[覆皮之铠](https://poe2db.tw/cn/Fur_Plate) 和社区 PoB 的 [CalcDefence](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/CalcDefence.lua)，以百分数为单位，取整前修正为 (100 − 惩罚) × (100 + 总提高) ÷ 100 − 100。
- 国服 16 级样本中，装备和天赋合计提高 18%，胸甲惩罚 5%，未取整为 +12.1%，实机显示 +12.0%。当前实现对提高部分取整再扣基础惩罚，保留混合盾牌的 1.5% 惩罚。该取整顺序仅按这组截图推定，界面同时列出取整前数值。奔跑、技能动作、敌方减速和特殊替换规则不作常驻加成。
- [晕眩积蓄](../src/damage.ts)按手和类型计算。基础倍率为 1 加适用提高之和，乘技能与辅助倍率。物理与玩家近战各乘 1.5，显示相对基础值的百分比修正。参考 [近战](https://poe2db.tw/cn/Melee) 和 [Stun](https://www.poe2wiki.net/wiki/Stun)。武器上的局部提高仅影响对应手。掉落物品稀有度按常驻修正计入，识别明确的提高、降低和禁止提高效果，不推算实际掉落数量。

## V0.8.0 实战估算

[天赋条件](../src/passiveConditions.ts)依据当前天赋快照的英文数值行匹配，在职业、升华、可选效果和武器组解析后应用。参考[伏击](https://poe2db.tw/cn/Ambushing)与[高度戒备](https://poe2db.tw/cn/High_Alert)，伏击按破除潜行的攻击处理，进入潜行时附近敌人的高度戒备持续 8 秒，传奇敌人在该状态下免疫致盲。单技能开关表示固定情境。幽影连招按实际动作更新状态，高度戒备期间的传奇目标同时禁用致盲命中收益和对致盲敌人的条件增伤。异常状态与近期事件的天赋判定取手动设置。未实现的机制保留在未自动计入列表，手填值仅作整体伤害估算。

[battleRules.ts](../src/battleRules.ts) 处理目标、药剂、资源、战旗和威吓，[battle.ts](../src/battle.ts) 按各伤害来源的每秒击中次数求和。游戏面板沿用 V0.7.1 的单次击中规则。战斗条件保存在当前浏览器，默认不触发药剂、咒符、近期击杀、招架、消耗球和战旗。默认目标为同级首领，按传奇稀有度计算，抗性默认 0%。

- 直接伤害对普通和暴击的物理均值分别计算[护甲减伤](https://www.poe2wiki.net/wiki/Armour)，元素与混沌按抗性减免。感电与易燃以平均击中和有效期内的预计次数计算，多个点燃或流血取有效的最强一层。参考[异常状态](https://poe2db.tw/cn/Ailments)、[元素异常状态阈值](https://poe2db.tw/cn/Elemental_Ailment_Threshold)与[流血](https://poe2db.tw/cn/Bleeding)。刷图时直击按每段的群体命中数统计，包含主目标。持续伤害按主目标的效果覆盖相同数量的单位估算。召唤物只计一次。
- [就绪姿态](https://poe2db.tw/cn/Ready_Stance)、刀刃和沙盘重叠、招架与充能条件由使用者指定。浸血之刃双持的额外一次按主手计，爆炸以被击中的敌人数为限。裂地斩默认单把刀刃只充能一次。充能挥砍按可联动刀刃数估算覆盖。单技能详细模式下，战旗按光环外命中频率计算荣耀，再用放置覆盖时间对光环内外结果加权。威吓单独计算冷却和可强化次数，联动时未模拟技能间争用时间与魔力。
- [药剂](https://poe2db.tw/cn/Flasks)以成品回复量为起点，再应用角色提供的回复量和速度。按同种药剂效果结束后再使用、观察期内均匀获得充能估算。按[英文词条](https://poe2db.tw/us/Gain)将本样本生命药剂的击杀几率解释为药剂额外充能。咒符只在设定的受击时刻判定，未触发时不改变常驻抗性。
- 估算采用连续使用的平均频率，忽略逐帧起手、动作中断、位置变化、敌人格挡和晕眩衰减。起始满魔并按期间总魔力约束频率。不同来源的触发顺序、同时命中的判定和其他技能的特殊消耗仍有误差。未支持的辅助、天赋或装备可在技能卡的「未计算的条目」核对。

数据沿用同一提交的 [Misc.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Misc.lua) 与 [Bases](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Bases)。重新生成前先准备 workbench、gems 和 references 缓存，运行 `python scripts/extended.py --fetch` 补齐盾牌等来源，再运行 `python scripts/extended.py --check`、`pnpm build` 和 `pnpm test`。正常使用无需网络。

## V0.9.0 怪物设置与词条收益

2026-12-14 采集的简中 [PoE2DB 怪物表](https://poe2db.tw/cn/Monster)和 9 个具名首领页面生成 [monsters.json](monsters.json)。按 Metadata 区分剧情、地图和不同形态，共 17 项。使用首领本体抗性，避开下方幽魂保留和召唤物抗性。数值用作国服参考，未查到能逐项验证国服版本的官方怪物表。

| 自动项 | 来源与实现 |
| --- | --- |
| 等级 | 通用怪跟随角色，上限 85。通用地图首领以 80 级为例，巅峰首领默认 82 级。具名目标取各页首个对应等级，吉恩诺狼形沿用同区域人形。选择的是怪物等级，不再按区域或掉落物等加级 |
| 生命和护盾 | 等级基础生命乘形态生命倍率。普通、魔法、稀有、传奇的生命倍率依次为 1、2.48、8、29。护盾按未乘稀有度的形态生命乘资料中的护盾占比，再分别乘 1、1.21、2、5。仅作单阶段参考，未计入隐藏阶段倍率、额外词缀、地图和队伍人数 |
| 护甲和闪避 | 沿用 [Misc.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Misc.lua) 等级表，乘以形态加成后取整。PoE2DB 总表的护甲列与详情页不同。例如 80 级总表列出 6867，按 PoB 的 4803 加 [吉恩诺伯爵](https://poe2db.tw/cn/Count_Geonor)人形 100% 得到 9606，与地图人形详情一致 |
| 威力 | [威力](https://poe2db.tw/cn/Monster_Power)按一般怪基础 1 计算，依稀有度为 1、2、5、20，用于战吼、荣耀和药剂等。特殊怪物可覆盖 |
| 两类阈值 | 异常阈值沿用独立等级表。晕眩、冻结和触电阈值乘 1、1.26、2.25、6。参考 [PoB 配置](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/ConfigOptions.lua)，地图首领再乘 3.13、巅峰再乘 9.38。后两者是共用估算倍率 |
| 抗性 | 通用怪不臆测额外抗性。通用地图与巅峰首领参考 PoB 的 30% 和 50% 三元素抗性，混沌为 0%。具名目标用本体数据替代，例如[惩罚者](https://poe2db.tw/cn/The_Executioner)、[亚曼拉](https://poe2db.tw/cn/Jamanra%2C_the_Abomination)、[灰烬仲裁官](https://poe2db.tw/cn/The_Arbiter_of_Ash) |

物理直击按每手、每段的非暴击和暴击均值分别计算。[护甲减免](https://www.poe2wiki.net/wiki/Armour)为护甲 ÷（护甲 + 10 × 物理击中），与额外物理减免合计按怪物表上限 75% 处理。[护甲完全粉碎](https://poe2db.tw/cn/Armour_Break)清零护甲且物理击中承伤提高 25%，和感电等提高承伤相加。流血仅受额外物理减免影响，不吃护甲或完全粉碎增伤。承伤总降独立作用于直击和持续伤害。

[曝露](https://poe2db.tw/cn/Exposure)先扣抗，魔法、稀有、传奇效果分别总降 15%、30%、50%。之后应用怪物 75% 抗性上限，再计算[穿透](https://poe2db.tw/cn/Resistance_Penetration)。默认穿透至多使正抗降到 0%，原有负抗保留。穿透不直接改变点燃伤害。普通装备与天赋的无条件全局穿透、限攻击穿透、武器限定穿透和[元素穿透辅助](https://poe2db.tw/cn/Elemental_Penetration)按来源分别处理。另计入已识别的对稀有或传奇击中、攻击、暴击伤害和异常几率词条。未模拟特殊负穿透、抗性反转或复杂条件。

[触电](https://poe2db.tw/us/Electrocution)独立于感电。带触电标记的技能、触电辅助或识别到的闪电可触电词缀，按减免后闪电击中伤害 × 1.7 ÷ 晕眩与冻结共用阈值估算积蓄，基础持续 5 秒。单技能按观察期内积蓄与生效的交替周期估算，连招按各批次期望命中累积，触发后下一批才享受增益。触电期间不重复积蓄。未模拟积蓄衰减、反复控制后的阈值变化和特殊技能额外机制。勾选常驻触电会跳过积蓄阶段。「电击曝露」以转化前物理基础按手计算额外闪电，受闪电伤害修正、抗性与穿透影响，不改变面板。常数来自同版本 [Misc.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Misc.lua)。

[火焰曝露](https://poe2db.tw/cn/Fire_Exposure)与[闪电曝露](https://poe2db.tw/cn/Lightning_Exposure)按本技能施加点燃、感电的概率和辅助持续时间估算覆盖，[冰霜曝露](https://poe2db.tw/cn/Cold_Exposure)按每秒冻结积蓄乘辅助持续时间近似，忽略冻结后的免疫窗口。手动勾选视为外部常驻曝露，和自动来源取较强值。以施加前的触发率估算，按有无曝露分别封顶、穿透后加权。感电按减免后闪电击中、易燃按减免前火焰击中估算，沿用 [CalcOffence](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/CalcOffence.lua) 的区分。

击杀时间按观察期的均值外推。[流血](https://poe2db.tw/cn/Bleeding)直接扣生命，[混沌伤害](https://poe2db.tw/cn/Chaos_Damage)以双倍消耗护盾。未模拟首击时点、阶段切换、无敌、终结、能量护盾充能或长时间魔力不足。每条词条试算都会重新检查命中、异常、魔力和战旗覆盖等。武器局部加成在简单情形下从成品数值反推，保留取整误差标记。多行词缀按行拆分测算。

在 Pob 目录运行 `python scripts/monsters.py --fetch` 补齐项目根目录 `.tmp/monsters` 的资料缓存。已有缓存时 `python scripts/monsters.py --check` 校验结构化内容。原始页面的 SHA-256 保存在快照内。重新生成后运行 `pnpm build` 和 `pnpm test`。启动器直接读取更新后的单文件。

## V0.10.0 装备评估

[rating.ts](../src/rating.ts) 对每个合法槽位沿用 [assessment.ts](../src/assessment.ts) 的完整试穿结果。三个分项都以当前角色为基准，取相对变化百分比，乘以各自权重后除以参与计算的权重总和。分母为零时不报分。没有主技能时防御和跑图仍可比较，主技能因试穿失效时提示复核。

- [Misc.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Misc.lua) 的 1–100 级怪物命中、基础击中伤害和角色基础上限由 [extended.py](../scripts/extended.py) 提取。单击只按目标等级举例，未假定任何具体首领招式。怪物命中玩家参照 [CalcDefence.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/CalcDefence.lua) 的 monsterHitChance。命中率按 1 − 0.95 × 闪避值 ÷（闪避值 + 4 × 命中值）取整到百分点。按副手面板格挡和已识别的天赋提高估算，基础上限 50%。
- [平均承伤](https://poe2db.tw/cn/Evasion)按多次独立单属性击中估算。对每一类型用减免后单击伤害除以生命与护盾之和，[混沌](https://poe2db.tw/cn/Chaos_Damage)只计一半护盾。对所选类型取平均消耗比例，可再乘命中率、未格挡率与偏转后的平均伤害比例。单击原伤除以平均消耗比例得到等效承伤量。忽略回复、伤害转移、特殊格挡、暴击、持续伤害以及多种伤害混合击中时的护盾结算顺序。
- [偏转](https://poe2db.tw/cn/Deflect)按最终闪避值与护甲各自乘获得比例，加上固定偏转值，再应用偏转值提高，最终向下取整。参考 [CalcDefence.lua](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Modules/CalcDefence.lua) 的 deflectChance，命中值 A、偏转值 D 对应的几率为 100 − round(150A / (A + 0.12D) − 50) 个百分点，上限 95%。幸运按两次判定至少一次成功计算。对通过闪避和格挡的击中，平均伤害再乘 1 − 偏转几率 × 阻挡比例，默认阻挡 40%。条件必定偏转仅按所选状态估算，不推算持续覆盖率。未模拟偏转后的吸纳、消耗耐力球、暴击专属减伤或按损失护甲、护盾动态获得偏转值。
- [敏锐法令](https://poe2db.tw/cn/Decree_of_Acuity)的常驻[致盲](https://poe2db.tw/cn/Blind)反转后，闪避值和命中值分别总增 20%。[风舞者](https://poe2db.tw/cn/Wind_Dancer)读取当前武器组的精魂和宝石数据。战斗场景默认 3 层，每层 10% 闪避值总增，三层合计 30%，与反转致盲相乘后取整。选定层数只描述该受击状态，不计算消耗和重新叠满的时间占比。生命和魔力再生独立计算。
- [基础属性转换](https://www.poe2wiki.net/wiki/Stat_conversion)及[社区 PoB2 按部位计算](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Modules/CalcDefence.lua#L1369-L1433)提供额外护甲计算顺序。按国服 91 级两张截图推定，头盔 26% 与将军的铁壁 8% 相加，头盔 507、胸甲 2201 和全局 222 基础闪避分别乘 34% 和护甲倍率 5 后向下取整，合计额外护甲 4979。物品护甲 1447 与腰带 278 合计放大后为 8625，最终 13604。0 层与 3 层闪避分别为 13466、17506，对应 84% 偏转为 11311、14705。两图装备相同，分部位取整仍需其他样本验证。
- 面板参照按最高 82 级普通怪物命中、几率向下取整，复现上述样本的 58% / 58% 和 64% / 68% 闪避与偏转。该参照等级及取整为样本推定。装备评估仍按所选怪物等级和前述社区 PoB 几率公式计算。
- 一击线以满血满盾、没有闪避、格挡或偏转时恰好耗尽为界。按[受击顺序](https://www.poe2wiki.net/wiki/Damage_taken_as)和[社区 PoB2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Modules/CalcDefence.lua#L395-L421)，分拆转伤后，各类型的生效护甲按抗性前的击中计算减免，之后再计抗性与承伤倍率。用护甲 ÷（护甲 + 10 × 原伤）和玩家 90% 减免上限反解临界原伤，抗性基础上限 75%，保留负抗。五类等概率时取其中最低一击线，分类型列出下降和跨过测试伤害的风险。结果未经国服逐项实测。
- 跑图用移速倍率、攻击位移频率和冷却传送的相对变化加权。通用攻击按双持的平均间隔和全局速度估算。选定攻击位移组后按技能面板频率、自身冷却和已录入的最短使用时间取限制最严的一项。传送默认用冷却回复速度，启用[闪现](https://poe2db.tw/cn/Blink)时用 BlinkPlayer 的距离除以实际冷却。已计入冷却回复辅助，未模拟地图障碍、充能释放、资源、特定距离附加动作和技能间互相占用时间。
- [valuation.ts](../src/valuation.ts) 只使用用户提供的国服样本。同赛季同模式下按挂牌 ID 去重，保留最近一次。严格匹配类别、稀有度、基底、传奇名称、已解析词缀组合和未匹配文字。面板攻速、暴击、品质、防御、伤害区间和各词缀数值允许相差 20%。同通货内剔除低于中位数三分之一或高于三倍的挂牌，剩余至少三条且上四分位数不超过下四分位数三倍才报价。样本筛选范围和评分权重都是项目估算规则。

更新快照后可运行 `python scripts/extended.py --check`。Windows 剪贴板辅助进程与启动器共用 [Launcher.cs](../scripts/Launcher.cs)，修改后需运行 `powershell -File scripts/build-launcher.ps1`。自动回归见 [rating.test.mjs](../tests/rating.test.mjs)。

## 技能范围与首领秒伤

[output.ts](../src/output.ts) 以当前技能未修正的效果区域为 1，汇总已识别的装备、天赋、品质和辅助修正。提高类相加，总增与总降独立相乘。对已知基础半径的形态，半径乘区域倍率的平方根，按 0.1 米向下取整。范围集中对击中伤害的修正只用于范围伤害。射程、连锁、近战打击距离、实际覆盖的怪物数均不折算为效果区域。

连招按观察期内完成的范围输出动作计算平均区域倍率。单技能或连招的两项收益均按各自的相对变化计算，再按输出内部的范围和秒伤权重加权。首领战默认范围占 10%、单体秒伤占 90%，刷图默认范围占 60%、群体秒伤占 40%。综合输出按刷图 60%、首领战 40% 合并两个场景的相对提升。缺失值不参加归一，所选指标都不可用时输出评分为空。范围的乘数适用于同一套技能的前后对比，不反映不同技能的绝对大小。

- 简化模式跳过战旗、威吓的施放步骤。战旗需要启用技能和足够精魂。战旗、威吓、盛怒和苦痛奉献的固定增益按输入比例折算。威吓满效果时目标受到的伤害提高 10%，可另填受强化近战动作占比来估算震波，默认只算减益。
- [怒火](https://poe2db.tw/cn/Rage)按固定值估算，每点使攻击伤害总增 1%，默认上限 30。输入允许 0–100，各武器组按自身上限截取。盛怒须另行启用，按技能等级与品质修正怒火效果。未模拟怒火获取、消耗、衰减和盛怒的生命流失。[伊柯洛塔的狱火](https://poe2db.tw/cn/Ichlotls_Inferno)按每点怒火额外提供 1% 火焰伤害提高，与其他适用的提高相加。按[怒火效果规则](https://www.poe2wiki.net/wiki/Rage)估算，攻击总增和狱火增伤都受怒火效果修正。
- [武器大师 · 防御流派](https://poe2db.tw/cn/Master_at_Arms)的怒火选项使怒火效果乘 0.7。击中生命损失延后比例 d = min(50%, 实际怒火 × 0.5%)。一击线按「有效护盾 + 生命 ÷ (1 − d)」反推临界原伤，混沌仍只计一半护盾。减免后击中超出有效护盾的部分立即扣除 1 − d，余量分摊到随后 4 秒。平均承伤仍按全额计算。未模拟多次击中的分摊时间线与期间回复。
- 其他技能的额外全局伤害和效果区域修正仅按用户输入生效，默认 0。同名技能只计一次。段数倍率只作用于已有可计算击中的技能。模型与界面的回归用例见 [output.test.mjs](../tests/output.test.mjs)。

## 武器组与自带技能

「成长岁月」的[大漠之沙](https://poe2db.tw/us/Sand_of_the_Dunes)沿用旧存档的 `SandDiskPlayer`。国服名称和侵蚀之沙的兼容性已按客户端截图核对。固定版本的技能表早于 1.0.0c，生成授予技能时补上 `CreatesSandDisk`。双手剑的[鲜血地面](https://poe2db.tw/cn/Blood_Pool)按装备上「获得技能」的等级读取，主副手可各自连接辅助。两排辅助分开计数，不推断重叠血池的伤害或触发次数。

第 9 版存档新增 `weapon3`、`route3` 和 `skills.weaponLinks`。武器大师的多面大师（50042）解锁第 Ⅲ 组。旧双树方案没有第三棵树时沿用 Ⅰ 的普通天赋和专精作为起点，之后可以分开编辑。未配置第三组主副手时沿用 Ⅰ 组，显式卸空则保留空组。各组共用职业、升华与预算，每组独立选一项免费专精。

[武器自带技能](../src/weaponSkills.ts)按武器组、主副手和技能 ID 绑定，不依赖装备库编号。同类攻击共用相同的辅助兼容规则。基础攻击的等级和孔数参考[等级表](https://www.poe2wiki.net/wiki/Gem_socket)和[战弩射击](https://poe2db.tw/cn/Crossbow_Shot)。武器明示的「获得技能」按已收录的中文名匹配，优先取明示等级，缺失时按物品等级估算。未收录特殊授予技能和物品额外扩孔可能与游戏不同。用 `node scripts/weaponSkills.mjs --fetch` 从固定版本的社区 PoB 提取技能类型，`--check` 使用项目缓存校验。

[天赋授予技能](../scripts/passive-grants.mjs)从当前树和已选分支生成，不占普通技能组编号。91 种技能覆盖 73 个节点。女王冲锋的类型和半径来自[技能表](https://poe2db.tw/us/Queens_Procession)。八项精灵指令将角色的指令类型和召唤物技能类型分开处理，见[纳薇拉之裂](https://poe2db.tw/us/Naviras_Fracturing)和[凯拉里之审判](https://poe2db.tw/us/Kelaris_Judgement)。按[角色等级](https://www.poe2wiki.net/wiki/Gem_socket)估算孔位，36、64、90 级各多一孔。可选字段 `skills.grantLinks` 按技能 ID 保留连接。只对已点亮的来源和已解锁孔位计算颜色、额外精魂和已支持的全局增益。授予技能不自动参与连招，未完整模拟所有辅助和触发效果。

按各组实际镶嵌数合计红绿蓝辅助，独立统计同名辅助的各个副本，每个普通技能的辅助只计一次，停用和武器组绑定不影响计数。武器技能只计当前组满足穿戴条件的已解锁孔位。宝石爱好者、超自然坚韧、电光之拥、结晶抗性等按当前天赋树判定。武器辅助的伤害、精魂消耗与触发未模拟。跨组计数依照用户提供的国服场景建模，未独立实测。


第 7 版存档用 `gear` 保存共享部位及武器组 Ⅰ 的主副手，`weapon2` 只保存 Ⅱ 组主副手的装备库下标。空对象表示已卸空，缺少字段的旧方案沿用原主副手。读取、试穿、复制、删库和合并时保留这一区分。WeGame 的第二、三组独立装备槽位用构造样本验证。实测只返回第一组装备的分享中，三条基础攻击由 `DefaultAttackSkills` 的 `x` 区分，天赋由 `hashes` 与 `specialisations.set1`、`set2` 合并。`set3` 以构造样本验证。

第 8 版存档用 `route` 和 `route2` 记录两棵完整的普通天赋树，共用职业、升华和点数预算。旧存档保留原分组数据，分开编辑时[按组展开](../src/weaponTrees.ts)。技能组可设 `weaponSet` 为 1 或 2，优先于连招步骤中的 `mode`，未指定时沿用步骤或方案选择。

[点数计算](../src/weaponTrees.ts)将各组共有、选项相同且从起点连通的节点归入共享路线。专属点按每组分别统计，普通点数占用取共享点加最多的一组专属点。仅记录已勾选的[任务点](https://poe2db.tw/cn/Quest)，[多面大师和武器大师](https://poe2db.tw/cn/Weapon_Set_Passive_Skill_Points)按已获得的普通点转换，免费武器专精不扣升华点。赛季殉道者奖励按[国际服赛季说明](https://www.pcgamer.com/games/rpg/after-92-hours-of-grinding-path-of-exile-2-player-sacrifices-level-100-character-to-become-the-first-martyr-of-its-1-0-release/)单列，默认不计。程序提示超额，部分特殊节点的分组资格仍须在游戏中核对。

[角色计算](../src/character.ts)先选主副手，再算双持、持盾等武器条件和分组天赋。[连招](../src/combo.ts)按每次施放使用的组取对应面板，延时击中保留施放时的面板。换组按手填时间推进同一条时间线，期间按切换前的组回复魔力，到达新组时将现有魔力限制在新上限以内。单技能只扣一次起手换组时间。未模拟切换动画与动作重叠或换组清除特定状态。手填精魂总量由各组共用，填 0 时按各组装备和剧情计算。以上为模型假设，尚未在国服逐项实测。

## V0.11.0 技能连招

[暗夜之刃](https://poe2db.tw/cn/Blade_of_Night)的额外混沌使用转换前的全部基础伤害，[冰川之刺](https://poe2db.tw/cn/Glacial_Cascade)的额外冰霜使用转换前的物理基础伤害。品质加成先进入对应伤害池，再应用伤害倍率、取整和目标抗性。[双面诡诈](https://poe2db.tw/cn/Duplicity)需要双持匕首或匕首配[轻盾](https://poe2db.tw/cn/Bucklers)。连续输出假设每次都有敌人触发反制，实际频率需自行核对。

### 匕首技能联动

[匕首技能联动](../src/daggerCombo.ts)根据连招中的实际步骤判断，数值取本地技能、辅助及天赋快照，未在国服逐帧核准。每次试穿都从无幽影、无穿刺、无黑暗开始。可用 `hits:EtherealKnivesPlayer` 指定每次覆盖主目标的匕首数，默认 1。暗影突袭步骤的 `shadeHits` 限制每次末击的幽影冲刺数量，默认 0 表示全部。

- [幽影](https://poe2db.tw/cn/Shroud)完成后进入潜行。冷却从动作开始计，助力之风使可用次数翻倍并降低回复速度，按次排队恢复。按[潜行规则](https://poe2db.tw/cn/High_Alert)从进入潜行至破潜动作完成时暂停冷却。期间增益、魔力回复与持续伤害继续计时。破潜帧为模型假设。可给幽影步骤设置 `resetOnKill:true` 假设脱离潜行后击杀，次数耗尽时恢复一次。未模拟提前被发现、手动取消或怪物死亡换目标。
- [伏击](https://poe2db.tw/cn/Ambushing)只作用于破潜攻击。隐匿提供黑暗，按每点总增 2% 并考虑黑暗效果天赋。按进入潜行后 8 秒高度戒备及脱离后 4 秒近期状态估算。未计黑暗之握的条件爆炸、残片、其他黑暗来源和幽影对普通近战伏击的回响。
- [虚空匕首](https://poe2db.tw/cn/Ethereal_Knives)潜行时不直接击中，保留潜行，按覆盖数量和双手物理期望值储存[穿刺](https://poe2db.tw/cn/Impale)。基础为减免前物理的 30%，最多 20 层，后续可提取的攻击按主目标命中期望每次提取一层，优先高伤。[灵体穿刺](https://poe2db.tw/cn/Spectral_Impale)的附加混沌与 60% 爆炸一起计算，对主目标应用抗性和承伤修正并记入匕首步骤。[锯齿锋刃](https://poe2db.tw/cn/Jagged_Edge)按每层提取获得一块碎片估算，从下一动作起提供近战物理点伤。未模拟穿刺超时、中毒目标被提取时的额外爆发及逐投射物轨迹。
- [暗影突袭](https://poe2db.tw/cn/Shadow_Assault)按每次攻击一个动作，第三次为末击，伏击直接末击，渐入佳境 I、II 允许再打一段末击。[幽影分身](https://poe2db.tw/cn/Shade)基础上限 3，持续 6 秒，计入适用天赋。每次末击生成一个幽影，现有幽影按数量和命中上限触发冲刺，双持每把武器各算一次。冲刺随末击结算，未模拟延迟和提前阵亡。打击本身取双手平均。
- 单技能连续施放从零幽影起算，按攻击频率、魔力限制和普通动作与末击的耗时折算循环，最后不足一轮按比例计入。短时间也可能出现小数次末击。固定伏击代表每次都跳至末击，全部存活幽影都能冲刺覆盖目标。需要起手时间、实际潜行间隔、限制冲刺覆盖数时请用连招。技能面板仍只列对应形态的单次伤害。未将未确认的打击序号字段当作击中次数。
- 暗夜之刃普通打击双持攻速总增 30%，伏击按独立形态处理，攻速总增 40%，双持时每手伤害总降 35% 且两手各击中一次。虚空匕首的主目标覆盖数按当前形态投射物数量封顶，双持投射物总增不等于全部命中。
- [蝮蛇打击](https://poe2db.tw/cn/Viper_Strike)假设从幽影拉开的距离伏击，计入当次和后续强化刺击的剧毒爆发。[中毒](https://poe2db.tw/cn/Poison)以减免前物理与混沌的 20% 为基础每秒伤害，基础持续 4 秒，单持按一层、双持按两层上限估算。单技能采用持续攻击的稳态覆盖，连招逐击处理持续时间和叠层。中毒受目标混沌抗性影响，绕过能量护盾。未还原其他技能消耗强化或中毒扩散。

### 通用循环与剑类技能

[combo.ts](../src/combo.ts) 对每套试穿方案从同一初始条件重新排出动作。单轮不预热，最后一个动作结束后可追加 0 到 60 秒观察时间，计入分母并继续结算延迟击中和持续伤害。多轮跨轮保留状态，仅换装和市集等使用完整循环评分时先预热 2 轮。主目标秒伤等于观察期内完成的直击、震波、沙盘和持续伤害之和除以秒数。攻速、施放速度及自身增益在动作开始时取值，命中与敌人减益在结束时结算。每次使用扣除魔力，回复按当前战斗条件的平均每秒值计算，上限为角色魔力。普通输出动作等冷却和魔力。详细模式下，威吓与战旗跳过不可用的轮次。动作尚未结束也会消费魔力。

- [沙暴斩](https://poe2db.tw/cn/Sand_Scour)和浸血之刃长按后按[就绪姿态](https://poe2db.tw/cn/Ready_Stance)计算，暂不另加长按或走位耗时。[充能挥砍](https://poe2db.tw/cn/Charged_Slash)按施放时姿态二选一，回旋与投射物共用本次动作时间。沙盘逐次排入时间线，狂怒球由使用者保证供应。未模拟埋藏之刃持续电击。
- 详细模式下，[威吓](https://poe2db.tw/cn/Intimidate)占用战吼时间并保留就绪，按技能等级、威力和目标数计算强化次数。震波由后续近战动作的命中触发，伤害列入威吓。辅助兼容性分别检查战吼和震波。震波按 `TriggeredIntimidateShockwavePlayer` 的近战击中和触发类型匹配，可连接野性残暴 I 和狂怒 I。敌人承伤提高与感电相加。按正常冷却，不消耗耐力球跳过冷却。此处只评估输出，敌人伤害暂降不计入常驻一击线。
- 详细模式下，[战旗](https://poe2db.tw/cn/War_Banner)按攻击命中期望值累计荣耀，放置时间取 [WarBannerPlayer](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Skills/act_str.lua#L21060) 的 0.5 秒基础值。假设放置打断就绪，持续期间角色在光环内。自定义效果在施放完成后生效，同类不叠加，有施放耗时则按打断就绪处理。
- [comboHits.ts](../src/comboHits.ts) 在步骤间保留致盲、感电、点燃、流血、曝露等状态，按命中与触发概率估算，各类持续伤害取最强的有效来源。一次动作的多段同时结算，忽略段间间隔、投射物飞行、实际移动和目标死亡。战斗数据为本地模型估算，未在游戏中逐帧校验。回归样例见 [combo.test.mjs](../tests/combo.test.mjs)。

## 物品过滤器

[白装基底](../src/baseTiers.ts)按类别和防具类型从 [references.json](references.json) 取常规前后缀，计算解锁所有词缀最高阶所需的物等。缺少对应三防表时取同类最高门槛并注明估算。成型白装的手动关注、满阶做装提示和合并查价遵循此门槛。药剂另按槽位判断。物等达标只代表达到各词缀的等级要求，不保证能同时出现或有高价。

普通白装用物等下限查询，再逐件检查实际物等。低于满阶的缓存键使用 `@>=79` 表示物等至少 79，旧版单级样本 `@=79` 失效。满阶下限和机会石白装仍分别使用原来的键。每页只在本页内部按卖家编号去重，跨下限没有可合并的卖家身份。仅在搜索结果完整或仍有足够的前 10 件时复用已有明细，保留初次采样时间。

做装白底的拾取估价采用可替代的假设。满足卖家数和离散度要求后，取去异常中位数和全部独立卖家的第三低报价中较低者。从最高物等往下计算每个下限及所有更高下限的有效估价最小值。更高物等的有效报价只可调低已有估价，不能单独给未查明的低物等定价。先导出高下限，再导出低下限，相同价格合并为覆盖最广的一条。狭窄词缀池或指定固有属性的专门需求不在这项通用估价内。

武器自带技能可能同时出现在市集的 `grantedSkills` 和 `socketedItems`。只在装备明确没有孔、内嵌项是无插槽编号的技能宝石且名称与授予技能一一对应时忽略这条内嵌记录。普通装备孔、未知内嵌项和符文仍排除。

[白装查价](../src/whiteFilter.ts)只用目录中中英文名均唯一的非药剂基底。做装候选合并手动关注、热门做装和特殊基底，同一基底保留一个物等下限。机会石白装默认只查参考名单的普通白装挂牌，其他同底白装仅供手动查询。若当前赛季机会石买价通过多笔校验，同底每款传奇均有至少 3 位卖家且最新最高挂牌低于单颗成本，跳过该机会石候选。历史低价和样本不完整的报价不触发此判断。旧缓存中的物等 ≥ 1 表示不限物等，仅用于机会石白装，不能套用到做装白底。按近一天即时挂牌的价格升序取前 10 条，剔除错区、低物等、有孔、带品质、腐化、镜像、分裂等样本。只返回本批次的卖家编号。E 直接计价，D、C、富豪石按同区有效买价折算，缺汇率时不升级。每位卖家取最低价，再按单件估价的中位数与四分位数规则排除异常，至少 3 位卖家才采用。

三个装备分类共用同一存档的低价门槛，价格样本分别保存。白装的低价停查记录阻止重复查询和参考名单重新提示，只有有效报价低于门槛才生成价格隐藏规则。传奇按未腐化同名低价样本的稳健估值分档，仅在判断隐藏及停查时检查本批最高报价，继续保护样本不全和特殊变体的装备。普通白装的低价过滤排在独立做装价值、手动关注和特殊保护之后。[掉落分档](../src/filterPresentation.ts)只提供样式和音效，不决定隐藏、停查或机会石候选。

白底样本按交易区、基底和物等下限保存在浏览器中，默认复用 6 小时，可切换为 1 或 24 小时。保留原币报价，导出时重新核对挂牌时间和当前汇率。最近 7 天的过期记录只用于安排补查顺序，不参与估价。

若同一做装基底在不同方案中有多个物等下限，本机服务可在同一会话内复用 1 小时内的低门槛搜索。仅当已完整取回全部结果，或最低的 10 条有效挂牌都满足更高门槛时，才按实际物等筛出更高门槛的样本。复用时保留原采集时间。其余情况单独查询，不用高物等报价反推低物等行情。

[filterBases.json](filterBases.json) 收录 30 个类别的 960 个装备基底。英文内部名、穿戴需求、防具类型和武器基础面板来自与做装目录相同提交的[社区 PoB Bases](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Data/Bases)，许可见 [source/LICENSE.txt](source/LICENSE.txt)。物品数据归 Grinding Gear Games 所有。按分类页面的链接与英文名交叉匹配 [PoE2DB 简中单手剑](https://poe2db.tw/cn/One_Hand_Swords)、[戒指](https://poe2db.tw/cn/Rings)等页面的名称，逐一核对做装目录。页面与 Lua 文件的 SHA-256 记录在快照中。英文同名且需求不同的条目不入库，中文重名时保留英文标识，实物回放不猜测对应关系。没有等级要求的基底按 1 级处理。带有武器面板的 285 个基底保留各类基础伤害、基础暴击率和每秒攻击次数，用于市集跨类型试算，不含品质和固有词缀。

其中 550 个基底另有护甲、闪避值、能量护盾、格挡几率或精魂面板。市集通过 [tradeStrategy.ts](../src/tradeStrategy.ts) 合并白装面板与同名固有属性进行试算，区间按中值估算。结果仅用于选参考基底和搜索下限。无法识别的特殊效果及基底自带技能不自动换入连招。导入挂牌后，按实物可见面板、需求和词缀重新试穿，不再叠加基底样本。

[推荐逻辑](../src/filterBuild.ts)优先沿用当前武器类型和防具防御类型，对候选武器和防具先移除原槽位再核对基底需求。攻击武器按各伤害类型均值之和乘攻速，每类取基础总秒伤最高的两个，平分时优先基础暴击率。防具优先沿用实装防御类型，无法沿用时按原有需求等级和属性顺序选择类型。每项基础防御、格挡或精魂除以同类别该项最大值后求和，同型防具每部位取首位，副手每类取前两位。没有面板或平分时沿用需求等级和属性排序。基础数值不含品质和词缀，秒伤未计暴击、装填和技能效果。抗性按角色面板与模型上限的差值推荐对应戒指，已穿装备有属性缺口时加入对应属性项链。已装备的模拟目标可提前规划。未模拟装备词缀、完整连锁换装、特殊需求减免、掉落区域和市场价值。

[成型蓝黄装换装物等](../src/filterTiers.ts)取自 [references.json](references.json) 的常规正权重前后缀，按物品类别和防具类型匹配词缀池。每组取最高阶，按所需物等从高到低试算。先用对应白装替换可能穿戴的槽位，再沿用方案的战斗与评分设置，找出能提高综合评分或补穿戴属性缺口的词缀，排除权重为零的属性。复合词缀按各行独立检查，点伤取上下端的均值。取全部有效词缀中最高的物等要求。已穿戴模拟装备能匹配做装目标时，直接按目标词缀组的最高阶计算。没有可评估收益或缺少对应三防类型时，按同类最高物等保守估计。结果只判断能否满足词缀的等级条件，不预测鉴定结果、词缀组合或市场价格。药剂、咒符无正权重，沿用各自规则。

[过滤器导出](../src/itemFilter.ts)和模拟掉落共用[条件与样式](../src/filterRules.ts)，按首条命中判定。交互参考 [FilterBlade](https://www.filterblade.xyz/?game=Poe2)。依据[官方语法](https://www.pathofexile.com/item-filter/about)和 [NeverSink PoE2 1.0.1a](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2/tree/8188bc662ebd8efbdf4b37acf221a10a6c776f43) 核对条件。[参考快照](filterReference.json)抽取七档精确英文分组、各档出现情况、引路石下限、传奇候选、特殊底材及热门做装白底。原始文件 SHA-256、提交和 MIT 许可随快照保存，许可同时写入导出文件。PoB 独立决定最终顺序、样式和隐藏条件，七档不逐行复刻原预设。运行 `node scripts/filterReference.mjs --fetch --check` 核对快照，缓存位于项目根目录 `.tmp/filter-ref/`。升级版本时先更新提交与校验，使用空缓存复核名称。

[换装](../src/filterBuild.ts)按武器组识别有实物或绑定技能的配置，自动跳过传奇武器槽。新增的其他组基底用对应组人物、技能和词缀池试算。两个武器组若仍需要同类武器，不会因其中一组使用传奇而整体移除。成型默认关闭换装，不计算自动推荐的词缀门槛，关注项仍按原规则。宝石门槛基于基础等级，不加装备与技能等级加成。引路石动态档按掉落区域判断，玩家可固定阶级。

[国服批量行情](../src/filterPrices.ts)使用 [poecurrency.top](https://poecurrency.top/api.html) 的 `db/items?version=2` 分页获取所有分类，明细不可用时回退 `summary?version=2`。仅限个人非商业使用。校验赛季、英文名、中文名、分类、单位和采集时间。跨币种要求 D/E 采集相差不超过 1 小时，逐条排除超过 3 小时、重复或标错的报价。低价隐藏需要当前买盘数量或有效交叉报价。机会石成本筛选还需近期报价佐证。[传奇分级](../src/uniqueFilter.ts)按同名未腐化即时挂牌升序采样、去重卖家，单独查验的高数值或腐化成品不进入底价，不混用同一底子的不同传奇。传奇的价格不能直接作为同底白装的估值。

[物品目录与堆叠上限](filterStacks.json)由 `node scripts/filterStacks.mjs` 刷新，跟踪站内物品及 [PoE2DB 通货](https://poe2db.tw/us/Stackable_Currency)、[增幅器](https://poe2db.tw/us/Augment)、[预兆](https://poe2db.tw/us/Omen)等类目的背包堆叠上限。更新时复核新增名称与未标堆叠上限的单件物品。按满堆价值判断是否隐藏，样式按实际数量计算。相同样式和数量边界合并为一条规则，较大的 `StackSize` 下限优先匹配。

[回读测试](../tests/filter.test.mjs)独立解析导出条件，覆盖 960 个装备基底、七档的 689 个材料与宝石名称、特殊状态及等级边界。[价格测试](../tests/filterPrices.test.mjs)验证异常、错区、过期、同底异名和堆叠保护。国服加载、名称、颜色与音效仍须在游戏内实测。

在 Pob 目录运行 `node scripts/filterBases.mjs --fetch` 下载缺失来源并生成快照，缓存位于项目根目录 `.tmp/loot/`。使用 `node scripts/filterBases.mjs --check` 离线核对，随后运行 `pnpm build` 和 `pnpm test`。日常使用无需联网。

## 符文词条与传奇装备

[equipmentLibrary.json](equipmentLibrary.json) 记录 2026-12-14 的 PoE2DB 简中资料，页面 SHA-256 保存在 `hashes`。物品数据归 Grinding Gear Games 所有。详情链接使用原始条目路径，英文检索名从路径还原。快照用于查阅，国服同步情况和实际可获得性仍需核对。

- [增幅器](https://poe2db.tw/cn/Augment)共 318 种。按中文名区分 135 种符文、48 种灵核、31 种雕像、73 种遗产和 31 种其他增幅器。按名称、来源和规范化效果与 [special.json](special.json) 唯一匹配，引用 494 条镶嵌效果和 398 条羁绊效果。相同效果在卡片上可能分多行列出，保留所有适用范围和对应的具体部位。区分防具通用的「护甲」与只适用「胸甲」的条目。数量、插槽绑定与羁绊效果分别列出。单插槽试算只取局部元素点伤，忽略羁绊。
- [传奇总表](https://poe2db.tw/cn/Unique_item)按装备卡提取类别、基底、需求、固有与显式词条，排除石板和遗物。珠宝采用[珠宝分类页](https://poe2db.tw/cn/Jewels)的 16 个条目，区分聚光之石的三种基底和天神之音的三种孔数。共收录 500 条记录，含武器 118、防具 203、首饰 96、副手 48、药剂 7、咒符 12、珠宝 16。独立记录 48 件装备对应的 Cultivated 变体效果。保留原始范围、未翻译与隐藏字段，不将范围换算为实物面板。
- 新旧快照可能存在名称、基底或收录范围差异。整件传奇按新快照显示，原有特殊词条和装备解析保持原数据。没有明确等级的条目标为未标等级，按角色等级筛选时保留。

在 Pob 目录安装开发依赖后执行以下命令。生成脚本只读取页面结构，不执行页面脚本。`--fetch` 仅下载缺失的缓存到项目根目录 `.tmp/library/`，已有缓存时可离线校验。刷新来源时先另存旧缓存，核对词条映射、数量和版本后更新快照。日常使用无需重新下载。

~~~powershell
node scripts/equipmentLibrary.mjs --fetch
node scripts/equipmentLibrary.mjs --check
pnpm build
pnpm test
~~~

## 装备打造资料层

[crafting.json](crafting.json) 是 2026-12-26 的简中外部资料快照，按 [PoE2DB 词缀目录](https://poe2db.tw/cn/Modifiers) 与 [references.json](references.json) 的分类交集取 56 个池。池键直接接在 `https://poe2db.tw/cn/` 后复查，如 [纯护盾鞋](https://poe2db.tw/cn/Boots_int)、[力智手套](https://poe2db.tw/cn/Gloves_str_int)、[单手剑](https://poe2db.tw/cn/One_Hand_Swords)、[头盔](https://poe2db.tw/cn/Helmets_int)、[箭袋](https://poe2db.tw/cn/Quivers)。物品数据归 Grinding Gear Games 所有。来源为第三方整理，不保证国服同步。物品类别及基础面板沿用 filterBases.json，固有参考沿用 special.json，材料国服行情分类与 filterStacks.json 按中文全名匹配。

- [脚本](../scripts/crafting.mjs) 提取池内名称、效果、生成侧、来源等级、全部互斥组、来源权重和标签，按整行去重。records 按上述顺序保存元组，pools 的各来源保存零基索引。普通池 8,151 个部位与阶级组合，升级精华 1,936 条，置换精华和合金 542 条，专属渎灵 844 条，鲜血印记 194 条。材料与增幅器等索引 559 项，含部分只供查询的条目。来源缺少部位时不按相似部位代推。可选择的 910 个无歧义白底不包括珠宝；实物可识别红玉、蓝玉和翡翠。宝钻有一条空描述，暂不做装。普通药剂、咒符无有效权重，暂不纳入。
- [稀有度](https://poe2db.tw/cn/Item_Rarity) 决定常规装备容量。[最低词缀等级](https://poe2db.tw/cn/Minimum_Modifier_Level) 限制物等，并允许整类无高阶时的例外。以互斥组近似这条例外。T 阶按同池同侧同组同文本模板的来源等级降序推断。来源权重可能只有占位值 1，没有换算成功率。特殊池的来源等级单独列出，不直接作为精华使用门槛。
- 材料依据 [通货](https://poe2db.tw/cn/Stackable_Currency)、[精华](https://poe2db.tw/cn/Essence)、[预兆](https://poe2db.tw/cn/Omen)、[渎灵](https://poe2db.tw/cn/Desecrated_Modifiers)、[增幅器](https://poe2db.tw/cn/Augment) 分类与物品页。精华与合金采用对应部位池，不由名字猜适用范围。预兆定侧只按明确组合列出，不推断多预兆可叠加。渎灵专属池不是完整显现列表。合金或精华与已有组冲突时保守排除，未模拟先剥同组再添加。赛季印记、可用孔数、重铸台、腐化等有额外条件的路线需在客户端确认。已知状态不适用时停止常规规划。
- 从 Pob 运行 `node scripts/crafting.mjs` 生成，首次缺文件会下载到项目根目录 .tmp/crafting。随后 `node scripts/crafting.mjs --check` 对照缓存。刷新前另存旧缓存，核对来源和材料描述并修改脚本快照日期。页面哈希受动态内容影响，新下载结果不要直接视为旧快照。页面、MCP 与测试只读 JSON，不要求联网或 Python。
- 在 Pob 先 `pnpm build` 再 `pnpm test`。示例与实物使用同一套解析。五件演练数据已简化物品名称，按基础面板列示需求，穿戴需求以个人实际装备为准。
