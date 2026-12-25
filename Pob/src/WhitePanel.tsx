import {usePreferences} from './usePreferences'
import {addCache} from './portableMarket'
import {useLayoutEffect,useMemo,useRef,useState} from 'react'
import {localService} from './runtime'
import {MarketFailure,tradeRequest,waitForMarket} from './tradeAuto'
import {validLeague} from './tradeSearch'
import {hour,rateLeague,readExchange,type Exchange} from './tradeRates'
import {freshWhite,whiteStopped,whiteKey,whiteLevel,whiteBases,whiteQueue,type WhitePrices,type WhiteBook,type WhitePrefs,type WhiteTarget} from './whiteFilter'
import type {MarketData} from './uniqueFilter'
import type {useUniqueMarket} from './UniquePanel'
import {filterBases,type FilterBase} from './filterBuild'
import {craftTier} from './baseTiers'
import {chanceCatalog,chanceTarget,lowerWhite,gradeWhites,whiteBasis} from './whiteFilter'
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
    if(base&&Number.isInteger(p.minLevel)&&p.minLevel>=1&&p.minLevel<=100&&key===whiteKey(base,p)&&
      p.at<=now&&(now-p.at<7*24*hour||whiteStopped(p,{base,minLevel:p.minLevel,lower:p.lower},league,now,Infinity))&&p.at>(white[key]?.at??0)&&
      freshWhite(p,{base,minLevel:p.minLevel,lower:p.lower},league,p.at))white[key]=p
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
  const [forChance,markChance]=useState(false)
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
    markChance(targets[0]?.minLevel===1&&!targets[0].lower)
    if(!localService||!window.fetch||!targets.length){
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
        const chance=t.minLevel===1&&!t.lower
        report('正在查 '+t.base.name+(chance?' · 机会石白装':' · '+whiteLevel(t)))
        const body={action:'whiteBase',league,base:t.base.name,minLevel:t.minLevel,...t.lower&&{lower:true},...chance&&{chance:true}}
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
  return {snapshot,run,cancel,status,failed,preparing,forChance,busy:market.exporting}
}

export function WhiteRegion({market}:{market:Market}){
  const {region,exporting}=market
  return <select aria-label="过滤器交易区" disabled={exporting} value={region.league} onChange={e=>region.choose(e.target.value)}>
    {!region.leagues.includes(region.league)&&<option>{region.league}</option>}
    {region.leagues.map(l=><option key={l}>{l}</option>)}
  </select>
}

function PendingQuote({reason}:{reason:string}){
  return <span className="pendingPrice">◆ 暂无估价{reason&&reason!=='待查'&&' · '+reason}</span>
}

export function FloorQuote({filter,base,level,job}:{filter:Filter,base:FilterBase,level:number,job:ReturnType<typeof useWhiteExport>}){
  const t=lowerWhite(base,level)
  const r=filter.floors.find(q=>q.base.en===base.en&&q.minLevel===level)
  const prior=!r?.price&&filter.floors.find(q=>q.base.en===base.en&&q.price!=null&&q.minLevel<level)
  const range=r?.observed&&(r.observed[0]===r.observed[1]?r.observed[0]:r.observed.join('–'))
  return <>
    {r?.price!=null?<span title={whiteBasis(r)+'，挂牌中位数 '+Number(r.median!.toFixed(2))+' E'}>
      估价 {Number(r.price.toFixed(2))} E · 最低挂价 {Number(r.lowest!.toFixed(2))} E · {r.below?r.reason:r.tier+' 档'}
      {r.cappedBy&&' · 按 ≥ '+r.cappedBy+' 封顶'}</span>:
      r?.stopped?<span>{r.reason}</span>:<PendingQuote reason={r?.hint??(r?.at?r.reason:prior?'已知 ≥ '+prior.minLevel+' 估价 '+Number(prior.price!.toFixed(2))+' E':'暂无报价')}/>}
    {r?.at&&<small>{range&&'挂牌物等 '+range+' · '}{r.count} 位可比卖家 · {beijing.format(r.at)} 北京时间</small>}
    {localService&&t&&!r?.at&&!r?.stopped&&<button disabled={job.busy}
      onClick={()=>job.run([t])}>查物等 ≥ {level}</button>}
  </>
}

