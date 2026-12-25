import {useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Scenario} from './BattlePanel'
import {SceneGains,useRating} from './GlobalRating'
import {useGearCalculation} from './useGearCalculation'
import {round} from './character'
import {baseOf,limits} from './craft'
import {removeItems,switchWeaponSet,type Library} from './plans'
import {Inventory,color,confirmRemoval,type Selection} from './Inventory'
import {JewelDelta,LibraryJewel,socketLabel} from './JewelSockets'
import {socketIds} from './jewelRating'
import {changeJewel,jewelPositions} from './jewels'
import {jewelIndex} from './jewelStats'
import {Comparison} from './SwapPanel'
import {applyAttributeShift} from './attributePoints'
import {character} from './character'
import {SectionLinks} from './SectionLinks'
import {Summary} from './Summary'
import {bondedActive} from './passives'
import {Catalog} from './Catalog'
import {Card} from './Card'
import {RunePreview} from './RunePreview'
import {categoryName,runeCategories,uniques} from './equipmentLibrary'
import {fresh,keyOf,type Filter} from './reference'
import {Icon} from './Icon'
import {parseItems} from './parser'
import {gearFor,slots,weaponLabel,weaponSlots,weaponSets,withGear,type Item,type WeaponSet} from './equipment'
import batch from './batch.txt?raw'
import sample from './gloves.txt?raw'

function delta(value:number|null){
  return value==null?'—':(round(value)>0?'+':'')+round(value)+'%'
}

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

