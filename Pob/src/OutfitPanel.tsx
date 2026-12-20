import {useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Scenario} from './BattlePanel'
import {useRating} from './GlobalRating'
import {defaultRate,dimensions,emptySlots,outfitNeeds,outfitSave,resistTypes,type OutfitOptions,type OutfitRow} from './outfit'
import {collectOutfit,outfitRounds,type OutfitProgress} from './outfitSearch'
import {tradeSlots,type TradeSlot} from './tradeGains'
import {tradeLink} from './tradeSearch'
import {importListings} from './tradeListings'
import {encode,type Library} from './plans'
import {localService} from './runtime'
import {useGearCalculation} from './useGearCalculation'
import type {useLeagues} from './useLeagues'
import {useMarketResults,type InspectTrade} from './TradeRanking'
import {SessionSettings,ShoppingList} from './PurchasePage'
import {shoppingLink} from './purchase'
import {weaponLabel} from './equipment'
import {round} from './character'

function exportPlan(library:Library,row:OutfitRow){
  const name=library.plans[library.active].name+'-市集-'+row.cost+'E'
  const data=encode(outfitSave(library,row.purchases,name,row.attributeShift))
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}))
  a.download=name+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

type Props={library:Library,region:ReturnType<typeof useLeagues>,modes:ReactNode,evaluate:InspectTrade}
export function OutfitPanel({library,region,modes,evaluate}:Props){
  const {league,choose,leagues}=region
  const {group,c,choice,combo}=useContext(Scenario)
  const {opts}=useRating()
  const plan=library.plans[library.active]
  const market=useMarketResults(league,'主手',evaluate)
  const {busy,setBusy,traveling,listings,setListings}=market
  const [selected,select]=useState<TradeSlot[]>(()=>emptySlots(plan))
  const [price,setPrice]=useState('2'),[unit,setUnit]=useState('D'),[rate,setRate]=useState(String(defaultRate))
  const [max,setMax]=useState(''),[weapon,setWeapon]=useState('100'),[speed,setSpeed]=useState('')
  const [keep,setKeep]=useState(true),[chaos,setChaos]=useState(true),[deep,setDeep]=useState(true)
  const [note,report]=useState(''),[history,record]=useState<OutfitProgress[]>([])
  const [text,paste]=useState(''),[links,setLinks]=useState<string[]>([])
  const pending=useRef<AbortController|null>(null)
  const dual=selected.includes('主手')&&selected.includes('副手')
  const locked=busy||!!traveling
  const options:OutfitOptions=useMemo(()=>({slots:selected,budget:+price*(unit==='D'?+rate:1),rate:+rate,
    perItem:max?+max:undefined,weaponBudget:dual&&weapon?+weapon:undefined,keepWeapons:dual&&keep,
    speed:selected.includes('鞋子')&&speed?+speed:undefined,minimum:chaos?undefined:{混沌:0}}),
    [selected,price,unit,rate,max,dual,weapon,keep,speed,chaos])
  const search=useMemo(()=>({league,status:'securable' as const,options,deep}),[options,league,deep])
  const preview=useMemo(()=>{
    try{
      const rounds=outfitRounds(library,search)
      const {need}=outfitNeeds(library.items,plan,options)
      return {rounds,need}
    }catch(e){return {error:(e as Error).message}}
  },[library,plan,search,options])
  const setup=useMemo(()=>({library,c,group,choice,combo,opts,listings,options}),[library,c,group,choice,combo,opts,listings,options])
  const ready=!!preview.rounds&&!!listings.length
  const result=useGearCalculation('outfit',setup,ready)
  const data=ready?result?.value:undefined
  useEffect(()=>{
    let stale=false
    setLinks([])
    if(preview.rounds)Promise.all(preview.rounds.map(r=>tradeLink(league,r.query))).then(values=>{
      if(!stale)setLinks(values)
    }).catch(()=>{})
    return ()=>{stale=true}
  },[preview,league])
  useEffect(()=>()=>{if(pending.current){pending.current.abort();pending.current=null;setBusy(false)}},[setBusy])
  async function run(){
    if(!preview.rounds||locked||pending.current)return
    const controller=pending.current=new AbortController()
    record([]);setBusy(true);report('')
    try{
      const batch=await collectOutfit(search,preview.rounds,controller.signal,p=>{
        record(old=>[...old.filter(r=>r.name!==p.name),p])
      })
      if(controller.signal.aborted)return
      setListings(batch.items)
      report([new Date(batch.at).toLocaleTimeString()+' 开始取样',batch.items.length+' 条记录',batch.partial].filter(Boolean).join(' · '))
    }catch(e){report(controller.signal.aborted?'已停止搜索。':(e as Error).message)}
    finally{if(pending.current===controller){pending.current=null;setBusy(false)}}
  }
  function load(){
    try{
      let list=listings
      for(const part of new Set(preview.rounds?.map(r=>r.part)))list=importListings(text,part,list).listings
      report('新增 '+(list.length-listings.length)+' 条挂牌。仅计有 E 或 D 标价的装备。')
      setListings(list);paste('')
    }catch(e){report((e as Error).message)}
  }
  const progress=history.at(-1)
  return <div className="tradePage">
    <div className="tradeSide">
      <section>
        <nav><h2>① 整套预算</h2><small>{plan.name} · Lv.{plan.skills?.level??'—'}</small></nav>
        <fieldset disabled={locked} className="tradeFields outfitFields">
          {modes}
          <label className="tradeWide">交易区 · 立即购买<select value={league} onChange={e=>choose(e.target.value)}>
            {leagues.map(l=><option key={l}>{l}</option>)}</select></label>
          <div className="guidePresets tradeWide">
            <button onClick={()=>select(emptySlots(plan))}>选空位</button>
            <button onClick={()=>{select(['主手','副手']);setPrice('100');setWeapon('100');setUnit('E')}}>双持组合</button>
            <button onClick={()=>select([])}>全锁定</button>
          </div>
          <div className="tradeWide slotButtons" role="group" aria-label="需要选装的部位">
            {tradeSlots.map(k=><button key={k} aria-pressed={selected.includes(k)} onClick={()=>select(tradeSlots.filter(s=>s===k?!selected.includes(s):selected.includes(s)))}>{k}</button>)}
          </div>
          <small className="tradeWide">只搜索选中部位，其余锁定。武器按当前组的类型取样。</small>
          <label>总预算<input type="number" min="0" value={price} onChange={e=>setPrice(e.target.value)}/></label>
          <label>通货<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="D">神圣石 D</option><option value="E">崇高石 E</option></select></label>
          <label>手动汇率 · 1D 折 E<input type="number" min="0" value={rate} onChange={e=>setRate(e.target.value)}/></label>
          <label>单件限价 · E<input type="number" min="0" placeholder="不限" value={max} onChange={e=>setMax(e.target.value)}/></label>
          {dual&&<><label>两把合计上限 · E<input type="number" min="0" value={weapon} placeholder="沿用总预算" onChange={e=>setWeapon(e.target.value)}/></label>
            <div className="tradePotential"><label><input type="checkbox" checked={keep} onChange={e=>setKeep(e.target.checked)}/>可保留原武器</label></div></>}
          {selected.includes('鞋子')&&<label>鞋子移速至少 %<input type="number" min="0" placeholder="不限" value={speed} onChange={e=>setSpeed(e.target.value)}/></label>}
          <label>抗性目标<select value={chaos?'4':'3'} onChange={e=>setChaos(e.target.value==='4')}><option value="4">四抗全满</option><option value="3">三元素满 · 混沌 ≥ 0%</option></select></label>
          <div className="tradePotential tradeWide"><label><input type="checkbox" checked={deep} onChange={e=>setDeep(e.target.checked)}/>多轮补搜 · 每轮 30 件</label></div>
        </fieldset>
        <div className="tradeHelp">
          {preview.error?<em>{preview.error}</em>:<>
            <strong>合计上限 {round(options.budget)} E · {preview.rounds?.length} 轮</strong>
            <small>考虑过路属性点后，预估还需装备提供　{preview.need?.map((n,i)=>n?dimensions[i]+' '+n:'').filter(Boolean).join(' / ')||'无固定缺口'}。另检查新装备自身需求。</small>
            <details><summary>查看取样条件</summary>{preview.rounds?.map((r,i)=>
              <div key={r.name}><a href={links[i]} target="_blank" rel="noreferrer">{r.name} ↗</a></div>)}</details>
          </>}
        </div>
      </section>
    </div>
    <section className="weaponRank">
      <nav><h2>② 试穿与购买清单</h2><SessionSettings disabled={locked}/></nav>
      <div className="guide">
        {localService?<div className="guideBar">
          <button className="primary" disabled={locked||!preview.rounds} onClick={()=>void run()}>搜索整套并排名</button>
          {busy&&pending.current&&<button onClick={()=>pending.current?.abort()}>停止搜索</button>}
          {!!listings.length&&<button disabled={locked} onClick={()=>{setListings([]);record([]);report('')}}>清空挂牌</button>}
        </div>:<small>离线版可打开左侧市集条件，将各轮带标价的网页文本粘贴到下方。</small>}
        <details open={!localService}><summary>手动导入挂牌</summary>
          <textarea className="tradePaste" value={text} onChange={e=>paste(e.target.value)} placeholder="粘贴市集结果，保留价格"/>
          <button disabled={locked||!text||!preview.rounds} onClick={load}>追加并试穿</button></details>
        <div role="status">{busy&&progress&&pending.current?history.length+' / '+preview.rounds?.length+'　'+progress.name+' · 已读 '+progress.read:note}</div>
        <small>试穿会按需切换过路属性点，所有武器组均需满足穿戴、技能、精魂及抗性要求。候选有限，未计后续打造费用。</small>
        {ready&&!result&&<strong>正在组合与试穿…</strong>}
        {result?.error&&<em>{result.error}</em>}
        {data&&<>
          <small>{Object.entries(data.counts).map(([k,v])=>k+' '+v).join(' · ')}</small>
          <strong>展开 {data.expanded} 个组合步骤，复算 {data.checked} 套，达标 {data.feasible} 套</strong>
          {data.allPairs&&<small>已复核样本内全部符合预算的主副手排列。</small>}
          {data.problems.length>0&&<em>样本中未找到可用组合。{data.problems.join('；')}</em>}
          {data.future&&<small>未达标示例 · {data.future.purchases.map(p=>p.slot+' '+p.listing.item.name).join(' / ')} · {data.future.cost} E。未计入可用输出，可同时勾选空位补足属性与抗性。</small>}
        </>}
      </div>
      {data?.rows.map((r,i)=><Result key={i} row={r} index={i} library={library} league={league} market={market} budget={options.budget}/>)}
    </section>
  </div>
}