export function ChancePanel({filter,prefs,simulate,market,job}:{
  filter:Filter,prefs:WhitePrefs,simulate:(d:Drop)=>void,market:Market,job:ReturnType<typeof useWhiteExport>
}){
  const [term,search]=useState('')
  const {rows,orb}=filter.chance
  const needle=term.trim().toLowerCase()
  const matched=needle?chanceCatalog.filter(r=>[r.base.name,r.base.en,...r.names].join(' ').toLowerCase().includes(needle)):rows.filter(r=>!r.skip)
  const prices=new Map(gradeWhites(matched.map(r=>chanceTarget(r.base)),prefs,job.snapshot).map(q=>[q.base.en,q]))
  const skipped=rows.filter(r=>r.skip).length
  return <div className="lootPrices chancePrices">
    <div>
      <input type="search" aria-label="搜索机会石白装" placeholder="输入白装底子或同底传奇名称" value={term} onChange={e=>search(e.target.value)}/>
      <small>只查普通白装，不限物等。{orb&&'机会石 '+Number(orb.buy.toFixed(2))+' E / 颗。'}{skipped>0&&'已跳过 '+skipped+' 种无法覆盖单颗成本的底子。'}</small>
      {market.exporting&&job.forChance&&<button onClick={job.cancel}>停止查价</button>}
      {job.forChance&&job.status&&<small role="status">{job.status}</small>}
    </div>
    <div className="uniqueRows">{matched.map(({base,names})=>{
      const q=prices.get(base.en)!
      const ref=rows.find(r=>r.base.en===base.en)
      return <div className="craftSearchRow" key={base.en}>
        <button onClick={()=>simulate(baseDrop(base,'普通',base.level))}>
          <b>{base.name}</b><span>{names.join('、')}</span>
          <small>{ref?.skip?'低于一颗机会石成本 · ':!ref?'仅供查询 · ':''}
            {q.price!=null?'白装 '+Number(q.price.toFixed(2))+' E · '+q.count+' 位卖家 · '+(q.below?'低于通用门槛':'达标'):
              q.stopped?q.reason:!ref||ref.skip?'暂无报价':<PendingQuote reason={q.reason}/>}</small>
        </button>
        {localService&&!q.at&&!q.stopped&&<button disabled={market.exporting} onClick={()=>job.run([chanceTarget(base)])}>查白装</button>}
      </div>
    })}{!matched.length&&<small>{needle?'没有匹配的同底传奇。':'暂无需要自动查价的白装。'}</small>}</div>
  </div>
}

