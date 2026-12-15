import {useMemo,useState} from 'react'
import {character,round} from './character'
import {previewHit} from './damage'
import {gearFor} from './equipment'
import type {Library} from './plans'
import {skills} from './gems'
import {partsOf} from './mechanics'
import {elementalRunes,elementalSocket} from './runes'
import {levelLabel} from './equipmentLibrary'

export function RunePreview({state,id}:{state:Library,id:number}){
  const [open,toggle]=useState(false)
  const [line,edit]=useState('')
  const plan=state.plans[state.active],source=state.items[id]
  const options=useMemo(()=>open?elementalRunes(source.category):[],[open,source.category])
  const choice=options.find(r=>r.line===line)
  const gear=gearFor(plan)
  if(gear.主手!==id&&gear.副手!==id)return null
  const socket=elementalSocket(source)
  if(!socket)return null
  const trial=open&&socket.replace(line)
  function results(item:typeof source){
    const before=character(state),after=character({...state,items:state.items.map((it,i)=>i===id?item:it)})
    return before.loadout.groups.flatMap((g,index)=>{
      if(!g.enabled)return []
      const skill=skills.get(g.id)!
      return partsOf(g.id).flatMap((part,i)=>{
        const a=previewHit(g,before,i),b=previewHit(g,after,i)
        if(a?.reason!==null||b?.reason!==null||!a.attack)return []
        const diff=round((b.dps??b.average)-(a.dps??a.average))
        return <div className="line" key={index+'-'+i}>
          <span>{skill.name} · {part.name} {a.dps==null?'平均击中':'秒伤'}</span>
          <strong>{a.dps??a.average} → {b.dps??b.average}</strong>
          <small className={diff<0?'loss':'gain'}>{diff>0?'+':''}{diff}</small>
        </div>
      })
    })
  }
  return <details className="runeTrial" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>镶嵌符文试算 · {socket.current||'空槽'}</summary>
    <small>从符文库选取或输入火焰、冰霜、闪电点伤，留空试算空槽。仅对比攻击技能面板，不修改原件。</small>
    {!!options.length&&<select aria-label="选择试算符文" value={choice?.line??''} onChange={e=>edit(e.target.value)}>
      <option value="">空槽 / 手动输入</option>
      {options.map(r=><option value={r.line} key={r.name}>{r.name} · {r.line} · {levelLabel(r.level)}</option>)}
    </select>}
    {choice?.level&&plan.skills&&choice.level>plan.skills.level&&<em>需求等级高于当前角色，仅预览面板。</em>}
    <input aria-label="符文词缀" placeholder="附加 1 - 10 闪电伤害" value={line} onChange={e=>edit(e.target.value)}/>
    {trial?results(trial):open&&<em>请输入完整的元素点伤词缀。</em>}
  </details>
}
