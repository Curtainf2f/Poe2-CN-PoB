import data from '../data/workbench.json' with {type:'json'}
import type {Component} from './catalogRules.ts'
import {targets,type Item} from './equipment.ts'
import {parseItem} from './parser.ts'

export type Base = {
  id:string, name:string, english:string, category:string, pool:string, tags:string[],
  requirements:{level?:number,str?:number,dex?:number,int?:number}, defences:Record<string,number>,
  implicit?:Component, weapon?:{min:number,max:number,criticalChance:number,attacksPerSecond:number,skill:string}
}
export type Affix = {
  id:string, group:string, type:'prefix'|'suffix', name:string, minLevel:number,
  tags:string[], components:Component[]
}
export const bases=data.bases as Base[]
export const mods=new Map((data.mods as Affix[]).map(m=>[m.id,m]))
const pools:Record<string,Record<string,number>>=data.pools
export const sourceVersion=data.version+' / '+data.snapshot+' / '+data.commit.slice(0,10)
export const limits:Record<string,number>={'普通':0,'魔法':1,'稀有':3}
export const types={prefix:'前缀',suffix:'后缀',implicit:'基底',explicit:'显式',unique:'传奇',rune:'符文',other:'其他'}
export type Value=number|null
export type Roll={id:string,group:string,tier:number,values:Value[][]}
export type Draft={
  baseId:string,level:Value,rarity:string,title:string,rolls:Roll[],
  implicit:Value,sourceRaw:string|null,locked:number[],sampleMatch?:boolean
}
export type Simulation={version:string,draft:Draft,status:'checked'|'pending',notes:string[],review?:string}

export function findBase(id:string){return bases.find(b=>b.id===id)}
export function baseOf(item:Item){
  const options=bases.filter(b=>b.category===item.category && (b.name===(item.base||item.name)||
    (!item.base && item.rarity==='魔法' && item.name.endsWith(' '+b.name))))
  return options.length===1 ? options[0] : undefined
}
export function tierOf(base:Base,id:string){return pools[base.pool][id]}
export function pool(base:Base){return Object.keys(pools[base.pool]).map(id=>mods.get(id)!)}
export function isLocal(mod:Affix){return mod.components.some(c=>c.scope==='local')}
export function rollFor(base:Base,mod:Affix,end:'min'|'max'='min'):Roll{
  return {id:mod.id,group:mod.group,tier:tierOf(base,mod.id),
    values:mod.components.map(c=>c.values.map(r=>r[end]))}
}
export function blank(base=bases[0]):Draft{
  return {baseId:base.id,level:Math.max(5,base.requirements.level??1),rarity:'稀有',title:'',rolls:[],
    implicit:base.implicit?.values[0].min??null,sourceRaw:null,locked:[]}
}
export function switchBase(draft:Draft,base:Base):Draft{
  if(base.id===draft.baseId) return draft
  return {...draft,baseId:base.id,implicit:base.implicit?.values[0].min??null,
    rolls:draft.rolls.map(r=>({...r,tier:tierOf(base,r.id)??r.tier}))}
}

