import {useEffect,useRef,useState} from 'react'
import {evaluationSlot,locateListing,locateQuery,readShoppingList,type ShoppingItem} from './purchase'
import {tradeLink} from './tradeSearch'
import {localService} from './runtime'
import {tradeRequest,type Session} from './tradeAuto'
import {TradeSession} from './TradeSession'
import {MarketFrequency} from './MarketFrequencyControl'
import {RawItem,useMarketResults} from './TradeRanking'
import {listingKey,priceAmount,type Listing} from './tradeListings'

export function SessionSettings({disabled}:{disabled:boolean}){
  const [session,show]=useState<Session>()
  const [editing,edit]=useState(false)
  useEffect(()=>{
    if(!localService)return
    const c=new AbortController()
    tradeRequest({action:'status'},c.signal).then(show).catch(()=>{})
    return ()=>c.abort()
  },[])
  if(!localService)return null
  return <>
    <button disabled={!session||disabled} onClick={()=>edit(true)}>{session?.connected?'POESESSID 设置':'连接国服市集'}</button>
    {session&&editing&&<TradeSession session={session} close={()=>edit(false)} apply={s=>{show(s);edit(false)}}/>}
  </>
}

type Progress={bought:Set<string>,toggle:(slot:string)=>void}
export function ShoppingList({league,lines,market,progress}:{league:string,lines:ShoppingItem[],market:ReturnType<typeof useMarketResults>,progress?:Progress}){
  const {busy,setBusy,actions,traveling,setListings}=market
  const [found,setFound]=useState<Record<string,Listing|null|undefined>>({})
  const [messages,report]=useState<Record<string,string>>({})
  const [links,setLinks]=useState<Record<string,string>>({})
  const [checking,check]=useState(false)
  const pending=useRef<AbortController|null>(null)
  const paid=lines.filter(({slot,listing})=>listing.price!=='已装备'&&!progress?.bought.has(slot))
  const duplicate=new Set(paid.map(({listing})=>listingKey(listing))).size!==paid.length
  const missing=paid.filter(({listing})=>!found[listingKey(listing)]?.travelId||!found[listingKey(listing)]?.travelSupported)
  const checked=paid.filter(({listing})=>found[listingKey(listing)]!==undefined).length
  useEffect(()=>{
    let stopped=false
    Promise.all(lines.map(async({listing:l})=>{
      try{return [listingKey(l),await tradeLink(league,locateQuery(l))]}
      catch{return [listingKey(l),'']}
    })).then(pairs=>{if(!stopped)setLinks(Object.fromEntries(pairs))})
    return ()=>{stopped=true}
  },[league,lines])
  useEffect(()=>()=>{if(pending.current){pending.current.abort();setBusy(false)}},[setBusy])
  async function locate(batch:ShoppingItem[]){
    if(pending.current||busy||traveling)return
    const c=pending.current=new AbortController()
    setBusy(true)
    check(batch.length>1)
    if(batch.length>1){
      setFound({})
      report(Object.fromEntries(batch.map(({listing})=>[listingKey(listing),'尚未核对。'])))
    }
    try{
      // The market throttles searches. Stop on service errors but keep checking
      // the rest of the set when one exact listing is no longer available.
      for(const {listing:l} of batch){
        const key=listingKey(l)
        const status=(message:string)=>report(prev=>({...prev,[key]:message}))
        setFound(prev=>({...prev,[key]:undefined}))
        status('正在比对挂牌原文和标价…')
        try{
          const current=await locateListing(league,l,c.signal)
          if(c.signal.aborted)return
          setFound(prev=>({...prev,[key]:current??null}))
          status(!current?'前 30 件未匹配原文与标价，可能已售出或改价。请打开市集核对。':
            current.travelId&&current.travelSupported?'原文和价格一致，可手动前往。':'已匹配，市集未提供传送入口。')
        }catch(e){
          if(!c.signal.aborted)status(e instanceof Error?e.message:'查询失败，请重试。')
          break
        }
      }
    }finally{
      pending.current=null
      if(!c.signal.aborted){setBusy(false);check(false)}
    }
  }
  return <div className="shopping">
    {localService&&lines.length>1&&paid.length>0&&<div className="guideBar">
      <button disabled={busy||!!traveling||duplicate} onClick={()=>void locate(paid)}>{progress?.bought.size?'复核待购':'复核整单'}</button>
      <small role="status">{duplicate?'多件装备的原文和标价相同，无法确认是不同库存。':
        checking?'正在逐件核对 '+checked+' / '+paid.length:
        !checked?'逐件核对原文、价格和入口，需手动前往藏身处。':
        missing.length?'尚未确认入口的部位有 '+missing.map(x=>x.slot).join('、')+'，请先核对再购买。':
        '上次核对全部 '+paid.length+' 件均有入口。库存随时变化，过期请重新定位。'}</small>
    </div>}
    {lines.map(({slot,listing:l})=>{
    const key=listingKey(l),current=messages[key]===undefined?l:found[key]??{...l,travelId:undefined}
    const bought=progress?.bought.has(slot)
    return <div key={slot+key} className="shoppingItem">
      <div className="guideBar"><small>{slot}</small><strong>{l.item.name||l.item.base}{l.item.rarity!=='魔法'&&l.item.name&&l.item.base?' · '+l.item.base:''}</strong><b>{l.price}</b>
        {progress&&<label><input type="checkbox" aria-label={slot+'已购'} disabled={busy||!!traveling} checked={!!bought} onChange={()=>{
          progress.toggle(slot)
          setFound(prev=>({...prev,[key]:undefined}))
          report(prev=>({...prev,[key]:'请重新定位。'}))
        }}/>已购</label>}</div>
      {!bought&&<div className="guideBar">
        {links[key]&&localService&&<button disabled={busy||!!traveling} onClick={()=>void locate([{slot,listing:l}])}>重新定位</button>}
        {links[key]&&<a target="_blank" rel="noreferrer" href={links[key]}>精确筛选 ↗</a>}
        {actions(current,false,evaluationSlot(slot),()=>setListings(list=>list.filter(x=>x.item.raw!==l.item.raw)))}
      </div>}
      {!bought&&messages[key]&&<small role="status">{messages[key]}</small>}
      <RawItem item={l.item}/>
    </div>
  })}</div>
}

