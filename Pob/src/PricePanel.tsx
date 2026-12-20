import {useEffect,useMemo,useState,type Dispatch,type SetStateAction} from 'react'
import type {Item} from './equipment'
import {fingerprint,importListings,manualQuotes,marketURL,valuation,type Listing} from './valuation'

const marketKey='pob.cn.market.1'
function loadMarket(){
  try{
    const m=JSON.parse(localStorage.getItem(marketKey)??'{}')
    if(typeof m.league==='string'&&typeof m.mode==='string')return {league:String(m.league),mode:String(m.mode)}
  }catch{}
  return {league:'',mode:'普通'}
}
export type Prices={quotes:Listing[],setQuotes:Dispatch<SetStateAction<Listing[]>>}
const price=(n:number)=>Number(n.toPrecision(5))
export function useValuation(quotes:Listing[],item?:Item){
  const [market,select]=useState(loadMarket)
  const [time,tick]=useState(Date.now)
  const match=useMemo(()=>item&&fingerprint(item),[item])
  const scope={league:market.league.trim(),mode:market.mode.trim()}
  const result=useMemo(()=>match&&valuation(quotes,scope,match,time),[quotes,market,match,time])
  const activeMarket=scope.league&&scope.mode
  useEffect(()=>{
    if(!quotes.length)return
    const interval=setInterval(()=>tick(Date.now()),30_000)
    return ()=>clearInterval(interval)
  },[quotes])
  function change(patch:Partial<typeof market>){
    const next={...market,...patch}
    select(next)
    try{localStorage.setItem(marketKey,JSON.stringify(next))}catch{}
  }
  const summary=result?.groups.flatMap(q=>q.estimate?[price(q.estimate.median)+' '+q.currency+'（'+q.count+' 条）']:[]).join(' · ')
  return {market,change,match,result,scope,activeMarket,summary,tick}
}
export function PricePanel({quotes,setQuotes,item,pricing}:{item?:Item,pricing:ReturnType<typeof useValuation>}&Prices){
  const {market,change,match,result,scope,activeMarket,tick}=pricing
  const [currency,unit]=useState('崇高石')
  const [prices,enter]=useState('')
  const [message,report]=useState('')
  useEffect(()=>{enter('');report('')},[item])
  async function read(file:File){
    try{
      if(file.size>10_000_000)throw Error()
      const data=JSON.parse(await file.text())
      const next=importListings(data)
      if(!next.length){report('没有可识别的国服挂牌，原样本已保留。');return}
      setQuotes(next)
      tick(Date.now())
      report('已载入 '+next.length+' 条，跳过 '+(data.length-next.length)+' 条。')
      if(!scope.league)change({league:next[0].league,mode:next[0].mode})
    }catch{report('请检查挂牌 JSON 格式、大小及条数，原样本已保留。')}
  }
  const stats=item?.mods.flatMap(m=>m.stats).map(s=>s.raw.trim())??[]
  return <section className="pricePanel">
    <nav><h2>手填与导入挂牌</h2><a href={marketURL} target="_blank" rel="noreferrer">市集比价 ↗</a></nav>
    <div className="ratingPad">
      <div className="marketScope">
        <input aria-label="国服赛季" placeholder="输入国服赛季" maxLength={80} value={market.league} onChange={e=>{enter('');report('');change({league:e.target.value})}}/>
        <input aria-label="交易模式" placeholder="模式" maxLength={40} value={market.mode} onChange={e=>{enter('');report('');change({mode:e.target.value})}}/>
      </div>
      <div className="estimate" aria-live="polite">
        {!item?'等待评估装备':!match?'信息不全，暂无法估价':!activeMarket?'需指定赛季和交易模式':
          !result?.groups.length?result?.expired?'可比挂牌已超过 48 小时':'暂无可比挂牌':
          result.groups.map(({currency,estimate,count,excluded,noisy,at})=>
            <div key={currency}>
              {estimate?<><strong>{price(estimate.median)} {currency}</strong>
                <small>中间 50% 的挂牌为 {price(estimate.low)} – {price(estimate.high)} {currency}</small></>:
                <em>{currency} · {noisy?'报价分散，请复查':'样本不足 3 条'}</em>}
              <small>有效 {count} 条{excluded?' · 排除异常 '+excluded+' 条':''}{count?' · 最新 '+new Date(at).toLocaleString('zh-CN'):''}</small>
            </div>)}
      </div>
      <small>仅按你提供的近 48 小时国服挂牌计算中位数，不能代表成交价。不会自动登录或上传装备。</small>
      {item&&<details className="quotedMods"><summary>可比条件 · {item.base||item.name}</summary>
        <small>{item.rarity} · {item.category} · {item.rarity==='传奇'?item.name+' · ':''}相同基底、状态与词缀组合，数值相差不超过 20%。</small>
        {stats.map((s,i)=><small key={i}>{s}</small>)}
      </details>}
      {match&&<form onSubmit={e=>{
        e.preventDefault()
        try{
          const now=Date.now()
          setQuotes(manualQuotes(quotes,scope,match,currency.trim(),prices,now))
          tick(now);enter('');report('已更新该条件的本次挂牌。')
        }catch(error){report((error as Error).message)}
      }}>
        <label>通货<input aria-label="挂牌通货" maxLength={32} value={currency} onChange={e=>unit(e.target.value)}/></label>
        <textarea aria-label="可比挂牌价" value={prices} placeholder="填入刚核对的同类挂牌价，每件一个数字，空格或换行分隔" rows={3} onChange={e=>enter(e.target.value)}/>
        <button disabled={!activeMarket||!prices.trim()||!currency.trim()}>更新这组挂牌价</button>
      </form>}
      <details>
        <summary>导入挂牌库 · {quotes.length} 条</summary>
        <small>选择国服 JSON 数组替换本页样本。只保留到刷新，同条件手填报价会覆盖该组。请先去掉重复挂牌。</small>
        <input aria-label="导入挂牌库" type="file" accept=".json" onChange={e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if(file)void read(file)
        }}/>
        <small>每条含 server（国服）、league、mode、id、at（带时区的日期时间）、currency、price（数字）、raw（装备原文）。</small>
        {!!quotes.length&&<button onClick={()=>{setQuotes([]);report('已清空挂牌样本。')}}>清空挂牌样本</button>}
      </details>
      {message&&<small role="status">{message}</small>}
    </div>
  </section>
}
