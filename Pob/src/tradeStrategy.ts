import bases from '../data/filterBases.json' with {type:'json'}
import {special} from './affixes.ts'
import type {baseline} from './assessment.ts'
import {weaponTypes,type Item} from './equipment.ts'
import {parseItem} from './parser.ts'
import type {Preferences} from './rating.ts'
import {canonicalPart,type Goal,type TradeSlot} from './tradeGains.ts'
import type {Search} from './tradeRounds.ts'
import {searchRates} from './tradePrices.ts'
import {defaultMinimum,dpsFields,panelFields,tradeQuery,type Filters,type PanelField,type ranked} from './tradeSearch.ts'
import {panelDps,scoredTrials,tradeTrials} from './tradeWeapons.ts'
import {trialItem,type TrialRules} from './tradeScoring.ts'

type Base=typeof bases.bases[number]
type Start=ReturnType<typeof baseline>
const implicits=new Map<string,string[]>()
for(const mod of special){
  if(mod.kind!=='固有')continue
  const lines=implicits.get(mod.name)??[]
  for(const line of mod.text.split('\n')){
    if(!lines.includes(line))lines.push(line)
  }
  implicits.set(mod.name,lines)
}
const midpoint=(s:string)=>s.replace(/\(([\d.]+)[—–-]([\d.]+)\)/g,(_,a,b)=>String((+a + +b)/2))
const defenceKeys={ar:'护甲',ev:'闪避值',es:'能量护盾'} as const
export function itemPanel(item?:Item):Partial<Record<PanelField,number>>{
  const out:Partial<Record<PanelField,number>>={}
  if(!item)return out
  const damage=panelDps(item)
  if(damage)return damage
  for(const [key,label] of Object.entries(defenceKeys)){
    if(item.defences[label])out[key as PanelField]=item.defences[label]
  }
  const block=parseFloat(item.panel.格挡几率??item.panel.格挡率)
  if(block)out.block=block
  const spirit=parseFloat(item.panel.精魂)
  if(spirit)out.spirit=spirit
  return out
}
export function panelSummary(item:Item){
  return Object.entries(itemPanel(item)).map(([k,n])=>panelFields[k as PanelField]+' '+Number(n.toFixed(2))+(k==='block'?'%':'')).join(' · ')
}

// White bases are used only to choose searches. Never add their stats to a listing.
export function whiteItem(b:Base){
  const part=canonicalPart(b.category)
  const lines=(implicits.get(b.name)??[]).map(midpoint)
  const item:Item=parseItem(['物品类别: '+part,'稀有度: 普通',b.name,'--------',...lines].join('\n'))
  if(b.weapon){
    Object.assign(item,b.weapon)
    item.physicalDamage=item.damage.物理??null
  }
  const panel:Partial<Record<PanelField,number>>=b.panel??{}
  for(const [key,label] of Object.entries(defenceKeys)){
    const n=panel[key as PanelField]
    if(n)item.defences[label]=n
  }
  if(panel.block)item.panel.格挡几率=panel.block+'%'
  if(panel.spirit)item.panel.精魂=String(panel.spirit)
  item.requiredLevel=b.level
  item.requirements={力量:b.str,敏捷:b.dex,智慧:b.int}
  return item
}