export function WhitePanel({market,prefs,change,filter,job,supplement,skip,simulate,watch}:{
  market:Market,prefs:WhitePrefs,change:(v:Partial<WhitePrefs>)=>void,filter:Filter,
  watch:(base:FilterBase)=>void,
  job:ReturnType<typeof useWhiteExport>,supplement:()=>void,skip:()=>void,simulate:(d:Drop)=>void
}){
  const {exporting}=market
  const rows=filter.whites,checked=rows.filter(r=>r.at).length,stopped=rows.filter(r=>r.stopped).length
  const remaining=rows.filter(r=>!r.at&&!r.stopped).length
  const latest=Math.max(0,...rows.map(r=>r.at??0))
  const [term,search]=useState('')
  const normalized=term.normalize('NFKC').trim().toLowerCase()
  const number=normalized.match(/(?:物等|物品等级|ilvl)?\s*(\d{1,3})\s*级?/)
  const level=number?Number(number[1]):undefined
  const keyword=number?normalized.replace(number[0],'').trim():normalized
  const terms=keyword.split(/\s+/)
  const matches=(b:FilterBase)=>terms.every(t=>[b.name,b.en,b.category,b.kind].join(' ').toLowerCase().includes(t))
  const active=new Set([...rows,...filter.floors.filter(r=>!r.lower)].map(r=>r.base.en))
  const listed=rows.filter(r=>matches(r.base)&&(level==null||level>=r.minLevel))
  const other=keyword?filterBases.filter(b=>matches(b)&&!active.has(b.en)&&craftTier(b)&&(level==null||level>=filter.craftLevel(b))):[]
  const lower=filter.floors.filter(q=>matches(q.base)&&(level==null||q.minLevel===level||!q.lower&&level>=q.minLevel)&&
    (keyword||level!=null||q.at&&!q.excluded&&(q.price!=null||q.pending))).map(({base,minLevel})=>({base,minLevel}))
  if(level!=null&&keyword){
    const found=new Set(lower.map(r=>r.base.en))
    for(const base of whiteBases.values())if(!found.has(base.en)&&matches(base)&&lowerWhite(base,level))lower.push({base,minLevel:level})
  }
  return <div className="lootPrices craftPrices">
    <div>
      <input type="search" aria-label="搜索白底行情" placeholder="搜基底，可带物等，如 巨型护手 79" value={term} onChange={e=>search(e.target.value)}/>
      <label><input type="checkbox" checked={prefs.enabled} disabled={exporting}
        onChange={e=>change({enabled:e.target.checked})}/>白底后台查价</label>
      {!localService?<small>离线版使用有效缓存和参考分组，查价请在本机服务中导出。</small>:prefs.enabled&&<>
        <label><input type="checkbox" checked={prefs.watchOnly} disabled={exporting}
          onChange={e=>change({watchOnly:e.target.checked})}/>只查手动关注</label>
        <small role="status">已查 {checked}/{rows.length}
          {stopped>0&&' · 低价停查 '+stopped+' 项'}
          {!rows.length?' · 请先关注装备基底':remaining?' · 待查 '+remaining+' 项':' · 无需补查'}
          {latest>0&&' · 最近 '+beijing.format(latest)+' 北京时间'}
          {' · '+market.status}{market.failed&&' · 缓存写入失败'}
          {!job.forChance&&job.status&&' · '+job.status}</small>
        {exporting?!job.forChance&&<><button onClick={skip}>用已查结果导出</button><button onClick={job.cancel}>{job.preparing?'停止查价':'取消导出'}</button></>:
          remaining>0&&<><button onClick={()=>job.run(filter.candidates)}>提前查价</button>
            <button onClick={supplement}>补查后导出</button></>}
      </>}
      {localService&&!prefs.enabled&&!job.forChance&&job.status&&<small role="status">{job.status}</small>}
      {localService&&!prefs.enabled&&job.preparing&&!job.forChance&&<button onClick={job.cancel}>停止查价</button>}
    </div>
    <small>按物等下限查白装。至少 3 位卖家，取中位数和第三低价中较低者，再用更高物等的估价封顶。点名称模拟掉落。</small>
    {job.failed&&<em>缓存写入失败，离开后需重新查价。</em>}
      <div className="uniqueRows">
        {lower.map(({base,minLevel})=><div className="floorQuote" key={base.en+'@>='+minLevel}>
          <button disabled={exporting} onClick={()=>simulate(baseDrop(base,'普通',minLevel))}><b>{base.name} · 物等 ≥ {minLevel}</b></button>
          <FloorQuote filter={filter} base={base} level={minLevel} job={job}/>
        </div>)}
        {listed.map(r=>
        <button key={r.key} onClick={()=>simulate(baseDrop(r.base,'普通',Math.max(r.minLevel,r.base.level)))}>
          <b>{r.base.name} · 物等 ≥ {r.minLevel}</b>
          {r.style.unpriced&&!r.excluded?<PendingQuote reason={r.reason}/>:
            <span title={whiteBasis(r)}>{r.price!=null&&'估价 '+Number(r.price.toFixed(2))+' E · '}{r.reason||r.tier+' 档'}</span>}
          {r.at&&<small>{r.count} 位卖家 · {beijing.format(r.at)} 北京时间</small>}
        </button>)}
        {other.map(b=><div className="craftSearchRow" key={b.en}>
          <button onClick={()=>simulate(baseDrop(b,'普通',filter.craftLevel(b)))}>
            <b>{b.name} · 物等 ≥ {filter.craftLevel(b)}</b>
            <small>{!whiteBases.has(b.name)?'基底名称有歧义，不自动查价':prefs.enabled?'未加入查价':'已关闭白底查价'}</small>
          </button>
          <button aria-pressed={filter.watched.includes(b)} onClick={()=>watch(b)}>{filter.watched.includes(b)?'取消关注':'＋ 关注'}</button>
        </div>)}
        {!listed.length&&!other.length&&!lower.length&&<small>暂无匹配的做装基底。</small>}
      </div>
  </div>
}