type Line=Item['mods'][number]['stats'][number]
function matches(c:Component,s:Line){
  if(s.statId!==c.statId) return false
  const endpoints=s.low&&s.high?[s.low,s.high]:[s]
  return endpoints.length===c.values.length && c.values.every(({min,max},i)=>{
    const e=endpoints[i]
    return min===max ? e.value===min : min===e.min && max===e.max
  })
}
// WeGame omits ranges and tier names. Reuse the sample only for an exact, unambiguous
// match on item identity, the panel and the complete multiset of typed modifiers.
function signature(item:Item){
  const rows=item.mods.map(m=>JSON.stringify([m.type,m.stats.map(s=>
    s.raw.replace(/\([\d.]+-[\d.]+\)/g,'').replace(/\s/g,''))])).sort()
  return JSON.stringify([item.category,item.rarity,item.name,baseOf(item)?.id,item.itemLevel,
    item.requiredLevel,item.defences,item.properties,item.physicalDamage,item.criticalChance,item.attacksPerSecond,
    item.skills,rows])
}
export function copyDraft(item:Item,samples:Item[]=[]):Draft{
  if(item.simulation && !item.simulation.review) return JSON.parse(JSON.stringify(item.simulation.draft))
  const base=baseOf(item)
  if(!base) throw Error('尚未收录此基底')
  if(samples.length && !item.unmatched.length && item.mods.length && item.mods.every(m=>
    !m.tier&&!m.name&&!m.tags.length&&m.stats.every(s=>s.statId&&s.min==null&&s.low?.min==null&&s.high?.min==null))){
    const key=signature(item)
    const matches=samples.filter(s=>signature(s)===key)
    if(new Set(matches.map(m=>JSON.stringify(m.mods))).size===1){
      const sample=copyDraft(matches[0])
      if(!sample.locked.length) return {...sample,sourceRaw:item.raw,sampleMatch:true}
    }
  }
  const draft:Draft={...blank(base),sourceRaw:item.raw,rarity:item.rarity,level:item.itemLevel,
    title:item.rarity==='稀有'?item.name:'',implicit:null}
  const options=pool(base)
  const localIndices:number[]=[]
  item.mods.forEach((m,index)=>{
    if(m.type==='implicit' && base.implicit && m.stats.length===1 &&
      matches(base.implicit,m.stats[0]) && draft.implicit===null){
      draft.implicit=m.stats[0].value!
      return
    }
    const hits=options.filter(t=>t.type===m.type && t.name===m.name && tierOf(base,t.id)===m.tier &&
      (!m.tags.length||[...m.tags].sort().join() === [...t.tags].sort().join()) &&
      t.components.length===m.stats.length && t.components.every((c,i)=>matches(c,m.stats[i])))
    if(hits.length!==1){draft.locked.push(index);return}
    if(isLocal(hits[0])) localIndices.push(index)
    const values=m.stats.map(s=>s.low&&s.high?[s.low.value,s.high.value]:[s.value!])
    draft.rolls.push({...rollFor(base,hits[0]),values})
  })
  if(localIndices.length&&!context(draft).localSafe){
    draft.locked.push(...localIndices)
    draft.rolls=draft.rolls.filter(r=>!isLocal(mods.get(r.id)!))
  }
  return draft
}

