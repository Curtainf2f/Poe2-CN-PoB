import {checkTrees,editTree,splitTrees} from './weaponTrees.ts'
import {readCampaign,type Campaign} from './campaign.ts'
import {parseItem} from './parser.ts'
import {restore,slots,weaponSlots,type WeaponPair,type Gear,type Item} from './equipment.ts'
import {findBase,mods,preview,sourceVersion,validate,type Simulation} from './craft.ts'
import {readRoute,treeVersion,type Route} from './passives.ts'

import {canReserve,emptyLoadout,readLoadout,type Loadout} from './gems.ts'

import {preferences,type Preferences} from './rating.ts'
import {readConditions,type Conditions} from './battleRules.ts'

export type Weights=Omit<Preferences,'attackSkill'>
export function readWeights(source:unknown){
  const {attackSkill,...weights}=preferences(source)
  return weights
}
export type Plan={attackSkill?:string,name:string,gear:Gear,weapon2?:WeaponPair,route?:Route,route2?:Route,skills?:Loadout,campaign?:Campaign,previousFor?:string,wegame?:{id:string,label:string}}
export type Library={items:Item[],plans:Plan[],active:number,weights?:Weights,conditions?:Conditions}
export const storageKey='pob.cn.plans.1'

export function switchWeaponSet(state:Library,mode:1|2):Library{
  const {plans,active}=state,plan=plans[active]
  if((plan.skills?.mode??1)===mode)return state
  const skills={...(plan.skills??emptyLoadout()),mode}
  return {...state,plans:plans.map((p,i)=>i===active?{...p,skills}:p)}
}

export function removeItem(state:Library,id:number):Library{
  return removeItems(state,new Set([id]))
}

function remapGear(plan:Plan,lookup:(id:number)=>number|undefined):Plan{
  function remap(gear:Gear){
    const result:Gear={}
    for(const slot of slots){
      const id=gear[slot],next=id==null?undefined:lookup(id)
      if(next!=null)result[slot]=next
    }
    return result
  }
  return {...plan,gear:remap(plan.gear),...(plan.weapon2?{weapon2:remap(plan.weapon2)}:{})}
}

export function removeItems(state:Library,ids:ReadonlySet<number>):Library{
  if(!ids.size)return state
  // 槽位存的是库内下标。一次建立新旧编号对照，保留原顺序和同名物品。
  const items:Item[]=[],indices=new Map<number,number>()
  state.items.forEach((item,i)=>{
    if(ids.has(i)&&!item.locked)return
    indices.set(i,items.length)
    items.push(item)
  })
  if(items.length===state.items.length)return state
  const plans=state.plans.map(plan=>remapGear(plan,id=>indices.get(id)))
  return {...state,items,plans}
}

export function unique(plans:Plan[],base:string){
  let name=base
  for(let i=2;plans.some(p=>p.name===name);i++) name=base+' ('+i+')'
  return name
}

export function encode({items,plans,active,weights,conditions}:Library){
  // A second tree or weapon set can be added after skills. Match the field
  // order produced on reload regardless of the order in which they were edited.
  plans=plans.map(({name,gear,weapon2,previousFor,wegame,campaign,route,route2,skills,attackSkill})=>
    ({name,gear,weapon2,previousFor,wegame,campaign,route,route2,skills,attackSkill}))
  const routes=plans.some(p=>p.route)
  const skills=plans.some(p=>p.skills)
  const linked=plans.some(p=>p.wegame)
  const campaign=plans.some(p=>p.campaign)||linked
  const independent=plans.some(p=>p.route2||p.skills?.groups.some(g=>g.weaponSet))
  const pairs=plans.some(p=>p.weapon2)
  if(!pairs&&!campaign&&!skills&&!routes&&!items.some(i=>i.simulation||i.locked)) return JSON.stringify({format:'pob-cn',version:1,raw:items.map(i=>i.raw),plans,active,weights,conditions})
  return JSON.stringify({format:'pob-cn',version:independent?8:pairs?7:linked?6:campaign?5:skills?4:routes?3:2,
    entries:items.map(({raw,simulation,locked})=>({raw,simulation,locked})),plans,active,weights,conditions})
}

