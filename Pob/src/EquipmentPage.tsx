import {useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {baseOf,limits} from './craft'
import {removeItems,type Library} from './plans'
import {Inventory,color,confirmRemoval,type Selection} from './Inventory'
import {Comparison} from './SwapPanel'
import {Summary} from './Summary'
import {Catalog} from './Catalog'
import {Card} from './Card'
import {RunePreview} from './RunePreview'
import {categoryName,runeCategories,uniques} from './equipmentLibrary'
import {fresh,keyOf,type Filter} from './reference'
import {Icon} from './Icon'
import {parseItems} from './parser'
import {slots,type Item} from './equipment'
import batch from './batch.txt?raw'
import sample from './gloves.txt?raw'

function ParsedItems({list}:{list:Item[]}){
  const [open,toggle]=useState(false)
  const json=useMemo(()=>open?JSON.stringify(list.length===1?list[0]:list,null,2):'',[list,open])
  function download(){
    const link=document.createElement('a')
    const url=URL.createObjectURL(new Blob([json],{type:'application/json'}))
    link.href=url
    link.download=list.length===1?'item.json':'items.json'
    link.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  return <details onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>查看解析 JSON</summary>
    {open&&<><button onClick={download}>导出 {list.length} 件 ↓</button><pre>{json}</pre></>}
  </details>
}

function GearLookup({item,browse}:{item:Item,browse:(q:Filter)=>void}){
  const part=categoryName(item.category)
  const legendary=item.rarity==='传奇'
  const canSocket=runeCategories.has(part)
  if(!legendary&&!canSocket)return null
  function findUnique(){
    const match=uniques.find(u=>u.name===item.name&&u.category===part&&u.base===item.base)
    browse({...fresh('unique'),query:item.name||item.base,key:match?keyOf('unique',match.id):''})
  }
  return <div className="gearLookup">
    {legendary&&<button className="uniqueLink" onClick={findUnique}>查传奇装备</button>}
    {canSocket&&<button onClick={()=>browse({...fresh('rune'),first:part})}>查{part}符文</button>}
  </div>
}

export function EquipmentPage({state,set,id,choose,draft,edit,query,search,open,evaluate,browse}:{
  state:Library,set:(state:Library)=>void,id:number,choose:(i:number)=>void,
  browse:(q:Filter)=>void,
  draft:string|null,edit:(s:string|null)=>void,query:string,search:(q:string)=>void,open:(item?:Item)=>void,evaluate:(item:Item)=>void
}){
  const {items,plans,active}=state
  const gear=plans[active].gear
  const [hover,preview]=useState<number>()
  const importing=draft!==null
  const details=useRef<HTMLElement>(null)
  const displayedId=hover??id
  useLayoutEffect(()=>{
    if(details.current)details.current.scrollTop=0
  },[displayedId,importing])
  const [trialFirst,prioritize]=useState(false)
  const [selection,mark]=useState<Selection>()
  const incoming=useMemo(()=>parseItems(draft??''),[draft])
  // 换库、切换方案或进入粘贴页时立即丢弃旧编号，避免作用于新列表。
  useLayoutEffect(()=>mark(undefined),[state,importing])
  const list:Item[]=importing?incoming:items
  const needle=importing?'':query.trim().toLowerCase()
  const matches=useMemo(()=>list.map((it,i)=>({it,i})).filter(({it,i})=>{
    if(!needle) return true
    return [it.base,it.name,it.category,'#'+(i+1),it.simulation?'模拟':'实物',it.raw]
      .join(' ').toLowerCase().includes(needle)
  }),[needle,list])
  const visible=needle&&!matches.some(m=>m.i===displayedId)?undefined:list[displayedId]
  const supported=visible&&baseOf(visible)&&Object.hasOwn(limits,visible.rarity)
  const previewItems=useMemo(()=>importing&&visible?[...items,visible]:items,[importing,visible,items])
  const select=useCallback((i:number)=>{choose(i);preview(undefined)},[choose])
  function input(value:string|null){edit(value);select(0)}
  const remove=useCallback((ids:ReadonlySet<number>,hidden=0)=>{
    if(!confirmRemoval(state,ids,hidden))return
    const next=removeItems(state,ids)
    const pos=id-[...ids].filter(i=>i<id).length
    mark(undefined)
    set(next)
    select(Math.max(0,Math.min(pos,next.items.length-1)))
  },[state,id,set,select])
  function toggleLock(){
    const item={...items[id]}
    if(item.locked)delete item.locked
    else item.locked=true
    set({...state,items:items.map((it,i)=>i===id?item:it)})
  }
  function add(){
    set({...state,items:[...items,...incoming]})
    search('')
    edit(null);select(items.length+id)
  }

  return <>
    <Summary items={items} gear={gear}/>
    <div className="grid">
      <section><nav><h2>{importing?'粘贴装备':'装备库'}</h2><small>{needle&&matches.length+' / '}{list.length} 件</small>
      {importing?<button onClick={()=>input(null)}>取消</button>:!!items.length&&
        <button className="batchToggle" onClick={()=>mark(selection?undefined:{ids:new Set(),allowWorn:false})}>{selection?'退出多选':'批量删除'}</button>}</nav>
      {!importing && !selection && <>
        <div className="libraryActions">
          <button className="primary" onClick={()=>input('')}>＋ 粘贴装备</button>
          <button className="newTarget" aria-label="新建目标装备" onClick={()=>open()}>新建目标装备</button>
        </div>
        <Catalog/>
      </>}
      {importing && <><textarea autoFocus aria-label="装备原文" placeholder="在此粘贴一件或多件装备" value={draft} onChange={e=>input(e.target.value)}/>
      <div className="tools"><button onClick={()=>input(batch)}>批量示例</button><button onClick={()=>input(sample)}>手套</button><button onClick={()=>input('')}>清空</button></div>
      <button className="primary add" disabled={!incoming.length || incoming.some(i=>!i.category || !(i.name||i.base))} onClick={add}>加入装备库 · {incoming.length} 件</button></>}
      {!importing&&!!items.length&&<input className="findItem" aria-label="搜索装备库" type="search" value={query}
        onChange={e=>{search(e.target.value);preview(undefined)}} placeholder="搜索名称、属性、模拟或 #编号"/>}
      <Inventory matches={matches} needle={needle} id={id} importing={importing} state={state}
        search={search} preview={preview} select={select} selection={importing?undefined:selection} mark={mark} remove={remove}/>
      {!!list.length&&<ParsedItems list={list}/>}
      </section>
      <section><nav><h2>角色装备</h2><small>{Object.keys(gear).length} / {slots.length}</small></nav>
      <div className="slots">{slots.map(slot=>{
        const n=gear[slot], it=n===undefined?undefined:items[n]
        return <button key={slot} className={color(it)} disabled={importing||!it} aria-pressed={n===id&&!importing}
          onMouseEnter={()=>!importing&&preview(n)} onMouseLeave={()=>preview(undefined)} onClick={()=>{search('');if(n!==undefined)select(n)}}>
          <small>{slot}</small><Icon slot={slot}/><span>{it?'#'+(n!+1)+' '+(it.base||it.name):'空'}</span></button>
      })}</div>
      <footer>悬浮预览，点击固定详情。<br/>同一件装备换槽时会从原槽位移走。</footer></section>
      <section className="gearDetails" ref={details}><nav><h2>{displayedId!==id?'悬浮预览':'装备详情'}</h2>{visible && <small>#{displayedId+1}</small>}
      {visible&&<button aria-pressed={trialFirst} onClick={()=>prioritize(!trialFirst)}>试穿优先</button>}
      {!importing && !selection && visible && displayedId===id && <><button onClick={()=>evaluate(visible)}>评分与估价</button><button disabled={!supported}
        title={supported?'在独立草稿中调整词缀':'尚未收录此基底或稀有度'} onClick={()=>open(visible)}>复制并编辑</button>
        <button onClick={toggleLock}>{visible.locked?'解锁':'上锁'}</button>
        <button className="loss" disabled={visible.locked} title={visible.locked?'请先解锁装备':undefined} onClick={()=>remove(new Set([id]))}>删除装备</button></>}</nav>
      {visible ? <>{!importing&&!selection&&displayedId===id&&<GearLookup item={visible} browse={browse}/>}
      {!trialFirst&&<Card item={visible} plan={plans[active]}/>}
      {!importing&&!selection&&displayedId===id&&<RunePreview key={id} state={state} id={id}/>}
      {importing&&visible.category&&<Comparison draft items={previewItems} gear={gear} plan={plans[active]} id={items.length}/>}
      {!importing && <Comparison items={items} plan={plans[active]} gear={gear} id={displayedId}
        draft={!!selection} apply={selection || displayedId!==id ? undefined : next=>set({...state,plans:plans.map((p,i)=>i===active?{...p,gear:next}:p)})}/>}
      {trialFirst&&<Card item={visible} plan={plans[active]}/>}</>:<p>{needle?'从搜索结果中选择一件装备':'粘贴装备后可在此预览'}</p>}
      </section>
    </div></>
}
