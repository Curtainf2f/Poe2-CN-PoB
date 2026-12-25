import {readPreferences,readPlanPreferences} from './savePreferences.ts'
import {decode,encode,newPlanId,planStorageKey,storageKey,readWeights,readChoice,type Library,type Plan} from './plans.ts'
import {readConditions} from './battleRules.ts'
import {monsterKey} from './monster.ts'

function read(k:string){
  try{
    const value=JSON.parse(localStorage.getItem(k)??'null')
    if(value&&typeof value==='object'&&!Array.isArray(value))return value
  }catch{}
}
export function withSettings(library:Library,token='local'):Library{
  const focus=read(focusKey),combos=read(comboKey)
  const key='pob.cn.rating.2',legacy='pob.cn.rating.1.'
  const id=(plan:Plan)=>planStorageKey(token,plan)
  const planKey=id(library.plans[library.active])
  const saved=read(key)
  let old
  if(!saved){
    old=read(legacy+planKey)
    // The active build may have never been rated. Keep an existing custom
    // preset in that case, without copying its skill selection to this build.
    if(!old)try{
      for(const k of Object.keys(localStorage).sort()){
        if(k.startsWith(legacy)&&(old=read(k)))break
      }
    }catch{}
  }
  // Import browser-only settings once, before a copy or merge changes identities.
  let preferences=library.preferences
  const trade=new Map<string,Record<string,unknown>>()
  if(!preferences){
    const json=(key:string)=>{try{return JSON.parse(localStorage.getItem('pob.cn.'+key)??'null')}catch{}}
    const legacyPrefs=readPreferences({comparisons:json('comparisons.1'),stars:json('reference.stars.1'),templates:json('queryTemplates.1'),
      market:json('market.1'),paused:json('unique.paused')===1?true:undefined})
    if(legacyPrefs&&Object.keys(legacyPrefs).length)preferences=legacyPrefs
    const prefix='pob.cn.trade.zero.1.'
    try{
      const league=localStorage.getItem('pob.cn.trade.league')
      if(league)preferences={...preferences,league}
      for(const k of Object.keys(localStorage)){
        if(!k.startsWith(prefix))continue
        try{
          const parts=JSON.parse(k.slice(prefix.length))
          if(!Array.isArray(parts)||parts.length!==3)continue
          const [owner,slot,part]=parts
          const rules=trade.get(owner)??{}
          rules[JSON.stringify([slot,part])]=JSON.parse(localStorage.getItem(k)!)
          trade.set(owner,rules)
        }catch{}
      }
    }catch{}
  }
  const plans=library.plans.map(plan=>{
    if(!library.preferences&&!plan.preferences){
      const filter=read('pob.cn.filter.1.'+id(plan)),rules=trade.get(id(plan))
      if(filter||rules)plan={...plan,preferences:readPlanPreferences({filter,trade:rules})}
    }
    if(!plan.uid&&!library.weights){
      const attackSkill=plan.attackSkill??saved?.attackSkills?.[id(plan)]??read(legacy+id(plan))?.attackSkill
      if(typeof attackSkill==='string'&&attackSkill)plan={...plan,attackSkill}
    }
    // Before scenes, the browser kept the boss rotation outside the file.
    if(!plan.uid&&!plan.combat){
      const key=id(plan)
      const boss=readChoice({focus:focus?.[key],combo:combos?.[key]},plan)
      if(boss.focus||boss.combo)plan={...plan,combat:{boss}}
    }
    return plan
  })
  return {...library,...(preferences?{preferences}:{}),plans,weights:library.weights??readWeights(saved??old),
    conditions:library.conditions??readConditions(read('pob.cn.battle.1'),read(monsterKey))}
}

