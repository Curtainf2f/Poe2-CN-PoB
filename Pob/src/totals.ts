import {modStatus} from './parser.ts'
import {conditionalEffects,effects,fixedEffects,handEffects,scaledEffects} from './equipmentEffects.ts'
import type {PassiveEffect,PassiveKey} from './passiveConditions.ts'
import {parseStat,type Stat} from './affixes.ts'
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
  '近战伤害','投射物伤害','伤害','剑类伤害','弓类伤害','生命再生率','命中值','晕眩阈值','冷却回复速度','效果区域',
  '力量','敏捷','智慧','技能速度','近战攻击速度','范围伤害','攻击暴击伤害加成','战吼速度','战吼冷却回复速度','荣耀产生速度',
  '感电几率','易燃强度','点燃强度','曝露效果','穿刺强度','榴弹伤害','生命偷取量','魔力偷取量','获得的咒符充能','使用的药剂充能','使用的咒符充能'])
  modifiers['mod:'+name+'提高#%']=name+'%'
for(const [key,name] of Object.entries(effects))modifiers['mod:'+key]=name
modifiers['mod:在场的友军的施法速度提高#%']='召唤生物施法速度%'
modifiers['mod:在场的友军的暴击几率提高#%']='召唤生物暴击率%'
modifiers['mod:召唤生物的施法速度提高#%']='召唤生物施法速度%'
for(const name of ['伤害','攻击速度','攻击和施法速度','暴击率','暴击伤害加成','效果区域'])
  modifiers['mod:召唤生物的'+name+'提高#%']='召唤生物'+(name==='攻击和施法速度'?'攻击速度':name)+'%'
for(const name of ['生命上限','攻击伤害','生命再生速度','魔力再生速度','生命药剂回复','药剂的魔力回复','点燃持续时间']){
  const key=name.replace('药剂的魔力回复','魔力药剂回复')+'总增%'
  modifiers['mod:'+name+'总增#%']=key
  modifiers['mod:'+name+'总降#%']=key
}
for(const [key,name] of Object.entries(modifiers))if(key.endsWith('提高#%'))modifiers[key.replace('提高','降低')]=name
for(const name of ['暴击率','魔力再生率','药剂生命回复速度','药剂魔力回复速度','照亮范围','生命偷取速度'])
  modifiers['mod:'+name+'降低#%']=name+'%'
modifiers['mod:生命偷取速度减慢#%']='生命偷取速度%'
modifiers['mod:最大生命降低#%']='生命上限%'
const attributes:Record<string,Key>={力量:'strength',敏捷:'dexterity',智慧:'intelligence'}
const resistances:Record<string,Key>={火焰:'fire_resistance',冰霜:'cold_resistance',闪电:'lightning_resistance',混沌:'chaos_resistance'}

const reasons={
  ambiguous:'涂油天赋重名，请在名称后补上 #编号',conflict:'涂油天赋编号与本地天赋树版本冲突',
  bonded:'羁绊未激活',hiddenPrefix:'导入缺少前缀详情',hiddenSuffix:'导入缺少后缀详情',
  unknown:'未识别',missing:'缺少描述',charm:'咒符触发效果',flask:'药剂效果',spirit:'按装备精魂面板计算',
  unverified:'词缀类型待确认',requirement:'局部需求按装备面板计算',defence:'局部防御按装备面板计算',weapon:'局部属性按武器面板计算',
  damage:'局部伤害按武器面板计算',condition:'条件效果，未假定触发',range:'伤害单独处理',unsupported:'暂未纳入合计'
}
type Exclusion=keyof typeof reasons
type Excluded={slot:Slot,raw:string,reason:string,code:Exclusion,stat?:Stat}

