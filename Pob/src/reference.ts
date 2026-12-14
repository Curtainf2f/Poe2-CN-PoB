import raw from '../data/references.json' with {type:'json'}
import {special,specialParts,type Special} from './affixes.ts'
import {gemLines,statLines} from './mechanics.ts'
import {bases,blank,mods,rollFor,tierOf,type Base} from './craft.ts'
import {describe} from './catalogRules.ts'
import {tree,kinds,roles,replacements,type Passive} from './passives.ts'
import {skills,supports,link,conflict,type Skill,type Support} from './gems.ts'

export type TierRow={level:number,name:string,text:string,editor?:string}
export type Series={pools:string[],rows:TierRow[]}
export type Family={id:string,type:'prefix'|'suffix',group:string,template:string,tags:string[],tables:Series[]}
const data=raw as unknown as {pools:Record<string,string>,unweighted:string[],mods:Family[],effects:Record<string,string>,values:Record<string,string[]>,version:string}
export const {effects,unweighted,version,values:supportValues}=data
export const poolNames=Object.fromEntries(Object.entries(data.pools).map(([key,name])=>[key,
  name.replace('str','力').replace('dex','敏').replace('int','智').replaceAll('_','').replace('(','（').replace(')','）')]))
export const parts=Object.fromEntries(Object.keys(poolNames).map(k=>[k,poolNames[k].split('（')[0]]))
export const names={mod:'装备词条',special:'特殊词条',base:'装备基底',passive:'天赋',skill:'主动宝石',support:'辅助宝石'}
export type Category=keyof typeof names
export const categories=Object.keys(names) as Category[]
export const colors=['','力量','敏捷','智慧']
export const sortKeys=new Intl.Collator('zh-CN',{numeric:true}).compare
export const unique=(values:string[])=>[...new Set(values.filter(Boolean))]
export const branches=roles.flatMap(role=>role.asc.map(a=>({...a,role:role.name})))
const classNames=new Map([...roles,...branches].map(role=>[role.id,role.name]))
export function variants(id:number){
  return Object.entries(replacements).filter(([,v])=>v[id]).map(([key,v])=>({name:classNames.get(key)!,value:v[id]}))
}
export const displayMod=(m:Family)=>m.template.replace(/[+#%]+/g,'').replace(/\s*-\s*/g,'').replace(/\s*\n\s*/g,' · ').replace(/ +/g,'').trim()
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_·]+/g,'')
export const keyOf=(kind:Category,id:string|number)=>kind+':'+id
type Info={key:string,name:string,subtitle:string,search:string,title:string,english:string,filters:string[][],tags:string[]}
type Target={kind:'mod',item:Family}|{kind:'special',item:Special}|{kind:'base',item:Base}|{kind:'passive',item:Passive}|
  {kind:'skill',item:Skill}|{kind:'support',item:Support}