const homePrefs='pob.cn.homePreferences.1'
const focusKey='pob.cn.skillFocus.1',comboKey='pob.cn.combos.1'
// Keep the unnamed home library compatible with its separate browser keys.
// Full exports, named files and recovery drafts always carry both rotations.
export function rememberHome(library:Library,text:string){
  // Keep browser-only home preferences separate from the character record.
  // Named documents and downloads always use the full, self-contained library.
  const prefs=Object.fromEntries(library.plans.filter(p=>p.preferences).map(p=>[planStorageKey('local',p),p.preferences]))
  const hasPrefs=library.preferences||Object.keys(prefs).length
  if(hasPrefs)localStorage.setItem(homePrefs,JSON.stringify({shared:library.preferences,plans:prefs}))
  else if(localStorage.getItem(homePrefs)!==null)localStorage.removeItem(homePrefs)
  if(hasPrefs)library={...library,preferences:undefined,plans:library.plans.map(({preferences,...p})=>p)}
  if(library.plans.every(p=>p.uid))return remember(undefined,hasPrefs?encode(library):text)
  const focus=read(focusKey)??{},combos=read(comboKey)??{}
  const plans=library.plans.map(original=>{
    if(original.uid)return original
    const {combat,...plan}=original
    const id=planStorageKey('local',plan)
    if(combat?.boss){
      focus[id]=combat.boss.focus
      combos[id]=combat.boss.combo
    }
    return combat?.mapping?{...plan,combat}:plan
  })
  localStorage.setItem(focusKey,JSON.stringify(focus))
  localStorage.setItem(comboKey,JSON.stringify(combos))
  remember(undefined,encode({...library,plans,weights:undefined,conditions:undefined}))
}

// Assign a durable identity before changing a legacy name. Never delete the
// original keys: the user may still have an older copy of that document.
export function renamePlan(plan:Plan,name:string,token='local'):Plan{
  if(plan.name===name)return plan
  if(plan.uid)return {...plan,name}
  const next={...plan,name,uid:newPlanId()}
  const before=planStorageKey(token,plan),after=planStorageKey(token,next)
  const filter='pob.cn.filter.1.',trade='pob.cn.trade.zero.1.'
  try{
    for(const k of Object.keys(localStorage)){
      let target
      if(k===filter+before)target=filter+after
      if(k.startsWith(trade)){
        let parts
        try{parts=JSON.parse(k.slice(trade.length))}catch{continue}
        if(Array.isArray(parts)&&parts[0]===before)target=trade+JSON.stringify([after,...parts.slice(1)])
      }
      if(target)localStorage.setItem(target,localStorage.getItem(k)!)
    }
  }catch{} // Browser preferences are optional. The plan retains its settings.
  return next
}

export const resumeKey='pob.cn.lastFile.1'
const slotPrefix='pob.cn.save.1.'
const pickerOptions={types:[{description:'PoB 配装存档',accept:{'application/json':['.json']}}],excludeAcceptAllOption:true}
type Handle=FileSystemFileHandle & {
  queryPermission?:(options:{mode:'read'})=>Promise<PermissionState>
  requestPermission?:(options:{mode:'read'|'readwrite'})=>Promise<PermissionState>
}
type Pickers={
  showOpenFilePicker?:(options:typeof pickerOptions)=>Promise<Handle[]>
  showSaveFilePicker?:(options:typeof pickerOptions&{suggestedName:string})=>Promise<Handle>
}
const api=()=>window as Window&Pickers
export const hasFiles=()=>!!(api().showOpenFilePicker&&api().showSaveFilePicker)
export type Target={name:string,kind:'file'|'slot',token:string,original:string,canonical:string,handle?:Handle}
export type Session={library:Library,target?:Target,protected?:boolean,notice?:string}
export class SaveIssue extends Error{}
export class PickerCancelled extends Error{}
export const conflictText='存档已在别处修改。为避免覆盖，请另存为，或重新打开该存档。'

export function localSession(fallback:()=>Library):Session{
  try{
    const saved=localStorage.getItem(storageKey)
    if(saved!==null){
      const library=decode(saved)
      const prefs=read(homePrefs)
      if(prefs){
        library.preferences??=readPreferences(prefs.shared)
        for(const plan of library.plans)plan.preferences??=readPlanPreferences(prefs.plans?.[planStorageKey('local',plan)])
      }
      return {library:withSettings(library)}
    }
    const legacy=localStorage.getItem('pob.cn.gear.1')
    if(legacy!==null) return {library:withSettings(decode(legacy,true))}
  }catch{
    return {library:withSettings(fallback()),protected:true,notice:'本机方案库无法读取，已保留原数据。可另存为新存档。'}
  }
  return {library:withSettings(fallback())}
}

