import {readArchive,type MarketArchive} from './portableMarket.ts'
import {readPreferences,readPlanPreferences,type Preferences as SavedPreferences,type PlanPreferences} from './savePreferences.ts'
import {checkStoredTrees,checkTrees,checkWeaponTrees,combinedTree,projectTree,passiveBudget,pointWarnings,splitTrees,syncJewels} from './weaponTrees.ts'
import {readCampaign,type Campaign} from './campaign.ts'
import {parseItem} from './parser.ts'
import {remapJewels,restoreLegacyJewels,validateJewels} from './jewels.ts'
import {giantsBlood,equippedIds,restore,slots,weaponSlots,weaponSets,weaponLabel,weaponPair,type WeaponSet,type WeaponPair,type Gear,type Item} from './equipment.ts'
import {findBase,mods,preview,sourceVersion,validate,type Simulation} from './craft.ts'
import {prune,readRoute,treeVersion,WeaponTreeError,type Route} from './passives.ts'

import {canReserve,emptyLoadout,readLoadout,weaponKey,type Loadout} from './gems.ts'

import {preferences,type Preferences} from './rating.ts'
import {readConditions,sceneDefaults,type Conditions} from './battleRules.ts'
import {readCombo,type Combo} from './comboSteps.ts'
import type {Focus} from './encounter.ts'
import {changeLoadout} from './skillBindings.ts'
import type {Scene} from './monster.ts'

export type Weights=Omit<Preferences,'attackSkill'>
export function readWeights(source:unknown){
  const {attackSkill,...weights}=preferences(source)
  return weights
}
export type CombatChoice={combo?:Combo,focus?:Focus}
export type Plan={preferences?:PlanPreferences,uid?:string,combat?:Partial<Record<Scene,CombatChoice>>,attackSkill?:string,name:string,gear:Gear,weapon2?:WeaponPair,weapon3?:WeaponPair,route?:Route,route2?:Route,route3?:Route,skills?:Loadout,campaign?:Campaign,previousFor?:string,wegame?:{id:string,label:string}}
export type Library={marketCache?:MarketArchive,preferences?:SavedPreferences,items:Item[],plans:Plan[],active:number,weights?:Weights,conditions?:Conditions,mappingConditions?:Conditions,scene?:Scene}

export function sceneConditions(library:Pick<Library,'scene'|'mappingConditions'|'conditions'>,scene:Scene=library.scene??'boss'){
  const c=(scene==='mapping'?library.mappingConditions:library.conditions)??sceneDefaults(scene)
  return c.scene===scene?c:{...c,scene}
}