function invalid():never { throw new Error('方案文件不完整、版本不支持或装备槽位无效。') }
function readSimulation(item:Item,sim:Simulation){
  const d=sim?.draft
  if(!d || typeof sim.version!=='string'||!['pending','checked'].includes(sim.status)||
    !Array.isArray(sim.notes)||sim.notes.some(n=>typeof n!=='string')||
    typeof d.baseId!=='string'||typeof d.rarity!=='string'||typeof d.title!=='string'||
    !Number.isSafeInteger(d.level)||(d.implicit!==null&&!Number.isFinite(d.implicit))||
    (d.sourceRaw!==null&&typeof d.sourceRaw!=='string')||!Array.isArray(d.locked)||
    !Array.isArray(d.rolls)||d.rolls.some(r=>!r||typeof r.id!=='string'||typeof r.group!=='string'||
      !Number.isSafeInteger(r.tier)||!Array.isArray(r.values)||
      r.values.some(v=>!Array.isArray(v)||v.some(n=>!Number.isFinite(n))))) invalid()
  const original=d.sourceRaw===null?null:parseItem(d.sourceRaw)
  if(d.locked.some(i=>!Number.isInteger(i)||!original?.mods[i])||new Set(d.locked).size!==d.locked.length) invalid()
  // Historical snapshots are authoritative. Never reroll an unknown tier on import.
  if(sim.version!==sourceVersion||!findBase(d.baseId)||d.rolls.some(r=>!mods.has(r.id))){
    return {...sim,review:'目录版本或词缀 ID 已变化，保留原数值，请重新核对'}
  }
  const check=validate(d)
  if(check.errors.length || sim.status!==check.status) invalid()
  const current=preview(d)
  if(current.raw!==item.raw){
    // Pre-0.9.1 new-base drafts omitted attribute requirements. Only accept an
    // exact reproduction of the old text, keeping the saved raw snapshot intact.
    if(preview(d,true).raw!==item.raw)invalid()
    item.requirements=current.requirements
  }
  return {version:sim.version,draft:d,status:sim.status,notes:check.notes}
}
export class SnapshotMismatch extends Error{}
type ImportReport={migrated:string[],skipped:string[]}
const gemVersion=emptyLoadout().version