function fromText(name:string,original:string,handle?:Handle,token=handle?crypto.randomUUID():name):Session{
  const library=withSettings(decode(original),token)
  const target:Target={name,kind:handle?'file':'slot',original,canonical:encode(library),handle,token}
  return {library,target}
}

// Keep the default library separate. A document has one saved revision and an optional recovery draft.
export function restore(fallback:()=>Library):Session{
  try{
    const cached=localStorage.getItem(resumeKey)
    if(cached!==null){
      const {name,kind,token,original,draft}=JSON.parse(cached)
      if(!name||typeof name!=='string'||!token||typeof token!=='string'||!['file','slot'].includes(kind)||
        typeof original!=='string'||(draft!==undefined&&typeof draft!=='string')) throw Error()
      const library=withSettings(decode(original),token)
      return {library:draft===undefined?library:withSettings(decode(draft),token),target:{name,kind,token,original,canonical:encode(library)}}
    }
  }catch{
    return {...localSession(fallback),notice:'上次的存档缓存无法读取，已保留缓存。可用「打开存档」重新选择。'}
  }
  return localSession(fallback)
}

export function remember(target:Target|undefined,text:string){
  if(!target) return localStorage.setItem(storageKey,text)
  const {name,kind,token,original,canonical}=target
  localStorage.setItem(resumeKey,JSON.stringify({name,kind,token,original,draft:text===canonical?undefined:text}))
}

// Keep distinct same-name files separate. Only the last handle can be used
// for automatic reconnection. Older handles are used solely to compare identity.
type DocumentRef={token:string,handle:Handle}
type HandleHistory=DocumentRef & {recent?:DocumentRef[]}
let recent:DocumentRef[]=[]
function rememberIdentity(ref:DocumentRef){
  recent=[ref,...recent.filter(r=>r.token!==ref.token)].slice(0,20)
}
async function handleHistory(write?:DocumentRef):Promise<HandleHistory|undefined>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('pob.cn.handles',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('last')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=req.onblocked=()=>reject(Error('IndexedDB'))
  })
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('last',write?'readwrite':'readonly')
      tx.onabort=()=>reject(tx.error)
      const store=tx.objectStore('last')
      const req=write?store.put({...write,recent},location.pathname):store.get(location.pathname)
      tx.oncomplete=()=>resolve(write?undefined:req.result)
    })
  }finally{db.close()}
}

function includeHistory(saved?:HandleHistory){
  if(!saved?.handle)return
  const known=new Set(recent.map(r=>r.token))
  const older=saved.recent??[{token:saved.token,handle:saved.handle}]
  recent=[...recent,...older.filter(r=>!known.has(r.token))].slice(0,20)
}
async function identity(handle:Handle){
  // Include the previous single-handle format for pre-upgrade sessions.
  try{
    includeHistory(await handleHistory())
  }catch{} // Without IndexedDB, keep identities for the current tab.
  for(const ref of recent){
    try{
      if(ref.handle===handle||await handle.isSameEntry(ref.handle))return ref.token
    }catch{} // A stale file handle does not establish identity.
  }
  return crypto.randomUUID()
}
export async function rememberHandle(target:Target){
  if(!target.handle)return
  const ref={token:target.token,handle:target.handle}
  rememberIdentity(ref)
  await handleHistory(ref)
}
export async function reconnect(target:Target):Promise<Target>{
  if(target.kind==='slot') return target
  try{
    const saved=await handleHistory()
    includeHistory(saved)
    if(saved?.token===target.token&&saved.handle?.name===target.name)return {...target,handle:saved.handle}
  }catch{}
  return target
}
export async function refresh(target:Target,ask=false,restoreSaved=false){
  let original:string|null
  if(target.kind==='slot') original=localStorage.getItem(slotPrefix+target.name)
  else{
    if(!target.handle) throw new SaveIssue('已恢复本机缓存。点击保存时请重新选择同名原文件，或另存为。')
    const permission=ask&&target.handle.requestPermission?await target.handle.requestPermission({mode:'read'}):
      await target.handle.queryPermission?.({mode:'read'})
    if(permission&&permission!=='granted')
      throw new SaveIssue('已恢复本机缓存。可重新读取原文件，浏览器可能要求授权。')
    original=await (await target.handle.getFile()).text()
  }
  if(original===null) throw new SaveIssue('未找到原存档，已恢复缓存。请另存为。')
  const unchanged=original===target.original
  if(unchanged&&!restoreSaved)return
  // The canonical revision includes settings migrated when the document
  // opened. Reverting an edit must not import later browser preferences.
  const library=unchanged?decode(target.canonical):withSettings(decode(original),target.token)
  return {library,target:{...target,original,canonical:encode(library)}}
}

