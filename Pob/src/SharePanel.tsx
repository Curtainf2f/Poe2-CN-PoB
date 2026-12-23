import {useEffect,useState,type Dispatch,type SetStateAction} from 'react'
import {merge,type Library} from './plans'
import {parseShare,publish,readShare,sites,snapshot,type Site} from './share'

export function SharePanel({state,set,disabled,close,initial}:{state:Library,set:Dispatch<SetStateAction<Library>>,
  disabled:boolean,close:()=>void,initial:string}){
  const [site,select]=useState<Site>('d')
  const [all,scope]=useState(false)
  const [output,show]=useState('')
  const [input,type]=useState(initial)
  const [pending,busy]=useState('')
  const [message,notify]=useState('')
  const [preview,display]=useState<Awaited<ReturnType<typeof readShare>>>()
  const source=parseShare(input)
  const blocked=disabled||!!pending
  async function run(send:boolean){
    busy(send?'正在上传…':'正在读取…')
    notify('')
    try{
      if(send){
        show('')
        show(await publish(site,snapshot(state,all)))
      }else display(await readShare(input))
    }catch(error){
      notify(error instanceof TypeError||error instanceof DOMException?'无法连接分享站点，请检查网络后重试。':
        error instanceof SyntaxError?'站点返回的内容不是有效存档。':String((error as Error).message))
    }finally{busy('')}
  }
  useEffect(()=>{if(initial&&parseShare(initial))void run(false)},[])
  return <div className="sharePanel">
    <div className="line">
      <strong>分享存档</strong>
      <select aria-label="分享网站" disabled={blocked} value={site} onChange={e=>{select(e.target.value as Site);show('');notify('')}}>
        <option value="d">dpaste.com · 30 天</option>
        <option value="g">paste.gg · 7 天</option>
      </select>
      <select aria-label="分享范围" disabled={blocked} value={all?'all':'current'} onChange={e=>{scope(e.target.value==='all');show('');notify('')}}>
        <option value="current">当前方案和穿戴装备</option>
        <option value="all">全部方案和装备库</option>
      </select>
      <button className="primary" disabled={blocked} onClick={()=>run(true)}>上传并生成链接</button>
      <button className="push" onClick={close} disabled={!!pending}>关闭</button>
    </div>
    <small>将向 {sites[site]} 上传{all?state.plans.length+' 套方案和全部装备':'「'+state.plans[state.active].name+'」及穿戴装备'}，包含方案名和装备原文，移除 WeGame 关联。任何获得链接的人都可读取。</small>
    {output&&<div className="line">
      <input aria-label="生成的分享链接" readOnly value={output} onFocus={e=>e.target.select()}/>
      <button onClick={async()=>{
        try{await navigator.clipboard.writeText(output);notify('已复制分享链接。')}
        catch{notify('请选中上方链接手动复制。')}
      }}>复制链接</button>
    </div>}
    <div className="line">
      <label htmlFor="shareInput">导入分享</label>
      <input id="shareInput" placeholder="粘贴 PoB、dpaste.com 或 paste.gg 链接" autoComplete="off"
        value={input} disabled={blocked} onChange={e=>{type(e.target.value);display(undefined);notify('')}}/>
      {input.trim()&&<span>{source?sites[source.site]:'未识别链接'}</span>}
      <button disabled={blocked||!source} onClick={()=>run(false)}>读取预览</button>
    </div>
    {preview&&<>
      <small>{preview.library.plans.map(p=>p.name).join('、')} · {preview.library.items.length} 件装备。追加后沿用本库战斗条件和权重。</small>
      {!!preview.migrated.length&&<small>已迁移，请复核数值 · {preview.migrated.join('、')}</small>}
      {!!preview.skipped.length&&<small>不兼容，已跳过 · {preview.skipped.join('、')}</small>}
      <button className="primary" disabled={blocked} onClick={()=>{
        set(previous=>merge(previous,preview.library))
        display(undefined);type('');notify('已追加 '+preview.library.plans.length+' 套方案。')
      }}>追加到当前存档</button>
    </>}
    {(pending||message)&&<small role="status">{pending||message}</small>}
  </div>
}
