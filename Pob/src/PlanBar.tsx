import {localService,staticLabel} from './runtime'
import {useEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react'
import {SharePanel} from './SharePanel'
import {copyPlan,newPlanId,decode,merge,prepareImport,SnapshotMismatch,syncRole,unique,type Library} from './plans'
import {WeaponTreeError} from './passives'
import {equippedIds} from './equipment'
import {passiveBudget} from './weaponTrees'
import {NumberBox} from './NumberBox'
import {emptyLoadout} from './gems'
import {renamePlan} from './saveFiles'
import {SaveBar,type SaveControls} from './SaveBar'

export function PlanBar({state,set,files}:{state:Library,set:Dispatch<SetStateAction<Library>>,files:SaveControls}){
  const {plans,active}=state
  const current=plans[active]
  const points=current.route&&passiveBudget(current)
  const [mode,edit]=useState<'新建'|'复制'|'重命名'|'删除'|null>(null)
  const [name,type]=useState('')
  const [message,notify]=useState('')
  const [wegame,openImport]=useState(false)
  const [share,openShare]=useState<string|null>(null)
  useEffect(()=>{
    function receive(){
      if(!location.hash.startsWith('#s='))return
      openShare(location.hash)
      history.replaceState(history.state,'',location.pathname+location.search)
      openImport(false)
      notify('')
    }
    receive()
    window.addEventListener('hashchange',receive)
    return ()=>window.removeEventListener('hashchange',receive)
  },[])
  const [url,setUrl]=useState('')
  const [bind,bindCurrent]=useState(false)
  const [useKnown,setUseKnown]=useState(false)
  const latest=useRef(state)
  latest.current=state
  const [loading,busy]=useState(false)
  async function fetchRole(){
    const link=url.trim()
    if(!/^https:\/\/www\.wegame\.com\.cn\/helper\/poe2\/#\/share\/[\w-]+$/.test(link)){
      notify('请输入完整的 WeGame 流放之路 2 角色分享链接。')
      return
    }
    busy(true)
    notify('正在读取角色、装备、技能和天赋…')
    try{
      const response=await fetch('/api/wegame',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({link}),signal:AbortSignal.timeout(25000),credentials:'omit',redirect:'error'})
      const result=await response.json()
      if(!response.ok){notify(result.error||'WeGame 读取失败，现有方案已保留。');return}
      if(!result.read){notify('请重启装备解析器本机服务以启用角色更新。');return}
      const incoming=decode(result.json)
      const {library,updated,notes}=syncRole(latest.current,incoming,result.read,bind,useKnown)
      setUseKnown(false)
      const p=library.plans[library.active]
      const report=[(updated?'已更新 ':'已追加 ')+p.name,equippedIds(p).size+' 件已穿戴',(p.route?.ids.length??0)+(p.route2?' / '+p.route2.ids.length:'')+(p.route3?' / '+p.route3.ids.length:'')+' 个天赋',
        (p.skills?.groups.length??0)+' 组技能',...(p.skills?.weaponLinks?.length?[p.skills.weaponLinks.length+' 组武器技能已连接辅助']:[]),...notes,...result.warnings].join(' · ')
      set(library)
      bindCurrent(false)
      notify(report)
      setUrl('');openImport(false)
    }catch(error){
      if(error instanceof WeaponTreeError||error instanceof SnapshotMismatch)return notify(error.message+' 现有方案已保留。')
      notify('连接超时或响应异常，请重试。若服务已停止，请重新打开装备解析器.exe。现有方案已保留。')
    }finally{busy(false)}
  }
  const file=useRef<HTMLInputElement>(null)
  const conflict=plans.some((p,i)=>p.name===name.trim() && (mode!=='重命名'||i!==active))
  function save(){
    const title=name.trim()
    if(mode==='删除'){
      if(plans.length===1) return
      set({...state,plans:plans.filter((_,i)=>i!==active).map(p=>{
        if(!current.wegame||p.previousFor!==current.wegame.id)return p
        const {previousFor,...copy}=p
        return copy
      }),active:Math.max(0,active-1)})
    }else if(!title||conflict) return
    else if(mode==='重命名'){
      set({...state,plans:plans.map((p,i)=>i===active?renamePlan(p,title,files.target?.token):p)})
    }else{
      const added=mode==='复制'?copyPlan(current,title):{uid:newPlanId(),name:title,gear:{},weapon2:{}}
      set({...state,plans:[...plans,added],active:plans.length})
    }
    edit(null)
  }
  async function read(source:File){
    try{
      busy(true)
      const {library:incoming,migrated,skipped}=prepareImport(await source.text())
      const notes=[
        migrated.length?'按当前目录核对通过，数值仍需复核 · '+migrated.join('、'):'',
        skipped.length?'版本或条目不兼容，跳过 · '+skipped.join('、'):''
      ].filter(Boolean)
      if(notes.length&&!confirm(notes.join('\n')+'\n\n追加 '+incoming.plans.length+' 套方案及装备库？来源文件保持不变。')){
        notify('已取消导入，当前方案保持不变。')
        return
      }
      set(previous=>merge(previous,incoming))
      notify(['已追加 '+incoming.plans.length+' 套方案，同名方案自动编号。保留当前共享设置，完整恢复请用「打开存档」。',...notes].join(' '))
    }catch(error){
      if(error instanceof SnapshotMismatch)return notify(error.message)
      if(String(error).includes('技能组合')) return notify('技能组合或宝石版本不兼容，未导入。现有方案已保留。')
      const incompatible=String(error).includes('天赋路线')
      notify(incompatible?'天赋路线或树版本不兼容，未导入。现有方案已保留。':'导入失败，请选择“导出全部方案”生成的 JSON 文件。现有方案已保留。')
    }finally{busy(false)}
  }
  async function download(){
    const url=URL.createObjectURL(new Blob([(await files.backup()).text],{type:'application/json'}))
    const link=document.createElement('a')
    link.href=url
    link.download='PoB-全部配装.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  return <section className="plans">
    {!mode&&<SaveBar files={files} disabled={loading}/>}
    {!mode ? <div className="line">
      <label htmlFor="plan">配装方案</label>
      <select disabled={loading} id="plan" title={current.name} value={active} onChange={e=>{bindCurrent(false);notify('');set({...state,active:Number(e.target.value)})}}>
        {plans.map((p,i)=><option key={i} value={i}>{p.name}{p.wegame?' · WeGame':p.previousFor?' · 自动备份':''}</option>)}
      </select>
      <NumberBox key={active} label="角色等级" min={1} max={100} value={current.skills?.level}
        change={level=>set(s=>({...s,plans:s.plans.map((p,i)=>i===active?{...p,skills:{...(p.skills??emptyLoadout()),level}}:p)}))}/>
      <small className="planStats">各组共 {equippedIds(current).size} 件{points&&' · 天赋 '+points.total+'/'+points.ordinary+' 点'}{current.skills?.groups.length?' · 技能 '+current.skills.groups.length+' 组':''}</small>
      <details className="planManage" onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false}}
        onClick={e=>{if((e.target as HTMLElement).closest('button'))e.currentTarget.open=false}}><summary>方案管理</summary><div className="line">
      {(['新建','复制','重命名','删除'] as const).map(action=>
        <button key={action} disabled={loading||action==='删除'&&plans.length===1} onClick={()=>{
          notify('')
          type(action==='新建'?unique(plans,'方案 '+(plans.length+1)):action==='复制'?unique(plans,current.name+' 副本'):current.name)
          bindCurrent(false)
          edit(action)
        }}>{action}</button>)}
      <button className="push" aria-expanded={share!==null} disabled={loading||files.busy} onClick={()=>{openImport(false);openShare(share===null?'':null);notify('')}}>分享存档</button>
      <button aria-expanded={wegame} disabled={loading||files.busy} onClick={()=>{openShare(null);bindCurrent(false);setUseKnown(false);openImport(!wegame);notify('')}}>WeGame 导入</button>
      <button disabled={loading||files.busy} title="追加到当前存档，不改写来源文件" onClick={()=>file.current?.click()}>导入方案</button>
      <input hidden ref={file} type="file" accept=".json,application/json" onChange={e=>{
        const source=e.target.files?.[0]
        e.target.value=''
        if(source) void read(source)
      }}/>
      <button onClick={download} title="包含战斗、评分、过滤器、市集设置、查询模板、词条收藏和查价缓存。用「打开存档」完整恢复。">导出全部方案</button>
      <small>「导出全部方案」包含设置和查价缓存。用「打开存档」完整恢复。「导入方案」只追加方案和装备，保留本库共享设置。</small>
      </div></details>
    </div> : <form className="line" onKeyDown={e=>{
      if(e.key==='Escape'&&!e.nativeEvent.isComposing)edit(null)
    }} onSubmit={e=>{e.preventDefault();save()}}>
      {mode==='删除'?<span>删除「{current.name}」？装备库和其他方案会保留。</span>:<>
        <label htmlFor="title">{mode}方案</label>
        <input autoFocus id="title" value={name} onFocus={e=>e.target.select()} onChange={e=>type(e.target.value)}/>
        {conflict && <em>名称已存在</em>}</>}
      <button type="submit" className={mode==='删除'?'loss':'primary'} disabled={mode!=='删除'&&(!name.trim()||conflict)}>
        {mode==='删除'?'确认删除':'保存'}</button>
      <button type="button" onClick={()=>edit(null)}>取消</button>
    </form>}
    {share!==null&&!mode&&<SharePanel key={share} initial={share} state={state} set={set} disabled={loading||files.busy} close={()=>openShare(null)}/>}
    {wegame&&!mode&&!localService&&<small role="status">
      {staticLabel}支持手动粘贴装备和打开 JSON 存档。导入或更新 WeGame 角色需要本机服务，请<a href="https://github.com/Curtainf2f/Poe2-CN-PoB/releases/latest" target="_blank" rel="noopener noreferrer">下载 Windows 版</a>，解压后运行「装备解析器.exe」。切换版本时先「导出全部方案」，再到另一端「打开存档」。
    </small>}
    {wegame&&!mode&&localService&&<form onSubmit={e=>{e.preventDefault();if(!loading)void fetchRole()}}>
      <small>粘贴 WeGame 公开角色分享链接。本存档已关联的角色会更新原方案，保留剧情。配置变化时仅保留上一版，想长期保留请先复制。新角色默认追加。</small>
      {!current.wegame&&!current.previousFor&&<div><label><input type="checkbox" disabled={loading} checked={bind} onChange={e=>bindCurrent(e.target.checked)}/> 首次关联旧方案「{current.name}」，用角色数据更新该方案的装备、天赋和技能</label></div>}
      {current.wegame&&<small>当前关联角色 · {current.wegame.label}</small>}
      <div><label><input type="checkbox" disabled={loading} checked={useKnown} onChange={e=>setUseKnown(e.target.checked)}/> 遇到未知天赋编号时，仍用已识别的连通天赋替换旧路线（会移除分享中未出现的旧点）</label></div>
      <div className="line" style={{marginTop:8}}>
        <input aria-label="WeGame 分享链接" autoFocus style={{flex:'1 1 260px'}} placeholder="https://www.wegame.com.cn/helper/poe2/#/share/…"
          autoComplete="off" value={url} disabled={loading} onChange={e=>setUrl(e.target.value)}/>
        <button className="primary" disabled={loading||files.busy||!url.trim()}>{loading?'读取中…':'导入角色'}</button>
        <button type="button" disabled={loading} onClick={()=>{openImport(false);setUrl('');notify('')}}>取消</button>
      </div>
    </form>}
    {message && <small role="status">{message}</small>}
  </section>
}