async function pick<T>(request:Promise<T>){
  try{return await request}
  catch(error){
    if((error as Error)?.name==='AbortError') throw new PickerCancelled()
    throw error
  }
}

export async function openDisk(){
  const [handle]=await pick(api().showOpenFilePicker!(pickerOptions))
  const original=await (await handle.getFile()).text()
  const token=await identity(handle)
  const session=fromText(handle.name,original,handle,token)
  rememberIdentity({token,handle})
  return session
}
export function slots(){
  return Object.keys(localStorage).filter(k=>k.startsWith(slotPrefix)).map(k=>k.slice(slotPrefix.length)).sort()
}
export async function readBackup(file:File){
  const base=file.name.replace(/\.json$/i,'').trim()||'导入的存档'
  const used=new Set(slots())
  let name=base
  for(let i=2;used.has(name);i++)name=base+' ('+i+')'
  return fromText(name,await file.text())
}
export function openSlot(name:string){
  const raw=localStorage.getItem(slotPrefix+name)
  if(raw===null)throw new SaveIssue('未找到该存档。')
  return fromText(name,raw)
}
export function saveSlot(name:string,text:string,previous?:Target){
  const stored=localStorage.getItem(slotPrefix+name)
  if(previous?stored!==previous.original:stored!==null)
    throw new SaveIssue(previous?conflictText:'浏览器里已有同名存档，请换一个名字。')
  const session=fromText(name,text)
  localStorage.setItem(slotPrefix+name,text)
  return {...session.target!,canonical:text}
}

export function suggestedName(name:string){
  return (name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,90).trim().replace(/[. ]+$/,'')||'PoB 配装')+'.json'
}
export async function saveDisk(content:string|Promise<string>,suggestion:string,previous?:Target,asCopy=false){
  const direct=!!previous&&!asCopy
  if(direct&&!previous.handle&&!api().showOpenFilePicker)throw new SaveIssue('请在支持直接写入文件的浏览器中打开存档。')
  const handle=direct?previous.handle??(await pick(api().showOpenFilePicker!(pickerOptions)))[0]
    :await pick(api().showSaveFilePicker!({...pickerOptions,suggestedName:suggestion}))
  if(direct&&handle.name!==previous.name)throw new SaveIssue('选择的文件名和上次的存档不同，请改用另存为。')
  if(!/\.json$/i.test(handle.name))throw new SaveIssue('请选择 .json 存档。')
  if(direct&&handle.requestPermission&&await handle.requestPermission({mode:'readwrite'})!=='granted')
    throw new SaveIssue('没有文件写入权限，修改仍在页面中。可重试或另存为。')
  // Even a Save As picker can point back at the current file.
  const text=await content
  const same=direct||!!(previous?.handle&&await handle.isSameEntry(previous.handle))
  if(same&&await (await handle.getFile()).text()!==previous!.original) throw new SaveIssue(conflictText)
  const token=same?previous!.token:await identity(handle)
  const next=fromText(handle.name,text,handle,token).target!
  const stream=await handle.createWritable()
  try{
    await stream.write(text)
    await stream.close()
  }catch(error){
    try{await stream.abort()}catch{}
    throw error
  }
  rememberIdentity({token,handle})
  // Compare against the exact revision passed to the writer. Re-decoding it
  // may reorder nested properties. Edits made during the write must stay dirty.
  return {...next,canonical:text}
}
