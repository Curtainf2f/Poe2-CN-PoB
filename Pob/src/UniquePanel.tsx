import {addCache,mergeCache} from './portableMarket'
import {usePreferences} from './usePreferences'
import {useEffect,useMemo,useRef,useState} from 'react'
import {localService} from './runtime'
import {useLeagues} from './useLeagues'
import {tradeRequest} from './tradeAuto'
import {followFeed} from './rateUpdates'
import {rateLeague,readExchange,type Exchange} from './tradeRates'
import {filterPricePath,type FilterPrices} from './filterPrices'
import {fresh,filterRates,filterRateLabel,beijingRateTime,type Prices,type MarketData,type Limits} from './uniqueFilter'
import type {Filter} from './itemFilter'
import {bandLabel,soundBands,dropBands,dropStyle,thresholds,steps} from './filterPresentation'
import type {FilterBase} from './filterBuild'

function cacheKey(league:string){return 'pob.cn.unique.1.'+league}
function read(league:string):MarketData{
  let quotes:Record<string,Prices>={}
  try{
    const value=JSON.parse(localStorage.getItem(cacheKey(league))??'null')
    if(value&&typeof value==='object'&&!Array.isArray(value))quotes=value
  }catch{}
  return {quotes,league,now:Date.now()}
}

export function useUniqueMarket(prefs:Limits,prices:boolean){
  const {archive,shared:{paused=false},change}=usePreferences()
  const [connected,connect]=useState(false)
  useEffect(()=>{
    if(!prefs.automatic||!localService||!window.fetch)return
    const c=new AbortController()
    tradeRequest({action:'status'},c.signal).then(s=>{if(!c.signal.aborted)connect(s.connected===true)}).catch(()=>{})
    return ()=>c.abort()
  },[prefs.automatic])
  const enabled=prefs.automatic?connected:prefs.enabled
  const region=useLeagues(true)
  const {league,online}=region
  const [data,set]=useState(()=>read(league))
  const [status,report]=useState('')
  const pause=(paused:boolean)=>change({paused})
  const [exporting,reserve]=useState(false)
  const [retry,restart]=useState(0)
  const [failed,fail]=useState(false)
  const valid=!online||online.includes(league)
  const [materials,update]=useState<FilterPrices>()
  const [message,note]=useState('')
  const feeds=useRef<((data:MarketData,finish:(d:MarketData)=>void)=>void)|undefined>(undefined)
  useEffect(()=>{
    update(undefined)
    note('')
    if(!valid||league!==rateLeague||!localService||!window.fetch)return
    const c=new AbortController()
    const rates=followFeed(c.signal,readExchange,rates=>set(d=>({...d,rates,now:Date.now()})))
    const items=prices?followFeed(c.signal,async signal=>{
      note('正在更新国服行情…')
      const response=await fetch(filterPricePath,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal})
      if(!response.ok)throw Error()
      const data:FilterPrices=await response.json()
      if(data.league!==league||!data.prices||!Number.isFinite(data.nextUpdate)||data.nextUpdate<=Date.now())throw Error()
      return data
    },data=>{update(data);note(data.warning??'')},()=>note('行情服务暂不可用，请检查本机服务版本')):undefined
    feeds.current=(data,finish)=>{
      const r=rates(),m=items?.()
      function useCurrent(freshRates?:Exchange,freshItems?:FilterPrices){
        if(c.signal.aborted||data.league!==league)return
        const cache={quotes:{},rates:data.rates,materials:data.materials}
        mergeCache(cache,league,{rates:freshRates,materials:freshItems})
        finish({...data,rates:cache.rates,materials:prices?cache.materials:undefined})
      }
      if(r instanceof Promise||m instanceof Promise)void Promise.all([r,m]).then(([rate,prices])=>useCurrent(rate,prices))
      else useCurrent(r,m)
    }
    return ()=>{c.abort();feeds.current=undefined}
  },[prices,league,valid,retry])
  function forExport(data:MarketData,finish:(d:MarketData)=>void){
    if(!feeds.current){finish(data);return}
    feeds.current(data,finish)
  }
  useEffect(()=>{
    const tick=window.setInterval(()=>set(d=>({...d,now:Date.now()})),30000)
    return ()=>window.clearInterval(tick)
  },[])
  useEffect(()=>set(read(league)),[league])
  const [plan,configure]=useState('')
  useEffect(()=>{
    if(!localService){report('离线版使用有效缓存和参考分组');return}
    if(!valid){report('请重新选择国服交易区');return}
    const c=new AbortController()
    let timer:number
    let submitted=false
    async function sync(){
      try{
        const config=plan&&JSON.parse(plan)
        const result=await tradeRequest<Pick<MarketData,'league'|'white'|'quotes'>&{warning:string,failed:boolean}>({
          action:'filterCache',league,plan:!submitted&&config?.league===league?config:undefined
        },c.signal)
        if(c.signal.aborted)return
        if(result.league!==league||!result.quotes||!result.white)throw Error()
        submitted=true
        set(d=>{
          const current=d.league===league?d:read(league)
          const now=Date.now(),quotes={...current.quotes}
          for(const [en,p] of Object.entries(result.quotes)){
            if(fresh(p,league,p.base,p.at)&&p.at<=now&&p.at>=(quotes[en]?.at??0))quotes[en]=p
          }
          return {...current,quotes,white:result.white,now}
        })
        fail(result.failed)
        report(result.warning||'已同步后台缓存')
      }catch{
        if(c.signal.aborted)return
        report('后台缓存不可用，请检查本机服务')
      }
      timer=window.setTimeout(sync,30000)
    }
    void sync()
    return ()=>{c.abort();window.clearTimeout(timer)}
  },[league,valid,plan,retry])
  const snapshot=useMemo(()=>{
    if(data.league!==league||!valid)return read('')
    const saved=archive[league]
    const cache={quotes:{...saved?.quotes},white:{...saved?.white},rates:saved?.rates,materials:saved?.materials}
    mergeCache(cache,league,{...data,materials})
    return {...cache,league,now:Date.now(),materials:prices?cache.materials:undefined}
  },[data,league,valid,materials,prices,archive])
  useEffect(()=>{if(snapshot.league)addCache(archive,snapshot.league,snapshot)},[archive,snapshot])
  const priceStatus=!prices?'已关闭':!localService?(snapshot.materials?'已读取缓存':'离线参考分组'):!valid||league!==rateLeague?'此交易区无批量行情':message
  const cached=prefs.automatic&&Object.values(snapshot.quotes).some(p=>fresh(p,league,p.base,snapshot.now))
  return {region,valid,configure,forExport,enabled:enabled||cached,data:snapshot,status,priceStatus,failed,paused,pause,retry:()=>restart(n=>n+1),exporting,reserve}
}

