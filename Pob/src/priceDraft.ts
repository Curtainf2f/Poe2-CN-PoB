import {uniqueChecks} from './uniqueChecks.ts'
import catalog from '../data/trade.json' with {type:'json'}
import {consumableCategories,purchaseStats} from './purchaseStats.ts'
import {parseStat,type Stat} from './affixes.ts'
import {character,resistanceCap} from './character.ts'
import {fitAttributes} from './attributePoints.ts'
import {tryEquip,withGear,type Item,type Slot} from './equipment.ts'
import type {Library} from './plans.ts'
import {unidentified} from './rating.ts'
import {capacity} from './tradeSearch.ts'
import {jewelSearchStats} from './jewelStats.ts'

const categories:Record<string,string>={...catalog.categories,珠宝:'jewel',生命药剂:consumableCategories.生命药剂,魔力药剂:consumableCategories.魔力药剂}
const magicFlask=(item:Item)=>item.rarity==='魔法'&&['生命药剂','魔力药剂'].includes(item.category)
const aliases:Record<string,string>={胸甲:'护甲',弓:'弓类',爪:'爪类',短杖:'权杖',盾:'盾牌'}
const categoryOf=(item:Item)=>categories[Object.hasOwn(aliases,item.category)?aliases[item.category]:item.category]
const source=(m:Item['mods'][number])=>m.type==='implicit'?'implicit':m.type==='rune'?'rune':
  /亵渎|渎灵|desecrated/i.test(m.header)?'desecrated':m.type==='enchant'||/腐化|附魔|enchant/i.test(m.header)?'enchant':
  m.fractured?'fractured':m.type==='other'?m.header:'explicit'
