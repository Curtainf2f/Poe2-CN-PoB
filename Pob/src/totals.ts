import {modStatus} from './parser.ts'
import type {Stat} from './affixes.ts'
import {slots,type Gear,type Item,type Slot} from './equipment.ts'

export const groups = [
  ['基础属性',['strength','dexterity','intelligence','movement_speed_increased']],
  ['生命与魔力',['maximum_life','maximum_mana','life_regeneration_per_second']],
  ['装备防御',['armour','evasion','energy_shield']],
  ['抗性',['fire_resistance','cold_resistance','lightning_resistance','chaos_resistance']],
  ['攻速与击败回复',['attack_speed_increased','life_on_kill','mana_on_kill']]
] as const
export const labels = {
  strength:'力量',dexterity:'敏捷',intelligence:'智慧',
  maximum_life:'生命上限',maximum_mana:'魔力上限',life_regeneration_per_second:'每秒生命再生',
  armour:'护甲',evasion:'闪避值',energy_shield:'能量护盾',
  fire_resistance:'火焰抗性',cold_resistance:'冰霜抗性',lightning_resistance:'闪电抗性',chaos_resistance:'混沌抗性',
  movement_speed_increased:'移动速度提高（词缀）',attack_speed_increased:'攻击速度',life_on_kill:'击败获得生命',mana_on_kill:'击败获得魔力'
}
type Key = keyof typeof labels
const defences = new Map<string,Key>([['护甲','armour'],['闪避值','evasion'],['能量护盾','energy_shield']])
export function display(key:Key,value:number){
  const percent = key.endsWith('_resistance') || key.endsWith('_increased')
  return (value>0?'+':'') + Number(value.toFixed(6)) + (percent?'%':'')
}

export const modifiers:Record<string,string>={
  'mod:攻击技能的效果区域提高#%':'攻击范围效果%','mod:法术技能的效果区域提高#%':'法术范围效果%',
  'mod:蓄势状态下使用的技能效果区域提高#%':'就绪范围效果%',
  parry_duration:'被招架减益额外持续（秒）',critical_chance_increased:'暴击率%',critical_chance_flat:'基础暴击率%',critical_bonus:'额外暴击伤害加成%',
  accuracy:'命中值',stun_threshold:'晕眩阈值',life_on_hit:'击中获得生命',spirit:'精魂',charm_slots:'咒符栏',
  item_rarity_increased:'物品稀有度%',stun_buildup_increased:'眩晕积累%',mana_regeneration_increased:'魔力再生率%',
  light_radius_increased:'照亮范围%',energy_shield_increased:'能量护盾上限%',
  flask_charges_increased:'获得的药剂充能%',flask_life_increased:'药剂生命回复%',flask_mana_increased:'药剂魔力回复%',
  flask_mana_speed_increased:'药剂魔力回复速度%',flask_life_speed_increased:'药剂生命回复速度%',
  'mod:攻击技能的元素伤害提高#%':'攻击元素伤害%','mod:攻击伤害的暴击伤害加成提高#%':'攻击暴击伤害加成%',
  'mod:全局物理伤害提高#%':'物理伤害%','mod:法术伤害总增#%':'法术伤害总增%',
  'mod:击中稀有和传奇敌人的伤害提高#%':'对稀有或传奇击中伤害%',
  'mod:对稀有或传奇敌人的攻击伤害提高#%':'对稀有或传奇攻击伤害%',
}
for(const name of ['元素','火焰','冰霜','闪电']){
  for(const prefix of ['伤害穿透#%','伤害穿透#%的','伤害穿透敌人#%的'])
    modifiers['mod:'+prefix+name+'抗性']=name+'穿透%'
}
for(const name of ['生命上限','魔力上限','能量护盾上限','护甲','闪避值','攻击伤害','法术伤害','施法速度','攻击暴击率',
  '法术暴击率','暴击伤害加成','法术暴击伤害加成','元素伤害','物理伤害','火焰伤害','冰霜伤害','闪电伤害','混沌伤害',
  '近战伤害','投射物伤害','伤害','剑类伤害','弓类伤害','生命再生率','命中值','晕眩阈值','冷却回复速度','效果区域'])
  modifiers['mod:'+name+'提高#%']=name+'%'

