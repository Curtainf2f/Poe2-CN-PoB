import {readdirSync,readFileSync,statSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'
import {decode,type Library} from '../src/plans.ts'
import {hash} from './snapshot.ts'
import {isMulti,skills,socketed,type Link} from '../src/gems.ts'
import {effectiveLevel,partsOf} from '../src/mechanics.ts'
import {movementSkills} from '../src/rating.ts'
import {active,nodeText,resolve as passive} from '../src/passives.ts'
import {combinedTree,passiveBudget} from '../src/weaponTrees.ts'
import {jewelPositions} from '../src/jewels.ts'
import {itemJewel} from '../src/jewelStats.ts'
import {weaponSkills} from '../src/weaponSkills.ts'
import {giantsBlood,gearFor,slots,targets,weaponSlots,weaponSets,type Item,type WeaponSet} from '../src/equipment.ts'
import {gemRequirements,skillProfile,manaRegeneration,mod} from '../src/battleRules.ts'
import {panelDefences} from '../src/survival.ts'
import {unmodelled} from '../src/totals.ts'
import {character,round} from '../src/character.ts'
import {gearRequirements} from '../src/assessment.ts'
import {name,numberOrName,page,paging,select,tool} from './common.ts'

export const projectRoot=fileURLToPath(new URL('../../',import.meta.url))
// Only accept actual directory entries. A tool argument is never used as a path.
function files(prefix='',root=projectRoot){
  if(prefix==='saves/'&&!readdirSync(root,{withFileTypes:true}).some(f=>f.name==='saves'&&f.isDirectory()))return []
  return readdirSync(resolve(root,prefix),{withFileTypes:true})
    .filter(f=>f.isFile()&&/\.json$/i.test(f.name)&&!['tsconfig.json','package.json'].includes(f.name))
    .map(f=>prefix+f.name)
}
function read(file:string,root=projectRoot){
  const path=resolve(root,file)
  const stat=statSync(path)
  if(stat.size>32*1024*1024)throw Error('文件超过 32 MiB，未读取')
  try{
    const raw=readFileSync(path,'utf8')
    const library=decode(raw)
    return {library,revision:hash(raw),source:{file,modified:stat.mtime.toISOString()}}
  }catch(err){
    if(err instanceof SyntaxError)throw Error('不是有效 JSON')
    throw err
  }
}
export function saveFiles(root=projectRoot){
  const main=files('',root),saved=files('saves/',root)
  const all=[...main,...saved,...files('Pob/',root),...files('Pob/examples/',root)]
  const defaults=main.length?main:saved
  return {all,primary:defaults.length===1?defaults[0]:undefined}
}
export function listSaves(){
  return saveFiles().all.map(file=>{
    try{
      const {source,library:{plans,items,active}}=read(file)
      return {...source,items:items.length,active:active+1,plans:plans.map((p,i)=>({plan:i+1,name:p.name,level:p.skills?.level}))}
    }catch(err){return {file,error:(err as Error).message}}
  })
}
export const save={
  file:name.optional().describe('pob_list 返回的文件名。根目录有唯一存档时可省略，根目录无存档时使用 saves/ 中的唯一存档'),
  plan:numberOrName.optional().describe('方案编号从 1 开始，或完整名称。省略取存档选中方案')
}
export const setNumber=z.union([z.literal(1),z.literal(2),z.literal(3)])
export const buildInput={...save,mode:setNumber.optional().describe('临时指定武器组')}
type Selection={file?:string,plan?:number|string,mode?:WeaponSet}
export function openSave(args:Selection,root=projectRoot){
  const {all,primary}=saveFiles(root)
  const file=args.file??primary
  if(!file||!all.includes(file))throw Error('请用 pob_list 查看存档并指定 file')
  const {library,source,revision}=read(file,root)
  return selectPlan(args,library,source,revision)
}
export function selectPlan(args:Selection,library:Library,source:{file:string,modified:string},revision:string){
  const index=args.plan==null?library.active:select(library.plans,args.plan,'方案',p=>[p.name])
  let plan=library.plans[index]
  // A comparison can select multiple plans or modes from one decoded library.
  // Keep its original selection and starting weapon sets intact.
  library={...library,active:index}
  if(args.mode){
    if(!plan.skills)throw Error('方案未设置角色和武器组')
    if(!weaponSets(plan).includes(args.mode))throw Error('武器组 Ⅲ 需要武器大师点出多面大师')
    plan={...plan,skills:{...plan.skills,mode:args.mode}}
    library.plans=library.plans.slice()
    library.plans[index]=plan
  }
  return {library,plan,revision,source:{...source,plan:index+1,name:plan.name,level:plan.skills?.level??null,mode:plan.skills?.mode??1}}
}

export function itemInfo(item:Item,id?:number){
  return {item:id==null?undefined:id+1,name:item.name,base:item.base,category:item.category,rarity:item.rarity,
    requiredLevel:item.requiredLevel,requirements:item.requirements,simulated:item.simulation?.status,locked:item.locked}
}
export function groupInfo(g:Link,index:number,p:ReturnType<typeof character>){
  const s=skills.get(g.id)!,r=skillProfile(g,p).reservations.get(g)!
  return {group:index+1,name:s.name,id:g.id,requirements:gemRequirements(g,p),enabled:g.enabled,weaponSet:g.weaponSet,level:g.level,quality:g.quality,count:r.count,
    ...(isMulti(s)?{autoCount:r.auto,spiritEach:r.each,spiritTotal:r.total}:{}),
    supports:socketed(g).map(s=>s.name),parts:partsOf(g.id).map(p=>p.name)}
}
export function stats(p:ReturnType<typeof character>){
  return {supportCounts:p.colors,stats:Object.fromEntries(p.rows.map(r=>[r.name,r.value])),spirit:{total:p.spiritTotal,...p.spirit,fixed:!!p.loadout.spirit},
    stage:p.campaign.stage,elementalPenalty:p.campaign.penalty,manaRegen:round(manaRegeneration(p)),
    panelDefences:{...panelDefences(p),windDancerStages:mod(p,'风舞者层数')}}
}
export function omissions(p:ReturnType<typeof character>){
  return {gear:p.excluded.filter(unmodelled)
    .map(({slot,raw,reason})=>({slot,raw,reason})),passives:p.extra,campaign:p.campaign.notes}
}
export const build=tool('读取磁盘方案的角色、属性、装备编号、技能组及形态、天赋和未计入效果。', {
  ...buildInput,passives:z.boolean().optional().describe('展开各天赋及武器组归属')
},args=>{
  return describeBuild(openSave(args),args.passives)
})
export function describeBuild({library,plan,source}:ReturnType<typeof openSave>,passives=false){
  const p=character(library),r=p.route
  const map=combinedTree(plan),points=passiveBudget(plan,map)
  const movement=movementSkills(p.loadout)
  const requirements=gearRequirements(library.items,plan,p)
  return {source,role:p.role.name,ascendancy:p.asc?.name,...stats(p),lifeRegen:round(p.regen),
    independentTrees:!!plan.route2,
    grantedSkills:p.grantedSkills.map(w=>({
      key:w.key,source:w.source,node:w.node,name:w.skill.name,level:w.level,effectiveLevel:w.effectiveLevel,
      sockets:w.limit,supports:socketed(w).map(s=>s.name),spirit:p.reservations.get(w.group)?.total})),
    weaponSkills:weaponSkills(plan,library.items,n=>p.alternate(n).activeGear).map(w=>({
      key:w.key,mode:w.mode,slot:w.slot,name:w.skill.name,level:w.level,sockets:w.limit,enabled:w.enabled,
      supports:socketed(w).map(s=>s.name),counted:w.enabled&&w.mode===p.loadout.mode?Math.min(w.limit,w.supports.length):0})),
    weaponSets:p.sets.map(mode=>{
      const gear=gearFor(plan,mode)
      return {mode,legacyShared:mode!==3&&!plan.weapon2,...Object.fromEntries(weaponSlots.map(slot=>[slot,gear[slot]==null?null:gear[slot]+1]))}
    }),
    jewels:[...jewelPositions(r)].map(([i,socket])=>{
      const {name,known,unknown}=itemJewel(library.items[i])
      return {socket,item:i+1,name,known,unknown}
    }),
    gear:slots.flatMap(slot=>{
      const i=p.gear[slot]
      if(i==null)return []
      const item=library.items[i]
      const anointments=p.anointments.filter(a=>a.slot===slot)
      return [{slot,item:i+1,name:item.name,base:item.base,...anointments.length&&{anointments}}]
    }),skills:p.loadout.groups.map((g,i)=>({...groupInfo(g,i,p),effectiveLevel:effectiveLevel(g,skillProfile(g,p).skillStats),
      movementKey:movement.find(s=>s.index===i)?.key})),points:{...points,budget:points.ordinary,
        first:points.sets[0].used,second:points.sets[1].used,third:points.sets[2]?.used??0,
        sockets:r.ids.filter(id=>passive(r,id).kind==='socket'&&active(r,id,p.loadout.mode)).length},
    gearIssues:requirements.issues,attributeGaps:plan.skills?requirements.gaps:null,
    passives:passives?r.ids.map(id=>{
      const n=passive(r,id)
      const owners=map.owners.get(id)
      return {id,name:n.name,stats:nodeText(n,r.choices[id]),mode:owners?.[0]===0?0:r.weapons[id]??p.loadout.mode,owners,active:active(r,id,p.loadout.mode)}
    }):undefined,omitted:omissions(p),notes:[...requirements.notes,!plan.skills?'按 1 级估算':'',!plan.route?'无天赋，按默认职业估算':''].filter(Boolean)}
}

export const items=tool('按关键词搜装备库。指定 item 返回单件原文、面板、未识别行与可用槽位。',{
  ...buildInput,...paging,query:name.optional(),item:z.int().positive().optional().describe('装备库编号，从 1 开始')
},args=>{
  const {library,plan,source}=openSave(args)
  const gear=gearFor(plan)
  const positions=jewelPositions(plan.route)
  const equipped=(i:number)=>positions.has(i)?'珠宝孔 #'+positions.get(i):slots.find(slot=>gear[slot]===i)
  if(args.item!=null){
    const i=args.item-1,it=library.items[i]
    if(!it)throw Error('找不到装备 #'+args.item)
    return {source,...itemInfo(it,i),slot:equipped(i),targets:targets(it,giantsBlood(plan)),damage:it.damage,defences:it.defences,
      raw:it.raw,unmatched:it.unmatched,unknownElements:it.unknownElements,review:it.simulation?.review}
  }
  const tokens=args.query?.toLowerCase().split(/\s+/)??[]
  const result=library.items.flatMap((it,i)=>{
    const slot=equipped(i)
    const text=[it.raw,slot,it.simulation?'模拟':'','#'+(i+1)].join(' ').toLowerCase()
    return tokens.every(t=>text.includes(t))?[{...itemInfo(it,i),slot}]:[]
  })
  return {source,...page(result,args)}
})
