import {decode,encode,storageKey,readWeights,type Library,type Plan} from './plans.ts'
import {readConditions} from './battleRules.ts'
import {monsterKey} from './monster.ts'

function read(k:string){
  try{
    const value=JSON.parse(localStorage.getItem(k)??'null')
    if(value&&typeof value==='object'&&!Array.isArray(value))return value
  }catch{}
}
export function withSettings(library:Library,token='local'):Library{
  if(library.weights&&library.conditions)return library
  const key='pob.cn.rating.2',legacy='pob.cn.rating.1.'
  const id=(plan:Plan)=>JSON.stringify([token,plan.wegame?.id??plan.name])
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
  const plans=library.weights?library.plans:library.plans.map(plan=>{
    const attackSkill=plan.attackSkill??saved?.attackSkills?.[id(plan)]??read(legacy+id(plan))?.attackSkill
    return typeof attackSkill==='string'&&attackSkill?{...plan,attackSkill}:plan
  })
  return {...library,plans,weights:library.weights??readWeights(saved??old),
    conditions:library.conditions??readConditions(read('pob.cn.battle.1'),read(monsterKey))}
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
    if(saved!==null) return {library:withSettings(decode(saved))}
    const legacy=localStorage.getItem('pob.cn.gear.1')
    if(legacy!==null) return {library:withSettings(decode(legacy,true))}
  }catch{
    return {library:withSettings(fallback()),protected:true,notice:'本机方案库无法读取，已保留原数据。可另存为新存档。'}
  }
  return {library:withSettings(fallback())}
}

function fromText(name:string,original:string,handle?:Handle):Session{
  const token=handle?crypto.randomUUID():name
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

// Handles can only be structured-cloned. The token prevents a stale handle from targeting a different file.
async function lastHandle(target:Target,write:boolean):Promise<Handle|undefined>{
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
      const req=write?store.put({token:target.token,handle:target.handle},location.pathname):store.get(location.pathname)
      tx.oncomplete=()=>{
        const saved=req.result
        resolve(saved?.token===target.token&&saved?.handle?.name===target.name?saved.handle:undefined)
      }
    })
  }finally{db.close()}
}

export async function rememberHandle(target:Target){
  if(target.handle) await lastHandle(target,true)
}
export async function reconnect(target:Target):Promise<Target>{
  if(target.kind==='slot') return target
  try{return {...target,handle:await lastHandle(target,false)}}catch{return target}
}
export async function refresh(target:Target,ask=false){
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
  if(original===target.original) return
  const library=withSettings(decode(original),target.token)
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
  return fromText(handle.name,await (await handle.getFile()).text(),handle)
}
export function slots(){
  return Object.keys(localStorage).filter(k=>k.startsWith(slotPrefix)).map(k=>k.slice(slotPrefix.length)).sort()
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
  return session.target!
}

export function suggestedName(name:string){
  return (name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,90).trim().replace(/[. ]+$/,'')||'PoB 配装')+'.json'
}
export async function saveDisk(text:string,suggestion:string,previous?:Target,asCopy=false){
  const direct=!!previous&&!asCopy
  if(direct&&!previous.handle&&!api().showOpenFilePicker)throw new SaveIssue('请在支持直接写入文件的浏览器中打开存档。')
  const handle=direct?previous.handle??(await pick(api().showOpenFilePicker!(pickerOptions)))[0]
    :await pick(api().showSaveFilePicker!({...pickerOptions,suggestedName:suggestion}))
  if(direct&&handle.name!==previous.name)throw new SaveIssue('选择的文件名和上次的存档不同，请改用另存为。')
  if(!/\.json$/i.test(handle.name))throw new SaveIssue('请选择 .json 存档。')
  if(direct&&handle.requestPermission&&await handle.requestPermission({mode:'readwrite'})!=='granted')
    throw new SaveIssue('没有文件写入权限，修改仍在页面中。可重试或另存为。')
  // Even a Save As picker can point back at the current file.
  const same=direct||!!(previous?.handle&&await handle.isSameEntry(previous.handle))
  if(same&&await (await handle.getFile()).text()!==previous!.original) throw new SaveIssue(conflictText)
  const next=fromText(handle.name,text,handle).target!
  if(direct) next.token=previous.token
  const stream=await handle.createWritable()
  try{
    await stream.write(text)
    await stream.close()
  }catch(error){
    try{await stream.abort()}catch{}
    throw error
  }
  return next
}
