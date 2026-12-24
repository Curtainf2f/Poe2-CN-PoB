import {useOption} from './usePreferences'
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {AutoTrade} from './AutoTrade'
import {TradeGuide} from './TradeGuide'
import {useMarketResults} from './TradeRanking'
import {jewelSearchStats} from './jewelStats'
import {jewelNotice,jewelSearch,rankJewels} from './jewelTrade'
import {goals,type Goal} from './tradeGains'
import {listingKey,listingPrice,type Listing} from './tradeListings'
import {useTradeCurrency,type TradeRates} from './TradeCurrency'
import {validLeague,type Filters} from './tradeSearch'
import {localService} from './runtime'
import type {useLeagues} from './useLeagues'
import type {baseline} from './assessment'
import type {Preferences} from './rating'
import type {Item} from './equipment'

type Props={start:ReturnType<typeof baseline>,opts:Preferences,region:ReturnType<typeof useLeagues>,modes:ReactNode,addJewel:(item:Item)=>void,exchange:TradeRates}
const change=(n?:number|null)=>n==null?'—':(n>0?'+':'')+n.toFixed(2)+'%'

export function JewelPanel({start,opts,region,modes,addJewel,exchange}:Props){
  const {league,leagues,choose}=region
  const [price,setPrice]=useOption('jewel','price','30')
  const [base,setBase]=useOption('jewel','base','')
  const [goal,setGoal]=useOption<Goal>('jewel','goal','score')
  const [required,setRequired]=useOption<Record<string,number>>('jewel','required',{})
  const level=start.plan.skills?.level
  const {currency,rates,controls}=useTradeCurrency(exchange)
  const filters=useMemo(()=>({base:base||undefined,price:+price,currency,rates,level,
    required,status:'securable' as const}),[price,base,level,required,currency,rates])
  const valid=validLeague(league)&&leagues.includes(league)
  return <div className="tradePage">
    <div className="tradeSide"><section>
      <nav><h2>① 选珠宝和预算</h2><small>国服 · 立即购买</small></nav>
      <div className="tradeFields">
        {modes}
        <label className="tradeWide">交易区<select value={league} onChange={e=>choose(e.target.value)}>
          {!valid&&<option value={league}>请核对交易区</option>}
          {leagues.map(v=><option key={v}>{v}</option>)}
        </select></label>
        <label>珠宝基底<select value={base} onChange={e=>setBase(e.target.value)}>
          <option value="">全部非传奇</option>
          {['红玉','翡翠','蓝玉','宝钻'].map(n=><option key={n}>{n}</option>)}
        </select></label>
        <label>预算上限<input type="number" min="0.01" step="any" value={price} onChange={e=>setPrice(e.target.value)}/></label>
        {controls}
        <label className="tradeWide">排名依据<select value={goal} onChange={e=>setGoal(e.target.value as Goal)}>
          {(['score','output','dps','defence'] as const).map(k=><option key={k} value={k}>{goals[k]}</option>)}
        </select></label>
        <label className="tradeWide">必选词条<select value="" onChange={e=>setRequired({...required,[e.target.value]:1})}>
          <option value="" disabled>添加下限</option>
          {jewelSearchStats.filter(s=>!(s.id in required)).map(s=><option key={s.id} value={s.id}>{s.text}</option>)}
        </select></label>
        {jewelSearchStats.filter(s=>s.id in required).map(s=><label key={s.id} className="tradeWide">
          <span>{s.text} ≥ <button onClick={()=>{const next={...required};delete next[s.id];setRequired(next)}}>移除</button></span>
          <input aria-label={s.text+'下限'} type="number" min="0.01" step="any" value={required[s.id]||''}
            onChange={e=>setRequired({...required,[s.id]:+e.target.value})}/>
        </label>)}
      </div>
      <div className="tradeNotes"><strong>{start.plan.name}</strong><small>{jewelNotice(start)}</small>
        <small>按角色试算词条权重，再逐颗比较整颗珠宝。未计入的词条请在候选详情中核对。</small></div>
    </section></div>
    {valid?<JewelResults key={JSON.stringify([league,filters,goal])} {...{start,opts,league,goal,filters,addJewel}}/>:
      <section className="rankContext" role="alert">请核对交易区。</section>}
  </div>
}

