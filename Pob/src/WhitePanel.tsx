import {usePreferences} from './usePreferences'
import {addCache} from './portableMarket'
import {useLayoutEffect,useMemo,useRef,useState} from 'react'
import {localService} from './runtime'
import {MarketFailure,tradeRequest,waitForMarket} from './tradeAuto'
import {validLeague} from './tradeSearch'
import {hour,rateLeague,readExchange,type Exchange} from './tradeRates'
import {freshWhite,whiteStopped,whiteBases,whiteCacheHours,whiteQueue,type WhitePrices,type WhiteBook,type WhitePrefs,type WhiteTarget} from './whiteFilter'
import type {MarketData} from './uniqueFilter'
import type {useUniqueMarket} from './UniquePanel'
import {baseDrop,type Drop,type Filter} from './itemFilter'

type Market=ReturnType<typeof useUniqueMarket>
const cacheKey=(league:string)=>'pob.cn.white.1.'+league
const beijing=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
type Snapshot={league:string,white:WhiteBook,rates?:Exchange}
// Reconcile with other tabs before starting or saving. Keep the in-memory copy
// when browser storage is full, and never renew timestamps on a cache hit.
function read(league:string,memory:WhiteBook={}):Snapshot{
  let stored:WhiteBook={}
  if(localService)try{
    const value=JSON.parse(localStorage.getItem(cacheKey(league))??'null')
    if(value&&typeof value==='object'&&!Array.isArray(value))stored=value
  }catch{}
  const white:WhiteBook={},now=Date.now()
  for(const source of [memory,stored])for(const [key,p] of Object.entries(source)){
    const base=whiteBases.get(p?.base)
    // Keep recent history for ordering even across days. The queue and grading
    // both enforce the selected lifetime and the 24-hour listing limit at use.
    if(base&&Number.isInteger(p.minLevel)&&p.minLevel>=1&&p.minLevel<=100&&key===base.en+'@'+p.minLevel&&
      p.at<=now&&(now-p.at<7*24*hour||whiteStopped(p,{base,minLevel:p.minLevel},league,now,Infinity))&&p.at>(white[key]?.at??0)&&
      freshWhite(p,{base,minLevel:p.minLevel},league,p.at))white[key]=p
  }
  return {league,white}
}
function combine(data:MarketData,s:Snapshot):MarketData{
  if(s.league!==data.league)return data
  return {...data,white:s.white,rates:(s.rates?.fetchedAt??0)>(data.rates?.fetchedAt??0)?s.rates:data.rates}
}