// A shopping link is independent of the active build and never syncs a draft.
export function PurchasePage(){
  const [data,set]=useState<Awaited<ReturnType<typeof readShoppingList>>>()
  const [error,warn]=useState('')
  // The fragment already identifies this exact list, including prices.
  // Persist only checked slots. Never store a seller or a travel token.
  const storageKey='pob.purchase.'+location.hash.slice(5)
  const [bought,setBought]=useState<Set<string>>(()=>{
    try{return new Set(JSON.parse(localStorage.getItem(storageKey)??'[]'))}catch{return new Set()}
  })
  function toggle(slot:string){
    const next=new Set(bought)
    if(next.has(slot))next.delete(slot)
    else next.add(slot)
    setBought(next)
    try{localStorage.setItem(storageKey,JSON.stringify([...next]))}catch{/* The current page still works without storage. */}
  }
  useEffect(()=>{
    const change=()=>location.reload()
    window.addEventListener('hashchange',change)
    readShoppingList(location.hash.slice(5)).then(set).catch(()=>warn('清单无法读取，请重新生成。'))
    return ()=>window.removeEventListener('hashchange',change)
  },[])
  const market=useMarketResults(data?.league??'','主手')
  const totals=new Map<string,number>()
  const remaining=data?.lines.filter(l=>!bought.has(l.slot))??[]
  for(const {listing:{price}} of remaining){
    const unit=price.trim().split(/[\s×]+/).slice(1).join('')
    totals.set(unit,(totals.get(unit)??0)+priceAmount(price))
  }
  return <main className="purchasePage">
    <header><div className="brand"><div><small>国服 PoB　/　{data?.league}</small><h1>市集购买清单</h1></div></div>
      <MarketFrequency/><SessionSettings disabled={market.busy||!!market.traveling}/></header>
    <section>
      <div className="guide"><strong>{error||'先点「重新定位」，匹配成功后点「前往藏身处」'}</strong>
        <span>请保持游戏角色在线。传送入口最长有效 4 分钟，失效后可重新定位。购买前请核对名称、基底、词条和价格。</span>
        <small>精确筛选仅缩小范围，可能包含相似装备。此页不会改动角色或自动购买。</small></div>
      {data&&<><div className="guideBar"><strong>待购 {remaining.length} / {data.lines.length} 件</strong>
        <span>待付合计　{[...totals].map(([unit,n])=>Number(n.toFixed(4))+' '+unit).join(' ＋ ')||'0'}</span></div>
        <small>标记已购后，复核和合计只看待购部位。缺货时先将已购装备放入方案，再到「市集 → 整套选装」选中全部剩余空位，按剩余预算重新比较。</small>
        <ShoppingList league={data.league} lines={data.lines} market={market} progress={{bought,toggle}}/></>}
    </section>
  </main>
}