export function readChoice(value:CombatChoice|undefined,plan:Plan){
  const choice:CombatChoice={}
  const f=value?.focus
  if(f&&typeof f.id==='string'&&Number.isInteger(f.index)&&Number.isInteger(f.choice)
    &&Array.isArray(f.variants)&&f.variants.every(v=>typeof v==='string'))
    choice.focus={id:f.id,index:f.index,choice:f.choice,variants:f.variants}
  if(value?.combo)choice.combo=readCombo(value.combo,plan.skills?.groups??[])
  return choice
}
function readCombat(value:Plan['combat'],plan:Plan){
  if(!value)return
  const combat:Plan['combat']={}
  for(const scene of ['boss','mapping'] as const){
    const choice=readChoice(value[scene],plan)
    if(choice.combo||choice.focus)combat[scene]=choice
  }
  return combat.boss||combat.mapping?combat:undefined
}
export function newPlanId(){
  if(crypto.randomUUID)return crypto.randomUUID()
  // Plain HTTP on a local network may only expose getRandomValues.
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=(bytes[6]&15)|64
  bytes[8]=(bytes[8]&63)|128
  return Array.from(bytes,(n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('')
}
export function planStorageKey(documentKey:string,plan:Plan){
  return JSON.stringify(plan.uid?[documentKey,'plan',plan.uid]:[documentKey,plan.wegame?.id??plan.name])
}
export function copyPlan(source:Plan,name:string):Plan{
  const {wegame,previousFor,...fields}=source
  return {...JSON.parse(JSON.stringify(fields)),uid:newPlanId(),name}
}

export const storageKey='pob.cn.plans.1'

// A refunded ascendancy parks the third pair and its native sockets. Ordinary
// skills bound to it return to unrestricted use, as do newly created groups.
export function normalizeSets(plan:Plan):Plan{
  const s=plan.skills
  if(!s||weaponSets(plan).includes(3)||s.mode!==3&&!s.groups.some(g=>g.weaponSet===3))return plan
  return {...plan,...changeLoadout(plan,{...s,mode:s.mode===3?1:s.mode,groups:s.groups.map(g=>{
    if(g.weaponSet!==3)return g
    const {weaponSet,...group}=g
    return group
  })})}
}

export function switchWeaponSet(state:Library,mode:WeaponSet):Library{
  const {plans,active}=state,plan=plans[active]
  if((plan.skills?.mode??1)===mode||!weaponSets(plan).includes(mode))return state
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
  return {...plan,...remapJewels(plan,lookup),gear:remap(plan.gear),...(plan.weapon2?{weapon2:remap(plan.weapon2)}:{}),...(plan.weapon3?{weapon3:remap(plan.weapon3)}:{})}
}

// Gear workers return slot-based summaries. Keep all weapon sets and the
// original skill objects, but avoid cloning unused items for every market batch.
export function trialLibrary(state:Library):Library{
  const plan=state.plans[state.active]
  const ids=[...equippedIds(plan)]
  if(ids.length===state.items.length&&state.plans.length===1)return state
  const indices=new Map(ids.map((id,i)=>[id,i]))
  return {...state,active:0,plans:[remapGear(plan,id=>indices.get(id))],items:ids.map(id=>state.items[id])}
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

export function encode({marketCache,preferences,items,plans,active,weights,conditions,mappingConditions,scene}:Library){
  // The owning field defines the scene, including for older callers that
  // initialize both sets of conditions from the same defaults.
  const settings={marketCache,preferences,weights,conditions:conditions&&{...conditions,scene:'boss'},
    mappingConditions:mappingConditions&&{...mappingConditions,scene:'mapping'},scene}
  // A second tree or weapon set can be added after skills. Match the field
  // order produced on reload regardless of the order in which they were edited.
  let socketed=items.some(i=>i.category==='珠宝'&&i.raw.trimStart().startsWith('计入珠宝｜'))
  plans=plans.map(plan=>{
    checkStoredTrees(plan,'方案「'+plan.name+'」')
    if(validateJewels(plan,items))socketed=true
    const {name,gear,weapon2,weapon3,previousFor,wegame,campaign,route,route2,route3,skills,attackSkill,combat}=plan
    return {name,preferences:plan.preferences,uid:plan.uid,gear,weapon2,weapon3,previousFor,wegame,campaign,route,route2,route3,skills,attackSkill,combat:readCombat(combat,plan)}
  })
  const routes=plans.some(p=>p.route)
  const skills=plans.some(p=>p.skills)
  const linked=plans.some(p=>p.wegame)
  const campaign=plans.some(p=>p.campaign)||linked
  const independent=plans.some(p=>p.route2||p.skills?.groups.some(g=>g.weaponSet))
  const native=plans.some(p=>p.weapon3||p.route3||p.skills?.weaponLinks||p.skills?.grantLinks||p.skills?.mode===3||p.skills?.groups.some(g=>g.weaponSet===3))
  const pairs=plans.some(p=>p.weapon2||p.weapon3)
  if(!socketed&&!pairs&&!campaign&&!skills&&!routes&&!items.some(i=>i.simulation||i.locked)) return JSON.stringify({format:'pob-cn',version:1,raw:items.map(i=>i.raw),plans,active,...settings})
  return JSON.stringify({format:'pob-cn',version:socketed?10:native?9:independent?8:pairs?7:linked?6:campaign?5:skills?4:routes?3:2,
    entries:items.map(({raw,simulation,locked})=>({raw,simulation,locked})),plans,active,...settings})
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
  if(format!=='pob-cn'||![1,2,3,4,5,6,7,8,9,10].includes(version)||!Array.isArray(plans)||!Number.isInteger(active)||!plans[active]) invalid()
  const ids=new Set<string>(),names=new Set<string>(),roles=new Set<string>(),histories=new Set<string>()
  const checked:Plan[]=[]
  let selected=0
  for(const [index,p] of plans.entries()){
    if(typeof p?.name!=='string'||!p.name.trim()||names.has(p.name.trim())||
      !p.gear||typeof p.gear!=='object'||Array.isArray(p.gear)) invalid()
    names.add(p.name.trim())
    const gear:Gear={}
    if((p.route!==undefined&&version<3)||(p.skills!==undefined&&version<4)||(p.campaign!==undefined&&version<5)) invalid()
    const w=p.wegame
    if(w!==undefined){
      if(version<6||typeof w?.id!=='string'||!w.id.trim()||w.id.length>256||roles.has(w.id)||
        typeof w.label!=='string'||!w.label.trim()||w.label.length>512)invalid()
      roles.add(w.id)
    }
    const plan:Plan={name:p.name.trim(),gear}
    if(p.uid!==undefined){
      if(typeof p.uid!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(p.uid)||ids.has(p.uid))invalid()
      plan.uid=p.uid
      ids.add(p.uid)
    }
    for(const field of ['weapon2','weapon3'] as const){
      const pair=p[field]
      if(pair===undefined)continue
      if(version<(field==='weapon3'?9:7)||!pair||typeof pair!=='object'||Array.isArray(pair)||
        Object.keys(pair).some(k=>!weaponSlots.some(s=>s===k)))invalid()
      plan[field]=pair
    }
    if(version<9&&(p.skills?.weaponLinks!==undefined||p.skills?.grantLinks!==undefined))invalid()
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
    if(p.route3!==undefined&&(version<9||!p.route3||!p.route2||p.route3.version!==p.route.version))invalid()
    function restoreTrees(){
      plan.route=readRoute({...p.route,version:treeVersion})
      if(p.route2){
        plan.route2=readRoute({...p.route2,version:treeVersion})
        if(p.route3){
          plan.route3=readRoute({...p.route3,version:treeVersion})
        }
        checkTrees(plan.route,plan.route2,plan.route3,true)
      }
    }
    const oldTree=typeof p.route?.version==='string'&&p.route.version!==treeVersion
    const oldGems=typeof p.skills?.version==='string'&&p.skills.version!==gemVersion
    const changed=oldTree||oldGems
    const fields=[oldTree&&'天赋',oldGems&&'技能'].filter(Boolean).join('、')
    const label=plan.name+'（'+fields+'）'
    if(changed&&!report)throw new SnapshotMismatch(label+'数据版本不同，请用「导入方案」检查可恢复的副本。')
    if(p.route!==undefined&&!oldTree){
      try{restoreTrees()}catch(error){
        if(!(error instanceof WeaponTreeError))throw error
        const problem='方案「'+plan.name+'」'+error.message
        if(!report)throw new SnapshotMismatch(problem+' 可用「导入方案」检查其余方案。')
        report.skipped.push(problem)
        continue
      }
    }
    if(p.skills!==undefined&&!oldGems)plan.skills=readLoadout(p.skills,version>=9)
    if(changed&&report){
      try{
        if(oldTree){
          if(!earlier(p.route.version,treeVersion))invalid()
          restoreTrees()
        }
        if(oldGems){
          if(!earlier(p.skills.version,gemVersion))invalid()
          plan.skills=readLoadout({...p.skills,version:gemVersion},version>=9)
        }
      }catch{
        report.skipped.push(label)
        continue
      }
      report.migrated.push(label)
    }
    validateJewels(plan,items,version)
    // Slot eligibility depends on the restored tree for this set.
    for(const [field,mode] of [['gear',1],['weapon2',2],['weapon3',3]] as const){
      if(p[field]===undefined)continue
      const worn=restore(items,p[field],giantsBlood(plan,mode))
      if(Object.keys(worn).length!==Object.keys(p[field]).length)invalid()
      plan[field]=worn
    }
    const prefs=readPlanPreferences(p.preferences)
    if(prefs)plan.preferences=prefs
    const combat=readCombat(p.combat,plan)
    if(combat)plan.combat=combat
    if(normalizeSets(plan)!==plan)invalid()
    if(index===active)selected=checked.length
    checked.push(plan)
  }
  if(!checked.length)throw new SnapshotMismatch('没有可恢复的方案，版本或条目不兼容 · '+report?.skipped.join('、'))
  // A partial recovery may have skipped the linked character.
  for(const p of checked)if(p.previousFor&&!checked.some(q=>q.wegame?.id===p.previousFor))delete p.previousFor
  restoreLegacyJewels(checked,items)
  const marketCache=readArchive(data.marketCache)
  const preferences=readPreferences(data.preferences)
  return {items,plans:checked,active:selected,
    ...(Object.keys(marketCache).length?{marketCache}:{}),
    ...(preferences?{preferences}:{}),
    ...(data.weights?{weights:readWeights(data.weights)}:{}),
    ...(data.conditions?{conditions:readConditions(data.conditions)}:{}),
    ...(data.mappingConditions?{mappingConditions:readConditions(data.mappingConditions,data.mappingConditions,'mapping')}:{}),
    ...(data.scene==='mapping'?{scene:'mapping' as const}:{})}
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
    const added={...remapGear(plan,id=>ids[id]),uid:newPlanId(),name:unique(plans,plan.name)}
    if(plan.wegame&&plans.some(p=>p.wegame?.id===plan.wegame!.id))delete added.wegame
    if(plan.previousFor&&state.plans.some(p=>p.wegame?.id===plan.previousFor))delete added.previousFor
    plans.push(added)
  }
  return {...state,items,plans,active:state.plans.length+incoming.active}
}

type ReadStatus={gear:boolean,weapon2?:boolean,weapon3?:boolean,route:boolean,treeSets?:WeaponSet[],sharedIds?:number[],unknownNodes?:boolean,
  groups:boolean,weaponLinks?:string[],grantLinks?:string[],spirit:boolean}

// Unknown hashes are common across catalogue versions. Only accept such a
// refresh when it cannot remove an existing known allocation or choice.
function coversTrees(old:Plan,fresh:Plan,read:ReadStatus){
  const before=splitTrees(old),incoming=splitTrees(fresh)
  if(before.route.role!==incoming.route.role||before.route.asc!==incoming.route.asc)return false
  return ([1,2,3] as const).every(mode=>{
    if(mode===3&&!fresh.route3)return true
    if(mode!==1&&!read.treeSets?.includes(mode)&&fresh.route2)return true
    const field=mode===1?'route':mode===2?'route2':'route3'
    const prior:Route|undefined=mode===3?old.route3:before[field],next:Route|undefined=incoming[field]
    return !prior||!!next&&prior.ids.every(id=>next.ids.includes(id)&&next.choices[id]===prior.choices[id])
  })
}

// Compare the effective configuration after applying fallbacks, ignoring key order.
function configuration({gear,weapon2,weapon3,route,route2,route3,skills,campaign}:Plan){
  return JSON.stringify([gear,weapon2,weapon3,route,route2,route3,skills,campaign],(_,value)=>
    value&&typeof value==='object'&&!Array.isArray(value)
      ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value)
}

// Only live imports refresh a linked plan. File merges and copies stay independent.
export function syncRole(state:Library,incoming:Library,read:ReadStatus,bind=false,useKnown=false){
  const source=incoming.plans[incoming.active]
  const w=source.wegame
  const index=w?state.plans.findIndex(p=>p.wegame?.id===w.id):-1
  const target=index<0&&bind&&w&&!state.plans[state.active].wegame&&!state.plans[state.active].previousFor?state.active:index
  const next=merge(state,incoming)
  const notes:string[]=[]
  if(target<0){
    checkWeaponTrees(source)
    for(const mode of weaponSets(source)){
      if(mode===1)continue
      if(!read[mode===2?'weapon2':'weapon3']&&Object.keys(weaponPair(source.gear)).length)
        notes.push('武器组 '+weaponLabel(mode)+' 默认沿用 Ⅰ 组主副手')
      if(mode===3&&!source.route3)notes.push('未提供武器组 Ⅲ 专属天赋，已跳过该组天赋导入')
      else if(read.treeSets&&!read.treeSets.includes(mode))
        notes.push('武器组 '+weaponLabel(mode)+' 未提供专属天赋，仅采用共享天赋')
    }
    notes.push(source.campaign?'已导入可确认的剧情奖励，请核对主线进度':'请在「剧情」中设置主线进度和奖励')
    return {library:next,updated:false,notes}
  }
  const old=state.plans[target],fresh=next.plans[next.active]
  const plan:Plan={...old,wegame:w}
  if(old.name===old.wegame?.label||old.name===source.name)
    plan.name=unique(state.plans.filter((_,i)=>i!==target),source.name)
  if(read.gear)plan.gear=fresh.gear
  else notes.push('装备识别不完整，保留原穿戴')
  if(fresh.route&&(read.route||!old.route||read.unknownNodes&&(coversTrees(old,fresh,read)||useKnown&&fresh.route.ids.length>0&&old.route.role===fresh.route.role&&old.route.asc===fresh.route.asc))){
    if(read.unknownNodes)notes.push('仅采用已识别的连通天赋')
    const r=fresh.route
    const budget=old.route?.budget??r.budget
    const restore=(tree:Route,previous?:Route)=>{
      const jewels=Object.fromEntries(Object.entries(previous?.jewels??old.route?.jewels??{}).filter(([id])=>tree.ids.includes(+id)))
      return {...tree,budget,jewels}
    }
    if(old.route2||fresh.route2){
      const before=splitTrees(old),incoming=splitTrees(fresh)
      Object.assign(plan,projectTree(before,1,restore(incoming.route,before.route)))
      if(read.treeSets&&!read.treeSets.includes(1))notes.push('武器组 Ⅰ 未提供专属天赋，仅采用共享天赋')
      for(const mode of [2,3] as const){
        const field=mode===2?'route2':'route3'
        const tree=incoming[field]
        const reported=read.treeSets?.includes(mode)??(!!fresh[field]||mode===2&&!!Object.keys(r.weapons).length)
        if(mode===3&&!reported){
          // Missing set3 says nothing about the shared hashes. Only replace the
          // old shared path when all local nodes remain connected.
          if(!old.route3)delete plan.route3
          else if(plan.route3&&read.route&&read.sharedIds&&weaponSets(plan).includes(3)){
            const previous=new Set(combinedTree(old).shared.ids)
            const local=plan.route3.ids.filter(id=>!previous.has(id))
            const shared=prune({...r,ids:r.ids.filter(id=>read.sharedIds!.includes(id))})
            const third=prune({...plan.route3,ids:[...new Set([...shared.ids,...local])],
              choices:{...plan.route3.choices,...shared.choices}})
            if(local.every(id=>third.ids.includes(id))){
              plan.route3=readRoute(third)
              notes.push('未提供武器组 Ⅲ 专属天赋，已同步共享路线并保留专属天赋')
              continue
            }
          }
          if(weaponSets(plan).includes(3))notes.push(old.route3?'未提供武器组 Ⅲ 专属天赋，保留原配置':'未提供武器组 Ⅲ 专属天赋，已跳过该组天赋导入')
          continue
        }
        if(tree&&(reported||!old[field])){
          Object.assign(plan,projectTree(plan,mode,restore(tree,before[field])))
          if(!reported)notes.push('武器组 '+weaponLabel(mode)+' 未提供专属天赋，仅采用共享天赋')
        }else if(old[field]){
          notes.push('未读取武器组 '+weaponLabel(mode)+' 分组天赋，'+(r.role===old.route?.role?'保留该组原普通天赋':'职业不同，已重置该组普通天赋'))
        }
      }
    }else plan.route=restore(r,old.route)
  }else if(old.route)notes.push('天赋读取不完整，保留原路线')
  if(read.gear){
    for(const mode of [2,3] as const){
      const field=mode===2?'weapon2':'weapon3'
      const pair=old[field]
      if(read[field]&&fresh[field])plan[field]=fresh[field]
      else if(weaponSets(plan).includes(mode)){
        if(pair&&Object.keys(pair).length&&weaponSlots.some(s=>pair[s]!==old.gear[s])){
          notes.push('未读取武器组 '+weaponLabel(mode)+'，保留原主副手')
        }else{
          plan[field]=weaponPair(plan.gear)
          if(Object.keys(plan[field]).length)notes.push('武器组 '+weaponLabel(mode)+' 默认沿用 Ⅰ 组主副手')
        }
      }
    }
  }
  if(fresh.skills){
    const previous=old.skills
    const skills={...fresh.skills}
    if(previous){
      skills.mode=previous.mode
      const retained=previous.weaponLinks?.filter(w=>!read.weaponLinks?.includes(weaponKey(w)))
      const grants=previous.grantLinks?.filter(w=>!read.grantLinks?.includes(w.id))
      if(grants?.length)skills.grantLinks=[...skills.grantLinks??[],...grants]
      if(retained?.length)skills.weaponLinks=[...skills.weaponLinks??[],...retained]
      if(!read.spirit){skills.spirit=previous.spirit;notes.push('保留原精魂总量')}
      if(!read.groups){
        skills.groups=previous.groups
        if(previous.references)skills.references=previous.references
        else delete skills.references
        notes.push('技能读取不完整，保留原技能组')
      }else{
        const references=[...previous.references??[]]
        if(skills.references)skills.references=skills.references.map(r=>({...r}))
        for(const row of skills.references??[]){
          const index=references.findIndex(r=>r.source===row.source&&r.name===row.name)
          if(index<0)continue
          const [saved]=references.splice(index,1)
          if(saved.count!==undefined)row.count=saved.count
          if(saved.spark!==undefined)row.spark=saved.spark
          if(saved.hits!==undefined)row.hits=saved.hits
        }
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
  if(fresh.campaign){
    plan.campaign={...old.campaign,...fresh.campaign}
    notes.push('已更新可确认的剧情奖励'+(plan.campaign.stage?'，保留主线进度':'，请核对主线进度'))
  }else notes.push(old.campaign?'已保留剧情设置':'请在「剧情」中设置主线进度和奖励')
  checkWeaponTrees(plan,'',combinedTree(old))
  if(plan.route&&plan.route3)plan.route3=syncJewels(plan.route3,plan.route)
  const over=pointWarnings(passiveBudget(plan))
  if(over.length)notes.push(over.join('，'))
  const plans=state.plans.map((p,i)=>i===target?normalizeSets(plan):p)
  if(w&&configuration(old)!==configuration(plan)){
    const previous=plans.findIndex(p=>p.previousFor===w.id)
    const name=unique(plans.filter((_,i)=>i!==previous),old.name+' · 上一版')
    const {wegame,...snapshot}=old
    plans[previous<0?plans.length:previous]={...snapshot,uid:newPlanId(),name,previousFor:w.id}
    notes.push('更新前的配置已保留为「'+name+'」')
  }
  const library={...state,items:next.items,plans,active:target}
  return {library,updated:true,notes}
}