// A user export owns the single market slot until it finishes or is cancelled.
export function useWhiteExport(market:Market,prefs:WhitePrefs){
  const {data,reserve,region:{league,online}}=market
  const {archive}=usePreferences()
  const [book,set]=useState(()=>read(league,archive[league]?.white))
  const [status,report]=useState('')
  const [failed,fail]=useState(false)
  const [preparing,prepare]=useState(false)
  const active=useRef<AbortController|null>(null)
  const snapshot=useMemo(()=>{
    if(!data.white||book.league!==data.league)return combine(data,book)
    const white={...book.white}
    for(const [key,p] of Object.entries(data.white))if(p.at>(white[key]?.at??0))white[key]=p
    return combine(data,{...book,white})
  },[data,book])
  function cancel(){
    active.current?.abort()
    active.current=null
    reserve(false)
    prepare(false)
    report('')
  }
  useLayoutEffect(()=>{
    if(book.league!==league){
      cancel()
      set(read(league,archive[league]?.white))
    }
    const sync=(e:StorageEvent)=>{
      if(e.key===cacheKey(league))set(s=>({...read(league,s.white),rates:s.rates}))
    }
    window.addEventListener('storage',sync)
    return ()=>{active.current?.abort();window.removeEventListener('storage',sync)}
  },[league])
  async function run(targets:WhiteTarget[],finish?:(data:MarketData)=>void){
    if(active.current)return
    if(!prefs.enabled||!localService||!window.fetch||!targets.length){
      finish?.(snapshot)
      return
    }
    if(!validLeague(league)||online&&!online.includes(league)||league!==data.league){
      report(finish?'交易区无效，已按原规则导出':'请重新选择交易区')
      finish?.(data)
      return
    }
    let current:Snapshot={...read(league,snapshot.white),rates:snapshot.rates}
    const now=Date.now(),pending=whiteQueue(targets,current.white,league,now,prefs.cacheHours,prefs.stopBelow)
    const needRates=league===rateLeague&&(!current.rates||current.rates.nextUpdate<=now)&&
      (pending.length>0||market.enabled||targets.some(t=>current.white[t.key].offers.some(o=>o.unit!=='exalted')))
    set(current)
    if(!pending.length&&!needRates){
      report(finish?'无需补查，已导出':'无需补查')
      finish?.(combine(data,current))
      return
    }
    const controller=new AbortController(),{signal}=controller
    active.current=controller
    prepare(!finish)
    reserve(true)
    let message=''
    try{
      report('正在核对市集连接与缓存…')
      if(needRates){
        current={...current,rates:await readExchange(signal)}
        if(signal.aborted)return
        set(current)
      }
      if(pending.length&&!(await tradeRequest({action:'status'},signal)).connected)
        throw Error('市集未连接')
      for(const t of pending){
        if(signal.aborted)return
        if(freshWhite(current.white[t.key],t,league,Date.now(),prefs.cacheHours))continue
        report('正在查 '+t.base.name+' · 物等 ≥ '+t.minLevel)
        const body={action:'whiteBase',league,base:t.base.name,minLevel:t.minLevel}
        // An interrupted background unique request may still be releasing the server lock.
        const p=await tradeRequest<WhitePrices>(body,signal).catch(async e=>{
          if(signal.aborted||!(e instanceof MarketFailure)||![409,429].includes(e.status))throw e
          const seconds=e.status===409?1:e.retryAfter||Number(e.message.match(/(\d+) 秒/)?.[1])||60
          if(seconds>90)throw e
          report('市集'+(e.status===429?'限流':'正忙')+'，'+seconds+' 秒后重试 '+t.base.name)
          await waitForMarket(seconds,signal)
          signal.throwIfAborted()
          report('正在重试 '+t.base.name)
          return tradeRequest<WhitePrices>(body,signal)
        })
        if(signal.aborted)return
        if(!freshWhite(p,t,league,Date.now()))throw Error('市集返回的白底样本无效')
        current={...read(league,{...current.white,[t.key]:p}),rates:current.rates}
        set(current)
        try{
          addCache(archive,league,{white:current.white,rates:current.rates})
          localStorage.setItem(cacheKey(league),JSON.stringify(current.white))
          fail(false)
        }catch{fail(true)}
      }
    }catch(e){
      if(signal.aborted)return
      message=e instanceof MarketFailure&&e.status===400?'请核对交易区并重启新版服务':e instanceof Error?e.message:'行情不可用'
    }finally{
      if(active.current===controller){
        active.current=null
        prepare(false)
        reserve(false)
      }
    }
    if(signal.aborted)return
    if(finish){
      report(message?message+' · 已用有效报价导出，其余沿用原规则':pending.length?'已补查并导出':'全部命中缓存，已导出')
      finish(combine(data,current))
    }else report(message?message+' · 已保留查价进度':'查价完成，可直接导出')
  }
  return {snapshot,run,cancel,status,failed,preparing}
}