const id=(s:Stat)=>s.statId??s.raw.trim()
const numbers=(s:Stat)=>s.low&&s.high?[s.low.value,s.high.value]:s.value!=null?[s.value]:s.values?.map(v=>v.value)??[]
const index=new Map<string,Pick<typeof catalog.stats[number],'id'|'text'>[]>()
for(const stat of purchaseStats)for(const category of stat.categories){
  const origin=stat.id.split('.')[0]
  if(category==='weapon.onemace'?!['implicit','explicit'].includes(origin):
    !['flask.life','flask.mana','armour.gloves','armour.helmet','weapon.onesword'].includes(category)||origin!=='explicit')continue
  const effect=parseStat(stat.text.replaceAll('#','1')).statId
  if(effect)index.set([category,origin,effect].join('/'),[stat])
}
for(const stat of [...catalog.stats,...jewelSearchStats.map(s=>({...s,parts:['珠宝']}))]){
  const effect=parseStat(stat.text.replaceAll('#','1')).statId
  if(!effect)continue
  for(const category of new Set(stat.parts.map(p=>categories[p]))){
    const key=[category,stat.id.split('.')[0],effect].join('/')
    index.set(key,[...index.get(key)??[],stat])
  }
}
const statusLine=/^(?:被腐化|已腐化|已腐败|已镜像|镜像|已复制|Corrupted|Mirrored|分裂之物)$/i
const status=(item:Item)=>[
  /^\s*(?:已腐化|被腐化|已腐败|Corrupted)\s*$/im.test(item.raw),/^\s*(?:已镜像|镜像|已复制|Mirrored)\s*$/im.test(item.raw),
  /^分裂之物\s*$/m.test(item.raw),item.quality??0
].join('/')
const ventor=(i:Item)=>i.rarity==='传奇'&&i.name==='赌神芬多'&&i.base==='金光戒指'
function features(item:Item){
  const searchRange=item.rarity==='魔法'||item.rarity==='稀有'&&['箭袋','手套','单手剑'].includes(item.category)
  const rows=item.mods.flatMap(m=>m.stats.map(s=>{
    const origin=source(m)
    const matches=ventor(item)&&origin==='explicit'&&id(s)==='spirit'
      ?catalog.stats.filter(x=>x.id==='explicit.stat_3981240776')
      :index.get([categoryOf(item),origin,id(s)].join('/'))??[]
    // 市集用均值筛选点伤，回读挂牌时仍逐端比较。
    if(searchRange&&origin==='explicit'&&s.low&&s.high&&matches.length===1&&
      (s.scope==='weapon'&&/^附加 # - # (物理|冰霜|火焰|闪电|混沌)伤害$/.test(matches[0].text)||
       s.scope==='attack'&&/^攻击附加 # - # (?:基础)?(物理|冰霜|火焰|闪电|混沌)伤害$/.test(matches[0].text))&&
      s.low.value>0&&s.high.value>=s.low.value){
      const value=(s.low.value+s.high.value)/2
      const floor=m.tier&&s.low.min!=null&&s.high.min!=null?(s.low.min+s.high.min)/2:0
      return {key:origin+'/'+id(s),origin,raw:s.raw.trim(),effect:id(s),values:numbers(s),tier:m.tier,
        floor:Math.min(value,floor),id:matches[0].id,reason:'',value,label:s.label+'均值'}
    }
    const value=s.value
    const signed=ventor(item)&&origin==='explicit'&&['cold_resistance','fire_resistance','lightning_resistance'].includes(id(s))
    const reason=!s.statId?'未识别原文':s.low||s.high||numbers(s).length>1?'复合数值，需逐项核对':
      !['implicit','explicit'].includes(origin)?'特殊来源，需核对':
      !value||!Number.isFinite(value)||value<0&&!signed?'无正数阈值':matches.length>1?'存在多个市集编号':
      !matches.length||matches[0].text.split('#').length!==2?'无唯一单值映射':''
    return {key:origin+'/'+id(s),origin,raw:s.raw.trim(),effect:id(s),values:numbers(s),tier:m.tier,
      floor:m.tier&&s.min!=null&&value!=null&&s.min<=value?s.min:0,
      id:reason?'':matches[0].id,reason,value:value??0,label:s.label??''}
  }))
  // 国服挂牌合并同编号的显式数值，客户端高级描述仍会分行。
  if(item.rarity==='稀有'){
    const life=item.category==='头盔'
    const mergedId=life?'explicit.stat_3299347043':item.category==='戒指'?'explicit.stat_3917489142':null
    const hybrid=categoryOf(item)==='armour.chest'
    const pair=rows.filter(r=>hybrid?r.key==='explicit/mod:护甲与闪避提高#%':r.id===mergedId)
    if(pair.length===2){
      const [a,b]=pair
      a.value+=b.value
      a.values=[a.value]
      a.floor+=b.floor
      a.raw=(hybrid?'护甲与闪避提高 '+a.value+'%':life?'+'+a.value+' 生命上限':'物品稀有度提高 '+a.value+'%')+'（显式合计）'
      if(a.tier!==b.tier)a.tier=null
      rows.splice(rows.indexOf(b),1)
    }
  }
  return rows
}
export type Gaps=Record<string,number>
export function removalGaps(library:Library,slot:Slot):Gaps{
  const plan=library.plans[library.active],before=character(library)
  const {next}=tryEquip(before.gear,library.items,slot)
  const stripped=withGear(plan,next)
  const after=fitAttributes(library.items,stripped,character({items:library.items,active:0,plans:[stripped]})).profile
  const gaps:Gaps={}
  for(const r of after.rows){
    const previous=before.rows.find(s=>s.name===r.name)!.value
    if(r.name.endsWith('抗性'))gaps[r.name]=Math.max(0,resistanceCap(after,r.name.slice(0,2))-r.value)
    else if(['生命上限','魔力上限','力量','敏捷','智慧','能量护盾上限'].includes(r.name))
      gaps[r.name]=Math.max(0,previous-r.value)
  }
  for(const f of after.failures)if(f.attribute&&f.gap)gaps[f.attribute]=Math.max(gaps[f.attribute]??0,f.gap)
  return gaps
}

type Roll=ReturnType<typeof features>[number]
export function selectConditions<T extends {id:string,required:boolean}>(rows:T[],limit:number){
  const must=rows.filter(r=>r.required),optional=rows.filter(r=>!r.required)
  if(must.some(r=>!r.id))throw Error('必选条件缺少市集编号，无法生成。')
  if(must.length>limit)throw Error('必选条件超过市集容量，请减少必选项。')
  return {used:[...must,...optional.slice(0,limit-must.length)],dropped:optional.slice(limit-must.length)}
}
const socketCount=(i:Item)=>(i.panel.插槽??i.panel.符文插槽??'').match(/s/gi)?.length??0
const ignoredLine=(i:Item,line:string)=>statusLine.test(line.trim())||['普通','魔法'].includes(i.rarity)&&line.trim()==='引路石掉落'||
  ventor(i)&&['至辉荣耀，劣境克敌','“不败”怪物终遭天谴','芬多取得毕生最后胜绩。','引路石掉落'].includes(line.trim())
export function priceDraft(item:Item,gaps?:Gaps,level?:number){
  const normal=item.rarity==='普通',unique=item.rarity==='传奇',category=categoryOf(item)
  const magic=item.rarity==='魔法',flask=magicFlask(item)
  const magicJewel=magic&&category==='jewel'&&!gaps&&item.mods.some(m=>m.type==='prefix')&&item.mods.some(m=>m.type==='suffix')
  const baseFilter=normal||magic&&!flask&&!magicJewel
  const invalid=unidentified(item)?'未鉴定物品无法估价':
    !Object.hasOwn(categories,item.category)&&!Object.hasOwn(aliases,item.category)?'市集未收录此类别':
    baseFilter&&(!item.itemLevel||item.itemLevel>100)?'基底需要有效的物品等级':
    !normal&&!magic&&!unique&&item.rarity!=='稀有'?'可查询普通、魔法、稀有或传奇装备':
    !item.base||unique&&!item.name?'缺少基底或传奇名称':
    [item.base,item.name].some(s=>s.length>100||/\p{C}/u.test(s))?'物品名称无效':''
  if(invalid)throw Error(invalid)
  const all=features(item)
  for(const r of all){
    if(r.id&&all.some(s=>s!==r&&s.id===r.id))r.reason='同来源有多条相同效果，无法拆分'
  }
  const mapped=all.filter(r=>!r.reason)
  const jewel=magicJewel||category==='jewel'&&item.rarity==='稀有'&&!gaps
  const fullRolls=new Set(jewel?item.mods.flatMap(m=>m.stats.filter(s=>s.max!=null&&s.min!=null&&s.min<s.max&&s.value===s.max).map(s=>source(m)+'/'+id(s))):[])
  const priority=(r:Roll)=>(r.origin==='implicit'?1000:0)+(r.tier??50)-(fullRolls.has(r.key)?100:0)-
    (['maximum_life','movement_speed_increased'].includes(r.effect)?100:0)
  mapped.sort((a,b)=>priority(a)-priority(b))
  const explicit=mapped.filter(r=>r.origin==='explicit')
  // 三点伤箭袋保留全部点伤、技能等级、攻速及暴击词缀，避免放宽后只剩击败回复和敏捷。
  const tripleDamage=item.category==='箭袋'&&item.rarity==='稀有'&&explicit.filter(r=>r.values.length===2).length===3
  const core=tripleDamage?explicit.filter(r=>r.values.length===2||[
    'explicit.stat_1202301673','explicit.stat_681332047','explicit.stat_2194114101','explicit.stat_3714003708'
  ].includes(r.id)):explicit.slice(0,explicit.length>2?2:1)
  const rarityGloves=magic&&!gaps&&item.category==='手套'&&
    explicit.some(r=>r.effect==='item_rarity_increased')&&
    (explicit.length===1||explicit.length===2&&explicit.some(r=>r.effect==='maximum_life'))
  const conditions=mapped.map(r=>{
    const gap=gaps?.[r.label]??0
    const attackRange=item.rarity==='稀有'&&['手套','单手剑'].includes(item.category)&&r.values.length===2
    const required=magic||unique||r.origin==='implicit'||(gaps?gap>0:core.includes(r)||attackRange)
    // 魔法鞋的固定移速档会落入相邻档的 ±20% 窗口，按实值分开估价。
    if(!gaps&&magic&&category==='armour.boots'&&r.key==='explicit/movement_speed_increased')
      return {...r,required,min:r.value,max:r.value}
    if(!gaps&&r.effect==='charm_slots')return {...r,required,min:r.value,max:r.value}
    const rarityBase=rarityGloves&&r.origin==='explicit'
    const min=unique||flask||magicJewel||rarityBase||jewel&&openJewelSlot(item)||fullRolls.has(r.key)?r.value:gaps?Math.max(1,Math.ceil(gap||r.value*0.8)):Math.max(r.floor,Math.round(r.value*800)/1000)
    return {...r,required,min,max:gaps||unique?undefined:Math.round(r.value*1200)/1000}
  })
  const excludeSpeed=!gaps&&item.rarity==='稀有'&&category==='armour.boots'&&
    !all.some(r=>r.effect==='movement_speed_increased')
  const exclude=excludeSpeed?['explicit.stat_2250533757']:[]
  const limit=capacity({category,status:'any',currency:'',base:item.base,level:gaps?level:undefined,exclude})-1
  const {used,dropped}=selectConditions(conditions,limit)
  const review=all.filter(r=>r.reason).map(r=>({raw:r.raw,tier:r.tier,reason:r.reason}))
  for(const s of item.unmatched)if(!ignoredLine(item,s))review.push({raw:s,tier:null,reason:'未识别行，需原文一致'})
  const optional=used.filter(r=>!r.required)
  const blocked=item.unknownElements.length?'元素面板无法区分':normal?'':!all.length?'缺少可比较的词缀':
    !unique&&!explicit.length?'没有可唯一映射的显式属性，请手动核对':''
  const lines=(origin:string)=>all.filter(r=>r.origin===origin).map(r=>r.raw.replace(/\s+/g,'')
    .replace(/\([+-]?\d+(?:\.\d+)?-[+-]?\d+(?:\.\d+)?\)/g,'')).join('\n')
  const checks=unique?uniqueChecks.filter(c=>c.name===item.name&&c.corrupted===status(item).startsWith('true/')&&
    c.matches(lines('explicit'),lines('enchant'))):[]
  function query(relaxed=false){
    const filters=used.filter(r=>!relaxed||r.required).map(({id,min,max})=>({id,value:{min,...max!=null&&{max}}}))
    const instant=flask&&all.some(r=>r.origin==='explicit'&&r.effect==='mod:立即回复')
    const criteria=instant?[...filters,{id:'explicit.stat_1526933524',value:{}}]:filters
    const extra=checks.flatMap(c=>c.filters).filter(f=>!criteria.some(r=>r.id===f.id)).slice(0,Math.max(0,limit-criteria.length))
    const search=[...criteria,...extra]
    return {status:{option:baseFilter||flask||jewel?'securable':'any'},type:item.base,...unique&&{name:item.name},
      stats:[...search.length?[{type:'and',filters:search}]:[],
        ...excludeSpeed?[{type:'not',filters:exclude.map(id=>({id}))}]:[]],filters:{
        type_filters:{filters:{category:{option:category},rarity:{option:normal?'normal':magic?'magic':unique?'unique':'rare'},
          ...baseFilter&&{ilvl:{min:item.itemLevel!,...magic&&{max:item.itemLevel!}}}}},
        ...(baseFilter||flask||jewel||unique)&&{misc_filters:{filters:{corrupted:{option:status(item).startsWith('true/')?'true':'false'}}}},
        ...gaps&&level&&{req_filters:{filters:{lvl:{max:level}}}}
      }}
  }
  return {used,dropped,optional,review,blocked,query,checks,unique,normal,baseFilter,category,excludeSpeed}
}
export type Draft=ReturnType<typeof priceDraft>

// 国服会把一条复合魔法词缀拆成多个同名、同阶的前缀或后缀。未标注的词缀仍分开计数。
function baseModCount(item:Item){
  if(item.rarity!=='魔法')return item.mods.length
  return new Set(item.mods.map((m,i)=>m.name&&m.tier&&source(m)==='explicit'&&(m.type==='prefix'||m.type==='suffix')
    ?JSON.stringify([m.type,m.name,m.tier]):i)).size
}

// 仅在三条词缀的前后缀来源均可确认时判断空位。
function openJewelSlot(item:Item){
  if(item.category!=='珠宝'||item.rarity!=='稀有'||!['红玉','蓝玉','翡翠'].includes(item.base))return
  const mods=item.mods.filter(m=>m.type!=='implicit'&&m.type!=='enchant')
  if(mods.length!==3||mods.some(m=>m.type!=='prefix'&&m.type!=='suffix'))return
  const prefixes=mods.filter(m=>m.type==='prefix').length
  return prefixes===2?'空后缀':prefixes===1?'空前缀':undefined
}

// Server-only second pass. Search IDs cannot express variant text, sockets or every source.
export function comparableItem(item:Item,candidate:Item,draft:Draft,relaxed:boolean){
  if(categoryOf(candidate)!==draft.category||item.base!==candidate.base||item.rarity!==candidate.rarity||
    draft.unique&&item.name!==candidate.name)return '名称、类别或基底不同'
  if(draft.baseFilter){
    if(draft.normal){
      if(!candidate.itemLevel||candidate.itemLevel<item.itemLevel!||candidate.itemLevel>100)return '基底物等不足或无效'
    }else if(item.itemLevel!==candidate.itemLevel)return '基底物品等级不同'
    if(socketCount(item)!==socketCount(candidate))return '基底插槽数量不同'
    if(!draft.normal){
      const sides=(i:Item)=>new Set(i.mods.map(m=>m.type).filter(t=>t==='prefix'||t==='suffix'))
      const target=sides(item),listed=sides(candidate)
      if(target.size===1&&listed.size===2)return target.has('prefix')?'挂牌已占用空后缀':'挂牌已占用空前缀'
    }
    if(baseModCount(item)!==baseModCount(candidate)||
      !draft.normal&&item.mods.flatMap(m=>m.stats).length!==candidate.mods.flatMap(m=>m.stats).length)return '基底词缀数量不同'
  }
  if(status(item)!==status(candidate))return '腐化、镜像、分裂或品质不同'
  const slot=!relaxed&&openJewelSlot(item)
  if(slot&&openJewelSlot(candidate)!==slot)return '珠宝未保留或无法确认'+slot
  const residual=(i:Item)=>i.unmatched.map(s=>s.trim()).filter(s=>!ignoredLine(i,s)).sort()
  if(JSON.stringify(residual(item))!==JSON.stringify(residual(candidate))||candidate.unknownElements.length)return '未映射文本或元素面板不同'
  const skills=(i:Item)=>draft.normal?i.skills.map(s=>s.replace(/^等级\s*\d+\s*/,'')):i.skills
  if(JSON.stringify(skills(item))!==JSON.stringify(skills(candidate)))return '自带技能不同'
  const near=(a:number,b?:number)=>b!=null&&Number.isFinite(a)&&Math.abs(a-b)<=Math.abs(a)*0.2
  for(const key of ['criticalChance','attacksPerSecond'] as const)
    if(item[key]!=null&&!near(item[key],candidate[key]??undefined))return '武器面板不同'
  for(const [key,v] of Object.entries(item.defences))if(!near(v,candidate.defences[key]))return '防御面板不同'
  for(const [key,v] of Object.entries(item.damage)){
    const next=candidate.damage[key as keyof Item['damage']]
    if(!near(v.min,next?.min)||!near(v.max,next?.max))return '伤害面板不同'
  }
  const expected=features(item),actual=features(candidate)
  if(draft.excludeSpeed&&actual.some(r=>r.effect==='movement_speed_increased'))return '无移速鞋与移速鞋不同'
  if(magicFlask(item)&&expected.length!==actual.length)return '药剂词缀条目不同'
  if(draft.unique&&socketCount(item)!==socketCount(candidate))return '传奇插槽数量不同'
  if(draft.unique&&(expected.length!==actual.length||
    Object.keys(item.damage).length!==Object.keys(candidate.damage).length||
    Object.keys(item.defences).length!==Object.keys(candidate.defences).length))return '传奇变体不同'
  const ignored=new Set([...draft.dropped,...relaxed?draft.optional:[]].map(r=>r.key))
  const bounds=new Map(draft.used.map(r=>[r.key,r]))
  for(const r of expected){
    if(ignored.has(r.key))continue
    const range=bounds.get(r.key)
    const found=actual.findIndex(a=>a.key===r.key&&a.value>=(range?.min??-Infinity)&&a.value<=(range?.max??Infinity)&&r.values.length===a.values.length&&
      r.values.every((v,i)=>near(v,a.values[i])&&(!draft.unique||
        (r.origin==='enchant'||r.origin==='implicit'||/降低|减少|总降/.test(r.raw)?v===a.values[i]:a.values[i]>=v))))
    if(found<0)return draft.unique?'传奇变体或数值不同':'来源、词缀或数值不同'
    actual.splice(found,1)
  }
  return ''
}
