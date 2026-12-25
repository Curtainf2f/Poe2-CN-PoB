import {collectArchive} from './browserArchive'
import type {MarketArchive} from './portableMarket'
import {useEffect,useMemo,useRef,useState} from 'react'
import {encode,SnapshotMismatch,type Library} from './plans'
import {conflictText,hasFiles,localSession,openDisk,openSlot,readBackup,reconnect,refresh,remember,rememberHome,rememberHandle,
  resumeKey,saveDisk,saveSlot,slots,suggestedName,SaveIssue,PickerCancelled,type Session,type Target} from './saveFiles'
import './save.css'

type Action='open'|'save'|'copy'|'home'|'reload'
export function useSaves(initial:Session,library:Library,fallback:()=>Library,archive:MarketArchive,savedCache:(data:MarketArchive)=>void,replace:(next:Library)=>void){
  const [target,setTarget]=useState(initial.target)
  const [{notice,urgent},message]=useState({notice:initial.notice??'',urgent:true})
  function report(notice:string,urgent=true){message({notice,urgent})}
  const [busy,lock]=useState(!!initial.target)
  const [cached,setCached]=useState(false)
  const [protectedLocal,protect]=useState(initial.protected??false)
  const [when,time]=useState('')
  const text=useMemo(()=>encode(library),[library])
  async function backup(){
    const marketCache=await collectArchive(archive,library.preferences?.league)
    return Object.keys(marketCache).length?{text:encode({...library,marketCache}),marketCache}:{text}
  }
  const current=useRef(text)
  current.current=text
  const dirty=!!target&&target.canonical!==text

  useEffect(()=>{
    if(!target&&protectedLocal){setCached(false);return}
    try{
      if(target)remember(target,text)
      else rememberHome(library,text)
      setCached(true)
    }
    catch{setCached(false)}
  },[target,text,protectedLocal])
  useEffect(()=>{
    const original=initial.target
    if(!original) return
    let stopped=false
    async function resume(file:Target){
      const connected=await reconnect(file)
      if(stopped) return
      setTarget(connected)
      try{
        const newer=await refresh(connected)
        if(stopped)return
        if(newer&&current.current!==file.canonical) report(conflictText)
        else if(newer){
          replace(newer.library)
          setTarget(newer.target)
          report('已读取上次打开的存档，文件内容有更新。',false)
        }else if(current.current!==file.canonical) report('已恢复上次未保存的修改。',false)
      }catch(error){
        if(!stopped)report(error instanceof SaveIssue?error.message:'原存档无法读取，已恢复本机缓存。请检查文件或另存为。')
      }finally{if(!stopped)lock(false)}
    }
    void resume(original)
    return ()=>{stopped=true}
  },[])
  useEffect(()=>{
    if(cached&&!busy)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[cached,busy])

  async function associate(next:Target){
    setTarget(next)
    if(next.handle){
      try{await rememberHandle(next)}
      catch{report('当前文件已连接，但浏览器无法记住文件权限。重开后请重新选择文件。')}
    }
  }
  async function run(action:Action,slotName?:string,source?:File){
    if(busy)return
    lock(true)
    const opening=action==='open'||action==='home'||action==='reload'
    try{
      if(opening){
        const session:Session|undefined=action==='home'?localSession(fallback):action==='reload'?await refresh(target!,true,dirty):
          source?await readBackup(source):slotName?openSlot(slotName):await openDisk()
        if(!session){
          report('存档内容没有变化。',false)
          return
        }
        if(current.current!==text)throw new SaveIssue('读取时配装已更改，未切换存档，请重试。')
        if((dirty||!cached)&&!confirm(action==='reload'?'重新读取「'+target!.name+'」会放弃当前未保存的修改。继续吗？':
          '当前修改尚未保存。继续会放弃这些修改，切换存档吗？'))return
        if(action==='home'){
          if(session.protected)throw new SaveIssue('本机方案库无法读取，已保留当前存档。')
          localStorage.removeItem(resumeKey)
        }
        if(source&&session.target){
          try{session.target=saveSlot(session.target.name,session.target.canonical)}
          catch(e){
            if(e instanceof SaveIssue)throw e
            throw new SaveIssue('浏览器空间不足或不可写，无法保存备份副本。已保留当前存档。')
          }
        }
        replace(session.library)
        protect(false)
        time('')
        report(action==='reload'?'已重新读取存档。':'',false)
        if(session.target) await associate(session.target)
        else setTarget(undefined)
      }else{
        const asCopy=action==='copy'
        const name=slotName??target?.name
        const slot=(asCopy||!target)?!hasFiles():target.kind==='slot'
        const hint=suggestedName(target?target.name.replace(/\.json$/i,'')+' 副本':library.plans[library.active].name)
        const snapshot=backup()
        const next=slot?saveSlot(name!,(await snapshot).text,asCopy?undefined:target):await saveDisk(snapshot.then(s=>s.text),hint,target,asCopy)
        const {marketCache}=await snapshot
        if(marketCache)savedCache(marketCache)
        report('')
        time(new Date().toLocaleTimeString('zh-CN',{hour12:false}))
        protect(false)
        await associate(next)
      }
    }catch(error){
      const reason=(error as Error)?.name
      if(error instanceof PickerCancelled)return
      if(error instanceof SaveIssue||error instanceof SnapshotMismatch)report(error.message)
      else if(reason==='NotAllowedError'||reason==='SecurityError')report('浏览器未授予存档权限，请重试或另存为。')
      else if(reason==='NotFoundError')report('找不到原存档，请检查文件位置或另存为。')
      else if(opening)report('无法打开该存档，请检查 JSON 和数据版本。当前内容已保留。')
      else report('写入失败。请检查存储空间和权限，或另存为。')
    }finally{lock(false)}
  }
  return {text,backup,target,notice,urgent,busy,cached,dirty,when,run,report,planName:library.plans[library.active].name}
}
export type SaveControls=ReturnType<typeof useSaves>

export function SaveBar({files,disabled}:{files:SaveControls,disabled:boolean}){
  const {target,notice,busy,cached,dirty,when,run,report,planName}=files
  const [dialog,show]=useState<'save'|'copy'|'open'|null>(null)
  const [name,setName]=useState('')
  const [saved,list]=useState<string[]>([])
  const backupFile=useRef<HTMLInputElement>(null)
  const browserOnly=!hasFiles()
  const blocked=busy||disabled
  function act(action:Action){
    if(blocked)return
    if(browserOnly&&(action==='open'||action==='copy'||action==='save'&&!target)){
      try{
        const choices=slots()
        list(choices)
        setName(action==='open'?choices[0]??'':target?target.name+' 副本':planName)
        show(action)
      }catch{report('本机存储不可用，请允许浏览器保存站点数据。')}
      return
    }
    void run(action)
  }
  useEffect(()=>{
    function handle(e:KeyboardEvent){
      if((!e.ctrlKey&&!e.metaKey)||e.altKey)return
      const key=e.key.toLowerCase()
      if(key!=='s'&&key!=='o')return
      e.preventDefault()
      if(!dialog&&!e.repeat)act(key==='o'?'open':e.shiftKey?'copy':'save')
    }
    window.addEventListener('keydown',handle)
    return ()=>window.removeEventListener('keydown',handle)
  })
  const label=target?(target.kind==='slot'?'浏览器存档':'文件存档'):'本机方案库'
  return <div className="saveArea">
    <div className="saveLine">
      <div className="saveInfo">
        <span className={'saveLamp '+(!cached?'error':dirty?'dirty':'')}/>
        <span className="saveKind">{label}</span>
        {target&&<strong title={target.name}>{target.name}</strong>}
        <small role="status">{busy?'正在读取或保存…':target?
          dirty?'有未保存的修改'+(cached?' · 草稿已缓存':''):(when?'已保存 '+when:'与上次保存一致'):
          cached?'已自动保存在此浏览器':'本机自动保存不可用'}</small>
      </div>
      {!dialog&&<div className="saveButtons">
        {target&&<button onClick={()=>act('home')} disabled={blocked}>返回本机方案库</button>}
        {(target?.handle||target?.kind==='slot')&&<button disabled={blocked} onClick={()=>act('reload')}
          title="读取最新保存的内容。有未保存的修改时会先询问。">{target.kind==='slot'?'重新读取存档':'重新读取原文件'}</button>}
        <button disabled={blocked} onClick={()=>act('open')} title="打开完整存档 · Ctrl+O">打开存档</button>
        <button disabled={blocked} className="primary" onClick={()=>act('save')} title="保存当前存档 · Ctrl+S">保存</button>
        <button disabled={blocked} onClick={()=>act('copy')} title="另存为新存档 · Ctrl+Shift+S">另存为</button>
      </div>}
    </div>
    {dialog&&<form className="line slotForm" onKeyDown={e=>{
      if(e.key==='Escape'&&!e.nativeEvent.isComposing)show(null)
    }} onSubmit={e=>{
      e.preventDefault()
      if(!name.trim())return
      void run(dialog,name.trim())
      show(null)
    }}>
      {dialog==='open'?saved.length?<select aria-label="浏览器存档" value={name} onChange={e=>setName(e.target.value)}>
        {saved.map(n=><option key={n}>{n}</option>)}</select>:<span>此浏览器还没有命名存档</span>:
        <input autoFocus aria-label="存档名称" value={name} maxLength={100} onFocus={e=>e.target.select()} onChange={e=>setName(e.target.value)}/>}
      {dialog==='open'&&<>
        <input hidden ref={backupFile} type="file" aria-label="选择完整备份" accept=".json,application/json" onChange={e=>{
          const source=e.target.files?.[0]
          if(source){show(null);void run('open',undefined,source)}
        }}/>
        <button type="button" disabled={blocked} onClick={()=>backupFile.current?.click()}>从 JSON 打开副本</button>
      </>}
      <button className="primary" disabled={!name.trim()||blocked}>{dialog==='open'?'打开':'确认保存'}</button>
      <button type="button" onClick={()=>show(null)}>取消</button>
    </form>}
    {browserOnly&&<small>此浏览器使用本地命名存档。要直接读写 JSON 文件，请用桌面版 Edge 或 Chrome 打开网页。</small>}
    {!cached&&target&&<small className="loss">本机缓存写入失败，下次打开可能无法恢复当前状态。请手动保存。</small>}
    {notice&&<small className="saveNotice" role={files.urgent?'alert':'status'}>{notice}</small>}
  </div>
}
