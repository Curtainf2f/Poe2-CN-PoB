import {addCache,mergeCache} from './portableMarket'
import {usePreferences} from './usePreferences'
import {useEffect,useMemo,useState} from 'react'
import {localService} from './runtime'
import {useLeagues} from './useLeagues'
import {tradeRequest} from './tradeAuto'
import {rateLeague,readExchange} from './tradeRates'
import {filterPricePath,type FilterPrices} from './filterPrices'
import {fresh,tiers,type Prices,type MarketData,type Limits} from './uniqueFilter'
import type {Filter} from './itemFilter'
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

export function useUniqueMarket(prefs:Limits,prices:boolean,white:boolean){
  const {archive,shared:{paused=false},change}=usePreferences()
  const [connected,connect]=useState(false)
  useEffect(()=>{
    if(!prefs.automatic||!localService||!window.fetch)return
    const c=new AbortController()
    tradeRequest({action:'status'},c.signal).then(s=>{if(!c.signal.aborted)connect(s.connected===true)}).catch(()=>{})
    return ()=>c.abort()
  },[prefs.automatic])
  const enabled=prefs.automatic?connected:prefs.enabled
  const region=useLeagues(enabled||prices||white)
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
  useEffect(()=>{
    update(undefined)
    if(!prices||!valid||league!==rateLeague||!localService||!window.fetch)return
    const c=new AbortController()
    let timer:number
    async function run(){
      note('正在更新国服行情…')
      let delay=300000
      try{
        const response=await fetch(filterPricePath,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:c.signal})
        if(!response.ok)throw Error()
        const data:FilterPrices=await response.json()
        if(c.signal.aborted)return
        if(data.league!==league||!data.prices||!Number.isFinite(data.nextUpdate))throw Error()
        update(data)
        note(data.warning??'')
        delay=Math.max(30000,Math.min(3600000,data.nextUpdate-Date.now()))
      }catch{
        if(c.signal.aborted)return
        note('行情服务暂不可用，请检查本机服务版本')
      }
      timer=window.setTimeout(run,delay)
    }
    void run()
    return ()=>{c.abort();window.clearTimeout(timer)}
  },[prices,league,valid])
  useEffect(()=>{
    if(!enabled&&!prices&&!white)return
    const tick=window.setInterval(()=>set(d=>({...d,now:Date.now()})),30000)
    return ()=>window.clearInterval(tick)
  },[enabled,prices,white])
  useEffect(()=>set(read(league)),[league])
  useEffect(()=>{
    if(!localService||!valid||league!==rateLeague||(!enabled&&!white))return
    const c=new AbortController()
    async function rates(){
      const rates=await readExchange(c.signal).catch(()=>undefined)
      if(!c.signal.aborted)set(d=>({...d,rates,now:Date.now()}))
    }
    void rates()
    const timer=window.setInterval(rates,3600000)
    return ()=>{c.abort();window.clearInterval(timer)}
  },[league,valid,enabled,white,retry])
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
        report(result.warning||'后台低频更新')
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
  return {region,valid,configure,enabled:enabled||cached,data:snapshot,status,priceStatus,failed,paused,pause,retry:()=>restart(n=>n+1),exporting,reserve}
}

