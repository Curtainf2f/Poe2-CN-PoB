import regular from '../data/references.json' with {type:'json'}
import extended from '../data/special.json' with {type:'json'}
import {matchAnointment,recipes} from './anointments.ts'

export type Special={id:string,kind:string,name:string,text:string,level:number,group:string,pools:string[]}
type RecordRow=[string,string,string,string,number,string,string[]]
export const special=(extended.mods as RecordRow[]).map(([id,kind,name,text,level,group,pools]):Special=>
  ({id,kind,name,text,level,group,pools}))
export const specialParts:Record<string,string> = extended.parts
export const specialVersion=extended.version
export const poolNames:Record<string,string>=Object.fromEntries(Object.entries(regular.pools).map(([key,name])=>[key,
  name.replace('str','力').replace('dex','敏').replace('int','智').replaceAll('_','').replace('(','（').replace(')','）')]))
export const parts=Object.fromEntries(Object.keys(poolNames).map(k=>[k,poolNames[k].split('（')[0]]))
export const elements=['物理','火焰','冰霜','闪电','混沌'] as const
export type Element=typeof elements[number]
export const damageIds={物理:'physical',火焰:'fire',冰霜:'cold',闪电:'lightning',混沌:'chaos'}
type Roll={value:number,min:number|null,max:number|null}
export type Stat={
  raw:string,statId:string|null,label?:string,unit?:'flat'|'percent'|'range'|'text',
  anointments?:number[],
  value?:number,min?:number|null,max?:number|null,low?:Roll,high?:Roll,
  values?:Roll[],element?:Element,scope?:'attack'|'weapon'|'thorns'|'spell'
}