const reasons={
  bonded:'羁绊效果未计入',hiddenPrefix:'导入缺少前缀详情',hiddenSuffix:'导入缺少后缀详情',
  unknown:'未识别',missing:'缺少描述',charm:'咒符触发效果',flask:'药剂效果',spirit:'按装备精魂面板计算',
  unverified:'词缀类型待确认',defence:'局部防御按装备面板计算',weapon:'局部属性按武器面板计算',
  damage:'局部伤害按武器面板计算',condition:'条件效果，未假定触发',range:'伤害单独处理',unsupported:'暂未纳入合计'
}
type Exclusion=keyof typeof reasons
type Excluded={slot:Slot,raw:string,reason:string,code:Exclusion,stat?:Stat}

const combatStats=new Set([
  'attack_speed_increased','critical_chance_increased','critical_chance_flat','critical_bonus','accuracy',
  'all_attributes','dexterity','intelligence','spirit','mana_on_kill','maximum_mana','mana_regeneration_increased',
  'flask_mana_increased','flask_mana_speed_increased','flask_charges_increased','low_life_damage'
])
// Classification follows parsed IDs and normalized effects, never localized UI messages.
export function affectsDamage(s:Stat){
  const id=s.statId
  if(!id)return false
  if(s.scope==='weapon'||s.scope==='attack'||s.scope==='spell'||combatStats.has(id)||id.startsWith('level:'))return true
  if(!id.startsWith('mod:'))return false
  const effect=modifiers[id]??id.slice(4)
  return /伤害|穿透|暴击|命中|施法速度|攻击速度|魔力|精魂|冷却|范围效果|效果区域/.test(effect)
}