export function probeBases(start:Start,slot:TradeSlot,part:string,level:number|undefined,opts:Preferences,rules?:TrialRules){
  const cap=Math.min(start.plan.skills?.level??100,level??100)
  const worn=start.items[start.before.gear[slot]!]
  const candidates=bases.bases.filter(b=>canonicalPart(b.category)===part&&b.level<=cap)
  const items=candidates.map(whiteItem)
  const trials=scoredTrials(start,slot,items.map(item=>({item,price:''})),opts,rules)
  return candidates.flatMap((b,i)=>{
    const {rating,issues,attributeShift}=trials[i]
    // Ignore deficits on other slots here. Actual affixes may restore those attributes.
    if(!rating||issues.some(s=>s.startsWith(slot+'需要')))return []
    return [{name:b.name,level:b.level,item:items[i],panel:itemPanel(trialItem(items[i],rules)),implicit:implicits.get(b.name)?.join(' · '),
      worn:worn?.base===b.name||!!worn?.name?.endsWith(b.name),rating,attributeShift}]
  })
}
type Reference=ReturnType<typeof probeBases>[number]
export function baseChoices(rows:Reference[],goal:Goal){
  const value=(b:Reference)=>b.rating[goal]??-Infinity
  return [...rows].sort((a,b)=>value(b)-value(a)||(b.rating.score??0)-(a.rating.score??0)||
    (b.rating.defence??0)-(a.rating.defence??0)||(b.panel.dps??0)-(a.panel.dps??0)||
    Number(b.worn)-Number(a.worn)||b.level-a.level||a.name.localeCompare(b.name,'zh-CN'))
}
export function panelOptions(rows:Reference[],part:string,worn?:Item){
  if(Object.hasOwn(weaponTypes,part))return Object.keys(dpsFields) as PanelField[]
  const keys=new Set<PanelField>()
  for(const panel of [...rows.map(r=>r.panel),itemPanel(worn)]){
    for(const key of Object.keys(panel) as PanelField[])if(!(key in dpsFields))keys.add(key)
  }
  return [...keys]
}
// A point of evasion and a point of energy shield are not interchangeable.
// Measure the loss of dropping each component on a hybrid base in isolation.
export function suggestPanel(part:string,base?:Reference,worn?:Item,scenario?:{start:Start,slot:TradeSlot,opts:Preferences}):PanelField|undefined{
  if(Object.hasOwn(weaponTypes,part))return 'dps'
  const panel=base?.panel??itemPanel(worn)
  const fields=(['block','spirit','es','ev','ar'] as const).filter(k=>panel[k])
  if(!base||!scenario||fields.length<2)return fields[0]
  const {start,slot,opts}=scenario
  const without=fields.map(field=>{
    const item={...base.item,panel:{...base.item.panel},defences:{...base.item.defences}}
    if(field==='block')delete item.panel.格挡几率
    else if(field==='spirit')delete item.panel.精魂
    else delete item.defences[defenceKeys[field]]
    return {item,price:''}
  })
  const scores=tradeTrials(start,slot,without,opts).map(t=>t.rating?.defence??Infinity)
  return fields[scores.indexOf(Math.min(...scores))]
}
type Strategy={
  filters:Filters,rows:ReturnType<typeof ranked>,minimum?:number,requireStats?:boolean,
  field?:PanelField,base?:Reference,reference?:Reference,worn?:Item,custom?:number,
  attack:boolean,forceBase?:boolean,ignoreSpeed?:boolean,ignoredEffects?:ReadonlySet<string>
}
export function makeSearch({filters,rows,minimum=defaultMinimum,requireStats,field,base,reference,worn,custom,attack,forceBase,ignoreSpeed,ignoredEffects}:Strategy):Search{
  rows=rows.filter(r=>!r.id.startsWith('trial.')&&!(ignoredEffects?.has(r.effect)??(ignoreSpeed&&r.effect==='attack_speed_increased')))
  const weighted=rows.length?tradeQuery(filters,rows,minimum):undefined
  const primary=weighted&&(!field||requireStats)?weighted:tradeQuery(filters,null)
  const pure=field&&(reference?.panel[field]??base?.panel[field])
  const current=field&&itemPanel(worn)[field]
  if(custom!=null&&(!Number.isFinite(custom)||custom<=0))throw Error('综合轮面板下限须为正数，或留空自动设置。')
  const threshold=field?Math.max(filters.floors?.[field]??0,custom??(ignoreSpeed?0:Math.floor(Math.max(pure??0,current??0)))):0
  let mixed
  if(field&&weighted&&threshold>(filters.floors?.[field]??0)){
    const tuned={...filters,floors:{...filters.floors,[field]:threshold}}
    mixed=tradeQuery(tuned,rows,minimum)
  }
  const supplement=filters.base?undefined:{filters,rows:weighted?rows.map(({id,weight})=>({id,weight})):null,minimum,pinned:forceBase?base?.name:undefined}
  if(ignoreSpeed){
    // The market has no speed-neutral DPS sort. Cover flat damage and
    // secondary mods separately, then run the full weighted search.
    const damage=rows.filter(r=>r.effect.startsWith('added_')||r.effect==='mod:物理伤害提高#%')
    const split=damage.length>0&&damage.length<rows.length
    return {rates:searchRates(filters),primary:weighted??primary,weighted,attack,field,mixed,supplement,threshold,ignoreSpeed,
      hit:split?tradeQuery(filters,damage,minimum):undefined,
      extras:split?tradeQuery(filters,rows.filter(r=>!damage.includes(r)),minimum):undefined}
  }
  return {rates:searchRates(filters),primary,weighted,attack,field,mixed,supplement,threshold,reference:reference?.name}
}