function JewelResults({start,opts,league,goal,filters,addJewel}:Pick<Props,'start'|'opts'|'addJewel'>&{
  league:string,goal:Goal,filters:Omit<Filters,'category'>
}){
  const {listings,setListings,actions,busy,setBusy,traveling,all,showAll,version,reset}=useMarketResults(league)
  const [preview,prepare]=useState<Awaited<ReturnType<typeof jewelSearch>>>()
  const [rows,rank]=useState<Awaited<ReturnType<typeof rankJewels>>>([])
  const completed=useRef<Listing[]>([])
  async function score(items:Listing[],_probe?:boolean,signal=new AbortController().signal){
    const result=await rankJewels(start,opts,items,goal,signal)
    signal.throwIfAborted()
    completed.current=items
    rank(result)
    return result.map(r=>({listing:r.listing,gain:r.rating[goal]}))
  }
  const [error,warn]=useState('')
  const [pending,wait]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    completed.current=[]
    prepare(undefined)
    warn('')
    jewelSearch(start,opts,filters,goal,controller.signal).then(p=>{
      if(!controller.signal.aborted)prepare(p)
    }).catch(e=>{if(!controller.signal.aborted)warn(e.message)})
    return ()=>controller.abort()
  },[start,opts,filters,goal])
  useEffect(()=>{
    if(completed.current===listings){wait(false);return}
    rank([])
    if(busy||!listings.length){wait(false);return}
    const controller=new AbortController()
    wait(true)
    score(listings,false,controller.signal).catch(e=>{if(!controller.signal.aborted)warn(e.message)})
      .finally(()=>{if(!controller.signal.aborted)wait(false)})
    return ()=>controller.abort()
  },[start,opts,listings,goal,busy])
  const search=preview?.search
  const props={league,part:'珠宝',search,error,update:setListings}
  return <div className="tradeResults"><section className="weaponRank">
    {!preview?<div className="guide" role="status">{error||'正在试算珠宝词条…'}</div>:
      localService?<AutoTrade key={version} {...props} score={score} busy={busy} setBusy={setBusy} traveling={!!traveling}/>:
      <TradeGuide key={version} {...props} goal={goal} pending={pending} listings={listings}
        rows={rows.map(r=>({listing:r.listing,gain:r.rating[goal]}))}/>}
    <nav><h2>③ 珠宝排名 · {rows.length} 件</h2>
      <button disabled={busy||!!traveling||!listings.length} onClick={()=>{setListings([]);reset(v=>v+1)}}>清空候选</button>
    </nav>
    {pending&&<div className="rankContext" role="status">正在比较刷图和首领战…</div>}
    {preview&&!preview.rows.length&&<div className="rankContext">没有可加权的正收益词条，按低价取样。</div>}
    {(all?rows:rows.slice(0,10)).map(({listing,rating,known,unknown,corrupted,mapping,boss,issues},i)=>
      <details className="rankItem" key={listingKey(listing)}>
        <summary className="rankContext">
          <div><strong>{i+1}. {listing.item.name} {listing.item.base}{corrupted&&' · 已腐化'}</strong><b>{listingPrice(listing)}</b></div>
          <div><b>{goals[goal]} {change(rating[goal])}</b><small>刷图秒伤 {change(mapping?.percent)} · 首领秒伤 {change(boss?.percent)} · 生存 {change(rating.defence)}</small></div>
          <small className="listingHighlights">{known.join(' · ')||'没有可计算词条'}</small>
          {!!unknown.length&&<small>未计入 {unknown.length} 条</small>}
          {rating.missing&&<em>部分评分</em>}{!!issues.length&&<em>{issues.join(' · ')}</em>}
        </summary>
        <div className="rankDetail">
          <small>综合 {change(rating.score)} · 刷图范围 {change(mapping?.area.percent)} · 最低一击线 {change(rating.limit)}</small>
          {!!unknown.length&&<small>未计入 · {unknown.join(' · ')}</small>}
          <pre>{listing.item.raw}</pre>{actions(listing)}
          {start.items.some(it=>it.raw===listing.item.raw)?<small role="status">已在装备库，可在天赋树镶嵌。</small>:
            <button className="primary" disabled={busy||!!traveling} onClick={()=>addJewel(listing.item)}>加入装备库</button>}
        </div>
      </details>)}
    {rows.length>10&&<div className="rankContext"><button onClick={()=>showAll(!all)}>{all?'只看前十':'查看全部'}</button></div>}
  </section></div>
}