const accountedSupplies=new Set([
  'mod:同时获得#防卫','mod:持续时间延长#%','mod:生命回复提高#%','mod:魔力回复提高#%',
  'mod:使用时会移除魔力,等同于生命回复值的#%','mod:使用时会扣除生命,等同于魔力回复值的#%',
  'charge_capacity_increased','charges_per_second','recovery_increased','mod:回复速度提高#%','mod:回复量降低#%',
  'mod:能量球上限提高#%','mod:每次使用消耗的充能次数降低#%','mod:获得的充能提高#%',
  'charge_on_kill','mod:击败敌人时有#%的几率获得一个能量球','mod:立即回复#%回复量','mod:立即回复',
  'mod:你开始流血时自动使用','mod:可以免疫流血',
  'mod:恢复效果在低血状态下使用时总增#%','mod:回复效果在低魔下使用时总增#%',
  'mod:使用时回复#生命','mod:使用时回复#魔力','mod:使用时给予一个狂怒球','mod:可以免疫冻结',
  'mod:陷入冻结时自动使用','mod:当你受到击中冰霜伤害时使用','mod:当你受到击中火焰伤害时使用',
  'mod:当你受到击中闪电伤害时使用','cold_resistance','fire_resistance','lightning_resistance'
])
// Local panels and timed supplies are deliberately excluded from permanent
// totals. Report only genuinely missing effects in combat/UI/MCP diagnostics.
export function unmodelled(e:Excluded){
  if(['weapon','damage','defence','requirement','spirit','bonded'].includes(e.code))return false
  if(e.code==='flask'||e.code==='charm')return !accountedSupplies.has(e.stat?.statId??'')
  return true
}

const combatStats=new Set([
  'attack_speed_increased','critical_chance_increased','critical_chance_flat','critical_bonus','accuracy',
  'all_attributes','dexterity','intelligence','spirit','mana_on_kill','maximum_mana','mana_regeneration_increased',
  'flask_mana_increased','flask_mana_speed_increased','flask_charges_increased','low_life_damage','mod:#怒火上限','mod:致盲效果提高#%'
])
// Classification follows parsed IDs and normalized effects, never localized UI messages.
export function affectsDamage(s:Stat){
  const id=s.statId
  if(!id)return false
  if(s.scope==='weapon'||s.scope==='attack'||s.scope==='spell'||combatStats.has(id)||id.startsWith('level:'))return true
  if(!id.startsWith('mod:'))return false
  const effect=modifiers[id]??id.slice(4)
  return /怒火|满怒|伤害|穿透|暴击|命中|速度|魔力|精魂|冷却|范围|额外|流血|中毒|异常|感电|点燃|易燃|触电|曝露|穿刺|伏击|腐化之血|护甲完全破损|持续时间|施法|荣耀|敏捷|智慧|转化|战吼|投射物/.test(effect)
}

