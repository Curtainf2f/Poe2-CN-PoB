import {localService as local,staticLabel} from './runtime'
import {useEffect,useRef,useState,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import type {Item,Slot} from './equipment'
import {readCandidate} from './rating'

export type Candidate={item:Item,source:'装备库'|'手动粘贴'|'游戏复制'|'国服市集',slot?:Slot,hole?:number,at?:number}
export type Inspect=(s?:Candidate)=>void
export const titleOf=(it:Item)=>[it.name,it.base].filter(Boolean).join(' · ')

async function stream(signal:AbortSignal,ready:()=>void,receive:(item:Item)=>void){
  const response=await fetch('/api/gear-stream',{method:'POST',signal,credentials:'omit',
    redirect:'error',headers:{'Content-Type':'application/json'}})
  if(!response.ok||!response.body)throw Error()
  const reader=response.body.getReader()
  const decoder=new TextDecoder()
  let pending='',last=''
  while(!signal.aborted){
    const {done,value}=await reader.read()
    if(signal.aborted)return
    if(done)throw Error()
    const lines=(pending+decoder.decode(value,{stream:true})).split('\n')
    pending=lines.pop()!
    for(const line of lines){
      const {item:raw}=JSON.parse(line)
      if(!raw){ready();continue}
      if(typeof raw!=='string'||last===raw)continue
      const item=readCandidate(raw)
      if(item){last=raw;receive(item)}
    }
  }
}

// Render a second view of the same session. It never starts its own watcher or save.
const pip=(window as Window & {documentPictureInPicture?:{
  requestWindow:(opts:{width:number,height:number})=>Promise<Window>
}}).documentPictureInPicture
function FeedbackWindow({children}:{children:ReactNode}){
  const [view,show]=useState<Window>()
  const [failed,warn]=useState(false)
  const current=useRef<Window>(undefined)
  const button=useRef<HTMLButtonElement>(null)
  useEffect(()=>()=>current.current?.close(),[])
  async function toggle(){
    if(view){view.close();return}
    warn(false)
    try{
      const next=await pip!.requestWindow({width:400,height:244})
      if(!button.current){next.close();return}
      next.document.title='国服 PoB · 装备评估'
      for(const style of document.querySelectorAll('style'))next.document.head.append(style.cloneNode(true))
      next.addEventListener('pagehide',()=>{current.current=undefined;show(undefined)},{once:true})
      current.current=next
      show(next)
    }catch{warn(true)}
  }
  if(!pip)return null
  return <><button ref={button} onClick={toggle}>{view?'关闭小窗':'悬浮小窗'}</button>
    {failed&&<em>浏览器未能打开小窗。</em>}
    {view&&createPortal(<div className="compactRating">{children}</div>,view.document.body)}</>
}

export function ItemInput({items,id,inspect,children}:{items:Item[],id:number,inspect:Inspect,children:ReactNode}){
  const [listening,set]=useState(false)
  const [ready,mark]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{
    if(!listening)return
    const ctrl=new AbortController()
    function stop(){ctrl.abort();set(false);mark(false)}
    window.addEventListener('pagehide',stop)
    stream(ctrl.signal,()=>mark(true),item=>{
      warn('')
      inspect({item,source:'游戏复制',at:Date.now()})
    }).catch(()=>{
      if(ctrl.signal.aborted)return
      stop()
      warn('监听已断开。请重启本机服务或改用粘贴。')
    })
    return ()=>{ctrl.abort();window.removeEventListener('pagehide',stop)}
  },[listening,inspect])

  const generation=useRef(0)
  async function readOnce(){
    const n=++generation.current
    try{
      const text=await navigator.clipboard.readText()
    if(n===generation.current)paste(text)
    }catch{if(n===generation.current)warn('未能读取剪贴板，请在下方按 Ctrl+V 粘贴。')}
  }
  function paste(raw:string){
    generation.current++
    const item=readCandidate(raw)
    if(!item){warn('未识别，请一次粘贴一件含物品类别和稀有度的完整装备。');return}
    warn('')
    inspect({item,source:'手动粘贴',at:Date.now()})
  }
  useEffect(()=>{
    function onPaste(e:ClipboardEvent){
      if((e.target as Element)?.closest?.('input,textarea,[contenteditable]'))return
      const raw=e.clipboardData?.getData('text/plain')
      if(raw){e.preventDefault();paste(raw)}
    }
    function shortcut(e:KeyboardEvent){
      if(listening||e.repeat||e.defaultPrevented||e.isComposing||e.code!=='KeyV'||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
      if((e.target as Element)?.closest?.('input,textarea,select,[contenteditable]')||document.querySelector('dialog[open]'))return
      e.preventDefault()
      void readOnce()
    }
    document.addEventListener('keydown',shortcut)
    document.addEventListener('paste',onPaste)
    return ()=>{
      generation.current++
      document.removeEventListener('paste',onPaste)
      document.removeEventListener('keydown',shortcut)
    }
  },[inspect,listening])

  return <section className="ratingInput">
    <nav><h2>实时反馈</h2><span className={ready?'liveOn':'liveOff'}>{ready?'监听中':listening?'连接中':local?'未监听':staticLabel}</span>
      <FeedbackWindow><small className={ready?'liveOn':'liveOff'}>{ready?'监听中':local?'未监听':staticLabel}</small>{children}</FeedbackWindow>
    </nav>
    <div className="ratingPad">
      {local?<><button className={listening?'':'primary'} onClick={()=>{mark(false);set(!listening);warn('')}}>
        {listening?'暂停监听':'开启剪贴板监听'}</button>
        <small>开启后，在游戏内悬停装备并按 Ctrl+C。离开本页停止，自动补样需另行开启。</small></>:
        <small>用「装备解析器.exe」打开可监听游戏复制。此处支持手动粘贴。</small>}
      {!listening&&<button aria-keyshortcuts="Alt+V" onClick={readOnce}>读取一次剪贴板 · Alt+V</button>}
      <textarea aria-label="粘贴装备原文" rows={2} placeholder="Ctrl+V 粘贴单件装备" value="" onChange={e=>paste(e.target.value)}/>
      <select aria-label="从装备库评估" value={id>=0&&id<items.length?id:''} onChange={e=>{
        generation.current++
        warn('')
        inspect(e.target.value===''?undefined:{item:items[+e.target.value],source:'装备库'})
      }}>
        <option value="">从装备库选择 · {items.length} 件</option>
        {items.map((v,i)=><option key={i} value={i}>#{i+1}　{titleOf(v)}</option>)}
      </select>
      {error&&<em role="alert">{error}</em>}
    </div>
  </section>
}

