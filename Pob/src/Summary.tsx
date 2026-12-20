import {memo} from 'react'
import {groups,labels,display,summarize,unmodelled} from './totals'
import type {Item,Gear} from './equipment'

export const Summary=memo(function Summary({items,gear,bonded}:{items:Item[],gear:Gear,bonded?:boolean}){
  const {totals,sources,excluded,bonuses,details}=summarize(items,gear,bonded)
  const pending=excluded.filter(unmodelled)
  return <section className="summary">
    <details className="summaryPanel"><summary>装备属性合计
      <span>{Object.keys(gear).length} 件生效</span>
      {pending.length>0&&<em>待核对 {pending.length} 条</em>}
      <span className="summaryValues">{groups.flatMap(([,keys])=>keys).filter(key=>totals[key]!==0&&/抗性|生命上限/.test(labels[key]))
        .map(key=><i key={key}>{labels[key]} {display(key,totals[key])}</i>)}</span>
    </summary><small>仅统计已穿戴装备 · 不含角色基础值、天赋和药剂使用效果</small>
    <div className="totals" aria-live="polite">
      {groups.map(([title,keys])=><div key={title}>
        <h4>{title}</h4>
        {keys.map(key=><div className="total" key={key}>
          {labels[key]}<strong data-stat={key} className={totals[key]===0?'zero':''}>{display(key,totals[key])}</strong>
        </div>)}
      </div>)}
    </div>
    {!!details.length&&<details><summary>更多装备属性与技能加成（{details.length}）</summary>
      {[...bonuses].map(([key,n])=><div className="source" key={key}><span>{key.replace(/%$/,'').replace('技能等级:','技能等级 · ')}</span>
        <strong>{n>0?'+':''}{Number(n.toFixed(4))}{key.endsWith('%')?'%':''}</strong></div>)}
      {details.map((d,i)=><div className="source" key={i}><small>{d.slot}</small>{d.raw}</div>)}
    </details>}
    <details>
      <summary>查看属性来源（{sources.length}）{pending.length>0 && <em>　未计入 {pending.length} 条</em>}</summary>
      {!sources.length && !excluded.length && <small>在装备库中选择装备，点击详情卡上的装备按钮。</small>}
      {sources.map(({slot,key,value},i)=><div className="source" key={i}>
        <small>{slot} · {items[gear[slot]!].base}</small>{labels[key]}<strong>{display(key,value)}</strong>
      </div>)}
      {excluded.map(({slot,raw,reason},i)=><div key={i} className="source"><small>{slot}</small>{raw}<em>{reason}</em></div>)}
    </details>
    </details>
  </section>
})