// Limit local damage edits to the unmodified Shortsword and the two verified panel shapes.
export function context(draft:Draft){
  const base=findBase(draft.baseId)!
  const source=draft.sourceRaw===null?null:parseItem(draft.sourceRaw)
  const locked=draft.locked.map(i=>source!.mods[i])
  const original=source && baseOf(source)
  const same=original?.id===base.id
  let localSafe=true
  if(source && original?.weapon){
    const flat=source.mods.flatMap(m=>m.stats).filter(s=>s.statId==='added_physical_damage')
    const w=original.weapon
    localSafe=!source.properties.length && !source.unmatched.length && !locked.length && flat.length<=1 &&
      source.physicalDamage?.min===w.min+(flat[0]?.low?.value??0) &&
      source.physicalDamage?.max===w.max+(flat[0]?.high?.value??0) &&
      source.attacksPerSecond===w.attacksPerSecond && source.criticalChance===w.criticalChance
  }
  const canSwitch=!source || (!locked.length && !source.unmatched.length && !source.properties.length && localSafe &&
    (!original?.implicit || source.mods.some(m=>m.type==='implicit')))
  return {base,source,same,locked,localSafe,canSwitch}
}
export function counts(draft:Draft){
  const {locked}=context(draft)
  const count=(type:string)=>draft.rolls.filter(r=>mods.get(r.id)?.type===type).length+
    locked.filter(m=>m.type===type).length
  return {prefix:count('prefix'),suffix:count('suffix')}
}
export function candidateIssues(draft:Draft,mod:Affix,checkRarity=true){
  const base=findBase(draft.baseId)!
  const errors:string[]=[]
  if(!tierOf(base,mod.id)) errors.push('当前基底不支持该目录项')
  if(checkRarity&&draft.rarity==='普通') errors.push('普通装备不可添加显式词缀')
  if(!Number.isSafeInteger(draft.level)||!draft.level||draft.level<1) errors.push('物等须为正整数')
  else if(draft.level<mod.minLevel) errors.push('物等不足，需 '+mod.minLevel+' 级')
  if(isLocal(mod)&&!context(draft).localSafe) errors.push('无法核对原武器面板，局部伤害已锁定')
  return errors
}
export function valueError(value:Value,r:Component['values'][number]){
  if(value===null||!Number.isFinite(value)) return '请输入数值'
  if(value<r.min||value>r.max) return '超出范围 '+r.min+'–'+r.max
  const n=(value-r.min)/r.step
  if(Math.abs(n-Math.round(n))>1e-7) return '步长应为 '+r.step
}
export function validate(draft:Draft){
  const {base,source,locked,canSwitch,same,localSafe}=context(draft)
  const errors:string[]=[],notes:string[]=[]
  if(draft.level===null||!Number.isSafeInteger(draft.level)||draft.level<1) errors.push('物等须为正整数')
  if(!Object.hasOwn(limits,draft.rarity)) errors.push('仅支持普通、魔法和稀有装备')
  if(draft.title.length>48 || /[\r\n:：\\{}]|^-{4}/.test(draft.title.trim())) errors.push('名称请用 48 字以内的单行文字，不能包含冒号、花括号或反斜杠')
  if(!targets({...parseItem(''),category:base.category,base:base.name}).length) errors.push('未适配此装备槽位')
  if(source && !same && !canSwitch) errors.push('原件有未确认属性，无法变更基底')
  if(locked.length) notes.push(locked.length+' 条词缀缺少可靠的等阶、区间或匹配，保留原文，互斥组待核对')
  if(source?.properties.length) notes.push('额外面板属性按原文保留，不参与基底重算')
  if(source?.unmatched.length) notes.push('有未识别文本，已保留且不参与计算')
  if(!localSafe) notes.push('局部伤害无法重算，沿用原面板')
  if(base.implicit){
    if(same && draft.implicit===null) notes.push('基底词缀未确认，沿用原件记录')
    else {
      const problem=valueError(draft.implicit,base.implicit.values[0])
      if(problem) errors.push('基底词缀 · '+problem)
    }
  }else if(draft.implicit!==null) errors.push('当前基底没有可编辑的基底词缀')
  const used=counts(draft)
  for(const side of ['prefix','suffix'] as const){
    if(used[side]>limits[draft.rarity]) errors.push(draft.rarity+'装备最多 '+limits[draft.rarity]+' 条'+types[side]+'，已选 '+used[side]+' 条')
  }
  const seen=new Set<string>()
  draft.rolls.forEach(roll=>{
    const mod=mods.get(roll.id)
    if(!mod){errors.push('词缀 ID 已失效，请重新核对');return}
    const prefix=mod.name+' · '
    if(roll.group!==mod.group || (tierOf(base,roll.id) && roll.tier!==tierOf(base,roll.id))) errors.push(prefix+'等阶或词缀组已变化')
    if(seen.has(mod.group)) errors.push(prefix+'与已选词缀同组，不能重复选择')
    seen.add(mod.group)
    for(const issue of candidateIssues(draft,mod,false)) errors.push(prefix+issue)
    if(roll.values.length!==mod.components.length) errors.push(prefix+'属性数量不匹配')
    mod.components.forEach((c,j)=>{
      const values=roll.values[j]
      if(values?.length!==c.values.length){errors.push(prefix+'数值数量不匹配');return}
      c.values.forEach((range,k)=>{
        const reason=valueError(values[k],range)
        if(reason) errors.push(prefix+c.label+(c.values.length>1?(k?'上限':'下限'):'')+' '+reason)
      })
    })
  })
  return {errors,notes,status:errors.length?'conflict' as const:notes.length?'pending' as const:'checked' as const}
}