export function summarize(items:Item[],gear:Gear){
  const bonuses=new Map<string,number>()
  const weaponAccuracy={主手:0,副手:0}
  const weaponStun={主手:0,副手:0}
  const weaponPenetration={主手:new Map<string,number>(),副手:new Map<string,number>()}
  let ignoreArmourPenalty=false,preventIncreasedRarity=false
  const consumables:{slot:Slot,item:Item}[]=[]
  const added:Stat[]=[]
  const details:{slot:Slot,raw:string}[]=[]
  const bonus=(name:string,n:number)=>bonuses.set(name,(bonuses.get(name)??0)+n)
  const totals={} as Record<Key,number>
  for(const [,keys] of groups) for(const key of keys) totals[key]=0
  const sources:{slot:Slot,key:Key,value:number}[]=[]
  const excluded:Excluded[]=[]
  for (const slot of slots){
    const id=gear[slot]
    if(id===undefined) continue
    const item=items[id]
    if(item.flask)consumables.push({slot,item})
    const localDefence=!['腰带','项链','左戒','右戒'].includes(slot)
    const weapon=!!(item.attacksPerSecond||item.physicalDamage)&&(slot==='主手'||slot==='副手')
    const add=(key:Key,value:number)=>{
      totals[key]+=value
      sources.push({slot,key,value})
    }
    const skip=(source:string|Stat,code:Exclusion)=>{
      if(typeof source==='string')excluded.push({slot,raw:source,reason:reasons[code],code})
      else excluded.push({slot,stat:source,raw:source.raw,reason:reasons[code],code})
    }
    for(const [name,value] of Object.entries(item.defences)){
      const key=defences.get(name)
      if(key) add(key,value)
    }
    if(item.panel.精魂&&/^\+?\d+$/.test(item.panel.精魂)){bonus('精魂',+item.panel.精魂);details.push({slot,raw:'精魂 '+item.panel.精魂})}
    for(const raw of item.unmatched) skip(raw,'unknown')
    for(const mod of item.mods){
      if(!mod.stats.length) skip(mod.header,'missing')
      for(const stat of mod.stats){
        const key=stat.statId
        const status=modStatus(mod,stat.raw)
        if(status) skip(stat,status)
        else if(!key) skip(stat,'unknown')
        else if(item.category==='咒符') skip(stat,'charm')
        else if(item.category.endsWith('药剂')) skip(stat,'flask')
        else if(key==='spirit'&&item.panel.精魂)skip(stat,'spirit')
        else if(mod.type==='other') skip(stat,'unverified')
        else if(key==='mod:无视护甲所带来的移动速度降低效果'||key==='mod:你无法提高物品稀有度'){
          if(key==='mod:无视护甲所带来的移动速度降低效果')ignoreArmourPenalty=true
          else preventIncreasedRarity=true
          details.push({slot,raw:stat.raw})
        }
        else if(key==='mod:移动速度降低#%'&&stat.value!=null)add('movement_speed_increased',-stat.value)
        else if(key==='mod:冷却回复速度降低#%'&&stat.value!=null){
          bonus('冷却回复速度%',-stat.value)
          details.push({slot,raw:stat.raw})
        }
        else if(key==='mod:攻击速度降低#%'&&stat.value!=null){
          if(weapon)skip(stat,'weapon')
          else add('attack_speed_increased',-stat.value)
        }
        else if(key==='mod:物品稀有度降低#%'&&stat.value!=null){
          bonus('物品稀有度%',-stat.value)
          details.push({slot,raw:stat.raw})
        }
        else if(localDefence&&(['armour','energy_shield','evasion','energy_shield_increased'].includes(key)||
          /^mod:(护甲|闪避|能量护盾).*提高#%$/.test(key)))skip(stat,'defence')
        else if(key==='mod:击中造成的闪电伤害作用于触电积蓄'){
          bonus('闪电可触电%',1)
          details.push({slot,raw:stat.raw})
        }
        else if(weapon&&stat.value!=null&&/^mod:(使用该武器击中时|该武器的攻击)穿透#%的(元素|冰霜|火焰|闪电)抗性$/.test(key)){
          const pen=weaponPenetration[slot],name=key.slice(-4,-2)
          pen.set(name,(pen.get(name)??0)+stat.value)
          details.push({slot,raw:stat.raw})
        }
        else if(weapon&&key==='accuracy'&&stat.value!=null){
          weaponAccuracy[slot]+=stat.value
          details.push({slot,raw:stat.raw})
        }
        else if(weapon&&key==='stun_buildup_increased'&&stat.value!=null){
          weaponStun[slot]+=stat.value
          details.push({slot,raw:stat.raw})
        }
        else if(weapon&&['attack_speed_increased','critical_chance_increased','critical_chance_flat','mod:物理伤害提高#%'].includes(key))
          skip(stat,'weapon')
        else if(stat.scope==='weapon')skip(stat,'damage')
        else if(stat.scope==='attack'||stat.scope==='spell'){added.push(stat);details.push({slot,raw:stat.raw})}
        else if(key==='low_life_damage'||/低血|近期|使用时|若你/.test(stat.raw)) skip(stat,'condition')
        else if(stat.value!==undefined&&(Object.hasOwn(modifiers,key)||key.startsWith('level:'))){
          bonus(modifiers[key]??('技能等级:'+key.slice(6)),stat.value)
          details.push({slot,raw:stat.raw})
        }
        else if(key==='all_attributes' && stat.value!==undefined){
          for(const attr of ['strength','dexterity','intelligence'] as const) add(attr,stat.value)
        }
        else if(key==='all_elemental_resistances' && stat.value!==undefined){
          for(const res of ['fire_resistance','cold_resistance','lightning_resistance'] as const) add(res,stat.value)
        }
        else if(stat.value!==undefined && Object.hasOwn(labels,key)) add(key as Key,stat.value)
        else skip(stat,stat.unit==='range'?'range':'unsupported')
      }
    }
  }
  return {totals,sources,excluded,bonuses,details,added,weaponAccuracy,weaponStun,weaponPenetration,consumables,ignoreArmourPenalty,preventIncreasedRarity}
}
