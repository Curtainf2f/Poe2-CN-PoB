import {useEffect,useRef,useState} from 'react'
import {readTradeLink,tradeLink} from './tradeSearch'

export function useTradeLink(league:string,query?:object){
  const [result,set]=useState({url:'',league:'',data:''})
  const data=JSON.stringify(query)
  useEffect(()=>{
    let active=true
    if(data)tradeLink(league,JSON.parse(data)).then(url=>{if(active)set({url,league,data})}).catch(()=>{})
    return ()=>{active=false}
  },[league,data])
  return result.league===league&&result.data===data?result.url:''
}
const key='pob.cn.queryTemplates.1'
type Template={name:string,url:string}
function load():Template[]{
  const data=JSON.parse(localStorage.getItem(key)??'[]')
  if(!Array.isArray(data)||!data.every(s=>typeof s?.name==='string'&&typeof s.url==='string'))throw Error('无法读取模板')
  return data
}
export function QueryTemplates({url}:{url:string}){
  const [link,change]=useState('')
  const [name,rename]=useState('')
  const [templates,update]=useState(()=>{try{return load()}catch{return []}})
  const [message,report]=useState('')
  const [decoded,set]=useState<Awaited<ReturnType<typeof readTradeLink>> & {url:string}>()
  const seq=useRef(0)
  function edit(value:string){
    seq.current++
    change(value);set(undefined);report('')
  }
  async function read(value:string){
    edit(value)
    const n=seq.current
    try{
      const data=await readTradeLink(value.trim())
      const url=await tradeLink(data.league,data.query)
      if(n===seq.current)set({...data,url})
    }catch(e){if(n===seq.current)report('回读失败 · '+(e as Error).message)}
  }
  function save(remove?:string){
    try{
      const existing=load(),title=name.trim()
      if(!remove&&existing.some(t=>t.name===title))throw Error('模板已存在，请更换名称。')
      const next=remove?existing.filter(t=>t.name!==remove):[...existing,{name:title,url:decoded!.url}]
      localStorage.setItem(key,JSON.stringify(next))
      update(next);rename('');report(remove?'模板已删除':'已保存回读条件')
    }catch(e){report((e as Error).message)}
  }
  return <details className="templates"><summary>回读国服链接 · 条件模板 {templates.length}</summary>
    <small>核对链接内嵌的条件。模板只保存搜索链接，不含价格。</small>
    <textarea aria-label="国服条件链接" rows={2} placeholder="粘贴国服市集长链接" value={link} onChange={e=>edit(e.target.value)}/>
    <div className="quoteActions"><button disabled={!url} onClick={()=>read(url)}>读当前条件</button>
      <button disabled={!link} onClick={()=>read(link)}>回读链接</button></div>
    {decoded&&<>
      <small>{decoded.league} · {decoded.lines.length} 项词缀条件</small>
      {decoded.lines.map((line,i)=><small key={i}>{line}</small>)}
      <pre>{JSON.stringify(decoded.query,null,2)}</pre>
      <a href={decoded.url} target="_blank" rel="noreferrer">按原条件重新生成 ↗</a>
      <div className="diagActions"><input aria-label="模板名称" value={name} maxLength={60} placeholder="模板名称" onChange={e=>rename(e.target.value)}/>
        <button disabled={!name.trim()} onClick={()=>save()}>保存模板</button></div>
    </>}
    {message&&<small role="status">{message}</small>}
    {templates.map(t=><div className="quoteActions" key={t.name}>
      <button onClick={()=>read(t.url)}>{t.name}</button>
      <button onClick={()=>save(t.name)}>删除</button></div>)}
  </details>
}