export function UniquePanel({prefs,change,market,grades,simulate}:{
  prefs:Limits,change:(patch:Partial<Limits>)=>void,market:ReturnType<typeof useUniqueMarket>,
  grades:Filter['grades'],simulate:(base:FilterBase)=>void
}){
  const {region,status,paused,pause}=market
  const [term,search]=useState('')
  const [tier,pick]=useState('')
  const rows=grades?.rows??[]
  const count=(t:string)=>rows.filter(r=>r.tier===t).length
  const groups=[...tiers,'未知']
  const visibility=(t:typeof tiers[number])=><label><input type="checkbox" aria-label={'隐藏 '+t+' 档'}
    checked={prefs.hidden[t]} onChange={e=>change({hidden:{...prefs.hidden,[t]:e.target.checked}})}/>隐藏</label>
  const shown=rows.filter(r=>(!tier||tier===r.tier)&&[r.base.name,r.base.en,...r.names].join(' ').toLowerCase().includes(term.trim().toLowerCase()))
  const latest=Math.max(0,...rows.map(r=>r.at??0))
  return <section className="filterToolbar uniquePrices">
    <div className="filterLine">
      <label><input type="checkbox" checked={prefs.enabled} onChange={e=>change({enabled:e.target.checked,automatic:false})}/>传奇价值过滤</label>
      {!prefs.enabled?<small>保留全部传奇，重点标记高价值候选。{localService?'连接国服市集后可按底子查价。':'实时查价需使用本机服务。'}</small>:<>
        <select aria-label="传奇行情交易区" value={region.league} onChange={e=>region.choose(e.target.value)}>
          {!region.leagues.includes(region.league)&&<option>{region.league}</option>}
          {region.leagues.map(l=><option key={l}>{l}</option>)}
        </select>
        <small>已查 {rows.filter(r=>r.known).length}/{rows.length} · 低价停查 {rows.filter(r=>r.stopped).length} 项 · {paused?'已暂停':status} {latest>0&&' · 最近 '+new Date(latest).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+' 北京时间'}</small>
        {localService&&<><button onClick={()=>pause(!paused)}>{paused?'继续更新':'暂停更新'}</button>
          {!paused&&<button onClick={market.retry}>重试</button>}</>}
      </>}
    </div>
    {prefs.enabled&&grades&&<>
      {grades.invalid&&<em>请设置 S ≥ A ≥ B ≥ C，当前保留全部传奇。</em>}
      {market.failed&&<em>后台缓存写入失败，重启服务可能丢失进度。</em>}
      <details><summary>传奇门槛与报价　{groups.map(t=>t+' '+count(t)).join('　')} · 隐藏 {rows.filter(r=>r.hide).length}</summary>
      <div className="uniqueLevels">
        {([['S','s'],['A','a'],['B','b'],['C','c']] as const).map(([t,k])=><div key={k}>
          <label>{t} ≥
          <input aria-label={'传奇 '+t+' 门槛'} type="number" min={k==='c'?0:0.01} step="any" key={prefs[k]}
            defaultValue={prefs[k]} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
            onBlur={e=>{const n=e.target.valueAsNumber;if((n>0||k==='c'&&n===0)&&Number.isFinite(n))change({[k]:n});else e.target.value=String(prefs[k])}}/>
          {k==='s'?<select aria-label="传奇 S 单位" value={prefs.divine?'D':'E'} onChange={e=>change({divine:e.target.value==='D'})}><option>D</option><option>E</option></select>:'E'}
          </label>{visibility(t)}
        </div>)}
        <div><label>停查 &lt;
          <input aria-label="传奇停查门槛" type="number" min={0} step="any" key={prefs.stopBelow}
            defaultValue={prefs.stopBelow} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
            onBlur={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=0)change({stopBelow:n});else e.target.value=String(prefs.stopBelow)}}/> E
        </label></div>
        {prefs.c>0&&<div><small>低于 C（{prefs.c} E）</small>{visibility('低于 C')}</div>}
      </div>
      <small>{grades.d?'1D ≈ '+grades.d+' E':'无 D 汇率'} · {grades.c?'1C ≈ '+grades.c+' E':'无混沌石汇率'} · {grades.regal?'1 富豪石 ≈ '+grades.regal+' E':'无富豪石汇率'}</small>
      <small>同底每种传奇均有至少 3 位卖家，且各自第三高价都低于停查线时停止更新。设为 0 恢复查询。过期报价不参与分级和隐藏。</small>
      <small>近一天最新 10 条即时挂牌，按传奇名称分别取不同卖家的第三高价，共用底子取最高档。样本不全、关注、稀有候选和特殊变体均保护。开启换装时还会保护在用传奇。市集价格不代表成交价，未鉴定时无法区分同底传奇。更新后需重新导出。</small>
        <div className="filterLine"><input type="search" placeholder="搜索传奇或底子" value={term} onChange={e=>search(e.target.value)}/>
          <select aria-label="传奇分级" value={tier} onChange={e=>pick(e.target.value)}><option value="">全部</option>{groups.map(t=><option key={t}>{t}</option>)}</select>
          <small>点击底子模拟掉落，可在预览中关注以免隐藏。</small></div>
        <div className="uniqueRows">{shown.map(r=><button key={r.base.en} onClick={()=>simulate(r.base)}>
          <b>{r.hide?'隐藏 · ':''}{r.tier} · {r.base.name}</b><span>{r.variants.map(v=>v.name+(v.count?'（'+v.count+' 人'+(v.price?' · '+Number(v.price.toFixed(2))+' E':'')+'）':'')).join('、')}</span>
          <small>{r.count} 位卖家 {r.price?'· 第三高 '+r.price.toFixed(2)+' E ':''}{r.peak?'· 最高 '+r.peak.toFixed(2)+' E ':''}· {r.stopped?(r.known?'低价停查 · '+r.reason:'低价停查 · 报价已过期'):r.reason}{r.at&&' · '+new Date(r.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+' 北京时间'}</small>
        </button>)}{!shown.length&&<small>暂无匹配底子</small>}</div>
      </details>
    </>}
  </section>
}