export function DropSettings({prefs,change,data,sound}:{
  prefs:Limits,change:(patch:Partial<Limits>)=>void,data:MarketData,sound:boolean
}){
  const {d,c}=filterRates(data)
  const next=data.rates?.nextUpdate
  const {invalid}=dropBands(prefs,d,c)
  return <details className="lootBandSettings">
    <summary>掉落样式与音效 <small>{invalid?'分档顺序有误':soundBands.map(t=>{
      const style=dropStyle(t,prefs)
      const cut=t==='未知'||t==='D'?undefined:thresholds[t]
      return <span key={t} className="bandKey" style={{color:'rgb('+(style.unpriced||t==='SS'||t==='S'||t==='A'?style.bg:style.text)+')'}}>
        {t==='未知'?'◆ 暂无估价':t+(cut?' ≥ '+prefs[cut[0]]+cut[1]:' < '+prefs.c+'E')}
      </span>
    })}</small></summary>
    <div className="uniqueLevels">
      {soundBands.map(t=>{
        const style=dropStyle(t,prefs)
        const label=t==='未知'?bandLabel(t):t+' 档'
        const [k,unit]=t==='未知'||t==='D'?[]:thresholds[t]
        return <div key={t}>
          <b className="dropLabel" style={{background:'rgb('+style.bg+')',color:'rgb('+style.text+')',borderColor:'rgb('+style.border+')',fontSize:style.size*.39}}>{label}</b>
          {t!=='未知'?<span className="bandRamp">{steps.map(n=><i key={n} style={{background:'rgb('+dropStyle(t,prefs,n).bg+')'}}/>)}</span>:<span className="pendingPrice">◆</span>}
          {k?<label>≥ <input aria-label={t+' 档起价'} type="number" min={0} step="any" key={prefs[k]}
            defaultValue={prefs[k]} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
            onBlur={e=>{const n=e.target.valueAsNumber;if(n>0&&Number.isFinite(n))change({[k]:n});else e.target.value=String(prefs[k])}}/>{unit}
          </label>:<small>{t==='D'?'低于 '+prefs.c+' E':'保留提示'}</small>}
          <label>音效 <select aria-label={label+'音效'} disabled={!sound} value={prefs.sounds[t]} onChange={e=>change({sounds:{...prefs.sounds,[t]:Number(e.target.value)}})}>
            {Array.from({length:17},(_,n)=><option key={n} value={n}>{n||'静音'}</option>)}
          </select></label>
        </div>
      })}
    </div>
    <small>按实际掉落总价分档，每档由暗到亮分四级。预览条越长，越接近下一档。分档不影响隐藏。
    </small>
    <small className="filterRateNote">poecurrency.top · {filterRateLabel(data)}
      {localService&&data.league===rateLeague?next&&next>data.now?' · 下次核对 '+beijingRateTime(next):' · 正在核对汇率':' · 仅使用有效缓存'}。导出文件需重新生成才能更新。</small>
    {invalid&&<em>请按 SS ≥ S ≥ A ≥ B ≥ C 设置起价。暂用默认分档。</em>}
  </details>
}

