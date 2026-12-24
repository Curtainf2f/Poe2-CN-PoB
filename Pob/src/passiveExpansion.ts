import type {PassiveEffect,PassiveKey} from './passiveConditions.ts'
import grants from '../data/passiveGrants.json' with {type:'json'}
import type {Profile} from './battleRules.ts'
import {effectiveQuality,extraQuality} from './mechanics.ts'
import {monsterPower} from './monster.ts'

type Add=(key:string,n:number)=>unknown
type Grant={id:string,req:number[],stats:Record<string,number[]>}
const granted:Record<string,Grant>=grants.table
// A passive unlocks a skill. Its availability and per-level values are
// independent of whether its trigger fired or a reservation is active.
export function grantParams(name:string,level:number){
  const table=granted[name]
  if(!table)return
  const i=table.req.reduce((found,n,i)=>level>=n?i:found,0)
  const values=Object.entries(table.stats).map(([k,ns])=>[k,ns[Math.min(i,ns.length-1)]] as const)
  return {level:i+1,values:new Map(values),id:table.id}
}
const flat:Record<string,[string,number]>={
  'Enemies have an Accuracy Penalty against you based on Distance':['敌人命中衰减',1],
  'Warcries Debilitate Enemies':['战吼施加衰弱',1],
  'Enemies Cannot Leech Life From you while you have a Totem':['有图腾时敌人不能偷取生命',1],
  'Gem Quality grants Socketed Skills an additional effect':['技能额外品质',1],
  '50% more Mana Cost of Skills if you have no Energy Shield':['无盾技能魔力消耗总增%',50],
  '50% less Armour and Evasion Rating':['护甲总增%',-50],
  '40% increased Culling Strike Threshold against Rare or Unique Enemies':['稀有以上终结阈值%',40],
  '15% less maximum Life':['生命上限总增%',-15],
  '15% less maximum Mana':['魔力上限总增%',-15],
  '15% more Maximum Life':['生命上限总增%',15],
  '50% increased effect of Small Passive Skills':['小型天赋效果%',50],
  '50% less Mana Recovery Rate':['魔力回复速度总增%',-50],
  '15% increased Mana Recovery rate':['魔力回复速度%',15],
  '10% less Elemental Damage taken':['元素承伤总增%',-10],
  'Take 30% less Damage':['承伤总增%',-30],
  '40% more Immobilisation buildup':['定身积累总增%',40],
  'Hits against you have 50% more Critical Damage Bonus':['受击暴伤总增%',50],
  'Body Armour grants Hits against you have 100% reduced Critical Damage Bonus':['胸甲减少受暴击伤害加成%',100],
  '25% less Magnitude of Shock you inflict':['感电强度总增%',-25],
  '25% less Magnitude of Chill you inflict':['冰缓强度总增%',-25],
  '10% more Maximum Lightning Damage':['闪电伤害上限总增%',10],
  '50% more Magnitude of Bleeding you inflict':['流血强度总增%',50],
  '30% chance for Lightning Damage with Hits to be Lucky':['闪电幸运几率%',30],
  '20% chance for Damage with Hits to be Lucky':['击中幸运几率%',20],
  '50% reduced bonuses gained from Equipped Focus':['法器加成%',-50],
  '25% increased bonuses gained from Equipped Rings and Amulets':['首饰加成%',25],
  '50% less bonuses gained from Equipped Wand':['法杖加成%',-50],

  'Persistent Buffs have 50% less Reservation':['持续增益保留总降%',50],
  '30% more Reservation Efficiency of Companion Skills':['伙伴保留效能总增%',30],
  '20% less Reservation Efficiency of non-Companion Skills':['非伙伴保留效能总增%',-20],
  '20% more Charm Charges gained':['咒符充能总增%',20],
  'Inevitable Critical Hits':['必然暴击重掷',1],
  'Decimating Strike':['起手削减生命%',17.5],
  'Your Minions are Gigantic':['巨型召唤物总增%',20],
  'You can Break Enemy Armour to below 0':['允许负护甲',1],
  'Every second Slam Skill you use yourself is Ancestrally Boosted':['每次先祖加持猛击间隔',2],
  "Every Third Slam skill that doesn't create Fissures which you use yourself causes 3 additional Aftershocks ahead and to each side of the initial area":['第三次猛击额外余震',3],
  'Convert 100% of maximum Energy Shield to maximum Mana':['护盾转魔力%',100],
  'Mana Costs are Doubled':['魔力费用翻倍',1],
  '60% of Evasion Rating also grants Elemental Damage reduction':['闪避提供元素护甲%',60],
  'Your speed is unaffected by Slows':['免疫减速',1],
  'Immune to Bleeding if Equipped Helmet has higher Armour than Evasion Rating':['头盔护甲优势免流血',1],
  'Immune to Poison if Equipped Helmet has higher Evasion Rating than Armour':['头盔闪避优势免中毒',1],
  'Companions gain added Attack damage equal to 60% of your main hand Weapon\'s damage':['伙伴获得主手伤害%',60],
  'No Inherent loss of Rage':['怒火不流失',1],
  'Regenerate 6% of your maximum Rage per second':['怒火上限再生%',6],
  'Increases and Reductions to Mana Regeneration Rate also apply to Rage Regeneration Rate':['魔力再生效果作用于怒火',1],
  'Skills have +5 to Rage cost':['附加怒火消耗',5],


  'Adaptations have a duration of 5 seconds':['适应持续秒',5],
  'Double Adaptation Effect':['适应效果翻倍',1],
  'Your Chills can Slow targets by up to a maximum of 35%':['冰缓上限%',35],
  'Targets can be affected by two of your Chills at the same time':['冰缓层数上限',2],
  'Fire Spells Convert 100% of Fire Damage to Chaos Damage':['火焰法术转混沌%',100],
  'Chaos Damage from Fire Spells Contributes to Flammability and Ignite Magnitudes':['火法混沌可点燃',1],
  'Ignite inflicted with Fire Spells deals Chaos Damage instead of Fire Damage':['火法混沌点燃',1],
  'Chance to Hit with Attacks can exceed 100%':['命中可超限',1],
  'Gain additional Critical Hit Chance equal to 25% of excess chance to Hit with Attacks':['超额命中提供暴击%',25],
  'Can only use a Normal Body Armour':['仅可普通胸甲',1],
  'Body Armour grants +100% of Armour also applies to Chaos Damage':['胸甲提供混沌护甲%',100],
  'Body Armour grants regenerate 3% of maximum Life per second':['胸甲提供生命再生%',3],
  'Body Armour grants 25% of Physical Damage from Hits taken as Fire Damage':['胸甲承受物理转火焰%',25],
  'Body Armour grants +50% of Armour also applies to Elemental Damage':['胸甲提供元素护甲%',50],
  'Body Armour grants +75% to Fire Resistance':['胸甲提供火焰抗性%',75],
  'Body Armour grants Unaffected by Damaging Ailments':['胸甲免疫伤害型异常',1],
  'Modifiers to Fire Resistance also grant Cold and Lightning Resistance at 50% of their value':['火焰抗性提供冰电抗性%',50],
  'Modifiers to Maximum Fire Resistance also grant Maximum Cold and Lightning Resistance':['火焰上限提供冰电上限',1],
  'Gain 35% Base Chance to Block from Equipped Shield instead of the Shield\'s value':['持盾替代格挡率%',35],
  'You take 15% of damage from Blocked Hits':['格挡剩余承伤%',15],
  'Maximum Block chance is 75%':['固定格挡上限%',75],
  'Maximum Chance to Evade is 50%':['固定闪避上限%',50],
  'Maximum Physical Damage Reduction is 50%':['固定物理减免上限%',50],
  'Defend with 200% of Armour':['护甲防御总增%',100],
  '10% chance to Defend with 200% of Armour':['双倍防御护甲几率%',10],
  'Converts all Evasion Rating to Armour':['闪避转护甲',1],
  'Physical Damage Reduction from Armour is based on your combined Armour and Evasion Rating':['防御护甲附加闪避',1],
  '25% less Evasion Rating':['闪避值总增%',-25],
  'Base Critical Hit Chance for Spells is 15%':['固定法术基础暴击率%',15],
  'Critical Hits ignore non-negative Enemy Monster Elemental Resistances':['暴击忽略非负元素抗性',1],
  'All Damage from Hits Contributes to Shock Chance':['全伤感电',1],
  'Chaos Damage from Hits also Contributes to Flammability and Ignite Magnitudes':['混沌点燃',1],
  'Cold Damage from Hits also Contributes to Flammability and Ignite Magnitudes':['冰霜点燃',1],
  'Chaos Damage from Hits also Contributes to Freeze Buildup':['混沌冻结',1],
  'Chaos Damage from Hits also Contributes to Shock Chance':['混沌感电',1],
  'Lightning damage from Hits does not Contribute to Shock Chance':['闪电不感电',1],
  'Lightning damage from Hits Contributes to Electrocution Buildup':['闪电可触电%',100],
  'Targets you Electrocute are Shocked':['触电同时感电',1],
  '1% increased Damage per 1% Chance to Block':['每格挡率伤害%',1],
  '3% increased Damage with Shield Skills per 2% Chance to Block Attack Damage':['每2格挡率盾牌技能伤害%',3],
  'Increases and Reductions to Projectile Speed also apply to Damage with Bows':['投射物速度提供弓伤害',1],
  'Increases and Reductions to Companion Damage also apply to you':['伙伴伤害作用于自身',1],
  'Warcries do not expend their Cooldown when used':['战吼不消耗冷却',1],
  'Warcries Explode Corpses dealing 25% of their Life as Physical Damage':['战吼灵柩爆炸%',25],
  'When a Banner expires, recover 15% of the Glory required for that Banner':['旗帜结束返还荣耀%',15],
  '25% of Life Loss from Hits is prevented, then that much Life is lost over 4 seconds instead':['击中生命损失延后%',25],
  '4 seconds after being Damaged by an Enemy Hit, take Damage equal to 30% of that Hit\'s Damage':['四秒后追加承伤%',30],
  'Life Flasks also recover Mana':['药剂生命同时回复魔力%',100],
  'Mana Flasks also recover Life':['药剂魔力同时回复生命%',100],
  'Life Flasks applied to you grant Guard for 4 seconds equal to 8% of the Life Recovery they apply':['生命药剂提供防卫%',8],
  'Using a Mana Flask grants Guard equal to 100% of Flask\'s recovery amount for 4 seconds':['魔力药剂提供防卫%',100],
  '40% of Life Flask Recovery applied Instantly when on Low Life':['低血药剂额外瞬回%',40],
  'Recover 10 Mana when you Kill an Enemy with a Critical Hit':['暴击击杀回魔',10],
  'Gain 10 Life on dealing an Opening Blow':['起手打击获得生命',10],
  'Attribute Requirements of Gems can be satisified by your highest Attribute':['最高属性满足技能需求',1],
  'Inherent bonuses gained from Attributes are doubled':['属性固有加成翻倍',1],
  'You have Arcane Surge':['秘术增强常驻',1],
  'Arcane Surge grants more Life Regeneration Rate instead of Mana Regeneration Rate':['秘术增强改为生命再生',1],
  'Gain Tailwind on Skill use':['使用技能顺风',1],
  'Gain 15% of Damage as Extra Cold Damage':['全部额外冰霜%',15],
  'Life Leech recovers based on your Fire damage as well as Physical damage':['火焰生命偷取基底',1],
  'Life Leech recovers based on your Elemental damage as well as Physical damage':['元素生命偷取基底',1],
  'Leech recovers based on Chaos Damage as well as Physical Damage':['混沌偷取基底',1],
  'Attacks gain added Physical damage equal to 15% of their Life Cost':['生命费用提供攻击物理%',15],
  'Fully Broken Armour you inflict also increases Fire Damage Taken from Hits':['破甲提高火焰承伤',1],
  'Fully Broken Armour you inflict increases all Damage Taken from Hits instead':['破甲提高全承伤',1],
  'Break Armour equal to 10% of Hit Damage dealt':['击中破甲比例%',10],
  'Culling Strike':['终结',1],
  'Bleeding you inflict is Aggravated':['恶性流血',1],
  'Base Bleeding Duration is 1 second':['基础流血持续秒数',1],
  'Gain Power Charges instead of Frenzy Charges':['狂怒球改为暴击球',1],
  'Gain Frenzy Charges instead of Endurance Charges':['耐力球改为狂怒球',1],
  'Gain Endurance Charges instead of Power Charges':['暴击球改为耐力球',1],
  'If you would gain a Charge, Allies in your Presence gain that Charge instead':['能量球转给在场友军',1],
  'Gain an Endurance Charge when you Heavy Stun a Rare or Unique Enemy':['重晕稀有以上获得耐力球',1],
  'Gain a Power Charge when you consume an Elemental Infusion':['消耗灌注获得暴击球',1],
  'Quarterstaff Skills that consume Power Charges count as consuming an additional Power Charge':['长杖额外视为消耗暴击球',1],
  'When collecting an Elemental Infusion, gain another different Elemental Infusion':['额外不同灌注',1],
  'Non-Instant Skills with Cooldowns have +1 Cooldown Use':['非瞬发冷却次数',1],
  'Skills which Throw Traps have +1 Cooldown Use':['陷阱冷却次数',1],
  'Projectiles have 50% additional chance to Chain':['投射物额外连锁几率%',50],
  'Arrows Pierce an additional Target':['箭矢额外穿透',1],
  'Fissures Branch an additional time':['裂缝额外分支',1],
  'Final Strikes can be performed twice in succession':['最终打击最大连续次数',2],
  'Hits from your Sand Disks inflict 1 Wind Blade':['沙盘击中施加风刃',1],
  'Gain 4 Valour every 2 seconds while a Rare or Unique monster is in your Presence':['精英在场时每两秒勇气',4],
  'Gain 4 Valour per 10 Glory consumed':['每10荣耀获得勇气',4],
  'Freeze you inflict can be Consumed +1 times before being removed':['额外消耗冻结',1],
  'Freeze you inflict with Hazards can be Consumed an additional time':['危害额外消耗冻结',1],
  'Electrocute you inflict with Hazards can be Consumed an additional time':['危害额外消耗触电',1],
  'Base Maximum Nightguard is 100':['夜卫基础上限',100],
  '+10 to Maximum Nightguard per Level':['每级夜卫上限',10],
  'Nightguard Reservation lasts for 5 seconds':['夜卫保留秒数',5],
  'If you would lose Energy Shield or Life from taking Damage, Reserve that much Nightguard instead if able':['夜卫代承',1],
  'Your Totem Limit is doubled':['图腾上限翻倍',1],
  'Totems reserve 75 Spirit each':['图腾每座保留精魂',75],
  'No Charge requirement for placing Totems':['放置图腾无需能量球',1],
  'Totems die 6 seconds after their Life is reduced to 0':['图腾零生命延迟死亡秒数',6],
  'When you gain Combo, gain an additional Combo':['每次额外连击',1],
  'Gain Combo from all Attack Hits':['攻击击中获得连击',1],
  'Skills can build and retain Combo regardless of Weapon Set':['连击跨组保留',1],
  'Skills lose Combo 20% slower':['连击损失减速%',20],
  '+1 maximum stacks of Puppet Master':['傀儡大师额外上限',1],
  'Regenerate 3 Darkness per second':['每秒黑暗再生',3],
  'Darkness Remnants you create also grant 5 Shadowcloak':['每个黑暗残片暗影斗篷',5],
  'Immune to Corrupted Blood':['免疫腐化之血',1],
  'Immune to Exposure':['免疫曝露',1],
  'Cannot be Light Stunned':['免疫轻晕',1],
  'Deflected Hits cannot inflict Maim on you':['偏转免疫瘫痪',1],
  'Deflected Hits cannot inflict Bleeding on you':['偏转免疫流血',1],
  'Dodge Roll cannot Avoid Damage':['翻滚不可避免伤害',1],
  'Life Leech effects are not removed when Unreserved Life is Filled':['满血保持偷取',1],
  'Life Leech can Overflow maximum Life':['生命偷取可溢出',1],
  'Companions gain your Strength':['伙伴继承力量',1],
  'You can have two Companions of different types':['异种伙伴上限',2],
  'Allies in your Presence have +100 to Accuracy Rating':['友军命中',100],
  'Gain a stack of Jade every second':['每秒获得翡翠',1],
  'Summon 2 additional Infernal Hounds':['额外地狱猎犬',2],
  'Sorcery Ward\'s Barrier can also take Physical and Chaos Damage from Hits':['屏障防御物理混沌',1],
  '• +1 to maximum Runic Ward per 5 Armour and Evasion on Equipped Body Armour':['每5胸甲护闪提供符文防护',1],
  '• +2 to maximum Runic Ward per 5 Energy Shield on Equipped Body Armour':['每5胸甲护盾提供符文防护',2],
  '• Chosen Skill has 100% increased Runic Ward Cost Efficiency and no Reservation':['符文防护消耗效能%',100],
  'Enemies have Maximum Concentration equal to 30% of their Maximum Life':['敌人生命提供专注%',30],
  'Break enemy Concentration on Hit equal to 100% of Damage Dealt':['击中削减专注%',100],
  "Enemies regain 10% of Concentration every second if they haven't lost Concentration in the past 5 seconds":['专注五秒后每秒回复%',10],
  'Remnants you create reappear once, 3 seconds after being collected':['残片重现延迟',3],
  'Gain 1 Killstreak per Power of slain enemies':['击杀每点威力连杀数',1],
  "Gain 1 Reaper's Touch per Power of slain Rare or Unique Enemies":['稀有以上击杀每点威力死神之触',1],
  'Skills fire an additional Projectile':['额外投射物',1],
  'Grenade Skills Fire an additional Projectile':['榴弹额外投射物',1],
  'Fragment Skills fire 1 additional Projectiles':['碎片额外投射物',1],
  'Chains an additional time':['额外连锁次数',1]
}
const conditional:Record<string,[PassiveKey,string,number,number?]>={
  'Totems you place grant Embankment Auras':['embankmentAura','堤防光环',1],
  'Unwithered enemies are Withered for 8 seconds when they enter your Presence':['enteredPresence','进入在场凋零',1],
  'Withered you inflict also increases Chaos Hit Damage Taken':['witheredStacks','凋零混沌击中承伤',5,50],
  'You and your Keeper of the Flame Melee Hits grant the other Flame Training':['flamePractice','攻击全部额外混沌',4,20],
  'Companions deal 10% increased damage per Idol in your Equipment':['idolsEquipped','伙伴伤害',10],
  '2% increased Reservation Efficiency of Skills per Idol in your Equipment':['idolsEquipped','精魂保留效能',2],
  '-4% to all Elemental Resistances per non-Idol Augment in your Equipment':['otherAugments','火焰抗性/冰霜抗性/闪电抗性',-4],
  'Apply 10 Critical Weakness to Enemies when Consuming a Mark on them':['markConsumed','目标暴击弱点',10],
  'Your Totems apply Ravenous on Hit for 8 seconds':['totemFed','贪食偷取总增',100],
  'Enemies you Heavy Stun while Shapeshifted are Intimidated for 6 seconds':['intimidateShift','条件威吓',10],
  'Enemies are Intimidated for 4 seconds when you Immobilise them':['intimidateLock','条件威吓',10],
  'Targets can be affected by two of your Shocks at the same time':['secondShock','第二层感电',100],
  'Gain Guard for 4 seconds equal to 25% of Damage Blocked':['blockedAmount','格挡提供防卫',0.25],
  'Enemies within 2 metres of your Shades are Haunted':['shadeHaunt','幽魂异常总增',10],
  'Bone Spells remove 1 Defiler if able to gain 30% increased Critical Hit Chance':['defilerBone','骨骸暴击率',30],
  'Gain Champion of Theopolis for 8 seconds when you enter a Blood Stance':['bloodChampion','血姿冠军',1],
  'Gain Champion of Sarn for 8 seconds when you enter a Sand Stance':['sandChampion','沙姿冠军',1],
  'When you have both Champion of Sarn and Champion of Theopolis become a Master of the Arena for 20 seconds instead':['arenaMaster','竞技场大师',1],
  'Gain Elemental Archon when your Energy Shield Recharge begins':['shieldRecharging','执政官已获得',1],
  'Gain Elemental Archon after spending 100% of your Maximum Mana':['manaSpentPct','执政官魔力进度',1,100],
  'You have Stolen Sight while a Blinded enemy is in your Presence':['blindedNear','窃取视野',1,1],
  'Grants Sands of Time':['sandsPhase','时之沙',1,20],
  'Take 30% less Damage from Hits while Dodge Rolling':['rollingNow','承伤总增',-30],
  '15% less Damage taken while Surrounded':['surrounded','承伤总增',-15],
  '15% less Damage taken while a single Rare or Unique enemy is in your Presence':['singleElite','承伤总增',-15],
  'Enemies you Mark have 10% reduced Accuracy Rating':['enemyMarked','敌方命中距离惩罚',-10],
  'Enemies you Mark take 10% increased Damage':['enemyMarked','手填敌人承伤',10],
  '80% less amount of Life Leeched while on Full Life':['fullLife','生命偷取总增',-80],
  '40% more Energy Shield Recharge Rate while on Low Energy Shield':['lowShield','护盾充能总增',40],
  'Spells for which this Sacrifice was fully made deal 30% more Damage':['shieldSacrifice','完整献祭法术总增',30],
  'Defend with 120% of Armour against Projectile Attacks':['incomingProjectile','护甲防御总增',20],
  'Defend with 200% of Armour against Critical Hits':['incomingCrit','护甲防御总增',100],
  'Defend with 150% of Armour against Hits from Enemies that are further than 6m away':['far6m','护甲防御总增',50],
  'Defend with 120% of Armour while not on Low Energy Shield':['notLowShield','护甲防御总增',20],
  'Prevent +15% of Damage from Deflected Critical Hits':['incomingCrit','偏转阻挡',15],
  'Hit damage is taken from Mana before Life if your current Mana is higher than your current Life':['manaAboveLife','魔力先于生命',100],
  'Enemies Frozen by you have -8% to Cold Resistance':['enemyFrozen','敌人冰霜抗性',-8],
  'Enemies you Curse have -3% to Chaos Resistance':['enemyCursed','敌人混沌抗性',-3],
  'Hits ignore non-negative Elemental Resistances of Frozen Enemies':['enemyFrozen','忽略非负元素抗性',100],
  'Hits ignore Physical Damage Reduction of Pinned Enemy Monsters':['enemyPinned','忽略物理减免',100],
  'Targets Cursed by you have at least 15% of Life Reserved':['enemyCursed','敌人保留生命',15],
  'Enemies you Curse are Hindered, with 15% reduced Movement Speed':['enemyCursed','敌人移动速度',-15],
  'Enemies you Curse cannot Recharge Energy Shield':['enemyCursed','敌人禁止护盾充能',100],
  'Curses on Enemies Pinned by you do not expire':['enemyPinned','条件永久诅咒',100],
  'Enemies you Mark cannot deal Critical Hits':['enemyMarked','禁止受暴击',100],
  'Enemies Pinned by you cannot deal Critical Hits':['enemyPinned','禁止受暴击',100],
  'Cannot be Critically Hit while Parrying':['parrying','禁止受暴击',100],
  'Enemies near Enemies you Mark are Blinded':['enemyMarked','标记附近敌人致盲',100],
  'Immune to Bleeding while affected by an Archon Buff':['archonActive','条件免疫流血',100],
  'Immune to Freeze and Chill while affected by an Archon Buff':['archonActive','免疫冻结冰缓',100],
  'Immune to Shock while affected by an Archon Buff':['archonActive','免疫感电',100],
  '20% faster start of Energy Shield Recharge while affected by an Archon Buff':['archonActive','护盾充能提前',20],
  'Archon Buffs also grant +20% to all Elemental Resistances':['archonActive','火焰抗性/冰霜抗性/闪电抗性',20],
  'Banners also grant +25% to all Elemental Resistances for affected targets':['bannerPresent','火焰抗性/冰霜抗性/闪电抗性',25],
  'Regenerate 2% of maximum Mana per second if you have collected a Remnant Recently':['remnantRecently','每秒再生魔力上限',2],
  '10% increased Mana Recovery Rate if you\'ve used a Mana Flask in the past 8 seconds':['manaFlask8s','魔力回复速度',10],
  'Regenerate 1% of maximum Life per Second if you\'ve used a Life Flask in the past 10 seconds':['lifeFlask10s','每秒再生生命上限',1],
  'Recover 3% of maximum Life on Kill if you have used a Life Flask in the past 8 seconds':['lifeFlask8s','击败回复生命',3],
  'Gain Onslaught when you use a Flask':['flaskOnslaught','猛攻',100],
  'Gain Onslaught for 8 seconds on Killing Blow with Boosted Skills':['boostedKill','猛攻',100],
  'You have Onslaught while at maximum Satiated':['maxSatiated','猛攻',100],
  'Your Totems grant Onslaught to allies in their Presence if they have been Summoned for 4 seconds':['totemMature','猛攻',100],
  '50% chance to gain Onslaught on Killing Blow with Axes':['axeOnslaught','斧击杀猛攻几率',50],
  'Hits with Empowered Attacks Impale':['attackEmpowered','穿刺几率',100],
  'Ambushing Hits inflict Corrupted Blood equal to 30% of Damage':['ambush','伏击腐化之血',30],
  '40% increased Culling Strike Threshold against Immobilised Enemies':['enemyImmobilised','终结阈值',40],
  'Culling Strike against Enemies you Mark':['enemyMarked','条件终结',100],
  'Culling Strike against Beasts while your Companion is in your Presence':['markedBeast','条件终结',100],
  'Hits that Heavy Stun Enemies have Culling Strike':['unbrokenStrike','条件终结',100],
  '1% increased Magnitude of Poison you inflict per Impale on target':['activeImpales','中毒强度',1],
  '2% increased Magnitude of Curses you inflict on targets per Impale on them up to 20%':['activeImpales','诅咒强度',2,20],
  '15% increased Impale Magnitude per Necrotic Poison on target, up to a maximum of 45%':['necroticPoisons','穿刺强度',15,45],
  '4% increased Impale Magnitude per Impale you have extracted in the past 8 seconds, up to 40%':['impalesRemoved','穿刺强度',4,40],
  '10% increased Poison Duration for each Poison you have inflicted Recently, up to a maximum of 100%':['recentPoisons','中毒持续时间',10,100],
  '20% reduced Life Regeneration Rate of targets per Impale you have Extracted from them in the past 8 seconds':['impalesRemoved','敌人生命再生降低',20,100],
  '1% Increased Blind Effect per Darkness spent in the last 8 seconds up to 30%':['darkness8s','致盲效果',1,30],
  'Enemies Ignited by you permanently take 1% increased Fire Damage for each second they have ever been Ignited by you, up to a maximum of 10%':['enemyIgniteTime','敌人火焰承伤',1,10],
  'Hazards gain 25% Critical Damage Bonus per second while armed, up to 100%':['armedSeconds','危害暴击加成',25,100],
  'Deal up to 40% more Damage to Enemies based on their missing Concentration':['concentrationMissing','伤害总增',0.4,40],
  'Skills gain 1 Glory every 2 seconds for each Rare or Unique monster in your Presence':['rareNear','在场精英每秒荣耀',0.5],
  'Skills gain 1 Glory when you use a Boosted Skill':['boostedUses','加持获得荣耀',1],
  'Fragment Skills fire 3 additional Projectiles if no Fragments have been triggered Recently':['noRecentFragment','碎片条件额外投射物',3],
  'Your next Strike Skill is Vampirically Boosted after using a Life Flask':['flaskStrike','药剂吸血强化',100],
  'The next Attack you use within 4 seconds after Heavy Stunning a Rare or Unique Enemy is Ancestrally Boosted':['meleeEmpowered','先祖加持',100],
  'You cannot be Light Stunned if you\'ve been Stunned Recently':['beenStunned','免疫轻晕',100],
  'Cannot be Light Stunned if you haven\'t been Hit Recently':['notHit','免疫轻晕',100],
  'You are Unaffected by Chill while Dodge Rolling':['rollingNow','翻滚冰缓免除',100],
  'While you are not on Low Mana, you and Allies in your Presence have Unholy Might':['notLowMana','邪恶之力',100],
  'Lightning Damage from Hits against enemies on Shocked Ground Contributes to Electrocution Buildup':['enemyOnShockGround','闪电可触电',100],
  'Exposure you inflict does not expire on Enemies affected by an Elemental Ailment':['enemyAilment','曝露永久',100],
  'Projectiles Pierce enemies with Fully Broken Armour':['broken','破甲穿透',100],
  'Attack Hits Aggravate any Bleeding on targets which is older than 4 seconds':['bleedOld','条件恶性流血',100],
  'Take -150 Physical Damage from Hits while you have Defiler':['playerDefiler','受物理击中减伤值',150],
  'Minions deal 10% increased Damage with Command Skills for each different type of Persistent Minion in your Presence':['recentMinionKinds','召唤生物指令伤害',10],
  'Enemies you Fully Armour Break cannot Regenerate Life':['broken','敌人生命再生降低',100],
  'Enemies you Fully Armour Break are Maimed':['broken','破甲瘫痪',100],
  'Gain 5 Rage on Melee Hit if you\'ve spent a Frenzy Charge Recently':['spentFrenzyRecently','条件近战击中怒火',5],
  'Deflecting grants a Frenzy Charge if you haven\'t Deflected Recently':['notDeflected','偏转获得狂怒球',1]
}

