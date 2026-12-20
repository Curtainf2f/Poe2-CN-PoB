import {useEffect,useRef,useState} from 'react'
import {locateListing,locateQuery,readShoppingList,type ShoppingItem} from './purchase'
import {tradeLink} from './tradeSearch'
import {localService} from './runtime'
import {tradeRequest,type Session} from './tradeAuto'
import {TradeSession} from './TradeSession'
import {RawItem,useMarketResults} from './TradeRanking'
import {listingKey,type Listing} from './tradeListings'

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

export function ShoppingList({league,lines,market}:{league:string,lines:ShoppingItem[],market:ReturnType<typeof useMarketResults>}){
  const {busy,setBusy,actions,traveling,setListings}=market
  const [found,setFound]=useState<Record<string,Listing|null>>({})
  const [messages,report]=useState<Record<string,string>>({})
  const [links,setLinks]=useState<Record<string,string>>({})
  const pending=useRef<AbortController|null>(null)
  useEffect(()=>{
    let stopped=false
    Promise.all(lines.map(async({listing:l})=>{
      try{return [listingKey(l),await tradeLink(league,locateQuery(l))]}
      catch{return [listingKey(l),'']}
    })).then(pairs=>{if(!stopped)setLinks(Object.fromEntries(pairs))})
    return ()=>{stopped=true}
  },[league,lines])
  useEffect(()=>()=>{if(pending.current){pending.current.abort();setBusy(false)}},[setBusy])
  async function locate(l:Listing){
    if(pending.current||busy||traveling)return
    const c=pending.current=new AbortController(),key=listingKey(l)
    setBusy(true)
    setFound(prev=>({...prev,[key]:null}))
    const status=(message:string)=>{if(!c.signal.aborted)report(prev=>({...prev,[key]:message}))}
    status('正在比对挂牌原文和标价…')
    try{
      const current=await locateListing(league,l,c.signal)
      if(current&&!c.signal.aborted){
        setFound(prev=>({...prev,[key]:current}))
        status(current.travelId?'原文和价格一致，可手动前往。':'已匹配，市集未提供传送入口。')
      }else status('前 30 件未匹配原文与标价，可能已售出或改价。请打开市集核对。')
    }catch(e){status(e instanceof Error?e.message:'查询失败，请重试。')}
    finally{pending.current=null;if(!c.signal.aborted)setBusy(false)}
  }
  return <div className="shopping">{lines.map(({slot,listing:l})=>{
    const key=listingKey(l),current=found[key]===undefined?l:found[key]??{...l,travelId:undefined}
    return <div key={slot+key} className="shoppingItem">
      <div className="guideBar"><small>{slot}</small><strong>{l.item.name} · {l.item.base}</strong><b>{l.price}</b></div>
      <div className="guideBar">
        {links[key]&&localService&&<button disabled={busy||!!traveling} onClick={()=>void locate(l)}>重新定位</button>}
        {links[key]&&<a target="_blank" rel="noreferrer" href={links[key]}>精确筛选 ↗</a>}
        {actions(current,false,slot,()=>setListings(list=>list.filter(x=>x.item.raw!==l.item.raw)))}
      </div>
      {messages[key]&&<small role="status">{messages[key]}</small>}
      <RawItem item={l.item}/>
    </div>
  })}</div>
}

// A shopping link is independent of the active build and never syncs a draft.
export function PurchasePage(){
  const [data,set]=useState<Awaited<ReturnType<typeof readShoppingList>>>()
  const [error,warn]=useState('')
  useEffect(()=>{
    const change=()=>location.reload()
    window.addEventListener('hashchange',change)
    readShoppingList(location.hash.slice(5)).then(set).catch(()=>warn('清单无法读取，请重新生成。'))
    return ()=>window.removeEventListener('hashchange',change)
  },[])
  const market=useMarketResults(data?.league??'','主手')
  return <main className="purchasePage">
    <header><div className="brand"><div><small>国服 PoB　/　{data?.league}</small><h1>市集购买清单</h1></div></div>
      <SessionSettings disabled={market.busy||!!market.traveling}/></header>
    <section>
      <div className="guide"><strong>{error||'先点「重新定位」，匹配成功后点「前往藏身处」'}</strong>
        <span>请保持游戏角色在线。传送入口最长有效 4 分钟，失效后可重新定位。购买前请核对名称、基底、词条和价格。</span>
        <small>精确筛选仅缩小范围，可能包含相似装备。此页不会改动角色或自动购买。</small></div>
      {data&&<ShoppingList league={data.league} lines={data.lines} market={market}/>}
    </section>
  </main>
}