export type Entry=Info&Target
function entry(t:Target,name:string,subtitle:string,filters:string[][],tags:string[],extra:string[]):Entry{
  return {...t,key:keyOf(t.kind,t.item.id),name,subtitle,filters,tags,
    title:normalized(name),english:normalized(t.kind==='base'?t.item.english:t.kind==='mod'||t.kind==='special'?t.item.group:t.item.en),search:[name,subtitle,String(t.item.id),...filters.flat(),...tags,...extra].map(normalized).join(' ')}
}
export function hasEditor(t:Series){return t.rows.some(r=>!!r.editor)}
export function allowedTables(m:Family,part:string,pool:string,editor:boolean){
  return m.tables.filter(t=>(!editor||hasEditor(t))&&t.pools.some(p=>(!part||parts[p]===part)&&(!pool||pool===p)))
}
export function craftTier(base:Base,row:TierRow,level:number){
  const mod=mods.get(row.editor??'')
  if(!mod||!tierOf(base,mod.id))throw Error('所选基底未收录该词缀')
  const draft=blank(base)
  return {...draft,level:Math.max(level||mod.minLevel,base.requirements.level??1,mod.minLevel),rolls:[rollFor(base,mod)]}
}
function build(){
  const list:Entry[]=[]
  const preferred=['IncreasedLife','IncreasedMana','FireResistance','ColdResistance','LightningResistance','ChaosResistance','Strength','Dexterity','Intelligence']
  const rank=(s:string)=>preferred.indexOf(s)<0?99:preferred.indexOf(s)
  for(const item of [...data.mods].sort((a,b)=>rank(a.group)-rank(b.group)||sortKeys(displayMod(a),displayMod(b)))){
    const pools=item.tables.flatMap(t=>t.pools)
    const categories=unique(pools.map(p=>parts[p]))
    const type=item.type==='prefix'?'前缀':'后缀'
    list.push(entry({kind:'mod',item},displayMod(item),type+' · '+categories.slice(0,3).join('、')+(categories.length>3?' 等 '+categories.length+' 类':''),
      [categories,[type]],item.tags,[item.group,item.template,...pools,...pools.map(p=>poolNames[p]),
      ...item.tables.flatMap(t=>t.rows.flatMap(r=>[r.name,r.text,r.editor??'']))]))
  }
  for(const item of special){
    const categories=unique(item.pools.map(p=>specialParts[p]??parts[p]))
    const title=item.name||item.group||item.kind
    list.push(entry({kind:'special',item},item.text.replace(/\n/g,' · '),item.kind+' · '+title,
      [categories,[item.kind]],[],[item.group,...item.pools,item.text.replace(/咒符位/g,'咒符栏')]))
  }
  for(const item of bases){
    const details=item.implicit?describe(item.implicit):Object.entries(item.defences).map(([k,v])=>k+' '+v).join(' · ')
    list.push(entry({kind:'base',item},item.name,item.category+' · '+(details||item.english),[[item.category]],[],[item.english,...item.tags]))
  }
  const order=['key','notable','small','attribute','socket']
  for(const item of [...tree.values()].filter(n=>n.kind!=='start').sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||sortKeys(a.name,b.name))){
    const asc=branches.filter(a=>a.branch===item.branch)
    const types=[kinds[item.kind]],where=item.branch?asc.map(a=>a.name):['普通天赋']
    const changes=variants(item.id)
    list.push(entry({kind:'passive',item},item.name,[...types,...where,'#'+item.id,item.stats[0]].filter(Boolean).join(' · '),
      [types,where],[],[item.en,...item.stats,...item.englishStats??[],...asc.map(a=>'升华 '+a.role+' '+a.en),
      ...changes.flatMap(c=>[c.name,c.value.name,c.value.en,...c.value.stats,...c.value.englishStats??[]]),
      ...(item.options??[]).flatMap(o=>[...o.stats,...o.englishStats])]))
  }
  for(const item of [...skills.values(),...supports.values()].sort((a,b)=>a.tier-b.tier||sortKeys(a.name,b.name))){
    const t:Target=item.support?{kind:'support',item}:{kind:'skill',item}
    const extra=item.support?[...item.family,...item.need,...item.ban]:[item.weapon,...item.types,...item.minions]
    const spirit=item.support?item.extra||item.reserve:item.types.includes('HasReservation')
    list.push(entry(t,item.name,'等阶 '+item.tier+' · '+item.tags.join(' · '),[[colors[item.color]],['等阶 '+item.tier]],item.tags,
      [item.en,effects[item.id],...gemLines(item.id),...statLines(item.id,item.tier),...supportValues[item.id]??[],spirit?'精魂保留':'',...extra]))
  }
  return list
}
let entries:Entry[]|undefined
export function catalogue(){return entries??=build()}
export const fresh=(category:Category='mod')=>({category,gemLevel:0,query:'',first:'',second:'',tag:'',pool:'',editor:false,level:'',stars:false,page:0,key:''})
export type Filter=ReturnType<typeof fresh>
export const pageSize=30
export function searchEntries(q:Filter,stars:Set<string>){
  const tokens=unique(q.query.split(/\s+/).map(normalized))
  const counts={mod:0,special:0,base:0,passive:0,skill:0,support:0}
  const rows:Entry[]=[]
  for(const e of catalogue()){
    if(q.stars&&!stars.has(e.key)||tokens.some(s=>!e.search.includes(s))) continue
    counts[e.kind]++
    if(e.kind!==q.category||q.first&&!e.filters[0].includes(q.first)||q.second&&!e.filters[1]?.includes(q.second)||
      q.tag&&!e.tags.includes(q.tag))continue
    if(e.kind==='mod'&&!allowedTables(e.item,q.first,q.pool,q.editor).some(t=>t.rows.some(r=>
      (!q.level||r.level<=+q.level)&&(!q.editor||r.editor))))continue
    rows.push(e)
  }
  if(tokens.length){
    const whole=normalized(q.query)
    const rank=(r:Entry)=>r.title===whole||r.english===whole||normalized(String(r.item.id))===whole?0:
      r.title.startsWith(whole)||r.english.startsWith(whole)?1:r.title.includes(whole)||r.english.includes(whole)?2:3
    rows.sort((a,b)=>rank(a)-rank(b))
  }
  return {counts,rows}
}
export function compatible(g:Skill|Support){
  if(g.support)return [...skills.values()].filter(s=>!conflict(link(s),g))
  const group=link(g)
  return [...supports.values()].filter(s=>!conflict(group,s))
}