const mixed:Record<string,string>={
  'effect of Arcane Surge on you':'秘术增强效果','Armour Break':'破甲量','Culling Strike Threshold':'终结阈值',
  'Withered Magnitude':'凋零强度','Magnitude of Withered you inflict':'凋零强度','Magnitude of Chill you inflict':'冰缓强度','Chill Duration on Enemies':'冰缓持续时间',
  'Knockback Distance':'击退距离','Stun Recovery':'晕眩恢复','Pin Duration':'禁锢持续时间','Pin Buildup':'禁锢积累',
  'Magnitude of Daze':'恍惚强度','Duration of Elemental Ailments on you':'自身元素异常持续时间',
  'Effect of your Mark Skills':'印记强度','Minion Duration':'召唤生物持续时间','Archon Buff duration':'执政官持续时间',
  'effect of Archon Buffs on you':'执政官效果','Elemental Infusion duration':'元素灌注持续时间',
  'Totem Placement speed':'图腾放置速度','Decay inflicted':'腐化强度','Light Radius':'照亮范围',
  'Magnitude of Ignite on you':'承受点燃强度','damage with Shades':'幽影伤害',
  'Magnitude of Jagged Ground you create':'崎岖地面强度','Effect of Chill on Enemies':'冰缓强度',
  'Area of Effect of Ancestrally Boosted Attacks':'先祖加持攻击范围','Duration of Ailments on you':'自身异常持续时间'
}
const patterns:[RegExp,string][]=[
 [/^(\d+)% increased Cost Efficiency$/,'技能消耗效能%'],
 [/^(\d+)% increased Duration of Elemental Ailments on Enemies$/,'元素异常持续时间%'],
 [/^(\d+)% increased Freeze Duration on Enemies$/,'冻结持续时间%'],
 [/^(\d+)% increased effect of Intimidate$/i,'威吓效果%'],
 [/^(\d+)% increased maximum Runic Ward$/,'符文防护上限%'],
 [/^(\d+)% increased Magnitude of Shock you inflict with Critical Hits$/,'暴击感电强度%'],
 [/^\+(\d+) to Level of all Cold Skills$/,'技能等级:冰霜'],
 [/^(\d+)% increased bonuses gained from Equipped Quiver$/,'箭袋加成%'],
 [/^(\d+)% Surpassing chance for Mace Slam Skills you use yourself to cause an Aftershock$/i,'锤猛击余震几率%'],
 [/^(\d+)% Surpassing chance for Shapeshift Slam Skills you use yourself to cause an Aftershock$/i,'变形猛击余震几率%'],
 [/^(\d+)% Surpassing chance for Slam Skills to cause an Aftershock$/i,'自用猛击余震几率%'],
 [/^Sand Disks have (\d+)% increased Area of Effect$/,'沙盘范围效果%'],
 [/^(\d+)% chance for Lightning Skills to Chain an additional time$/,'闪电额外连锁几率%'],
 [/^(\d+)% increased Spell Damage with Spells that cost Life$/,'耗血法术伤害%'],
 [/^Meta Skills have (\d+)% increased Reservation Efficiency$/,'元技能保留效能%'],
 [/^(\d+)% chance for Projectiles to Pierce Enemies within 3m distance of you$/,'近距穿透几率%'],
 [/^Traps have \+?(\d+)% Surpassing Chance to Rearm$/i,'陷阱重置几率%'],
 [/^Hazards have \+?(\d+)% Surpassing Chance to Rearm$/i,'危害重置几率%'],
 [/^(\d+)% reduced duration of Ailments on you$/i,'自身异常持续缩短%'],
 [/^\+(\d+)% to Quality of all Skills$/,'技能品质'],
 [/^\+(\d+)% Surpassing chance to fire an additional Projectile$/i,'额外投射物几率%'],
 [/^Companions have (\d+)% increased Attack Speed$/,'伙伴攻击速度%'],
 [/^Allies in your Presence have (\d+)% increased Cast Speed$/,'在场友军施法速度%'],
 [/^Charms applied to you have (\d+)% increased Effect$/,'咒符效果%'],
 [/^(\d+)% increased Life Recovery rate$/i,'生命回复速度%'],
 [/^(\d+)% increased Armour Break Duration$/,'破甲持续时间%'],
 [/^Critical Hits Break (\d+)% increased Armour$/,'暴击破甲量%'],
 [/^Allies in your Presence have (\d+)% increased Attack Speed$/,'在场友军攻击速度%'],
 [/^Minions deal (\d+)% increased Damage with Command Skills$/,'召唤生物指令伤害%'],
 [/^(\d+)% increased Parry Damage$/,'招架伤害%'],
 [/^Fragment Skills have (\d+)% increased Area of Effect$/,'碎片范围%'],
 [/^(\d+)% Surpassing Chance for Fissures to Branch an additional time$/i,'额外裂缝分支几率%'],
 [/^Companions gain (\d+)% Damage as Extra Chaos Damage$/,'伙伴额外混沌%'],
 [/^Companions gain (\d+)% Damage as Extra Cold Damage$/,'伙伴额外冰霜%'],
 [/^Projectiles have (\d+)% chance to Chain an additional time from terrain$/,'地形额外连锁几率%'],
 [/^(\d+)% of Damage from Hits is taken from your nearest Totem's Life before you$/,'图腾分摊%'],
 [/^(\d+)% of Damage from Hits is taken from your Damageable Companion's Life before you$/,'伙伴分摊%'],
 [/^(\d+)% of Damage from Hits is taken from your nearest Shade's Life before you$/,'幽影分摊%'],
 [/^Hits against you have (\d+)% reduced Critical Damage Bonus$/,'受暴击伤害加成降低%'],
 [/^(\d+)% Surpassing chance for Slam Skills you use yourself to cause an Aftershock$/i,'自用猛击余震几率%'],
 [/^(\d+)% Surpassing Chance to create an additional Fissure$/i,'额外裂缝几率%'],
 [/^\+?(\d+)% Surpassing chance to Pierce a target$/i,'穿透几率%'],
 [/^(\d+)% Chance to build an additional Combo on Hit$/i,'额外连击几率%'],
 [/^Break (\d+)% increased Armour$/,'破甲量%'],
 [/^Ancestrally Boosted Attacks deal (\d+)% increased Damage$/,'先祖加持攻击伤害%'],
 [/^Companions deal (\d+)% increased Damage$/,'伙伴伤害%'],
 [/^Companions have (\d+)% increased Area of Effect$/,'伙伴范围%'],
 [/^Meta Skills gain (\d+)% increased Energy$/,'元技能能量%'],
 [/^Debuffs on you expire (\d+)% faster$/,'自身减益消减加速%'],
 [/^Debuffs you inflict have (\d+)% increased Slow Magnitude$/,'减速强度%'],
 [/^Minions Revive (\d+)% faster$/,'召唤生物复活加速%'],
 [/^Remnants can be collected from (\d+)% further away$/,'残片收集距离%'],
 [/^Remnants you create have (\d+)% increased effect$/,'残片效果%'],
 [/^Allies in your Presence deal (\d+)% increased Damage$/,'在场友军伤害%'],
 [/^(\d+)% chance for Spell Skills to fire 2 additional Projectiles$/i,'法术双额外投射物几率%'],
 [/^Bow Attacks have \+?(\d+)% Surpassing chance to fire an additional Projectile$/i,'弓额外投射物几率%'],
 [/^Repeatable Attacks have (\d+)% chance to Repeat an additional time$/,'可重复攻击额外重复几率%'],
 [/^(\d+)% increased Effect of Arcane Surge on you per ten percent missing Mana$/,'每损失10魔力秘术增强效果%'],
 [/^(\d+)% increased Magnitude of Unholy Might Buffs you grant per 100 maximum Mana$/,'每百魔力邪恶之力强度%'],
 [/^\+(\d+) to Spirit for each of your empty Charm slots$/,'每个空咒符槽精魂'],
 [/^(\d+)% of Physical Damage prevented Recouped as Energy Shield per monster Power$/,'每点威力阻挡物理吸纳为护盾%'],
 [/^(\d+)% increased Life Recovery rate per 5% missing Unreserved Life$/,'每损失5生命回复速度%'],
 [/^(\d+)% increased damage with Shades$/i,'幽影伤害%']
]
type Context={main?:{category:string},off?:{category:string}}
export function expandedModifier(id:number,name:string,line:string,add:Add,conditions:PassiveEffect[],w?:Context){
  const cond=(key:PassiveKey,stat:string,value:number,cap?:number)=>conditions.push({id,name,key,stat,value,cap})
  if(Object.hasOwn(flat,line)){
    add(...flat[line])
    if(line.startsWith('If you would lose Energy Shield'))cond('nightguardReady','夜卫可用',100)


    if(line==='50% less Armour and Evasion Rating')add('闪避值总增%',-50)
    if(line==='Warcries Debilitate Enemies'){cond('warcryActive','衰弱敌人减伤',10);cond('warcryActive','敌人移动速度',-20)}
    if(line.startsWith('Enemies Cannot Leech'))cond('totem','敌人禁止偷取',100)
    if(line==='Gain Tailwind on Skill use'){
      cond('tailwindStacks','移动速度',1,10);cond('tailwindStacks','技能速度',2,20)
      cond('tailwindStacks','闪避值',10,100);cond('tailwindStacks','偏转阻挡',1,10)
    }
    if(line==='You take 15% of damage from Blocked Hits')add('格挡未完全阻挡',1)
    if(line==='Recover 10 Mana when you Kill an Enemy with a Critical Hit')cond('killsCrit','暴击击杀计数',1)
    if(line==='Warcries Explode Corpses dealing 25% of their Life as Physical Damage'){
      cond('nearbyCorpses','战吼灵柩数',1);cond('corpseLife','战吼灵柩生命',1)
    }
    return true
  }
  if(Object.hasOwn(conditional,line)){
    cond(...conditional[line])
    if(line==='Grants Sands of Time')add('时之沙周期',20)
    return true
  }
  const level=line.match(/^\+(\d+) to Level of all Skills with a (Strength|Dexterity|Intelligence) requirement$/)
  if(level){add('需求技能等级:'+level[2],Number(level[1]));return true}
  if(line==='20% less Attributes'){for(const a of ['力量','敏捷','智慧'])add(a+'总增%',-20);return true}
  const mana=line.match(/^(\d+)% increased Mana Cost Efficiency while on Low Mana$/)
  if(mana){cond('lowMana','魔力消耗效能',+mana[1]);return true}
  const pool=line.match(/^(Minions|Companions|Shades|Offerings) have (\d+)% increased maximum Life$/i)
  const totem=line.match(/^(\d+)% increased Totem Life$/)
  if(pool||totem){
    const actor=pool?pool[1]:'Totems'
    const targets:Record<string,[PassiveKey,string]>={Minions:['minionBaseLife','召唤生物'],Companions:['companionBaseLife','伙伴'],Shades:['shadeBaseLife','幽影'],Offerings:['offeringBaseLife','奉献'],Totems:['totemBaseLife','图腾']}
    const [k,cn]=targets[actor]
    add(cn+'生命上限%',Number(pool?.[2]??totem![1]))
    cond(k,cn+'基准生命',1)
    return true
  }
  const open=line.match(/^Opening Blows have (\d+)% increased Critical Damage Bonus$/)
  if(open){cond('openingBlow','攻击暴击伤害加成',+open[1]);return true}
  const mobile=line.match(/^Projectile Attacks have a (\d+)% chance to fire two additional Projectiles while moving$/)
  if(mobile){cond('playerMoving','移动攻击额外投射物几率',+mobile[1]);return true}
  const penalty=line.match(/^(\d+)% reduced Movement Speed Penalty while (Readied|Blocking)$/)
  if(penalty){cond(penalty[2]==='Readied'?'readyForMove':'activeBlock','移动施放惩罚',-Number(penalty[1]));return true}
  const companion=line.match(/^(\d+)% increased Life Recovery Rate while your Companion is in your Presence$/)
  if(companion){cond('companionNear','生命回复速度',+companion[1]);return true}
  const broken=line.match(/^Hits Break (\d+)% increased Armour on targets with Ailments$/)
  if(broken){cond('enemyAilment','破甲量',+broken[1]);return true}
  const rage=line.match(/^\+(\d+) to maximum Rage while Shapeshifted$/)
  if(rage){cond('shapeshifted','怒火额外上限',+rage[1]);return true}
  if(line.startsWith('Adapt to the highest Elemental Damage')){
    cond('fireAdapt','火焰适应',1,3);cond('coldAdapt','冰霜适应',1,3);cond('lightningAdapt','闪电适应',1,3)
    return true
  }
  if(line.startsWith('10% less Damage taken of each Elemental')){add('适应每层减伤%',10);return true}
  if(line.startsWith('5% Surpassing chance per monster Power for Freeze')){add('每点威力额外消耗冻结几率%',5);return true}
  if(id===54425){
    if(line.startsWith('Increases'))add('药剂受魔力再生影响',1)
    return true
  }
  if(id===12822){cond('projectile8s','条件近战打击距离',0.4);return true}
  if(id===29881){if(line.startsWith('Gain Arcane'))conditions.push({id,name,key:'animalSeconds',stat:'人形秘术增强',value:1,min:8});return true}
  if(id===49363&&/^(Storm and Plant Spells:|• )/.test(line)){
    if(line.startsWith('Storm'))add('风暴植物法术',1)
    return true
  }
  if(line.startsWith('Grants Skill: ')){
    const skill=line.slice(14)
    if(!Object.hasOwn(granted,skill)&&skill!=="Queen's Procession")return false
    add('授予技能·'+skill,1)
    if(skill==='Sorcery Ward')cond('wardActive','巫术屏障',100)
    return true
  }
  const mod=line.match(/^(\d+)% (increased|reduced) (.+)$/)
  if(mod&&Object.hasOwn(mixed,mod[3])){add(mixed[mod[3]]+'%',+mod[1]*(mod[2]==='reduced'?-1:1));return true}
  const armour=line.match(/^Body Armour grants (\d+)% increased (Spirit|Strength|maximum Life|Thorns damage|Glory generation)$/)
  if(armour){
    const keys:Record<string,string>={Spirit:'精魂',Strength:'力量','maximum Life':'生命上限','Thorns damage':'荆棘伤害','Glory generation':'荣耀产生速度'}
    add('胸甲词条'+keys[armour[2]]+'%',+armour[1]);return true
  }
  for(const [regex,key] of patterns){
    const m=line.match(regex)
    if(!m)continue
    add(key,+m[1])
    if(key==='地形额外连锁几率%')cond('onTerrain','地形连锁',+m[1])
    if(key==='受暴击伤害加成降低%')cond('incomingCrit','承受暴击',100)
    if(key==='图腾分摊%')cond('percentTotemLife','图腾可分摊',1,100)
    if(key==='伙伴分摊%')cond('percentCompanionLife','伙伴可分摊',1,100)
    if(key==='幽影分摊%')cond('percentShadeLife','幽影可分摊',1,100)
    if(key==='每损失10魔力秘术增强效果%')cond('manaMissingPct','损失魔力比例',1,100)
    if(key==='每损失5生命回复速度%')cond('lifeMissingPct','损失生命比例',1,100)
    if(key==='秘术增强效果%')cond('arcaneSurge','秘术增强激活',100)
    if(key.startsWith('先祖加持'))cond('ancestralBoost','先祖加持',100)
    return true
  }
  if(line==='Bow Attacks have Culling Strike'&&w?.main?.category.includes('弓')&&!w.main.category.includes('弩')){add('弓终结',1);return true}

  if(line==='Hits against you have 50% reduced Critical Damage Bonus while you have a Totem'){cond('totem','受暴击伤害加成降低',50);return true}
  if(line==='You cannot Recover Energy Shield from Regeneration'){add('无法再生护盾',1);return true}
  if(line==='You cannot Recover Energy Shield to above Armour'){add('护甲限制护盾回复',1);return true}
  if(line==='Excess Life Recovery from Regeneration is applied to Energy Shield'){add('生命再生溢出给护盾',1);return true}
  if(line==='-1 second to Energy Shield Recharge Delay when you enter Stealth'){cond('inStealthEntry','潜行提前充能',1);return true}
  if(line==='-0.2 seconds to current Energy Shield Recharge delay per Combo expended when using Skills'){cond('comboConsumed','连击提前充能',0.2);return true}
  if(line==='5% of Physical Damage from Hits taken as Damage of a Random Element'){add('物理受击随机转元素%',5);return true}
  if(line==='+15 maximum Rage if you\'ve used a Skill that Requires Glory in the past 20 seconds'){cond('glory20s','怒火额外上限',15);return true}
  if(line==='Regenerate 1 Rage per second per 4 Rage spent Recently'){cond('rageSpent','近期消耗怒火',1);return true}
  if(line==='+1% to Maximum Resistances of each Elemental Damage Type you have been Hit with Recently'){
    cond('hitByFire','火焰抗性上限',1);cond('hitByCold','冰霜抗性上限',1);cond('hitByLightning','闪电抗性上限',1);return true
  }
  if(id===42416&&line.startsWith('Projectiles deal')){add(line.startsWith('Projectiles deal 20%')?'近距投射物总增%':'远距投射物总增%',20);return true}
  if(line==='Enemies in your Presence have Exposure'){add('在场敌人曝露',1);return true}
  if(line==='Enemies in your Presence are Slowed by 20%'){add('在场敌人减速%',20);return true}
  if(line==='Your Hits are Crushing Blows'){add('碾压之击',1);return true}
  return false
}

type State=import('./battleRules.ts').Conditions
// Build the conditional delta from an unbuffed profile. Keep exclusive buffs
// binary and cumulative effects additive. All percentages use the same keys
// that the character, hit and movement calculations consume.
export function conditionalBonuses(p:Profile,c:State,delta:Map<string,number>){
  const s=p.skillStats
  const v=(key:string)=>s.get(key)??0
  const add=(k:string,n:number)=>{if(n)delta.set(k,(delta.get(k)??0)+n)}
  if(delta.get('猛攻')||delta.get('斧击杀猛攻几率')&&p.hands.main?.category.includes('斧')){
    add('技能速度',20);add('移动速度',10)
  }
  for(const [actor,pct] of [['图腾',c.percentTotemLife],['幽影',c.percentShadeLife],['伙伴',c.percentCompanionLife]] as const){
    if(delta.has(actor+'可分摊'))delta.set(actor+'可分摊',pct)
  }
  for(const [key,actor] of [['totemBaseLife','图腾'],['shadeBaseLife','幽影'],['minionBaseLife','召唤生物'],['companionBaseLife','伙伴'],['offeringBaseLife','奉献']] as const){
    if(!delta.has(actor+'基准生命'))continue
    // Multiple life nodes reference the same input pool, never sum it.
    const summon=actor==='伙伴'||actor==='召唤生物'
    const inc=v(actor+'生命上限%')+(actor==='伙伴'?v('召唤生物生命上限%'):0)
    delta.set(actor+'基准生命',c[key])
    add(actor+'实际生命',Math.floor((c[key]+(summon?v('召唤生物固定生命'):0))*(1+inc/100)*(summon?1+v('巨型召唤物总增%')/100:1)))
  }
  const trap=delta.get('陷阱强化顺序')
  if(trap===1)add('陷阱伤害',50)
  if(trap===2)add('陷阱定身积累',50)
  if(trap===3)add('陷阱非伤害异常强度',50)
  add('陷阱幸运几率',[0,11,33,66][delta.get('陷阱幸运顺序')??0]??0)
  add('陷阱重置几率',[0,10,20,40][delta.get('陷阱重置顺序')??0]??0)
  if(delta.get('堤防光环')){
    const inUse=(id:string)=>p.loadout.groups.some(g=>g.id===id&&g.enabled)
    if(inUse('ArtilleryBallistaPlayer'))add('技能速度',20)
    if(inUse('SiegeBallistaPlayer')&&(c.enemyFrozen||c.enemyPinned||c.electrocuted))add('伤害总增',25)
    if(inUse('ShockwaveTotemPlayer'))add('范围效果',30)
    if(inUse('AncestralWarriorTotemPlayer'))add('荣耀产生速度',40)
    if(inUse('DarkEffigyPlayer'))add('持续伤害',40)
    if(inUse('SummonMetaTotemSpellTotemPlayer'))add('暴击率',50)
  }
  const wither=Math.max(delta.get('进入在场凋零')??0,Math.min(10,c.witheredStacks))
  if(wither&&(delta.has('进入在场凋零')||delta.has('凋零混沌击中承伤')||v('凋零强度%'))){
    const amp=wither*5*(1+v('凋零强度%')/100)
    add('凋零持续承伤',amp)
    if(delta.has('凋零混沌击中承伤'))delta.set('凋零混沌击中承伤',amp)
  }
  if(v('时之沙周期')){
    const t=Math.abs(10-Math.min(20,c.sandsPhase))/10
    add('技能速度',1+59*t);add('范围效果',60-59*t)
  }
  if(delta.get('窃取视野')){
    const mult=1+(v('致盲效果%')+(delta.get('致盲效果')??0))/100
    add('暴击率',30*mult);add('窃取视野命中总增',20*mult);add('闪避值总增',20*mult)
  }
  const master=delta.get('竞技场大师')
  if(master||delta.get('沙姿冠军')){add('技能速度',master?15:10);add('闪避值',30)}
  if(master||delta.get('血姿冠军')){add('流血加速',master?15:10);add('护甲',30)}
  if(delta.get('执政官已获得')||delta.get('执政官魔力进度')===100){
    add('元素执政官',100+v('执政官效果%'))
  }
  const surge=delta.get('人形秘术增强')||v('秘术增强常驻')||c.arcaneSurge&&(v('秘术增强效果%')||v('秘术增强改为生命再生')||v('每损失10魔力秘术增强效果%'))
  if(surge){
    const factor=1+(v('秘术增强效果%')+Math.floor(Math.min(100,c.manaMissingPct)/10)*v('每损失10魔力秘术增强效果%'))/100
    add('施法速度',15*factor)
    const k=v('秘术增强改为生命再生')?'生命再生速度总增':'魔力再生速度总增'
    add(k,20*factor*(1+(delta.get(k)??0)/100))
  }
  if(delta.get('邪恶之力')){
    const mana=p.rows.find(r=>r.name==='魔力上限')!.value
    add('全部额外混沌',30*(1+Math.floor(mana/100)*v('每百魔力邪恶之力强度%')/100))
  }
  if(v('每损失5生命回复速度%'))add('生命回复速度',Math.floor(Math.min(100,c.lifeMissingPct)/5)*v('每损失5生命回复速度%'))
  if(v('每点威力阻挡物理吸纳为护盾%'))add('阻挡物理吸纳为护盾',v('每点威力阻挡物理吸纳为护盾%')*monsterPower(c))
  if(v('敌人命中衰减'))add('敌方命中距离惩罚',-90*Math.min(1,Math.max(0,(c.distance-2)/7)))
  const far=Math.min(1,Math.max(0,(c.distance-3.5)/3.5))
  add('投射物距离总增',v('远距投射物总增%')*far+v('近距投射物总增%')*(1-far))
  add('箭矢暴击伤害',v('箭矢七米暴击伤害%')*Math.min(1,c.distance/7))
  if(c.incomingCrit){
    add('承受暴击',100)
    if(!v('禁止受暴击加成')&&!delta.has('禁止受暴击'))
      add('受击额外暴击伤害',Math.max(0,c.critIncomingBonus)*(1+v('受击暴伤总增%')/100)*(1-Math.min(100,v('受暴击伤害加成降低%')+(delta.get('受暴击伤害加成降低')??0))/100))
  }
  if(v('当前护盾提供物理护甲%')&&c.fullShield)add('护盾提供防御护甲',v('当前护盾提供物理护甲%'))
  if(c.critIncomingBonus&&c.incomingCrit&&delta.has('禁止受暴击'))delta.set('受击额外暴击伤害',0)
}
export const hasSceneScaling=(s:ReadonlyMap<string,number>)=>s.has('凋零强度%')||s.has('秘术增强效果%')||s.has('每损失10魔力秘术增强效果%')||
  s.has('敌人命中衰减')||s.has('每点威力额外消耗冻结几率%')||s.has('时之沙周期')||s.has('秘术增强常驻')||s.has('每点威力阻挡物理吸纳为护盾%')||
  s.has('近距投射物总增%')||s.has('远距投射物总增%')||s.has('箭矢七米暴击伤害%')||s.has('当前护盾提供物理护甲%')||s.has('秘术增强改为生命再生')
export function expandedMetrics(p:Profile,add:(key:string,n:number,unit?:string)=>unknown){
  const get=(k:string)=>p.skillStats.get(k)??0
  const row=(k:string)=>p.rows.find(x=>x.name===k)?.value??0
  const level=p.loadout.level
  for(const key of p.skillStats.keys())if(key.startsWith('授予技能·')){
    const name=key.slice(5),skill=grantParams(name,level)
    if(!skill){
      if(name==="Queen's Procession"){
        add('女王冲锋 · 奔跑时每秒击中次数',(1+get('冷却回复速度%')/100)/0.3)
        add('女王冲锋 · 范围半径',3,' 米')
      }
      continue
    }
    const label=name+' · '
    add(label+'可用等级（估计）',skill.level)
    for(const [key,value] of skill.values)if(value)add(label+key,value)
    if(name==='Sorcery Ward')add('巫术屏障可承受伤害',Math.min(5000,Math.floor((row('护甲')+row('闪避值'))*0.3)))
    if(name==='Manifest Weapon'||name==='Ancestral Spirits'){
      add(label+'召唤物力量增伤',row('力量'),'%')
      add(label+'召唤物敏捷攻速',Math.floor(row('敏捷')/3),'%')
    }
    if(name==='Into the Breach')add('每 100 点火焰基数的基础偷取量',20)
    if(name==='Summon Infernal Hound')add('地狱猎犬数量',1+get('额外地狱猎犬'))
    if(name==='Pyromantic Pact')add('满魔时非引导法术额外火焰',4*Math.floor(row('魔力上限')/100),'%')
  }
  const addIf=(k:string,n:number,unit='')=>{if(n)add(k,n,unit)}
  addIf('敌人无法偷取生命',get('敌人禁止偷取%'),'%')
  addIf('进入在场后敌人持续伤害承伤',get('凋零持续承伤%'),'%')
  addIf('基石中范围可直连未点天赋',get('基石中范围可直连未点天赋'))
  addIf('可解锁先知天赋数量',get('可解锁先知天赋数量'))
  addIf('额外职业起点',get('开启女术士起点')+get('开启战士起点'))
  for(const g of p.loadout.groups){
    const extra=extraQuality(g,p.skillStats)
    if(extra)for(const [k,v] of Object.entries(extra))add(g.id+' · 额外品质 · '+k,v*effectiveQuality(g,p.skillStats))
  }
  for(const actor of ['图腾','伙伴','召唤生物','幽影','奉献']){
    addIf(actor+'生命增幅',get(actor+'生命上限%'),'%')
    addIf(actor+'实际生命',get(actor+'实际生命%'))
  }
  addIf('陷阱单次期望重置',get('陷阱重置几率%')/100)
  addIf('危害单次期望重置',get('危害重置几率%')/100)
  addIf('冲刺免疫重晕',get('免疫重晕%'),'%')
  addIf('4 秒凋零施加几率',Math.min(100,get('击中凋零几率%')),'%')
  addIf('自身异常持续时间比例',get('自身异常持续缩短%')?Math.max(0,100-get('自身异常持续缩短%')):0,'%')
  addIf('条件近战打击距离',get('条件近战打击距离%'),' 米')
  addIf('每次冻结额外可消耗期望次数',get('每点威力额外消耗冻结几率%')*(p.passiveState?monsterPower(p.passiveState.c):1)/100)
  addIf('吸收格挡伤害获得的防卫',get('格挡提供防卫%'))
  addIf('适应持续时间',get('适应持续秒'),' 秒')
  addIf('每层同属性适应减伤',get('适应每层减伤%')*(1+get('适应效果翻倍')),'%')
  addIf('最大叠加冰缓减速',get('冰缓层数上限')*get('冰缓上限%'),'%')
  addIf('敌人负护甲下限（相对基础护甲）',get('允许负护甲')?-100:0,'%')
  addIf('裂缝平均额外分支',get('额外裂缝分支几率%')/100)
  addIf('第三次非裂缝猛击额外余震数',get('第三次猛击额外余震'))
  addIf('每次技能额外怒火费用',get('附加怒火消耗'))
  addIf('符文防护上限',get('符文防护上限')*(1+get('符文防护上限%')/100))
  addIf('小型天赋效果增幅',get('小型天赋效果%'),'%')
  addIf('单层冰缓强度倍率',get('冰缓强度总增%')?100+get('冰缓强度总增%'):0,'%')
  addIf('冻结持续时间倍率',get('冻结持续时间%')?100+get('冻结持续时间%'):0,'%')
  addIf('符文防护技能保留减免',Math.min(100,get('符文防护消耗效能%')),'%')
  addIf('夜卫上限',get('夜卫基础上限')+level*get('每级夜卫上限'))
  addIf('夜卫保留时长',get('夜卫保留秒数'),' 秒')
  addIf('单次击中削减的护甲比例',get('击中破甲比例%')*(1+get('破甲量%')/100),'%')
  addIf('按基础 100 护甲破坏量换算',get('破甲量%')?100+get('破甲量%'):0)
  addIf('生命再生满血溢出至护盾（每秒）',get('生命再生溢出给护盾')&&!get('无法再生护盾')?p.regen:0)
  addIf('护盾回复上限',get('护甲限制护盾回复')?Math.min(row('能量护盾上限'),row('护甲')):0)
  addIf('每次起手打击获得生命',get('起手打击获得生命'))
  addIf('每个空咒符槽的精魂',get('每个空咒符槽精魂'))
  addIf('在场友军固定命中',get('友军命中'))
  addIf('伙伴继承力量',get('伙伴继承力量')?row('力量'):0)
  addIf('每次连击获得期望额外数量',get('每次额外连击')+get('额外连击几率%')/100)
  addIf('近战每次击中期望额外重复',get('可重复攻击额外重复几率%')/100)
  addIf('旗帜结束后返还荣耀比例',get('旗帜结束返还荣耀%'),'%')
  addIf('破甲后瘫痪几率',get('破甲瘫痪%'),'%')
  addIf('消耗一次灌注获得暴击球',get('消耗灌注获得暴击球'))
  addIf('每次消耗暴击球长杖额外计数',get('长杖额外视为消耗暴击球'))
  addIf('本次偏转获得狂怒球',get('偏转获得狂怒球%'))
  addIf('每次重晕稀有以上敌人获得耐力球',get('重晕稀有以上获得耐力球'))
  addIf('图腾精魂可支持上限（不含图腾数量限制）',get('图腾每座保留精魂')?Math.floor(Math.max(0,p.spirit.left)/get('图腾每座保留精魂')):0)
  addIf('每 10 秒获得翡翠',get('每秒获得翡翠')*10)
  addIf('精英在场 10 秒获得勇气',5*get('精英在场时每两秒勇气'))
  addIf('10 秒内再生黑暗',get('每秒黑暗再生')*10)
  addIf('每次普通击杀连杀数',get('击杀每点威力连杀数'))
  addIf('消耗 10 荣耀获得的勇气',get('每10荣耀获得勇气'))
  addIf('每次溅射目标群的额外风刃',get('沙盘击中施加风刃'))
  addIf('每次新生成裂缝的额外分支',get('裂缝额外分支'))
  addIf('每次创建裂缝的额外期望数',get('额外裂缝几率%')/100)
  addIf('每次消耗冻结额外次数',get('额外消耗冻结'))
  addIf('危害额外消耗冻结次数',get('危害额外消耗冻结'))
  addIf('危害额外消耗触电次数',get('危害额外消耗触电'))
  addIf('每100基础余量减速后的连击耗时',get('连击损失减速%')?100*(1+get('连击损失减速%')/100):0)
  addIf('每点威力阻挡物理吸纳为护盾',get('每点威力阻挡物理吸纳为护盾%'),'%')
  addIf('每 100 点基础受击的后续损失',get('四秒后追加承伤%'))
  addIf('额外灌注数量',get('额外不同灌注'))
  addIf('消耗怒火后每秒怒火再生',Math.floor(get('近期消耗怒火%')/4))
  addIf('每 100 最大生命提供的专注',get('敌人生命提供专注%'))
  addIf('每 100 击中伤害削减的专注',get('击中削减专注%'))
  addIf('专注空槽恢复满所需秒数',get('专注五秒后每秒回复%')?5+100/get('专注五秒后每秒回复%'):0)
  for(const k of ['冰缓强度','禁锢积累','禁锢持续时间','恍惚强度','减速强度','印记强度','召唤生物持续时间','执政官持续时间','执政官效果','冰缓持续时间','光照范围','照亮范围','残片效果','残片收集距离','图腾放置速度','元技能能量','额外裂缝几率','击退距离','腐化强度','元素灌注持续时间','承受点燃强度','崎岖地面强度','伙伴伤害','伙伴范围','自身异常持续时间','自身元素异常持续时间','敌人移动速度']){
    if(get(k+'%'))add(k+'倍率',Math.max(0,100+get(k+'%')),'%')
  }
  for(const k of ['自身减益消减加速','晕眩恢复','召唤生物复活加速'])if(get(k+'%'))add(k+'后耗时',10000/(100+get(k+'%')),'%')
  for(const k of ['免疫流血','免疫中毒','免疫腐化之血','免疫曝露','免疫伤害型异常','免疫冰缓','偏转免疫流血','偏转免疫瘫痪','免疫点燃','翻滚不可避免伤害','满血保持偷取','生命偷取可溢出','连击跨组保留','图腾零生命延迟死亡秒数','异种伙伴上限','最终打击最大连续次数','图腾上限翻倍','放置图腾无需能量球','攻击击中获得连击','战斗传统解锁','护盾保留秒数','残片重现延迟','每个黑暗残片暗影斗篷','傀儡大师额外上限','免疫轻晕','免疫感电','免疫冻结冰缓','条件永久诅咒','标记附近敌人致盲','敌人禁止护盾充能','曝露永久','敌人生命再生降低','翻滚冰缓免除','在场敌人减速','额外投射物','榴弹额外投射物','碎片额外投射物','箭矢额外穿透','穿透几率','破甲穿透','非瞬发冷却次数','陷阱冷却次数']){
    addIf(k,get(k)||get(k+'%'),get(k+'%')?'%':'')
  }
}