// Only try earlier snapshots of the same data series. Full node, route,
// skill and support validation still runs against the current catalogue.
function earlier(source:string,target:string){
  return /^\d+\.\d+-\d{8}$/.test(source)&&source.split('-')[0]===target.split('-')[0]&&source<target
}
function readLibrary(text:string,legacy:boolean,report?:ImportReport):Library{
  const data=JSON.parse(text.replace(/^\uFEFF/,''))
  if(!data) invalid()
  const entries=legacy||data.version===1 ?
    (Array.isArray(data.raw)?data.raw.map((raw:unknown)=>({raw})):null):data.entries
  if(!Array.isArray(entries)||(legacy&&!entries.length)) invalid()
  const items:Item[]=entries.map(entry=>{
    if(typeof entry?.raw!=='string') invalid()
    const item:Item=parseItem(entry.raw)
    if(!item.category || !(item.name||item.base)) invalid()
    if(entry.simulation!==undefined) item.simulation=readSimulation(item,entry.simulation)
    if(entry.locked!==undefined&&typeof entry.locked!=='boolean')invalid()
    if(entry.locked)item.locked=true
    return item
  })
  if(legacy) return {items,plans:[{name:'默认方案',gear:restore(items,data.gear??{})}],active:0}
  const {format,version,plans,active}=data
  if(format!=='pob-cn'||![1,2,3,4,5,6,7,8].includes(version)||!Array.isArray(plans)||!Number.isInteger(active)||!plans[active]) invalid()
  const names=new Set<string>(),roles=new Set<string>(),histories=new Set<string>()
  const checked:Plan[]=[]
  let selected=0
  for(const [index,p] of plans.entries()){
    if(typeof p?.name!=='string'||!p.name.trim()||names.has(p.name.trim())||
      !p.gear||typeof p.gear!=='object'||Array.isArray(p.gear)) invalid()
    names.add(p.name.trim())
    const gear=restore(items,p.gear)
    if(Object.keys(gear).length!==Object.keys(p.gear).length) invalid()
    if((p.route!==undefined&&version<3)||(p.skills!==undefined&&version<4)||(p.campaign!==undefined&&version<5)) invalid()
    const w=p.wegame
    if(w!==undefined){
      if(version<6||typeof w?.id!=='string'||!w.id.trim()||w.id.length>256||roles.has(w.id)||
        typeof w.label!=='string'||!w.label.trim()||w.label.length>512)invalid()
      roles.add(w.id)
    }
    const plan:Plan={name:p.name.trim(),gear}
    if(p.weapon2!==undefined){
      if(version<7||!p.weapon2||typeof p.weapon2!=='object'||Array.isArray(p.weapon2)||
        Object.keys(p.weapon2).some(k=>!weaponSlots.some(s=>s===k)))invalid()
      plan.weapon2=restore(items,p.weapon2)
      if(Object.keys(plan.weapon2).length!==Object.keys(p.weapon2).length)invalid()
    }
    if(typeof p.attackSkill==='string'&&p.attackSkill)plan.attackSkill=p.attackSkill
    if(p.previousFor!==undefined){
      const id=p.previousFor
      if(version<6||w||typeof id!=='string'||!id.trim()||id.length>256||histories.has(id))invalid()
      histories.add(id)
      plan.previousFor=id
    }
    if(w)plan.wegame={id:w.id,label:w.label}
    if(p.campaign!==undefined)plan.campaign=readCampaign(p.campaign)
    if(p.route!==undefined&&typeof p.route?.version!=='string')invalid()
    if(p.route2!==undefined&&(version<8||!p.route2||!p.route||p.route2.version!==p.route.version))invalid()
    function restoreTrees(){
      plan.route=readRoute({...p.route,version:treeVersion})
      if(p.route2){
        plan.route2=readRoute({...p.route2,version:treeVersion})
        checkTrees(plan.route,plan.route2)
      }
    }
    const oldTree=typeof p.route?.version==='string'&&p.route.version!==treeVersion
    const oldGems=typeof p.skills?.version==='string'&&p.skills.version!==gemVersion
    const changed=oldTree||oldGems
    const fields=[oldTree&&'天赋',oldGems&&'技能'].filter(Boolean).join('、')
    const label=plan.name+'（'+fields+'）'
    if(changed&&!report)throw new SnapshotMismatch(label+'数据版本不同，请用「导入方案」检查可恢复的副本。')
    if(p.route!==undefined&&!oldTree)restoreTrees()
    if(p.skills!==undefined&&!oldGems)plan.skills=readLoadout(p.skills)
    if(changed&&report){
      try{
        if(oldTree){
          if(!earlier(p.route.version,treeVersion))invalid()
          restoreTrees()
        }
        if(oldGems){
          if(!earlier(p.skills.version,gemVersion))invalid()
          plan.skills=readLoadout({...p.skills,version:gemVersion})
        }
      }catch{
        report.skipped.push(label)
        continue
      }
      report.migrated.push(label)
    }
    if(index===active)selected=checked.length
    checked.push(plan)
  }
  if(!checked.length)throw new SnapshotMismatch('没有可恢复的方案，版本或条目不兼容 · '+report?.skipped.join('、'))
  // A partial recovery may have skipped the linked character.
  for(const p of checked)if(p.previousFor&&!checked.some(q=>q.wegame?.id===p.previousFor))delete p.previousFor
  return {items,plans:checked,active:selected,
    ...(data.weights?{weights:readWeights(data.weights)}:{}),
    ...(data.conditions?{conditions:readConditions(data.conditions)}:{})}
}
export function decode(text:string,legacy=false):Library{
  return readLibrary(text,legacy)
}
// Only explicit append imports can opt into recovery. Opening, autosaving
// and refreshing a bound file must never drop an incompatible plan.
export function prepareImport(text:string){
  const report:ImportReport={migrated:[],skipped:[]}
  const library=readLibrary(text,false,report)
  return {library,...report}
}

// 同一原文可能对应多件装备，按出现顺序一对一匹配。
export function merge(state:Library,incoming:Library):Library{
  const items=[...state.items]
  const available=new Map<string,number[]>()
  function identity({raw,simulation}:Item){
    if(!simulation) return JSON.stringify([raw])
    const {version,draft:d,status}=simulation
    return JSON.stringify([raw,version,status,d.sourceRaw,d.baseId,d.implicit,d.locked,!!d.sampleMatch,
      d.rolls.map(r=>[r.id,r.group,r.tier,r.values])])
  }
  items.forEach((item,i)=>{
    const key=identity(item)
    if(!available.has(key)) available.set(key,[])
    available.get(key)!.push(i)
  })
  const ids=incoming.items.map(item=>available.get(identity(item))?.shift() ?? items.push(item)-1)
  ids.forEach((id,i)=>{
    if(incoming.items[i].locked&&!items[id].locked)items[id]={...items[id],locked:true}
  })
  const plans=[...state.plans]
  for(const plan of incoming.plans){
    const added={...remapGear(plan,id=>ids[id]),name:unique(plans,plan.name)}
    if(plan.wegame&&plans.some(p=>p.wegame?.id===plan.wegame!.id))delete added.wegame
    if(plan.previousFor&&state.plans.some(p=>p.wegame?.id===plan.previousFor))delete added.previousFor
    plans.push(added)
  }
  return {...state,items,plans,active:state.plans.length+incoming.active}
}