export function EquipmentPage({state,set,id:libraryId,choose,draft,edit,query,search,open,evaluate,browse,toggleLock,locate}:{
  locate:(id?:number)=>void,
  state:Library,set:(state:Library)=>void,id:number,choose:(i:number)=>void,toggleLock:()=>void,
  browse:(q:Filter)=>void,
  draft:string|null,edit:(s:string|null)=>void,query:string,search:(q:string)=>void,open:(item?:Item)=>void,evaluate:(item:Item,hole?:number)=>void
}){
  const {items,plans,active}=state
  const plan=plans[active],mode=plan.skills?.mode??1
  const sets=weaponSets(plan)
  const profile=useMemo(()=>character(state),[state])
  const sockets=socketIds(profile.route)
  const positions=useMemo(()=>jewelPositions(profile.route),[profile.route])
  const gear=useMemo(()=>gearFor(plan),[plan])
  const {c,group,choice,combo}=useContext(Scenario)
  const {opts}=useRating()
  const inputs=useMemo(()=>({library:state,c,group,choice,combo,opts}),[state,c,group,choice,combo,opts])
  const removals=useGearCalculation('removals',inputs)
  const importing=draft!==null
  const [incomingId,pickIncoming]=useState(0)
  const id=importing?incomingId:libraryId
  const [hover,setHover]=useState<number>()
  const timer=useRef<number>(undefined)
  const pinnedScroll=useRef(0)
  const details=useRef<HTMLElement>(null)
  const shelf=useRef<HTMLElement>(null)
  const preview=useCallback((i?:number)=>{
    window.clearTimeout(timer.current)
    if(i===undefined||i===id){setHover(undefined);return}
    // Avoid running full rotations while the pointer crosses the list or
    // a touch screen synthesizes mouse events on its way to a click.
    if(!window.matchMedia){setHover(i);return}
    if(!window.matchMedia('(hover: hover) and (width > 1030px)').matches)return
    timer.current=window.setTimeout(()=>setHover(i),110)
  },[id])
  useLayoutEffect(()=>{
    preview()
    return ()=>window.clearTimeout(timer.current)
  },[preview,state,importing])
  const jump=(node:HTMLElement|null)=>{node?.focus({preventScroll:true});node?.scrollIntoView({block:'start'})}
  const displayedId=hover??id
  const worn=slots.find(slot=>gear[slot]===displayedId)
  const previewScore=!importing&&worn?removals?.value?.ratings.get(worn):undefined
  const [trialFirst,prioritize]=useState(false)
  useLayoutEffect(()=>{pinnedScroll.current=0},[id,importing,trialFirst])
  useLayoutEffect(()=>{
    if(details.current)details.current.scrollTop=hover==null?pinnedScroll.current:0
  },[id,hover,importing,trialFirst])
  const [selection,mark]=useState<Selection>()
  const [deletion,recordDeletion]=useState<{before:Library,after:Library,selected:number}>()
  // Keep a single in-memory undo. Never overwrite subsequent edits or a
  // different plan. Saving can refresh the market cache independently.
  const canUndo=deletion&&deletion.after.items===items&&deletion.after.plans===plans&&deletion.after.active===active
  useLayoutEffect(()=>{
    if(deletion&&!canUndo)recordDeletion(undefined)
  },[deletion,canUndo])
  const incoming=useMemo(()=>parseItems(draft??''),[draft])
  const canAdd=incoming.length>0&&incoming.every(i=>i.category&&(i.name||i.base))
  useEffect(()=>{
    if(importing||selection)return
    function paste(e:ClipboardEvent){
      if(e.defaultPrevented||(e.target as Element)?.closest?.('input,textarea,select,[contenteditable]')||
        document.querySelector('dialog[open],.plans form,.plans [aria-expanded="true"],.saveButtons button:disabled'))return
      const raw=e.clipboardData?.getData('text/plain')
      if(!raw||!/^\s*物品类别\s*[:：].+\r?\n\s*稀有度\s*[:：]/.test(raw))return
      e.preventDefault()
      pickIncoming(0)
      edit(raw.trim())
      preview()
    }
    document.addEventListener('paste',paste)
    return ()=>document.removeEventListener('paste',paste)
  },[importing,selection,edit,preview])
  // 换库、切换方案或进入粘贴页时立即丢弃旧编号，避免作用于新列表。
  useLayoutEffect(()=>mark(undefined),[state,importing])
  const list:Item[]=importing?incoming:items
  const needle=importing?'':query.normalize('NFKC').trim().toLowerCase()
  const index=useMemo(()=>list.map((it,i)=>({it,i,text:[it.base,it.name,it.category,it.simulation?'模拟':'实物',it.raw]
    .join(' ').normalize('NFKC').toLowerCase()})),[list])
  const jewels=useMemo(()=>index.filter(row=>row.it.category==='珠宝'),[index])
  const matches=useMemo(()=>{
    if(!needle)return index
    if(needle==='珠宝')return jewels
    const terms=needle.split(/\s+/)
    return index.filter(row=>terms.every(term=>/^#\d+$/.test(term)?row.i+1===Number(term.slice(1)):row.text.includes(term)))
  },[needle,index,jewels])
  const visible=hover==null&&needle&&!matches.some(m=>m.i===id)?undefined:list[displayedId]
  const jewel=visible?.category==='珠宝'
  const currentHole=importing?undefined:positions.get(displayedId)
  const supported=visible&&baseOf(visible)&&Object.hasOwn(limits,visible.rarity)
  const previewItems=useMemo(()=>importing&&visible?[...items,visible]:items,[importing,visible,items])
  const select=useCallback((i:number)=>{(importing?pickIncoming:choose)(i);preview()},[choose,importing,preview])
  const inspectItem=useCallback((i:number)=>{
    select(i)
    if(!selection&&window.matchMedia?.('(max-width:1030px)').matches)jump(details.current)
  },[select,selection])
  function input(value:string|null){edit(value);pickIncoming(0);preview()}
  const remove=useCallback((ids:ReadonlySet<number>,hidden=0)=>{
    if(!confirmRemoval(state,ids,hidden))return
    const next=removeItems(state,ids)
    recordDeletion({before:state,after:next,selected:id})
    const pos=id-[...ids].filter(i=>i<id).length
    mark(undefined)
    set(next)
    select(Math.max(0,Math.min(pos,next.items.length-1)))
    if(!next.items.length)search('')
  },[state,id,set,select,search])
  function undoRemoval(){
    if(!deletion||!canUndo)return
    const {before,selected}=deletion
    set({...state,items:before.items,plans:before.plans})
    mark(undefined)
    recordDeletion(undefined)
    search('')
    select(selected)
    window.requestAnimationFrame?.(()=>shelf.current?.querySelector('.inventory .row[aria-pressed=true]')?.scrollIntoView?.({block:'nearest'}))
  }
  function copyWeapons(otherMode:WeaponSet){
    const otherGear=gearFor(plan,otherMode)
    if(weaponSlots.some(slot=>gear[slot]!=null)&&
      !window.confirm('用武器组 '+weaponLabel(otherMode)+' 的主副手覆盖武器组 '+weaponLabel(mode)+'？原装备仍保留在装备库。'))return
    const next=withGear(plan,otherGear,mode)
    set({...state,plans:plans.map((p,i)=>i===active?next:p)})
  }
  function add(){
    set({...state,items:[...items,...incoming]})
    search('')
    edit(null);choose(items.length+id)
    window.requestAnimationFrame?.(()=>shelf.current?.querySelector('.inventory .row[aria-pressed=true]')?.scrollIntoView?.({block:'nearest'}))
  }

  return <>
    {!!items.length&&<Summary items={items} gear={profile.activeGear} bonded={bondedActive(profile.route,mode)}/>}
    {profile.failures.map(({message})=><small key={message}>未生效 · {message}</small>)}
    {!!list.length&&<SectionLinks sections={[[importing?'粘贴':'装备库','.gearLibrary'],['角色装备','.equippedGear'],['装备详情','.gearDetails']]}/>}
    <div className="grid">
      <section className="gearLibrary" ref={shelf} tabIndex={-1}><nav><h2>{importing?'粘贴装备':'装备库'}</h2><small>{needle&&matches.length+' / '}{list.length} 件</small>
      {!selection&&visible&&<button className="gearJump" onClick={()=>jump(details.current)}>查看详情</button>}
      {importing?<button onClick={()=>input(null)}>取消</button>:!!items.length&&
        <button className="batchToggle" onClick={()=>mark(selection?undefined:{ids:new Set(),allowWorn:false})}>{selection?'退出多选':'批量删除'}</button>}</nav>
      {!importing && !selection && <>
        {canUndo&&<div className="undoRemoval" role="status">
          <small>已删除 {deletion.before.items.length-items.length} 件装备</small>
          <button onClick={undoRemoval} title="恢复删除前的装备库、各方案穿戴和珠宝孔">撤销删除</button>
        </div>}
        <div className="libraryActions">
          <button className="primary" title="在装备页按 Ctrl+V 可直接预览游戏装备" onClick={()=>input('')}>＋ 粘贴装备</button>
          <button className="newTarget" aria-label="新建目标装备" onClick={()=>open()}>新建目标装备</button>
        </div>
        {!items.length&&<div className="emptyInventory">
          <strong>从游戏复制装备，或在顶部打开存档</strong>
          <small>想先试用？可加载示例装备，之后可逐件移除。</small>
          <button onClick={()=>{set({...state,items:parseItems(batch.trim()+'\n'+sample)});select(0);search('')}}>加载示例装备</button>
        </div>}
        <Catalog/>
      </>}
      {importing && <><textarea autoFocus aria-label="装备原文" placeholder="在此粘贴一件或多件装备、珠宝" value={draft} onChange={e=>input(e.target.value)}
        onKeyDown={e=>{
          if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.repeat&&!e.nativeEvent.isComposing&&canAdd){e.preventDefault();add()}
        }}/>
      <div className="tools"><button onClick={()=>input(batch)}>批量示例</button><button onClick={()=>input(sample)}>手套</button><button onClick={()=>input('')}>清空</button></div>
      <button className="primary add" disabled={!canAdd} onClick={add}>加入装备库 · {incoming.length} 件</button>
      <small className="pasteHint" role="status">{draft.trim()&&!canAdd?'请检查物品类别和名称，多件装备需逐件保留原文。':'确认后按 Ctrl+Enter 加入装备库'}</small></>}
      {!importing&&!!items.length&&<div className="librarySearch"><input className="findItem" aria-label="搜索装备库" type="search" value={query}
        onChange={e=>{search(e.target.value);preview()}} onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Escape'&&needle){e.preventDefault();search('');preview()}
          if(e.key==='Enter'&&needle&&matches.length&&!selection)inspectItem(matches[0].i)
        }} placeholder="名称、属性或 #编号，空格组合" title="空格分隔多个关键词，Enter 选中首件，Esc 清空搜索"/>
        {!!jewels.length&&<button aria-pressed={needle==='珠宝'} onClick={()=>{
          search(needle==='珠宝'?'':'珠宝');preview()
          if(needle!=='珠宝'&&items[id]?.category!=='珠宝')choose(jewels[0].i)
        }}>珠宝 {jewels.length}</button>}
      </div>}
      <Inventory matches={matches} needle={needle} id={id} importing={importing} state={state}
        search={search} preview={preview} select={inspectItem} selection={importing?undefined:selection} mark={mark} remove={remove}/>
      {!!list.length&&<ParsedItems list={list}/>}
      </section>
      <section className="equippedGear"><nav><h2>角色装备</h2><small>{removals?.error??(removals?'卸下后综合评分变化':'正在试算卸下评分…')}</small><small>{Object.keys(gear).length} / {slots.length}</small></nav>
      <div className="weaponSets" aria-label="切换武器组">
        {sets.map(n=>{
          const pair=gearFor(plan,n)
          return <button key={n} aria-pressed={mode===n} disabled={importing}
            onClick={()=>{preview(undefined);set(switchWeaponSet(state,n))}}>
            <b>武器组 {weaponLabel(n)}</b>
            {weaponSlots.map(slot=>{
              const index=pair[slot],item=items[index!]
              const name=item?'#'+(index!+1)+' '+(item.name||item.base):'空'
              return <small key={slot} title={name}>{slot} {name}</small>
            })}
          </button>
        })}
      </div>
      <details className="weaponCopy"><summary>从其他武器组复制主副手</summary>
      {sets.filter(n=>n!==mode).map(n=>{
        const other=gearFor(plan,n)
        return <button key={n} className="weaponHint" disabled={importing||!weaponSlots.some(s=>other[s]!=null)||weaponSlots.every(s=>gear[s]===other[s])}
          onClick={()=>copyWeapons(n)}>从武器组 {weaponLabel(n)} 复制主副手</button>
      })}
      <small className="weaponHint">{!plan.weapon2&&(gear.主手!=null||gear.副手!=null)?'旧方案的 Ⅰ、Ⅱ 组沿用同一对主副手，首次换武器后分开保存。':'复制沿用装备库编号，之后可独立换装。各组共用其他部位。'}</small></details>
      <div className="slots">{slots.map(slot=>{
        const n=gear[slot], it=n===undefined?undefined:items[n]
        const trial=removals?.value?.ratings.get(slot),score=trial?.rating.score
        return <button key={slot} className={color(it)} disabled={importing||!it} aria-pressed={n===id&&!importing}
          onMouseEnter={()=>!importing&&preview(n)} onMouseLeave={()=>preview(undefined)} onClick={()=>{search('');if(n!==undefined)inspectItem(n)}}>
          <small>{slot}{it&&profile.activeGear[slot]==null&&<b className="loss"> · 未生效</b>}</small><Icon slot={slot}/><span>{it?'#'+(n!+1)+' '+(it.base||it.name):'空'}</span>
          {trial&&<strong className={score==null||!round(score)?'':score>0?'gain':'loss'}>
            {score==null?'无法评分':delta(score)}{trial.issues.length?' ⚠':trial.rating.missing&&score!=null?' *':''}
          </strong>}</button>
      })}</div>
      {!!sockets.length&&<div className="equippedJewels" aria-label="已点亮的珠宝孔">
        {sockets.map(hole=>{
          const i=jewelIndex(profile.route.jewels[hole])
          const trial=removals?.value?.jewels.get(hole)
          return <button key={hole} disabled={importing} aria-pressed={!importing&&i===id}
            onMouseEnter={()=>!importing&&preview(i)} onMouseLeave={()=>preview(undefined)}
            onClick={()=>{if(i==null)locate(hole);else{search('');inspectItem(i)}}}>
            <small>◇ 珠宝孔 #{hole}</small>{socketLabel(profile.route,hole,items)}
            {trial&&<strong>拆卸 <JewelDelta score={trial}/></strong>}
          </button>
        })}
      </div>}
      {!!removals?.value?.issues.length&&<footer className="loss">当前方案已有需求缺口 · {removals.value.issues.join('，')}</footer>}
      <footer>每次只试卸一件，降幅越小，当前贡献越低。双持时按剩下的武器单持计算。<br/>
        * 仅计可算分项　⚠ 卸下后新增或加重需求缺口。悬浮查看分项，点击固定详情。</footer></section>
      <section className="gearDetails" tabIndex={-1} ref={details}
        onScroll={e=>{if(hover==null)pinnedScroll.current=e.currentTarget.scrollTop}}>
        <nav><h2>{displayedId!==id?'悬浮预览':'装备详情'}{visible&&<small> #{displayedId+1} · {visible.name||visible.base}</small>}</h2>
      <button className="gearJump" onClick={()=>jump(shelf.current)}>{importing?'返回粘贴':'返回装备库'}</button>
      {visible&&!jewel&&<button aria-pressed={trialFirst} onClick={()=>prioritize(!trialFirst)}>试穿优先</button>}
      {!importing && !selection && visible && displayedId===id && <div className="detailActions">{!jewel&&<><button onClick={()=>evaluate(visible)}>评分与估价</button><button disabled={!supported}
        title={supported?'在独立草稿中调整词缀':'尚未收录此基底或稀有度'} onClick={()=>open(visible)}>复制并编辑</button>
        </>}
        <button onClick={toggleLock}>{visible.locked?'解锁':'上锁'}</button>
        <button className="loss" disabled={visible.locked} title={visible.locked?'请先解锁装备':undefined} onClick={()=>remove(new Set([id]))}>删除装备</button></div>}</nav>
      {visible ? <>{previewScore&&<div className="removalPreview">
        <strong>卸下{worn} · 综合评分 {delta(previewScore.rating.score)}</strong>
        <small>输出 {delta(previewScore.rating.output)}　生存 {delta(previewScore.rating.defence)}　跑图 {delta(previewScore.rating.travel)}</small>
        <SceneGains values={previewScore.rating.scenes}/>
        {!!previewScore.rating.unavailable.length&&<small className="loss">{previewScore.rating.unavailable.join('、')}无法施放，仅对应场景的输出按下降 100% 计算。</small>}
        {previewScore.weaponError&&<small className="loss">{previewScore.weaponError}</small>}
        {previewScore.attributeShift&&<small>{previewScore.attributeShift.note}</small>}
        {previewScore.single&&<small>仅此评分按副手移至主手单持估算，实际卸下不会自动换手。</small>}
        {previewScore.rating.missing&&<small>部分指标无法计算，仅按可用权重评分。</small>}
        {!!previewScore.issues.length&&<small className="loss">{previewScore.issues.join('，')}</small>}
      </div>}
      {!importing&&!selection&&displayedId===id&&<GearLookup item={visible} browse={browse}/>}
      {jewel&&!selection&&<LibraryJewel key={active+'-'+displayedId+'-'+importing} route={profile.route} items={previewItems}
        index={importing?items.length:displayedId} locate={locate} readOnly={importing||displayedId!==id}
        evaluate={hole=>evaluate(visible,hole)}
        removal={currentHole==null?undefined:removals?.value?.jewels.get(currentHole)} removalError={removals?.error}
        change={(hole,item)=>{
          const trees=changeJewel(plan,items,hole,item)
          set({...state,plans:plans.map((p,i)=>i===active?{...p,...trees}:p)})
        }}/>}
      {!trialFirst&&<Card item={visible} plan={plans[active]}/>}
      {!jewel&&!importing&&!selection&&displayedId===id&&<RunePreview key={id} state={state} id={id}/>}
      {!jewel&&importing&&visible.category&&<Comparison draft items={previewItems} gear={gear} plan={plans[active]} id={items.length}/>}
      {!jewel&&!importing && <Comparison items={items} plan={plans[active]} gear={gear} id={displayedId}
        draft={!!selection} apply={selection || displayedId!==id ? undefined : (next,shift)=>set({...state,plans:plans.map((p,i)=>i===active?applyAttributeShift(withGear(p,next),shift):p)})}/>}
      {trialFirst&&<Card item={visible} plan={plans[active]}/>}</>:<p>{needle?'从搜索结果中选择一件装备':'粘贴装备后可在此预览'}</p>}
      </section>
    </div></>
}