export function UniquePanel({prefs,change,market,grades,simulate}:{
  prefs:Limits,change:(patch:Partial<Limits>)=>void,market:ReturnType<typeof useUniqueMarket>,
  grades:Filter['grades'],simulate:(base:FilterBase)=>void
}){
  const {status,paused,pause}=market
  const [term,search]=useState('')
  const [tier,pick]=useState('')
  const rows=grades?.rows??[]
  const groups=soundBands
  const shown=rows.filter(r=>(!tier||tier===r.tier)&&[r.base.name,r.base.en,...r.names].join(' ').toLowerCase().includes(term.trim().toLowerCase()))
  return <div className="uniquePrices lootPrices">
    <div>
      <label><input type="checkbox" checked={prefs.enabled} onChange={e=>change({enabled:e.target.checked,automatic:false})}/>传奇查价</label>
      {!prefs.enabled?<small>关闭后仅使用参考名单。</small>:<>
        <input type="search" placeholder="搜索传奇或底子" value={term} onChange={e=>search(e.target.value)}/>
        <select aria-label="传奇分级" value={tier} onChange={e=>pick(e.target.value)}><option value="">全部样式</option>
          {groups.map(t=><option key={t} value={t}>{bandLabel(t)} · {rows.filter(r=>r.tier===t).length}</option>)}</select>
        <small>隐藏 {rows.filter(r=>r.hide).length} · {paused?'已暂停':status}</small>
        {localService&&<button onClick={()=>pause(!paused)}>{paused?'继续更新':'暂停更新'}</button>}
        {market.failed&&<button onClick={market.retry}>重试同步</button>}
      </>}
    </div>
    {prefs.enabled&&grades&&<>
      <div className="uniqueRows">{shown.map(r=><button key={r.base.en} onClick={()=>simulate(r.base)}>
        <b>{r.hide?'隐藏':bandLabel(r.tier)} · {r.base.name}</b><span>{r.variants.map(v=>v.name+(v.price?' '+Number(v.price.toFixed(2))+' E':'')).join('、')}</span>
        <small>{r.count} 位卖家 · {r.stopped?'已停查 · ':''}{r.reason}</small>
      </button>)}{!shown.length&&<small>暂无匹配底子</small>}</div>
      <small>按同底各款传奇的最新最高挂牌判断低价，每款至少 3 位卖家。样本不足或特殊变体保留。点击名称模拟掉落。</small>
    </>}
  </div>
}