type ReadStatus={gear:boolean,weapon2?:boolean,route:boolean,groups:boolean,spirit:boolean}

// Compare the effective configuration after applying fallbacks, ignoring key order.
function configuration({gear,weapon2,route,route2,skills,campaign}:Plan){
  return JSON.stringify([gear,weapon2,route,route2,skills,campaign],(_,value)=>
    value&&typeof value==='object'&&!Array.isArray(value)
      ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value)
}

// Only live imports refresh a linked plan. File merges and copies stay independent.
export function syncRole(state:Library,incoming:Library,read:ReadStatus,bind=false){
  const source=incoming.plans[incoming.active]
  const w=source.wegame
  const index=w?state.plans.findIndex(p=>p.wegame?.id===w.id):-1
  const target=index<0&&bind&&w&&!state.plans[state.active].wegame&&!state.plans[state.active].previousFor?state.active:index
  const next=merge(state,incoming)
  const notes:string[]=[]
  if(target<0){
    notes.push('请在「剧情」中设置主线进度和奖励')
    return {library:next,updated:false,notes}
  }
  const old=state.plans[target],fresh=next.plans[next.active]
  const plan:Plan={...old,wegame:w}
  if(old.name===old.wegame?.label||old.name===source.name)
    plan.name=unique(state.plans.filter((_,i)=>i!==target),source.name)
  if(read.gear){
    plan.gear=fresh.gear
    if(read.weapon2&&fresh.weapon2)plan.weapon2=fresh.weapon2
    else if(old.weapon2)notes.push('未读取武器组 Ⅱ，保留原主副手')
  }else notes.push('装备识别不完整，保留原穿戴')
  if(fresh.route&&(read.route||!old.route)){
    const r=fresh.route
    const jewels=Object.fromEntries(Object.entries(old.route?.jewels??{}).filter(([id])=>r.ids.includes(Number(id))))
    const route={...r,budget:old.route?.budget??r.budget,jewels}
    if(old.route2){
      const pair=splitTrees({route})
      Object.assign(plan,editTree(old,1,pair.route))
      if(fresh.route2||Object.keys(r.weapons).length){
        const second=fresh.route2??pair.route2
        const jewels=Object.fromEntries(Object.entries(old.route2.jewels).filter(([id])=>second.ids.includes(+id)))
        Object.assign(plan,editTree(plan,2,{...second,budget:route.budget,jewels}))
      }else notes.push(old.route?.role===route.role?'未读取分组天赋，保留武器组 Ⅱ 的普通天赋':'职业不同，武器组 Ⅱ 的普通天赋已重置')
    }else plan.route=route
  }else if(old.route)notes.push('天赋读取不完整，保留原路线')
  if(fresh.skills){
    const previous=old.skills
    const skills={...fresh.skills}
    if(previous){
      skills.mode=previous.mode
      if(!read.spirit){skills.spirit=previous.spirit;notes.push('保留原精魂总量')}
      if(!read.groups){
        skills.groups=previous.groups
        notes.push('技能读取不完整，保留原技能组')
      }else{
        const pool=[...previous.groups]
        skills.groups=skills.groups.map(g=>{
          const i=pool.findIndex(s=>s.id===g.id)
          if(i<0)return g
          const [saved]=pool.splice(i,1)
          return {...g,enabled:saved.enabled,count:saved.count,
            ...(saved.autoCount!==undefined?{autoCount:saved.autoCount}:{}),
            ...(saved.weaponSet?{weaponSet:saved.weaponSet}:{}),
            ...(saved.override!==undefined&&canReserve(g)?{override:saved.override}:{})}
        })
      }
    }
    plan.skills=skills
  }
  notes.push(old.campaign?'已保留剧情设置':'请在「剧情」中设置主线进度和奖励')
  const plans=state.plans.map((p,i)=>i===target?plan:p)
  if(w&&configuration(old)!==configuration(plan)){
    const previous=plans.findIndex(p=>p.previousFor===w.id)
    const name=unique(plans.filter((_,i)=>i!==previous),old.name+' · 上一版')
    const {wegame,...snapshot}=old
    plans[previous<0?plans.length:previous]={...snapshot,name,previousFor:w.id}
    notes.push('更新前的配置已保留为「'+name+'」')
  }
  const library={...state,items:next.items,plans,active:target}
  return {library,updated:true,notes}
}
