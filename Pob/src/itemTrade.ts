import {projectListing,type Potential} from './tradePotential.ts'
import {weaponTypes} from './equipment.ts'
import {marketStats} from './tradeGains.ts'
import {effectOf} from './tradeScoring.ts'
import {itemPanel} from './tradeStrategy.ts'
import {tradeQuery,dpsFields,panelFields,type Filters,type PanelField} from './tradeSearch.ts'
import {listingCost,type Listing} from './tradeListings.ts'
import {searchRates} from './tradePrices.ts'
import type {Round,Search} from './tradeRounds.ts'

type Factor=[string,number]
const common:Record<string,Factor>={
  movement_speed_increased:['移速',4],maximum_life:['生命',0.45],
  fire_resistance:['火抗',1],cold_resistance:['冰抗',1],lightning_resistance:['电抗',1],
  all_elemental_resistances:['全元素抗',3],chaos_resistance:['混沌抗',1.5]
}
const extra:Record<string,Factor>={
  all_attributes:['全属性',1.5],'mod:生命上限提高#%':['生命提高',4],
  'mod:法术暴击伤害加成提高#%':['法术暴击伤害',0.8],'mod:攻击伤害的暴击伤害加成提高#%':['攻击暴击伤害',0.8],
  'mod:法术暴击率提高#%':['法术暴击率',0.35],'mod:攻击暴击率提高#%':['攻击暴击率',0.35],
  maximum_mana:['魔力',0.12],strength:['力量',0.5],dexterity:['敏捷',0.5],intelligence:['智慧',0.5],
  item_rarity_increased:['稀有度',0.6],attack_speed_increased:['攻速',2],critical_bonus:['暴击伤害',0.8],
  'mod:施法速度提高#%':['施法速度',2],'mod:法术伤害提高#%':['法术伤害',0.5]
}
const panelWeights:Partial<Record<PanelField,number>>={dps:1,ar:0.05,ev:0.05,es:0.18,block:1.5,spirit:1}
function factor(part:string,id:string):Factor|undefined{
  if(/^mod:#%(火焰|冰霜|闪电)与混沌抗性$/.test(id))return [id.slice(6),2.5]
  if(/^mod:#%(火焰|冰霜)与(冰霜|闪电)抗性$/.test(id))return [id.slice(6),2]
  if(common[id])return common[id]
  // Boots use the same four factors as the original standalone market comparison.
  if(part==='鞋子')return
  if(!attackWeapon(part)&&/^attack_(fire|cold|lightning|physical|chaos)_damage$/.test(id))return ['攻击平均点伤',1.5]
  if(id.startsWith('level:'))return [id.slice(6)+'技能等级',25]
  if(id==='attack_speed_increased'&&attackWeapon(part))return
  return extra[id]
}
const attackWeapon=(part:string)=>Object.hasOwn(weaponTypes,part)

export type WeaponSort=keyof typeof dpsFields
export type ItemOptions={weaponSort?:WeaponSort,floors?:Filters['floors']}

export function itemSearch(part:string,filters:Filters,potential?:Potential,weaponSort?:WeaponSort):Search{
  if(weaponSort&&!attackWeapon(part))throw Error('仅攻击武器支持 DPS 排序')
  const rounds:Round[]=[]
  const stats=marketStats(part).flatMap(s=>{
    const effect=effectOf(s.text),f=factor(part,effect)
    return f?[{id:s.id,effect,weight:f[1]}]:[]
  })
  const basic=tradeQuery(filters,null)
  for(const [key,value] of Object.entries(filters.floors??{})){
    if(value==null)continue
    if(!Object.hasOwn(basic.filters.equipment_filters?.filters??{},key))throw Error('此部位不支持面板下限 '+key)
  }
  const add=(name:string,rows:typeof stats)=>{
    if(!rows.length)return
    const query=tradeQuery(filters,rows)
    if(!rounds.some(r=>JSON.stringify(r.query)===JSON.stringify(query)))rounds.push({name,query,sort:'sum'})
  }
  if(attackWeapon(part)){
    const primary=weaponSort??'dps'
    rounds.push({name:weaponSort?dpsFields[primary]:'武器 DPS',query:basic,sort:primary})
    // Alternate samples can surface weapons that rank higher after quality and runes.
    if(weaponSort)for(const sort of Object.keys(dpsFields) as WeaponSort[]){
      if(sort!==primary)rounds.push({name:dpsFields[sort],query:basic,sort})
    }
  }
  add('装备综合',stats)
  if(potential)add('不计符文取样',stats.filter(s=>!s.id.startsWith('rune.')))
  if(part==='鞋子'){
    add('生命与抗性',stats.filter(s=>s.effect!=='movement_speed_increased'))
    add('高移速',stats.map(s=>s.effect==='movement_speed_increased'?{...s,weight:40}:s))
    add('高生命',stats.map(s=>s.effect==='maximum_life'?{...s,weight:0.8}:s))
  }else{
    add('生命与抗性',stats.filter(s=>common[s.effect]))
    add('技能与输出',stats.filter(s=>!common[s.effect]))
    const panels:PanelField[]=part==='权杖'?['spirit']:part==='法器'?['es']:part==='轻盾'?['block','ev']:
      part==='盾牌'?['block','ar','ev','es']:filters.category.startsWith('armour.')&&part!=='箭袋'?['ar','ev','es']:[]
    for(const sort of panels)rounds.push({name:panelFields[sort],query:basic,sort})
  }
  if(!rounds.length)rounds.push({name:'基础筛选',query:basic})
  return {rates:searchRates(filters),primary:basic,attack:attackWeapon(part),itemRounds:rounds}
}

export function rankItems(part:string,listings:Listing[],potential?:Potential,{weaponSort,floors}:ItemOptions={}){
  const minimum=(Object.keys(panelFields) as PanelField[]).filter(k=>(floors?.[k]??0)>0)
  // Market filters may assume full quality. Verify every floor on the listed item first.
  return listings.filter(({item})=>{
    if(!minimum.length)return true
    const panel=itemPanel(item)
    return minimum.every(k=>(panel[k]??0)+1e-8>=floors![k]!)
  }).map(listing=>{
    const projection=projectListing(listing,potential),item=projection?.item??listing.item
    if(weaponSort){
      const itemScore=Number((itemPanel(item)[weaponSort]??0).toFixed(2))
      return {listing,projection,itemScore,breakdown:[dpsFields[weaponSort]+' '+itemScore],gain:itemScore}
    }
    const points:Record<string,number>={}
    function add([label,weight]:Factor,value:number){
      points[label]=(points[label]??0)+weight*value
    }
    for(const mod of item.mods)for(const s of mod.stats){
      const f=s.statId&&factor(part,s.statId)
      if(!f)continue
      if(s.unit==='range'&&s.low&&s.high)add(f,(s.low.value+s.high.value)/2)
      else if(s.value!=null)add(f,s.value)
    }
    if(part!=='鞋子'){
      const panel=itemPanel(item)
      for(const key of Object.keys(panelWeights) as PanelField[]){
        if(panel[key]&&(key!=='dps'||attackWeapon(part)))add([panelFields[key],panelWeights[key]!],panel[key]!)
      }
    }
    const itemScore=Number(Object.values(points).reduce((a,b)=>a+b,0).toFixed(2))
    const breakdown=Object.entries(points).map(([label,n])=>label+' '+Number(n.toFixed(2)))
    return {listing,projection,itemScore,breakdown,gain:itemScore}
  }).sort((a,b)=>b.itemScore-a.itemScore||listingCost(a.listing)-listingCost(b.listing))
}