function Result({row:r,index,library,league,market,budget}:{row:OutfitRow,index:number,library:Library,league:string,market:ReturnType<typeof useMarketResults>,budget:number}){
  const [url,link]=useState('')
  useEffect(()=>{
    let stale=false
    link('')
    const paid=r.purchases.filter(p=>p.cost)
    if(paid.length)shoppingLink(league,paid).then(s=>{if(!stale)link(s)}).catch(()=>{})
    return ()=>{stale=true}
  },[league,r])
  return <details className="rankItem outfitRow" open={index===0}>
    <summary><strong>方案 {index+1}　{r.cost} E</strong> · 余 {round(budget-r.cost)} E　综合 {r.score==null?'—':round(r.score)+'%'} {r.partial?'（部分）':''}　{r.skill} {r.dps!=null&&round(r.dps)+' DPS'}</summary>
    <div className="rankDetail">
      <small>评分相对{r.referenceCost!=null?'首套可穿组合（'+r.referenceCost+' E），原装备有失效项':'当前方案'}。抗性按火 / 冰 / 电 / 混沌列出未封顶值。</small>
      {r.modes.map(({mode,stats:s,spirit})=><div key={mode}>组 {weaponLabel(mode)}　力敏智 {s.力量} / {s.敏捷} / {s.智慧}　抗性 {resistTypes.map(k=>s[k+'抗性']).join(' / ')}　生命 {s.生命上限}　护盾 {s.能量护盾上限}　余精魂 {spirit}</div>)}
      {r.attributeShift&&<strong>{r.attributeShift.note}。导出方案会包含调整。</strong>}
      <strong>穿戴顺序　{r.order.map(v=>v.slot+' '+weaponLabel(v.mode)).join(' → ')}</strong>
      {r.purchases.some(p=>p.slot==='主手'||p.slot==='副手')&&<small>主副手合计 {round(r.purchases.reduce((n,p)=>n+(['主手','副手'].includes(p.slot)?p.cost:0),0))} E · 保留武器按 0 E 计算</small>}
      <div className="guideBar"><button onClick={()=>exportPlan(library,r)}>导出独立方案</button>
        {url&&<a href={url} target="_blank" rel="noreferrer">打开购买清单 ↗</a>}</div>
      <small>藏身处入口最多有效 4 分钟。过期后点「重新定位」。移除已售物品可重排剩余挂牌。</small>
      <ShoppingList league={league} lines={r.purchases} market={market}/>
      {r.notes.filter(s=>s!==r.attributeShift?.note).map(s=><small key={s}>{s}</small>)}
    </div>
  </details>
}
