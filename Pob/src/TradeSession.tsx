import {useLayoutEffect,useRef,useState} from 'react'
import {MarketFailure,tradeRequest,type Session} from './tradeAuto'
import {marketURL} from './valuation'

type Props={session:Session,close:()=>void,apply:(result:Session)=>void}

export function TradeSession({session,close,apply}:Props){
  const dialog=useRef<HTMLDialogElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const pending=useRef<AbortController|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,warn]=useState('')
  useLayoutEffect(()=>{
    const el=dialog.current!,field=input.current!
    if(el.showModal)el.showModal()
    else el.open=true
    field.focus()
    return ()=>{
      field.value=''
      pending.current?.abort()
      el.close?.()
    }
  },[])
  async function submit(disconnect=false){
    if(pending.current)return
    const field=input.current!,value=field.value.trim()
    if(!disconnect&&!/^[a-zA-Z0-9._~-]{20,256}$/.test(value)){
      warn('请只粘贴 POESESSID 的值，去掉名称、分号和其他 Cookie。')
      field.focus()
      return
    }
    field.value=''
    warn('')
    const controller=pending.current=new AbortController()
    setBusy(true)
    try{
      const result=await tradeRequest(disconnect?{action:'disconnect'}:{action:'connect',session:value},controller.signal)
      if(!controller.signal.aborted)apply(result)
    }catch(e){
      if(!controller.signal.aborted)warn(e instanceof MarketFailure?e.message:'未能连接本机服务，请稍后重试。')
    }finally{
      pending.current=null
      if(!controller.signal.aborted)setBusy(false)
    }
  }
  return <dialog ref={dialog} className="ratingDialog marketLogin" aria-labelledby="tradeSessionTitle"
    onCancel={e=>{e.preventDefault();if(!busy)close()}} onClick={e=>{if(!busy&&e.target===dialog.current)close()}}>
    <form autoComplete="off" onSubmit={e=>{e.preventDefault();void submit()}}>
      <div className="weightHeading">
        <h2 id="tradeSessionTitle">POESESSID 设置</h2>
        <button type="button" disabled={busy} aria-label="关闭市集设置" onClick={close}>×</button>
      </div>
      <div className="marketHelp">
        <strong>如何找到 POESESSID</strong>
        <ol>
          <li>在 Edge 或 Chrome 打开 <a href={marketURL} target="_blank" rel="noreferrer">腾讯国服市集 ↗</a>，登录自己的账号。</li>
          <li>按 <kbd>F12</kbd> 打开开发者工具，选「应用程序（Application）」。找不到时展开顶部的「»」。</li>
          <li>在左侧「存储」下展开「Cookie」，选择 <code>https://poe.game.qq.com</code>。</li>
          <li>在名称列找到 <code>POESESSID</code>，只复制该行「值（Value）」列的内容，粘贴到下方。用后清理剪贴板。</li>
        </ol>
        <label htmlFor="tradeSessionValue">{session.connected?'更换 POESESSID（已设置，原值不显示）':'POESESSID 的值'}</label>
        <input id="tradeSessionValue" type="password" ref={input} autoComplete="off" spellCheck={false}
          maxLength={512} disabled={busy} placeholder="仅粘贴值，不含 POESESSID="/>
        {error&&<em role="alert">{error}</em>}
        <small>此值具有账号权限，请勿分享或发到对话中。Windows 下使用当前账户加密保存，重启后自动恢复。会话过期需重新设置，可点「断开并清除」删除。MCP 共用搜索连接，无法读取此值。</small>
      </div>
      <div className="weightActions">
        {session.connected&&<button type="button" disabled={busy} onClick={()=>submit(true)}>断开并清除</button>}
        <button type="button" disabled={busy} onClick={close}>取消</button>
        <button type="submit" disabled={busy} className="primary">{session.connected?'确认更换':'设置会话'}</button>
      </div>
    </form>
  </dialog>
}