// A fixed value changes with its tier. Preserve variable rolls for explicit correction.
export function changeTier(base:Base,old:Roll,next:Affix){
  const roll=rollFor(base,next)
  if(old.group===next.group) roll.values=next.components.map((c,i)=>c.values.map((r,j)=>
    r.min===r.max?r.min:old.values[i]?.[j]??r.min))
  return roll
}
export function maximize(draft:Draft):Draft{
  const base=findBase(draft.baseId)!
  return {...draft,implicit:draft.implicit===null?null:base.implicit!.values[0].max,
    rolls:draft.rolls.map(r=>({...r,values:rollFor(base,mods.get(r.id)!,'max').values}))}
}
function render(c:Component,values:Value[]){
  return c.template.replace(/\{(\d+)\}/g,(_,idx)=>{
    const {min,max}=c.values[+idx]
    return String(values[+idx]??min)+(min===max?'':' ('+min+'-'+max+')')
  })
}
function modLines(mod:Affix,r:Roll){
  return ['{ '+types[mod.type]+'属性 "'+mod.name+'" (等阶：'+r.tier+') — '+mod.tags.join(', ')+' }',
    ...mod.components.map((c,i)=>render(c,r.values[i]))]
}
export function preview(draft:Draft,legacyRequirements=false):Item{
  const {base,source,locked,same,localSafe}=context(draft)
  const selected=draft.rolls.map(r=>({r,mod:mods.get(r.id)!}))
  const lines=['物品类别: '+base.category,'稀有度: '+draft.rarity,draft.title.trim()||'目标 · '+base.name,base.name,'--------']
  const panel=same?source!.defences:base.defences
  for(const [key,n] of Object.entries(panel)) lines.push(key+': '+n)
  if(base.weapon){
    const w=base.weapon
    const added=selected.find(s=>isLocal(s.mod))?.r.values[0]
    const damage=localSafe?{min:w.min+(added?.[0]??0),max:w.max+(added?.[1]??0),augmented:!!added}:source!.physicalDamage
    if(damage) lines.push('物理伤害: '+damage.min+'-'+damage.max+(damage.augmented?' (augmented)':''))
    const crit=same?source!.criticalChance:w.criticalChance, rate=same?source!.attacksPerSecond:w.attacksPerSecond
    if(crit!==null) lines.push('暴击率: '+crit.toFixed(2)+'%')
    if(rate!==null) lines.push('每秒攻击次数: '+rate)
  }
  const level=same?source!.requiredLevel:base.requirements.level
  if(level!=null&&!source?.properties.some(p=>p.includes("等级"))) lines.push('需求： 等级 '+level)
  // A copied item's actual requirements can differ from the base catalogue.
  if(!same&&!legacyRequirements){
    const {str,dex,int}=base.requirements
    for(const [name,n] of Object.entries({力量:str,敏捷:dex,智慧:int})){
      if(n)lines.push('需求: '+name+' '+n)
    }
  }
  if(draft.level!=null) lines.push('物品等级: '+draft.level)
  const skills=same?source!.skills:base.weapon?[base.weapon.skill]:[]
  for(const skill of skills) lines.push('获得技能: '+skill)
  if(source) lines.push('--------',...source.properties,...source.unmatched)
  lines.push('--------')
  if(base.implicit && draft.implicit!==null) lines.push('{ 基底词缀 }',render(base.implicit,[draft.implicit]))
  for(const m of locked) lines.push(m.header||'--------',...m.stats.map(s=>s.raw))
  for(const {mod,r} of selected) lines.push(...modLines(mod,r))
  return parseItem(lines.join('\n'))
}
export function saveDraft(draft:Draft):Item{
  const {status,errors,notes}=validate(draft)
  if(status==='conflict') throw Error(errors.join('；'))
  return {...preview(draft),simulation:{version:sourceVersion,status,draft:JSON.parse(JSON.stringify(draft)),notes}}
}