export function bondedStat(s:Stat){
  return {...parseStat(s.raw.replace(/^\s*羁绊\s*[:：]\s*/,'').replace(/\s*[(（]rune[)）]\s*$/i,'')),raw:s.raw}
}
export function summarize(items:Item[],gear:Gear,bonded=false,slotModifiers?:ReadonlyMap<string,number>){
  const bonuses=new Map<string,number>()
  const weaponAccuracy={主手:0,副手:0}
  const weaponStun={主手:0,副手:0}
  const weaponPenetration={主手:new Map<string,number>(),副手:new Map<string,number>()}
  const handStats={主手:new Map<string,number>(),副手:new Map<string,number>()}
  const conditional:PassiveEffect[]=[]
  const scaling:{stat:string,source:string,step:number,value:number}[]=[]
  const attributeIncreases=new Map<Slot,Map<string,number>>()
  let pulse:{seconds:number,step:number,amount:number}|undefined
  const manaGuards:{percent:number,seconds:number}[]=[]
  let ignoreArmourPenalty=false,preventIncreasedRarity=false
  const consumables:{slot:Slot,item:Item}[]=[]
  const added:Stat[]=[]
  const details:{slot:Slot,raw:string}[]=[]
  const bonus=(name:string,n:number)=>{
    for(const key of name.split('/')){
      const prev=bonuses.get(key)??0
      bonuses.set(key,key.endsWith('总增%')?prev+n+prev*n/100:prev+n)
    }
  }
  const totals={} as Record<Key,number>
  // Printed item defences exclude global flat modifiers, e.g. +Armour on belts.
  const itemDefences={armour:0,evasion:0,evasionBySlot:{} as Partial<Record<Slot,number>>}
  for(const [,keys] of groups) for(const key of keys) totals[key]=0
  const sources:{slot:Slot,key:Key,value:number}[]=[]
  const excluded:Excluded[]=[]
  for (const slot of slots){
    const id=gear[slot]
    if(id===undefined) continue
    const item=items[id]
    const scaleKey=['左戒','右戒','项链'].includes(slot)?'首饰加成%':item.category+'加成%'
    const increased=slotModifiers?.get(scaleKey)??0
    const condition=(key:PassiveKey,stat:string,value:number)=>{
      conditional.push({id:-(id+1),name:slot+' · '+(item.name||item.base),key,stat,value,slot})
    }
    if(item.flask)consumables.push({slot,item})
    const localDefence=['头盔','手套','胸甲','鞋子'].includes(slot)||slot==='副手'&&!!Object.keys(item.defences).length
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
      if(!key)continue
      const amount=increased?Math.trunc(value*(100+increased)/100):value
      add(key,amount)
      if(key==='armour'||key==='evasion')itemDefences[key]+=amount
      if(key==='evasion')itemDefences.evasionBySlot[slot]=amount
    }
    if(item.panel.精魂&&/^\+?\d+$/.test(item.panel.精魂)){bonus('精魂',+item.panel.精魂);details.push({slot,raw:'精魂 '+item.panel.精魂})}
    if(item.panel.偏转值&&/^\+?\d+$/.test(item.panel.偏转值)){
      bonus('偏转值',+item.panel.偏转值)
      details.push({slot,raw:'偏转值 '+item.panel.偏转值})
    }
    for(const raw of item.unmatched) skip(raw,'unknown')
    for(const mod of item.mods){
      if(!mod.stats.length) skip(mod.header,'missing')
      for(let index=0;index<mod.stats.length;index++){
        const original=mod.stats[index]
        const status=modStatus(mod,original.raw)
        const enabled=bonded&&status==='bonded'
        let stat=enabled?bondedStat(original):original
        if(increased){
          const scale=(v:number)=>Math.trunc(v*(100+increased)/100)
          stat={...stat,value:stat.value==null?undefined:scale(stat.value),
            low:stat.low&&{...stat.low,value:scale(stat.low.value)},high:stat.high&&{...stat.high,value:scale(stat.high.value)},
            values:stat.values?.map(v=>({...v,value:scale(v.value)}))}
        }
        const key=stat.statId
        const text=key==='low_life_damage'?'伤害在低血时提高#%':key?.startsWith('mod:')?key.slice(4):''
        const value=stat.value
        const pair=text.match(/^#(力量|敏捷|智慧)和(力量|敏捷|智慧)$/)
        const res=text.match(/^#%(火焰|冰霜|闪电|混沌)与(火焰|冰霜|闪电|混沌)抗性$/)
        const ambush='mod:伏击使用此武器击中会在击中时'
        const blood='mod:施加等同于所造成伤害#%的腐化之血'
        if(status&&!enabled) skip(original,status)
        else if(!key&&stat.anointments) skip(original,stat.anointments.length>1?'ambiguous':'conflict')
        else if(!key) skip(original,'unknown')
        else if(item.category==='咒符') skip(stat,'charm')
        else if(item.category.endsWith('药剂')) skip(stat,'flask')
        else if(key==='spirit'&&item.panel.精魂)skip(stat,'spirit')
        else if(mod.type==='other') skip(stat,'unverified')
        else if(stat.anointments)details.push({slot,raw:stat.raw+'（计入天赋）'})
        else if(text==='副手装备时,迅猛突刺击中时会施加被招架'||text==='主手装备时,击中时不会移除被招架减益'){
          if(text.startsWith(slot))bonus(slot==='主手'?'保留被招架':'迅猛突刺施加被招架',1)
          details.push({slot,raw:stat.raw})
        }
        else if(text==='属性需求降低#%'&&Object.keys(item.requirements).length)skip(stat,'requirement')
        else if(key==='mod:无视护甲所带来的移动速度降低效果'||key==='mod:你无法提高物品稀有度'){
          if(key==='mod:无视护甲所带来的移动速度降低效果')ignoreArmourPenalty=true
          else preventIncreasedRarity=true
          details.push({slot,raw:stat.raw})
        }
        else if(!weapon&&(text==='必定命中'||text==='没有远距离命中惩罚')){
          bonus(handEffects[text],1)
          details.push({slot,raw:stat.raw})
        }
        else if(text==='低血状态时偏转为幸运'||text==='若近期打破过潜行状态,受到偏转击中的几率为幸运'){
          condition(text.startsWith('低血')?'lowLife':'stealthBroken','偏转幸运',1)
          details.push({slot,raw:stat.raw})
        }
        else if(text==='每有#%的几率偏转该击中,#%的护甲同样作用于元素伤害'&&stat.values?.[0]?.value===5&&stat.values[1]){
          bonus('每5%偏转元素护甲%',stat.values[1].value)
          details.push({slot,raw:stat.raw})
        }
        else if(Object.hasOwn(fixedEffects,text)){
          bonus(fixedEffects[text],1)
          details.push({slot,raw:stat.raw})
        }
        else if(weapon&&Object.hasOwn(handEffects,text)&&(!text.includes('#')||value!=null)){
          const map=handStats[slot],name=handEffects[text]
          map.set(name,(map.get(name)??0)+(value??1))
          details.push({slot,raw:stat.raw})
        }
        else if(weapon&&(text==='伏击使用该武器击中时,施加流血'||text==='伏击使用该武器击中造成的伤害为幸运')){
          condition('ambush',slot+(text.endsWith('流血')?'伏击流血':'伏击幸运'),100)
          details.push({slot,raw:stat.raw})
        }
        else if(weapon&&key===ambush&&mod.stats[index+1]?.statId===blood&&mod.stats[index+1].value!=null){
          condition('ambush',slot+'伏击腐化之血',mod.stats[index+1].value!)
          details.push({slot,raw:stat.raw+' '+mod.stats[++index].raw})
        }
        else if(text==='若你在过去#秒内曾达到低血,则仍被视为处于低血'&&value===20){
          bonus('视为低血持续秒数',value)
          details.push({slot,raw:stat.raw})
        }
        else if(text==='敌人进入在场范围时使流血效果变为恶性'){
          condition('bleedEntered','恶性流血',100)
          details.push({slot,raw:stat.raw})
        }
        else if(text==='使用魔力药剂时,获得等同于药剂回复量#%的防卫,持续#秒'&&stat.values?.length===2){
          manaGuards.push({percent:stat.values[0].value,seconds:stat.values[1].value})
          details.push({slot,raw:stat.raw})
        }
        else if(text==='每隔#秒,恢复中每有#点每秒生命回复,为你回复#点生命'&&stat.values?.every(v=>v.value>0)){
          const [seconds,step,amount]=stat.values.map(v=>v.value)
          pulse={seconds,step,amount}
          details.push({slot,raw:stat.raw})
        }
        else if(Object.hasOwn(scaledEffects,text)&&stat.values&&stat.values[0]?.value>0){
          const [source,name]=scaledEffects[text],[step,low,high]=stat.values.map(r=>r.value)
          scaling.push({source,step,stat:name+(high==null?'':'下限'),value:low})
          if(high!=null)scaling.push({source,step,stat:name+'上限',value:high})
          details.push({slot,raw:stat.raw})
        }
        else if(value!=null&&Object.hasOwn(conditionalEffects,text)){
          condition(...conditionalEffects[text],value)
          details.push({slot,raw:stat.raw})
        }
        else if(stat.values?.[0]?.value===8&&stat.values.length===2&&
          (text==='若你在过去#秒内造成过投射物攻击击中,近战伤害提高#%'||text==='若你在过去#秒内造成过近战击中,投射物伤害提高#%')){
          const melee=text.endsWith('近战伤害提高#%')
          condition(melee?'projectile8s':'melee8s',melee?'近战伤害':'投射物伤害',stat.values[1].value)
          details.push({slot,raw:stat.raw})
        }
        else if(value!=null&&pair)for(const attr of pair.slice(1))add(attributes[attr],value)
        else if(value!=null&&res)for(const el of res.slice(1))add(resistances[el],value)
        else if(value!=null&&text==='所有抗性#%')for(const key of Object.values(resistances))add(key,value)
        else if(key==='mod:对重度晕眩的敌人必定暴击'){
          condition('enemyHeavyStunned','必定暴击',100)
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
        else if(!enabled&&localDefence&&(['armour','energy_shield','evasion','energy_shield_increased'].includes(key)||
          /^mod:(护甲|闪避值|能量护盾|能量护盾上限|护甲与闪避|护甲与能量护盾|闪避与能量护盾|护甲、闪避和能量护盾|护甲,闪避与能量护盾)(提高|降低)#%$/.test(key)))skip(stat,'defence')
        else if(slot==='副手'&&(item.panel.格挡率||item.panel.格挡几率)&&text==='格挡几率提高#%')skip(stat,'defence')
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
        else if(!enabled&&weapon&&['attack_speed_increased','critical_chance_increased','critical_chance_flat','mod:物理伤害提高#%','mod:物理伤害降低#%','mod:暴击率降低#%','mod:没有物理伤害'].includes(key))
          skip(stat,'weapon')
        else if(enabled&&stat.scope==='weapon')skip(original,'unsupported')
        else if(stat.scope==='weapon')skip(stat,'damage')
        else if(stat.scope==='thorns'&&stat.low&&stat.high){
          bonus(stat.element+'荆棘下限',stat.low.value)
          bonus(stat.element+'荆棘上限',stat.high.value)
          details.push({slot,raw:stat.raw})
        }
        else if(stat.scope==='attack'||stat.scope==='spell'){added.push(stat);details.push({slot,raw:stat.raw})}
        else if(key==='low_life_damage'||/低血|近期|使用时|若你/.test(stat.raw)) skip(original,'condition')
        else if(stat.value!==undefined&&(Object.hasOwn(modifiers,key)||key.startsWith('level:'))){
          const name=modifiers[key]??('技能等级:'+key.slice(6))
          const n=/(降低|减慢|总降)#%$/.test(text)?-stat.value:stat.value
          bonus(name,n)
          if(key==='mod:召唤生物的攻击和施法速度提高#%'||key==='mod:召唤生物的攻击和施法速度降低#%')bonus('召唤生物施法速度%',n)
          if(/^(力量|敏捷|智慧)%$/.test(name)){
            const own=attributeIncreases.get(slot)??new Map<string,number>()
            own.set(name,(own.get(name)??0)+n)
            attributeIncreases.set(slot,own)
          }
          details.push({slot,raw:stat.raw})
        }
        else if(key==='all_attributes' && stat.value!==undefined){
          for(const attr of ['strength','dexterity','intelligence'] as const) add(attr,stat.value)
        }
        else if(key==='all_elemental_resistances' && stat.value!==undefined){
          for(const res of ['fire_resistance','cold_resistance','lightning_resistance'] as const) add(res,stat.value)
        }
        else if(stat.value!==undefined && Object.hasOwn(labels,key)) add(key as Key,stat.value)
        else skip(original,stat.unit==='range'?'range':'unsupported')
      }
    }
  }
  const hasConversion=Array.from(bonuses.keys()).some(k=>/转(火焰|冰霜|闪电|混沌)%$/.test(k))
  return {totals,itemDefences,sources,excluded,bonuses,details,added,weaponAccuracy,weaponStun,weaponPenetration,handStats,conditional,attributeIncreases,pulse,hasConversion,
    bonded,consumables,manaGuards,scaling,ignoreArmourPenalty,preventIncreasedRarity}
}
