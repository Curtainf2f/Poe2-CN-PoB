import {useMemo,useState} from 'react'
import {round} from './character'
import {captureComparison,comparisonReport,evidence,modelVersion,replayComparison,type Comparison} from './comparisonSnapshot'
import {categories} from './diagnostics'
import type {Item} from './equipment'
import type {Library} from './plans'

const storage='pob.cn.comparisons.1'
type Report=ReturnType<typeof comparisonReport>
function read(){
  const entries:Comparison[]=JSON.parse(localStorage.getItem(storage)??'[]')
  if(!Array.isArray(entries)||entries.some(s=>typeof s?.source!=='string'||typeof s.name!=='string'))throw Error('比较快照损坏')
  return entries
}
const fmt=(n?:number|null)=>n===Infinity?'∞':n==null||!Number.isFinite(n)?'—':round(n)
const pair=([a,b]:(number|null|undefined)[])=>fmt(a)+(b===undefined?'':' → '+fmt(b))
function ReportView({report:r}:{report:Report}){
  return <>
    <small>{r.name}　{r.slot}　刷图占比 {r.weights.mappingShare}%　输出 / 生存 / 跑图 {r.weights.dps} / {r.weights.defence} / {r.weights.travel}</small>
    {r.blocked&&<em>{r.blocked}</em>}
    {r.issues.map((issue,i)=><em key={i}>{issue}</em>)}
    {r.score!=null&&<strong>综合 {fmt(r.score)}%　输出 {fmt(r.output)}%　生存 {fmt(r.defence)}%　跑图 {fmt(r.travel)}%</strong>}
    <small>平均承伤 {pair(r.mean)}　最低一击线 {pair(r.limit)}</small>
    {r.scenes.map(s=><div key={s.scene} className="diagScene">
      <strong>{s.title} · {s.target} Lv.{s.level}　秒伤 {pair([s.from,s.to])}</strong>
      <small>武器组 {s.modes.join('、')}　{s.skill}</small>
      {!s.findings.length&&<small>未发现待检查项</small>}
      {categories.map(kind=>{
        const entries=s.findings.filter(f=>f.kind===kind)
        return entries.length>0&&<details key={kind} open={kind==='检查失败'||kind==='数据缺失'}>
          <summary>{kind} · {entries.length}</summary>
          {entries.map((f,i)=><small key={i}><b>{f.source}</b>　{f.metric} · {f.reason}</small>)}
        </details>
      })}
    </div>)}
  </>
}

type Props={library:Library,item?:Item,params:Parameters<typeof comparisonReport>}
export function ComparisonPanel({library,item,params:[start,opts,trial,jewel]}:Props){
  const report=useMemo(()=>comparisonReport(start,opts,trial,jewel),[start,opts,trial,jewel])
  const [list,update]=useState(()=>{try{return read()}catch{return []}})
  const [name,edit]=useState('')
  const [selected,select]=useState('')
  const [error,warn]=useState('')
  const [history,show]=useState<{entry:Comparison,report:Report}>()
  function change(action:'save'|'read'|'remove'){
    try{
      const current=read()
      const entry=action==='save'?captureComparison(name,library,item,trial?.slot,jewel?.summary.hole):current.find(s=>s.name===selected)
      if(!entry)throw Error('未找到该比较，请刷新页面。')
      if(action==='save'&&current.some(s=>s.name===entry.name))throw Error('快照已存在，请使用新名称。')
      const replay=action==='remove'?undefined:replayComparison(entry)
      if(action==='save'&&JSON.stringify(replay)!==JSON.stringify(report))throw Error('重放结果不一致，未保存。请核对方案数据。')
      const next=action==='save'?[entry,...current]:action==='remove'?current.filter(s=>s!==entry):current
      if(action!=='read')localStorage.setItem(storage,JSON.stringify(next))
      update(next)
      select(replay?entry.name:'')
      show(replay?{entry,report:replay}:undefined)
      if(action==='save')edit('')
      warn('')
    }catch(e){warn(e instanceof DOMException?'无法写入浏览器存储，请检查空间和权限。':(e as Error).message)}
  }
  const count=report.scenes.reduce((n,s)=>n+s.findings.length,0)
  return <section className="comparisonPanel"><details>
    <summary>计算核对 · {count} 项提示　比较快照 {list.length}</summary>
    <div className="diagContent">
      <div className="diagActions">
        <input placeholder="为本次比较命名" aria-label="比较快照名称" maxLength={80} value={name} onChange={e=>edit(e.target.value)}/>
        <button disabled={!name.trim()} onClick={()=>change('save')}>保存快照</button>
      </div>
      {!!list.length&&<div className="diagActions">
        <select aria-label="历史比较" value={selected} onChange={e=>{select(e.target.value);show(undefined);warn('')}}>
          <option value="">选择历史比较</option>
          {list.map(s=><option key={s.name}>{s.name}</option>)}
        </select>
        <button disabled={!selected} onClick={()=>change('read')}>载入重算</button>
        <button disabled={!selected} onClick={()=>{if(confirm('删除比较快照「'+selected+'」？'))change('remove')}}>删除</button>
      </div>}
      <small>快照仅存此浏览器，包含两套战斗设置、评分权重和装备。重算不会更改当前方案。</small>
      {error&&<em role="alert">{error}</em>}
      {history&&<div className="diagHistory">
        <button onClick={()=>show(undefined)}>收起快照</button>
        <h2>{history.entry.name} · 已重算</h2>
        <small>{new Date(history.entry.at).toLocaleString('zh-CN')}</small>
        <ReportView report={history.report}/>
      </div>}
      <h2>当前比较</h2><ReportView report={report}/>
      <details><summary>计算版本与核对依据</summary>
        <small>{modelVersion} · 本地回归 2026-12-20 · 国服客户端版本未记录</small>
        {evidence.map(([name,note,file])=><small key={name}>{name} · {note} · tests/{file}</small>)}
      </details>
    </div>
  </details></section>
}