export function WhitePanel({market,prefs,change,filter,job,supplement,skip,simulate}:{
  market:Market,prefs:WhitePrefs,change:(v:Partial<WhitePrefs>)=>void,filter:Filter,
  job:ReturnType<typeof useWhiteExport>,supplement:()=>void,skip:()=>void,simulate:(d:Drop)=>void
}){
  const {region,exporting}=market
  const rows=filter.whites,checked=rows.filter(r=>r.at).length,stopped=rows.filter(r=>r.stopped).length
  const remaining=rows.filter(r=>!r.at&&!r.stopped).length
  const latest=Math.max(0,...rows.map(r=>r.at??0))
  const [term,search]=useState('')
  const price=(key:'high'|'top'|'stopBelow',name:string)=><label>{name} {key==='stopBelow'?'<':'≥'}
    <input type="number" aria-label={'白底'+name+'门槛'} disabled={exporting} min={key==='top'?prefs.high:key==='stopBelow'?0:0.01} step="any"
      key={prefs[key]} defaultValue={prefs[key]} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onBlur={e=>{
        const n=e.currentTarget.valueAsNumber
        if(Number.isFinite(n)&&n>=(key==='top'?prefs.high:key==='stopBelow'?0:0.01))change({[key]:n})
        else e.currentTarget.value=String(prefs[key])
      }}/> E</label>
  return <section className="filterToolbar lootPrices">
    <div>
      <label><input type="checkbox" checked={prefs.enabled} disabled={exporting}
        onChange={e=>change({enabled:e.target.checked})}/>白底后台查价</label>
      {!localService?<small>离线版使用有效缓存和参考分组，查价请在本机服务中导出。</small>:prefs.enabled&&<>
        <select aria-label="白底行情交易区" disabled={exporting} value={region.league} onChange={e=>region.choose(e.target.value)}>
          {!region.leagues.includes(region.league)&&<option>{region.league}</option>}
          {region.leagues.map(l=><option key={l}>{l}</option>)}
        </select>
        {price('high','重点')}{price('top','高价')}{price('stopBelow','停查')}
        <label><input type="checkbox" checked={prefs.watchOnly} disabled={exporting}
          onChange={e=>change({watchOnly:e.target.checked})}/>只查手动关注</label>
        <label>缓存<select aria-label="白底缓存时长" disabled={exporting} value={prefs.cacheHours}
          onChange={e=>change({cacheHours:Number(e.target.value) as WhitePrefs['cacheHours']})}>
          {whiteCacheHours.map(n=><option value={n} key={n}>{n} 小时</option>)}
        </select></label>
        <small role="status">已查 {checked}/{rows.length} · 重点 {rows.filter(r=>r.tier===1).length} · 高价 {rows.filter(r=>r.tier===2).length}
          {stopped>0&&' · 低价停查 '+stopped+' 项'}
          {!rows.length?' · 请先关注装备基底':remaining?' · 待查 '+remaining+' 项':' · 无需补查'}
          {latest>0&&' · 最近 '+beijing.format(latest)+' 北京时间'}
          {' · '+market.status}{market.failed&&' · 缓存写入失败'}
          {job.status&&' · '+job.status}</small>
        {exporting?<><button onClick={skip}>用已查结果导出</button><button onClick={job.cancel}>{job.preparing?'停止查价':'取消导出'}</button></>:
          remaining>0&&<><button onClick={()=>job.run(filter.candidates)}>提前查价</button>
            <button onClick={supplement}>补查后导出</button></>}
      </>}
    </div>
    {prefs.enabled&&localService&&<details><summary>白底候选与挂牌价</summary>
      <small>按交易区、基底和最低物等复用缓存。优先查手动关注，缺失的先查，过期的从最早一项开始更新。提前查价只更新缓存，不下载文件。顶部直接导出有效缓存，缺价沿用原规则。切换方案或设置会停止手动查价，后台按最近一次设置更新。</small>
      <small>取近一天最低 10 条即时挂牌，排除带孔、有品质或特殊状态的装备。按 E 折算，同卖家留最低价。去异常后至少 3 位卖家才取中位数。只增强高价白底，低价或缺价沿用原规则。点选模拟掉落。</small>
      <small>可靠中位价低于停查线后，同区同物等档不再自动或手动补查。调低门槛可恢复，设为 0 关闭停查。过期价格不参与提示分级。</small>
      {job.failed&&<em>缓存写入失败，离开后需重新查价。</em>}
      <input type="search" aria-label="搜索白底行情" placeholder="搜索白底" value={term} onChange={e=>search(e.target.value)}/>
      <div className="uniqueRows">{rows.filter(r=>(r.base.name+' '+r.base.en).toLowerCase().includes(term.trim().toLowerCase())).map(r=>
        <button key={r.key} onClick={()=>simulate(baseDrop(r.base,'普通',Math.max(r.minLevel,r.base.level)))}>
          <b>{r.base.name} · 物等 ≥ {r.minLevel}</b>
          <span>{r.price!=null&&Number(r.price.toFixed(2))+' E · '}{r.reason||(r.tier===2?'高价':'重点')}</span>
          {r.at&&<small>{r.count} 位卖家 · {beijing.format(r.at)} 北京时间</small>}
        </button>)}</div>
    </details>}
  </section>
}
