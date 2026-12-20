// Shared anonymized inputs for client-panel regression and the offline comparison report.
import {parseItem} from '../src/parser.ts'
import {character} from '../src/character.ts'
import {emptyRoute} from '../src/passives.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {decode,encode} from '../src/plans.ts'
import {defaults,ids} from '../src/battleRules.ts'
import {battle} from '../src/battle.ts'
import {incendiary,oil,rapid} from '../src/crossbow.ts'
import {makeStep} from '../src/comboSteps.ts'
import {simulateCombo} from '../src/combo.ts'

const item=(type,lines)=>parseItem('物品类别: '+type+'\n稀有度: 普通\n样本\n--------\n'+lines.join('\n'))
function example(){
  const main=item('单手剑',['物理伤害: 11-16 (augmented)','元素伤害: 4-9, 1-17','暴击率: 5.65%','每秒攻击次数: 1.59',
    '需求：等级 6，力量 8，敏捷 9','{ 显式词缀 }','附加 1 - 17 闪电伤害','附加 2 - 4 物理伤害','附加 4 - 9 火焰伤害',
    '攻击速度提高 6%','造成的晕眩积蓄值提高 21%','暴击率提高 13%'])
  const off=item('单手剑',['物理伤害: 10-17','火焰伤害: 13-29','暴击率: 5.55%','每秒攻击次数: 1.45','{ 显式词缀 }',
    '附加 13 - 29 火焰伤害','暴击率提高 11%','{ 基底词缀 }','被招架减益额外持续 +1 秒'])
  const gloves=item('手套',['护甲: 24','能量护盾: 12','{ 显式词缀 }','+11 护甲','+6 能量护盾上限',
    '攻击附加 1 - 10 基础闪电伤害','物品稀有度提高 6%','所有近战技能等级 +1','暴击率提高 12%'])
  const ring=item('戒指',['{ 显式词缀 }','攻击附加 1 - 3 物理伤害'])
  const route={...emptyRoute(),ids:[2455,4377,8092,11916,13081,28370,41210,43578,44605,45488,
    47893,48588,49657,50273,50609,57774,59028,59915,63526],choices:{28370:1,49657:1,63526:1}}
  const g={...link(skills.get('ChargedSlashPlayer')),level:5,supports:['SupportAddedLightningDamagePlayer','SupportElementalArmamentPlayer']}
  const plan={name:'双持样本',route,skills:{...emptyLoadout(),level:16,groups:[g]},gear:{主手:0,副手:1,手套:2,左戒:3}}
  return {items:[main,off,gloves,ring],active:0,plans:[plan]}
}

function panelExample(){
  const lib=example()
  const necklace=item('项链',['{ 显式词缀 }','+17 敏捷','+54 命中值','物品稀有度提高 10%'])
  lib.plans[0].gear.项链=lib.items.push(necklace)-1
  lib.plans[0].gear.头盔=lib.items.push(item('头盔',['{ 显式词缀 }','物品稀有度提高 18%']))-1
  lib.plans[0].gear.鞋子=lib.items.push(item('鞋子',['{ 显式词缀 }','移动速度提高 15%']))-1
  lib.plans[0].gear.胸甲=lib.items.push(item('护甲',['护甲: 83','需求: 力量 10']))-1
  const groups=lib.plans[0].skills.groups
  groups.push(link(skills.get('ChannelledBloodiedBladePlayer')),{...link(skills.get('EarthrendPlayer')),level:3})
  return lib
}

function uniqueExample(){
  const lib=panelExample()
  lib.items[0]=parseItem(`物品类别: 单手剑
稀有度: 传奇
赤红短刃
短剑
--------
物理伤害: 22-33 (augmented)
闪电伤害: 1-10 (lightning)
暴击率: 10.00% (augmented)
每秒攻击次数: 1.71 (augmented)
--------
插槽: S
--------
物品等级: 8
--------
附加 1 - 10 闪电伤害 (rune)
--------
{ 传奇属性 — 伤害, 物理, 攻击 }
附加 16 (13-16) - 24 (21-24) 物理伤害
{ 传奇属性 — 攻击, 暴击 }
暴击几率 +5%
{ 传奇属性 — 攻击, 速度 }
攻击速度提高 10%
{ 传奇属性 }
若你在过去 20 秒内曾达到低血，则仍被视为处于低血
{ 传奇属性 — 伤害 }
伤害在低血时提高 100%
--------
“第一行
第二行”
— 署名`)
  return decode(encode(lib))
}

function sandExample(){
  const main=item('单手剑',['物理伤害: 22-33','闪电伤害: 1-10','暴击率: 10%','每秒攻击次数: 1.71'])
  const off=item('单手剑',['物理伤害: 18-31','火焰伤害: 13-29','暴击率: 5.55%','每秒攻击次数: 1.45'])
  const ring=item('戒指',['{ 显式词缀 }','攻击附加 3 - 9 物理伤害','攻击附加 19 - 34 火焰伤害','攻击附加 1 - 20 闪电伤害'])
  const amulet=parseItem(['物品类别: 项链','稀有度: 传奇','恩吉尔的和谐','碧蓝项链','--------',
    '{ 传奇属性 — 暴击 }','暴击率提高 107 (100-200)%','{ 传奇属性 — 伤害, 暴击 }','你没有暴击伤害加成 — 数值不可调整'].join('\n'))
  const sand={...link(skills.get(ids.sand)),level:9,supports:['SupportRapidAttacksPlayer','SupportRagePlayer']}
  const plan={name:'双剑',gear:{主手:0,副手:1,左戒:2,项链:3},skills:{...emptyLoadout(),level:36,groups:[sand]}}
  const lib={items:[main,off,ring,amulet],plans:[plan],active:0}
  const p=character(lib)
  for(const [key,value] of Object.entries({'攻击伤害%':135,'近战伤害%':80,'火焰伤害%':32,'攻击暴击率%':15,'攻击速度%':17,'额外暴击伤害加成%':40}))
    p.skillStats.set(key,value)
  return {lib,plan,p,sand,amulet}
}

const settings={...defaults,distance:2,seconds:15,rounds:12,evasion:0,armour:500,threshold:1000}
function setup({mods=[],nodes=[],reload=true,crit=0,lightning=false}={}){
  const main=parseItem(['物品类别: 战弩','稀有度: 稀有','样本','合金战弩','--------','物理伤害: 33-86',
    '火焰伤害: 11-24',...lightning?['闪电伤害: 1-9']:[],'暴击率: '+crit+'%','每秒攻击次数: 1.65',
    ...reload?['装填时间: 0.70']:[],'--------','{ 传奇属性 }',...mods].join('\n'))
  const groups=[incendiary,oil,rapid].map(id=>({...link(skills.get(id)),level:10}))
  const [shot,grenade,fast]=groups
  const plan={name:'地炼',gear:{主手:0},route:{...emptyRoute(),ids:nodes},skills:{...emptyLoadout(),level:43,groups}}
  const p=character({active:0,items:[main],plans:[plan]})
  const fire=(c={},g=shot)=>battle(g,p,{...settings,...c})
  const combo=(steps,c={},timing='rounds')=>simulateCombo(p,{...settings,...c},
    {enabled:true,steps:steps.map(([g,repeat=1])=>({...makeStep(groups,g),repeat}))},timing)
  return {p,shot,grenade,fast,fire,combo,groups,library:{active:0,items:[main],plans:[plan]}}
}

export {item,example,panelExample,uniqueExample,sandExample,settings,setup}
