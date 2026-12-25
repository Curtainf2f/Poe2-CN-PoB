import {memo,useMemo} from 'react'
import {Icon} from './Icon'
import {equippedIds,gearFor,slots,targets,weaponLabel,weaponSlots,weaponSets,type Item} from './equipment'
import type {Library} from './plans'
import {jewelPositions} from './jewels'

export function color(item?:Item){
  return item?.rarity==='传奇'?'unique':item?.rarity==='魔法'?'blue':item?.rarity==='稀有'?'gold':item?'white':'empty'
}

export type Selection={ids:ReadonlySet<number>,allowWorn:boolean}

export function confirmRemoval({items,plans}:Library,ids:ReadonlySet<number>,hidden=0){
  if(!ids.size||[...ids].some(i=>items[i]?.locked))return false
  const affected=plans.filter(p=>[...equippedIds(p)].some(i=>ids.has(i))).map(p=>p.name)
  const names=[...ids].slice(0,8).map(i=>'#'+(i+1)+'「'+(items[i].name||items[i].base||'待识别')+'」')
  const message=[
    '从装备库删除选中的 '+ids.size+' 件装备？',
    names.join('、')+(ids.size>names.length?' 等':''),
    hidden?'其中 '+hidden+' 件不在当前搜索结果中。':'',
    affected.length?'将从以下方案卸下：'+affected.join('、'):'没有方案正在使用所选装备。',
    '留在装备页且未改动装备或方案时，可撤销最近一次删除。'
  ]
  return window.confirm(message.filter(Boolean).join('\n'))
}

export const Inventory=memo(function Inventory({matches,needle,id,importing,state,search,preview,select,selection,mark,remove}:{
  matches:{it:Item,i:number}[],needle:string,id:number,importing:boolean,state:Library,
  search:(q:string)=>void,preview:(i?:number)=>void,select:(i:number)=>void,
  selection?:Selection,mark:(value:Selection)=>void,remove:(ids:ReadonlySet<number>,hidden?:number)=>void
}){
  const {plans,active}=state
  const plan=plans[active]
  const worn=useMemo(()=>{
    const gear=gearFor(plan)
    const result=new Map<number,{label:string,alternate?:string}>()
    for(const slot of slots){
      const id=gear[slot]
      if(id!=null)result.set(id,{label:slot})
    }
    for(const other of weaponSets(plan)){
      if(other===(plan.skills?.mode??1))continue
      const pair=gearFor(plan,other)
      for(const slot of weaponSlots){
        const id=pair[slot]
        const alternate='武器组 '+weaponLabel(other)
        if(id!=null&&!result.has(id))result.set(id,{label:alternate+' · '+slot,alternate})
      }
    }
    for(const [i,id] of jewelPositions(plan.route))result.set(i,{label:'珠宝孔 #'+id})
    return result
  },[plan])
  const used=useMemo(()=>{
    const result=new Map<number,string[]>()
    if(selection)for(const plan of plans)for(const i of equippedIds(plan)){
      if(!result.has(i))result.set(i,[])
      result.get(i)!.push(plan.name)
    }
    return result
  },[plans,!!selection])
  const locked=(i:number)=>!!state.items[i].locked||(!selection?.allowWorn&&worn.has(i))
  const selectable=selection?matches.filter(({i})=>!locked(i)):[]
  const unused=selectable.filter(({i})=>!used.has(i))
  const hidden=selection?selection.ids.size-matches.filter(({i})=>selection.ids.has(i)).length:0
  function toggle(i:number){
    if(!selection||locked(i))return
    const ids=new Set(selection.ids)
    if(ids.has(i))ids.delete(i)
    else ids.add(i)
    mark({...selection,ids})
    select(i)
  }
  return <>
    {selection&&<div className="batchTools">
      <label><input type="checkbox" checked={selection.allowWorn} onChange={e=>{
        const allowWorn=e.target.checked
        const ids=allowWorn?selection.ids:new Set([...selection.ids].filter(i=>!worn.has(i)))
        mark({ids,allowWorn})
      }}/>允许删除已穿戴装备</label>
      <small className={selection.allowWorn?'loss':''}>{selection.allowWorn?'删除时会从所有相关方案卸下':'已保护当前方案穿戴的 '+worn.size+' 件装备'}</small>
      <small>当前结果可选 {selectable.length} 件，已上锁的装备始终跳过。</small>
      {!selection.allowWorn&&used.size>worn.size&&<small className="loss">仅其他方案穿戴的装备可选，删除时会从对应方案卸下。</small>}
      <div className="line">
        <button disabled={selectable.every(({i})=>selection.ids.has(i))}
          onClick={()=>mark({...selection,ids:new Set([...selection.ids,...selectable.map(m=>m.i)])})}>全选结果</button>
        <button disabled={!unused.length} title="替换当前选择，仅选中搜索结果中所有方案均未使用且未上锁的装备"
          onClick={()=>mark({allowWorn:false,ids:new Set(unused.map(m=>m.i))})}>仅选闲置（{unused.length}）</button>
        <button disabled={!selection.ids.size} onClick={()=>mark({...selection,ids:new Set()})}>清空选择</button>
        <button className="loss" disabled={!selection.ids.size} onClick={()=>remove(selection.ids,hidden)}>删除所选（{selection.ids.size}）</button>
      </div>
      {hidden>0&&<small className="loss" role="status">已选装备中有 {hidden} 件不在当前搜索结果中</small>}
    </div>}
    <div className="inventory">
      {needle&&!matches.length&&<div className="quiet">未找到装备　<button onClick={()=>search('')}>清除筛选</button></div>}
      {matches.map(({it,i})=>{
        const position=importing?undefined:worn.get(i)
        const slot=position?.label
        const title=it.name||it.base||'待识别'
        const props={className:'row '+color(it),onMouseEnter:()=>preview(i),onMouseLeave:()=>preview(undefined)}
        const info=<><span className="itemName">{title}<small>#{i+1}　{it.category}　物等 {it.itemLevel??'—'}{slot&&' · '+slot}
          {it.simulation&&<span className="simTag">{it.simulation.review?'模拟 · 需复核':it.simulation.status==='pending'?'模拟 · 待确认':'模拟'}</span>}</small></span>
          {(it.locked||slot||used.has(i))&&<span className="itemBadges">
            {it.locked&&<b className="lockBadge"><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M5 7V5a3 3 0 0 1 6 0v2"/><rect x="3" y="7" width="10" height="7" rx="1.5"/></svg>已上锁</b>}
            {position?.alternate?<b title={'当前方案 · '+slot}>{position.alternate}</b>
              :slot?<b className="wornBadge" title={'当前方案 · '+slot}><svg aria-hidden="true" viewBox="0 0 16 16"><path d="m3 8 3 3 7-7"/></svg>{it.category==='珠宝'?'已镶嵌':'已装备'}</b>:used.has(i)&&<b>其他方案</b>}
          </span>}</>
        return selection?<label key={i} {...props} title={used.get(i)?.join('、')} data-checked={selection.ids.has(i)} data-locked={locked(i)}>
          <input type="checkbox" aria-label={'选择 #'+(i+1)+' '+title} checked={selection.ids.has(i)} disabled={locked(i)} onChange={()=>toggle(i)}/>{info}
        </label>:<button key={i} {...props} aria-pressed={id===i} onClick={()=>select(i)}>
          <Icon slot={targets(it)[0]}/>{info}
        </button>
      })}
    </div>
  </>
})