// Only a full normalized line can match. A template identifies an effect, never a tier or a roll.
const compact=(s:string)=>s.normalize('NFKC').replace(/\s/g,'').replace(/[−—–~]/g,'-')
  .replace(/咒符栏/g,'咒符位').replace(/(?<=\d|#|\))至(?=\d|#|\()/g,'-')
const canonical=(s:string)=>compact(s).replace(/\+?#/g,'#')
const known=new Set<string>()
const referenceText=new Map<string,string>()
function register(text:string){
  for(const line of text.split('\n')){
    const key=canonical(compact(line).replace(/\([+-]?\d+(?:\.\d+)?-[+-]?\d+(?:\.\d+)?\)/g,'#')
      .replace(/(?<![\d)#])[-+]?\d+(?:\.\d+)?|\d+(?:\.\d+)?/g,'#'))
    if(key && /[a-z\u3400-\u9fff]/i.test(key)){
      known.add(key)
      referenceText.set(compact(line),key)
    }
  }
}
for(const family of regular.mods){
  register(family.template)
  for(const table of family.tables)for(const row of table.rows)register(row.text)
}
for(const entry of special) register(entry.text)

const templates=new Map<string,[string,string]>([
  ['每击败一名敌人获得#点魔力', ['mana_on_kill','击败获得魔力']],
  ['生命每秒再生#', ['life_regeneration_per_second','每秒生命再生']],
  ['移动速度提高#%', ['movement_speed_increased','移动速度提高']],
  ['#生命上限', ['maximum_life', '生命上限']],
  ['#护甲', ['armour','护甲']],
  ['每击败一名敌人获得#点生命', ['life_on_kill', '击败获得生命']],
  ['每击中一名敌人获得#点生命',['life_on_hit','击中获得生命']],
  ['攻击速度提高#%', ['attack_speed_increased', '攻击速度提高']],
  ['#力量', ['strength', '力量']], ['#敏捷', ['dexterity', '敏捷']], ['#智慧', ['intelligence', '智慧']],
  ['#魔力上限', ['maximum_mana', '魔力上限']], ['#全属性', ['all_attributes', '全属性']],
  ['所有元素抗性#%', ['all_elemental_resistances', '所有元素抗性']],
  ['魔力再生率提高#%', ['mana_regeneration_increased', '魔力再生率']],
  ['照亮范围提高#%', ['light_radius_increased', '照亮范围']],
  ['#能量护盾上限',['energy_shield','能量护盾上限']], ['#能量护盾',['energy_shield','能量护盾']],
  ['#点闪避值',['evasion','闪避值']],['#闪避值',['evasion','闪避值']],
  ['#命中值',['accuracy','命中值']],['#晕眩阈值',['stun_threshold','晕眩阈值']],
  ['#精魂',['spirit','精魂']],['具有#个咒符位',['charm_slots','咒符栏']],
  ['穿透目标的溢出几率#%',['pierce_chance','穿透目标的溢出几率']],
  ['暴击率提高#%',['critical_chance_increased','暴击率提高']],
  ['暴击几率提高#%',['critical_chance_increased','暴击几率提高']],
  ['暴击几率#%',['critical_chance_flat','暴击几率']],['暴击率#%',['critical_chance_flat','暴击率']],
  ['#%暴击伤害加成',['critical_bonus','暴击伤害加成']],
  ['能量护盾提高#%',['energy_shield_increased','能量护盾提高']],
  ['物品稀有度提高#%',['item_rarity_increased','物品稀有度提高']],
  ['击败的怪物掉落物品的稀有度提高#%',['item_rarity_increased','物品稀有度提高']],
  ['击败的怪物掉落物品的稀有度修正#%',['item_rarity_increased','物品稀有度提高']],
  ['晕眩积蓄值提高#%',['stun_buildup_increased','晕眩积蓄值提高']],
  ['眩晕积累提高#%',['stun_buildup_increased','晕眩积蓄值提高']],
  ['造成的晕眩积蓄值提高#%',['stun_buildup_increased','晕眩积蓄值提高']],
  ['每秒获得#次充能',['charges_per_second','每秒获得充能']],
  ['击败敌人时有#%的几率获得一点充能',['charge_on_kill','击败额外获得 1 充能几率']],
  ['充能上限提高#%',['charge_capacity_increased','充能上限提高']],
  ['最大充能提高#%',['charge_capacity_increased','充能上限提高']],
  ['回复量提高#%',['recovery_increased','回复量提高']],
  ['获得的药剂充能提高#%',['flask_charges_increased','获得的药剂充能提高']],
  ['药剂的生命回复提高#%',['flask_life_increased','药剂生命回复提高']],
  ['药剂的魔力回复提高#%',['flask_mana_increased','药剂魔力回复提高']],
  ['药剂魔力回复速度提高#%',['flask_mana_speed_increased','药剂魔力回复速度提高']],
  ['药剂生命回复速度提高#%',['flask_life_speed_increased','药剂生命回复速度提高']],
  ['被招架减益额外持续#秒',['parry_duration','被招架减益额外持续（秒）']],
  ['被招架额外持续#秒',['parry_duration','被招架减益额外持续（秒）']],
  ['伤害在低血时提高#%',['low_life_damage','低血时伤害提高']],
])
for(const el of elements.slice(1))templates.set(el+'抗性#%',[damageIds[el]+'_resistance',el+'抗性'])
for(const type of ['近战','投射物','法术','攻击','召唤生物','陷阱','元素','印记','',...elements,...elements.map(e=>e+'法术')]){
  templates.set('所有'+type+'技能等级#',['level:'+type,'所有'+type+'技能等级'])
  templates.set('#所有'+type+'技能等级',['level:'+type,'所有'+type+'技能等级'])
}
for(const line of ['击中获得怒火时,有#%的几率改为获得达到层数上限的怒火','掷弹技能冷却时间恢复率提高#%','增加#%掷弹技能冷却时间恢复率',
  '无法造成暴击','无法暴击','你的击中无法被闪避','攻击无法被闪避','无法造成物理伤害','无法造成混沌伤害',
  '无法点燃','无法感电','无法冻结','无法施加流血','无法使敌人中毒','无法偷取生命','无法偷取魔力',
  '攻击的暴击率提高#%','攻击暴击伤害加成提高#%','近战攻击速度提高#%','范围伤害提高#%','攻击和施法速度提高#%',
  '暴击率降低#%','暴击伤害加成降低#%','法术伤害降低#%','攻击伤害降低#%','物理伤害降低#%','元素伤害降低#%',
  '最大生命降低#%','每秒再生生命上限的#%','命中值降低#%','魔力再生率降低#%','法术的暴击率提高#%',
  '攻击每击中一名敌人获得#点魔力','每击中一名敌人获得#点魔力','混沌抗性#%','所有抗性#%'])known.add(line)

export function parseStat(raw:string):Stat{
  const values:Roll[]=[]
  const text=compact(raw).replace(/(?:-数值不可调整|\(数值不可调整\))$/,'')
  if(text.startsWith('配置')){
    const anointments=matchAnointment(text)
    if(anointments){
      const r=anointments.length===1?recipes.get(anointments[0]):undefined
      return {raw,statId:r&&!r.conflict?'anoint:'+r.id:null,label:r?.name,unit:'text',anointments}
    }
  }
  const key=text.replace(/((?<![\d)])[-+]?\d+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\(([+-]?\d+(?:\.\d+)?)-([+-]?\d+(?:\.\d+)?)\))?/g,(_,v,min,max)=>{
    values.push({value:+v,min:min==null?null:+min,max:max==null?null:+max})
    return '#'
  })
  const range=key.match(/^(攻击附加|法术附加|附加|该装备附加)?#-#(?:基础)?(物理|火焰|冰霜|闪电|混沌)(荆棘)?伤害$/)
  if(range && values.length===2 && !!range[1]!==!!range[3]){
    const element=range[2] as Element
    const scope=range[3]?'thorns':range[1]==='攻击附加'?'attack':range[1]==='法术附加'?'spell':'weapon'
    const type=damageIds[element]
    return {raw,unit:'range',low:values[0],high:values[1],scope,element,
      label:(range[1]??'')+element+(range[3]??'')+'伤害',
      statId:scope==='thorns'?type+'_thorns_damage':(scope==='weapon'?'added':scope)+'_'+type+'_damage'}
  }
  const match=templates.get(key)
  if(match&&values.length===1)return {raw,statId:match[0],label:match[1],...values[0],unit:key.includes('%')?'percent':'flat'}
  if(known.has(key)&&values.length===(key.match(/#/g)?.length??0)){
    const result:Stat={raw,statId:'mod:'+key,label:raw.trim(),unit:'text',values}
    if(values.length===1) Object.assign(result,values[0])
    return result
  }
  // A database description with unrolled ranges is reference text only.
  const template=referenceText.get(text)
  if(template)return {raw,statId:'mod:'+template,label:raw.trim(),unit:'text'}
  return {raw,statId:null}
}
