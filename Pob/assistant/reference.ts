import {z} from 'zod'
import {allowedTables,catalogue,categories,compatible,effects,fresh,names,parts,poolNames,
  searchEntries,supportValues,unweighted,variants,version,type Entry} from '../src/reference.ts'
import {at,gemLines,mechanics,partsOf,statLines} from '../src/mechanics.ts'
import {specialVersion} from '../src/affixes.ts'
import {equipmentVersion,runeEffects} from '../src/equipmentLibrary.ts'
import {treeVersion} from '../src/passives.ts'
import {emptyLoadout,skillRequirements,supports} from '../src/gems.ts'
import {name,page,paging,tool} from './common.ts'

export const snapshots={reference:version,special:specialVersion,equipment:equipmentVersion,tree:treeVersion,gems:emptyLoadout().version}
const modFilter={
  pool:name.optional().describe('装备词缀的属性分类，如手套（力智）或 Gloves_str_int'),
  itemLevel:z.int().min(1).max(100).optional()
}
function poolId(value?:string){
  if(!value)return ''
  const match=Object.keys(poolNames).find(k=>k===value||poolNames[k]===value)
  if(!match)throw Error('未知属性分类，可选 '+Object.values(poolNames).join('、'))
  return match
}

export const search=tool('查词条库，按空格组合中英文、效果、标签或编号。用返回的 key 查详情。',{
  category:z.enum(categories).describe(Object.entries(names).map(([k,v])=>k+' '+v).join('，')),
  query:name.optional(),...paging,...modFilter,tag:name.optional().describe('标签，符文可选镶嵌效果或羁绊效果'),
  first:name.optional().describe('部位（如单手剑、胸甲）、天赋类型或宝石属性'),
  second:name.optional().describe('前缀/后缀、特殊来源、渎灵词缀来源名称、增幅器类型（如符文、灵核）、传奇大类（如武器、防具）、升华或等阶'),
  maxLevel:z.int().min(1).max(100).optional().describe('符文和传奇的最高需求等级，保留未标等级的条目')
},args=>{
  if(args.category!=='mod'&&(args.pool||args.itemLevel))throw Error('pool 和 itemLevel 只适用于 mod')
  if(args.maxLevel&&args.category!=='rune'&&args.category!=='unique')throw Error('maxLevel 只适用于 rune 和 unique')
  const q={...fresh(args.category),query:args.query??'',first:args.first??'',second:args.second??'',
    pool:poolId(args.pool),level:String(args.itemLevel??args.maxLevel??''),tag:args.tag??''}
  const {rows}=searchEntries(q,new Set())
  const result=page(rows,args)
  return {snapshots,...result,rows:result.rows.map(e=>{
    const row={key:e.key,name:e.name,subtitle:e.subtitle}
    if(e.kind==='rune')return {...row,type:e.item.type,level:e.item.level,
      effects:runeEffects(e.item,q.first,q.tag).map(({kind,targets,text})=>({kind,targets,text}))}
    if(e.kind==='desecrated')return {...row,source:e.item.name,group:e.item.group,referenceLevel:e.item.level}
    if(e.kind==='unique')return {...row,level:e.item.level,base:e.item.base,category:e.item.category}
    return row
  })}
})

function gemInfo(e:Extract<Entry,{kind:'skill'|'support'}>,args:{level?:number,related?:string,offset?:number,limit?:number}){
  const g=e.item,level=g.support?1:args.level??g.tier
  if(g.support&&args.level)throw Error('辅助宝石不支持指定等级')
  if(!g.support&&level<g.tier)throw Error('该宝石最低等级为 '+g.tier)
  const i=level-1
  const requirements=g.support?[]:skillRequirements(g,level)
  const detail=g.support?{values:supportValues[g.id],family:g.family,costPercent:g.cost,reservePercent:g.reserve,
    extraSpirit:g.extra,excludes:[...supports.values()].filter(s=>s!==g&&s.family.some(f=>g.family.includes(f))).map(s=>s.name)}:
    {level,requiredLevel:g.req[i]||1,weapon:g.weapon,requiredInt:requirements.find(r=>r.name==='智慧')?.value,
      requiredAttributes:Object.fromEntries(requirements.map(r=>[r.name,r.value])),
      mana:g.mana?.[i],spirit:g.spirit?.[i],crit:g.crit?.[i],cooldown:at(mechanics[g.id].cooldown,level),
      parts:partsOf(g.id).map(p=>({name:p.name,attackPercent:p.attack?Math.round(at(p.attack,level)*100):undefined}))}
  const filter=args.related?.toLowerCase()??''
  const pairs=compatible(g).filter(s=>[s.id,s.en,s.name].some(k=>k.toLowerCase().includes(filter)))
    .map(s=>({key:(s.support?'support:':'skill:')+s.id,name:s.name}))
  return {en:g.en,tier:g.tier,tags:g.tags,effect:effects[g.id],...detail,lines:gemLines(g.id),stats:statLines(g.id,level),
    compatible:page(pairs,args),note:'仅检查一对宝石的兼容性，已有连接和精魂仍需校验。'}
}
export const detail=tool('按 key 查等阶数值、符文各部位效果、传奇整件词条和需求、基底、天赋替换、宝石效果及兼容列表。',{
  key:name,...modFilter,level:z.int().min(1).max(20).optional().describe('主动宝石等级'),
  related:name.optional().describe('筛选兼容宝石，如快速施法'),...paging
},args=>{
  const e=catalogue().find(entry=>entry.key===args.key)
  if(!e)throw Error('没有该 key，请先用 pob_search 查找')
  const header={snapshots,key:e.key,name:e.name,subtitle:e.subtitle}
  if(e.kind!=='mod'&&(args.pool||args.itemLevel))throw Error('pool 和 itemLevel 只适用于 mod')
  if(e.kind==='skill'||e.kind==='support')return {...header,...gemInfo(e,args)}
  if(args.level||args.related)throw Error('level 和 related 只适用于宝石')
  if(e.kind==='rune'||e.kind==='unique')return {...header,entry:e.item,
    url:'https://poe2db.tw/cn/'+(e.kind==='rune'?e.item.id:e.item.slug),
    note:e.kind==='rune'?'level 为空表示来源未标等级。羁绊效果需另外满足条件，部位以词缀池为参考。':
      'cultivated 为独立变体，hidden 为来源隐藏字段。试穿需要实物面板和词条。'}
  if(e.kind==='passive')return {...header,node:e.item,variants:variants(e.item.id)}
  if(e.kind!=='mod')return {...header,entry:e.item}
  const pool=poolId(args.pool)
  const tables=allowedTables(e.item,'',pool,false).flatMap(t=>{
    const pools=t.pools.filter(k=>!pool||k===pool)
    const rows=t.rows.filter(r=>!args.itemLevel||r.level<=args.itemLevel)
    if(!rows.length)return []
    return [{pools:pools.map(k=>poolNames[k]),unweighted:pools.filter(k=>unweighted.includes(k)).map(k=>poolNames[k]),rows}]
  })
  return {...header,type:e.item.type,tags:e.tags,tables,note:'level 为最低物等。unweighted 分类无正权重记录，不能据此判断可随机获得。'}
})
