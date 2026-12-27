import {useOption,usePreferences} from './usePreferences'
import {addCache,cachedQuote} from './portableMarket'
import {useEffect,useMemo,useRef,useState} from 'react'
import type {Item,Slot} from './equipment'
import type {Library} from './plans'
import {priceDraft,removalGaps,type Draft} from './priceDraft'
import {QueryTemplates,useTradeLink} from './QueryTemplates'
import {localService} from './runtime'
import {MarketFailure,tradeRequest} from './tradeAuto'
import {validLeague} from './tradeSearch'
import {useLeagues} from './useLeagues'
import {marketURL,lifetime,type priceGroups} from './valuation'
import {readCandidate} from './rating'

type Quote={league:string,queryId?:string,relaxed:boolean,total:number,requested:number,collected:number,cached?:boolean,
  floor?:{price:number,queryId:string,requested:number}|{error:string}|null,
  groups:(ReturnType<typeof priceGroups>[number]&{unit:string,byListing:number,samples:{price:number,at:number}[]})[],
  excluded:Record<string,number>}
type State={key:string,strict?:Quote,loose?:Quote,error?:string,pending?:boolean}
const fmt=(n:number)=>Number(n.toPrecision(5))
const date=(n:number)=>new Date(n).toLocaleString('zh-CN')
export function useOnlinePrice(item?:Item){
  const parsed=useMemo(()=>{
    if(!item)return {}
    try{return {draft:priceDraft(item)}}catch(e){return {error:(e as Error).message}}
  },[item])
  const [fill,mode]=useOption('valuation','fill',false)
  const region=useLeagues(!!parsed.draft)
  const {league,online}=region
  const [auto,toggle]=useState(false)
  const key=JSON.stringify(parsed.draft?.normal?[league,item?.raw,'minLevel']:[league,item?.raw])
  const {archive}=usePreferences()
  function restore():State{
    const cache=archive[league]
    return {key,strict:cachedQuote(cache,key,league,false),loose:cachedQuote(cache,key,league,true)}
  }
  const [state,set]=useState<State>(restore)
  const current=state.key===key?state:{key}
  const ctrl=useRef<AbortController|null>(null)
  const reason=!localService?'离线或静态版可打开查询链接，在线取样请启动本机服务。':
    !validLeague(league)||online&&!online.includes(league)?'请重新选择国服交易区。':parsed.draft?.blocked
  function stop(){
    ctrl.current?.abort()
    ctrl.current=null
  }
  async function request(relaxed=false){
    if(!parsed.draft||!item||reason||ctrl.current)return
    const controller=ctrl.current=new AbortController()
    const base={key,strict:relaxed?current.strict:undefined}
    set({...base,pending:true})
    try{
      const result=await tradeRequest<Quote>({action:'quote',league,raw:item.raw,relaxed},controller.signal)
      if(controller.signal.aborted)return
      if(result.league!==league||result.relaxed!==relaxed||!Array.isArray(result.groups))throw Error()
      addCache(archive,league,{online:{[JSON.stringify([key,relaxed])]:result}})
      set({...base,[relaxed?'loose':'strict']:result})
    }catch(e){
      if(!controller.signal.aborted)set({...base,error:e instanceof MarketFailure?
        e.status===400?'估价条件未被接受，请核对装备并确认已重启新版服务。':e.message:'未能读取市集，请检查本机服务与网络。'})
    }finally{if(ctrl.current===controller)ctrl.current=null}
  }
  useEffect(()=>{
    set(prev=>prev.key===key?{...prev,pending:false}:restore())
    const timer=auto&&!reason&&parsed.draft&&(!fill||parsed.draft.unique||parsed.draft.baseFilter||parsed.draft.category==='jewel')?setTimeout(()=>request(),650):undefined
    return ()=>{clearTimeout(timer);stop()}
  },[key,auto,reason,fill])
  useEffect(()=>{
    const times=[current.strict,current.loose].flatMap(q=>q?.groups.flatMap(g=>g.samples.map(s=>s.at))??[])
    if(!times.length)return
    const timer=setTimeout(()=>set({key,error:'有挂牌已超过 48 小时，请重新取样。'}),
      Math.max(1,Math.min(...times)+lifetime-Date.now()))
    return ()=>clearTimeout(timer)
  },[key,current.strict,current.loose])
  const summary=current.strict?.groups.flatMap(g=>g.estimate?[fmt(g.estimate.median)+' '+g.currency+'（'+g.count+' 条）']:[]).join(' · ')
  return {region,auto,toggle,fill,mode,request,reason,current,summary,cancel:()=>{stop();set({...current,pending:false,error:'查询已停止。'})},...parsed}
}

function QuoteResult({quote:q}:{quote:Quote}){
  return <div className="estimate">
    {q.floor&&'error' in q.floor&&<small>{q.floor.error}</small>}
    {q.floor&&'price' in q.floor&&<div><strong>同名不限词条参考最低 {q.floor.price} 崇高石</strong>
      <small>按崇高石标价取前 {q.floor.requested} 条，核对已鉴定同基底，不限品质、腐化和词缀。满值、超限和特定瓦词请看严格样本。</small>
      <a target="_blank" rel="noreferrer" href={marketURL+encodeURIComponent(q.league)+'/'+q.floor.queryId}>查看低价挂牌 ↗</a></div>}
    {q.floor===null&&<small>本次未找到已鉴定的同名崇高石即时挂牌。</small>}
    <b>{q.relaxed?'放宽样本':'严格样本'} · {q.league}</b>
    <small>按标价升序读取 {q.requested} / {q.total} 条 · {q.cached?'缓存于':'采集于'} {date(q.collected)}</small>
    {!q.groups.length&&<em>{q.total?'没有可比的近期挂牌':'未搜到挂牌'}</em>}
    {q.groups.map(g=><div key={g.unit}>
      {g.estimate?<><strong>{fmt(g.estimate.median)} {g.currency}</strong>
        <small>中间 50% · {fmt(g.estimate.low)} – {fmt(g.estimate.high)} {g.currency}</small></>:
        <em>{g.currency} · {g.noisy?'报价分散，请复查':'有效挂牌不足 3 条'}</em>}
      <small>有效 {g.count} 条 · {g.byListing?g.byListing+' 条缺卖家，仅按挂牌去重':'同卖家保留最低价'}</small>
      <details><summary>核对挂牌时间和价格</summary>
        {g.samples.map((s,i)=><small key={i}>{date(s.at)} · {s.price} {g.currency}</small>)}
      </details>
    </div>)}
    {Object.entries(q.excluded).map(([reason,n])=><small key={reason}>排除 {n} · {reason}</small>)}
    {q.queryId&&<a target="_blank" rel="noreferrer" href={marketURL+encodeURIComponent(q.league)+'/'+q.queryId}>查看本轮市集 ↗</a>}
  </div>
}
type Offers={offers:{raw:string,price:number}[],total:number,requested:number,queryId?:string}
function UniqueOffers({item,league,busy}:{item:Item,league:string,busy?:boolean}){
  const [budget,setBudget]=useOption('valuation','budget','25'),[result,setResult]=useState<Offers>()
  const [pending,setPending]=useState(false),[error,setError]=useState('')
  const [order,sort]=useOption('valuation','order','价格'),[copied,copy]=useState('')
  const ctrl=useRef<AbortController|null>(null)
  useEffect(()=>()=>ctrl.current?.abort(),[])
  async function search(){
    if(ctrl.current)return
    const c=ctrl.current=new AbortController()
    setPending(true);setError('');setResult(undefined);copy('')
    try{
      const data=await tradeRequest<Offers>({action:'uniqueOffers',league,raw:item.raw,budget:Number(budget)},c.signal)
      if(!c.signal.aborted)setResult(data)
    }catch(e){
      if(!c.signal.aborted)setError(e instanceof MarketFailure?e.message:'未能读取同名挂牌。')
    }finally{ctrl.current=null;setPending(false)}
  }
  const rows=useMemo(()=>result?.offers.map(o=>{
    const parsed=readCandidate(o.raw)
    const values=new Map<string,number>()
    if(parsed?.attacksPerSecond)values.set('每秒攻击次数',parsed.attacksPerSecond)
    for(const m of parsed?.mods??[])for(const s of m.stats)
      if(s.label&&s.value!=null)values.set(s.label,(values.get(s.label)??0)+s.value)
    return {...o,values}
  })??[],[result])
  const keys=[...new Set(rows.flatMap(r=>[...r.values.keys()]))]
  const sorted=[...rows].sort((a,b)=>order==='价格'?a.price-b.price:
    (b.values.get(order)??-Infinity)-(a.values.get(order)??-Infinity)||
    (b.values.get('敏捷')??0)-(a.values.get('敏捷')??0)||a.price-b.price)
  return <details>
    <summary>按预算挑同名传奇</summary>
    <small>即时交易 · 按价格取前 60 条，不限等级、属性需求、品质和腐化。仅复制装备，不会购买。</small>
    <label>单件上限（崇高石）<input type="number" min="0" value={budget} disabled={pending}
      onChange={e=>{setBudget(e.target.value);setResult(undefined);sort('价格')}}/></label>
    <button disabled={!pending&&(busy||!(Number(budget)>0))} onClick={()=>pending?ctrl.current?.abort():search()}>
      {pending?'停止查询':'查询同名挂牌'}</button>
    {error&&<small role="alert">{error}</small>}
    {result&&<>
      <small>共 {result.total} 条，读取 {result.requested} 条，可比较 {rows.length} 件。</small>
      {result.queryId&&<a href={marketURL+encodeURIComponent(league)+'/'+result.queryId} target="_blank" rel="noreferrer">查看预算内挂牌 ↗</a>}
      {!!rows.length&&<label>排序<select value={order} onChange={e=>sort(e.target.value)}>
        <option value="价格">价格从低到高</option>
        {keys.map(k=><option key={k} value={k}>{k}从高到低</option>)}
      </select></label>}
      {sorted.map(({price,raw,values},i)=><details key={i+raw}>
        <summary>{price} 崇高石 · {[...values].map(([k,v])=>k+' '+fmt(v)).join(' · ')}{raw.includes('已腐化')?' · 已腐化':''}</summary>
        <textarea readOnly value={raw} aria-label="挂牌装备原文" rows={6} onFocus={e=>e.target.select()}/>
        <button onClick={async()=>{try{await navigator.clipboard.writeText(raw);copy(raw)}catch{setError('请选中装备原文复制。')}}}>
          {copied===raw?'已复制':'复制装备'}</button>
      </details>)}
    </>}
  </details>
}
function Rules({draft:d}:{draft:Draft}){
  return <details>
    <summary>核对条件 · {d.used.length} 条已映射{d.review.length?' · '+d.review.length+' 条待核对':''}</summary>
    {d.excludeSpeed&&<small>严格和放宽估价均排除带移速词缀的鞋子。</small>}
    {d.used.map(r=><small key={r.id} title={r.id}><b>{r.required?'必须':'可放宽'}{r.tier?' · T'+r.tier:''}</b>　{r.raw}
      <br/>{r.min}{r.max==null?' 以上':' – '+r.max} · {r.id}</small>)}
    {d.review.map((r,i)=><small key={i}>无法映射 · {r.tier?'T'+r.tier+' ':''}{r.raw} · {r.reason}</small>)}
    {d.dropped.map(r=><small key={r.id}>超出查询容量，已舍弃可选项 · {r.raw}</small>)}
    <small>按数值筛选。已知 T 阶区间时，同类查询下限不低于该阶下限。无法映射的词缀在本机复核。</small>
  </details>
}
type Props={item?:Item,slot?:Slot,library:Library,live:ReturnType<typeof useOnlinePrice>}
export function OnlinePrice({item,slot,library,live}:Props){
  const {region:{league,leagues,choose,online},auto,toggle,request,reason,current,cancel,draft,error}=live
  const {fill,mode}=live
  const gap=!!(fill&&slot&&draft&&!draft.unique&&!draft.baseFilter)
  const gaps=useMemo(()=>gap&&slot?removalGaps(library,slot):undefined,[library,gap,slot])
  const level=library.plans[library.active].skills?.level
  const active=gaps&&item?priceDraft(item,gaps,level):draft
  const url=useTradeLink(league,active?.query())
  const relaxed=useTradeLink(league,active?.optional.length?active.query(true):undefined)
  return <section className="onlinePrice">
    <nav><h2>国服在线估价</h2>{localService&&<a href="#trade">市集会话设置 ↗</a>}</nav>
    <div className="ratingPad">
      {item&&draft&&active?<><label>交易区<select aria-label="估价交易区" value={league} onChange={e=>choose(e.target.value)}>
        {!leagues.includes(league)&&<option>{league}</option>}
        {leagues.map(l=><option key={l}>{l}</option>)}
      </select></label>
      <small>{online?'已同步交易区':'沿用交易区快照'} · {item.rarity} · {draft.unique?item.name+' · ':''}{item.base}{draft.baseFilter&&(draft.normal?' · 物等 ≥ ':' · 物等 ')+item.itemLevel+' · 同孔数'}</small>
      {slot&&!draft.unique&&!draft.baseFilter&&<div className="quoteActions">
        <button aria-pressed={!gap} onClick={()=>mode(false)}>找同类挂牌</button>
        <button aria-pressed={gap} onClick={()=>mode(true)}>补角色缺口</button>
      </div>}
      {gaps?<small>卸下{slot}后，按需切换过路属性点再计算缺口。抗性按上限，其余按原面板。{level?'需求等级 ≤ '+level:'不限等级'}。
        {Object.entries(gaps).filter(([,v])=>v>0).map(([k,v])=>k+' 缺 '+v+(k.endsWith('抗性')?'%':'')).join(' · ')}
        <br/>仅生成补缺口链接，未出现在装备上的缺口需另补。</small>:
        <small>近 48 小时 · 同基底与状态 · 词缀数值相差 20% 以内。按价格从低到高取前 30 条，参考挂牌中位数，成交价可能不同。</small>}
      {draft.unique&&<small>严格样本核对孔数和腐化状态，正向数值不低于原物品，点伤逐端比较。附魔、固有和降低类数值须一致。{draft.checks.map(c=>c.label).join('、')}</small>}
      <Rules draft={active}/>
      {draft.unique&&localService&&validLeague(league)&&<UniqueOffers key={JSON.stringify([league,item.raw])} item={item} league={league} busy={current.pending}/>}
      <div className="quoteActions">
        {url?<a href={url} target="_blank" rel="noreferrer">{gap?'打开补缺口查询':'查看严格条件'} ↗</a>:<small>链接需浏览器支持 gzip</small>}
        {relaxed&&<a href={relaxed} target="_blank" rel="noreferrer">查看放宽条件 ↗</a>}
      </div>
      {!gap&&<>
        {draft.blocked&&<small>{draft.blocked}</small>}
        {reason&&reason!==draft.blocked&&<small>{reason}</small>}
        {!reason&&<>
          <div className="quoteActions">
            {current.pending?<button onClick={cancel}>停止取样</button>:
              <button className="primary" onClick={()=>request()}>获取国服挂牌</button>}
            <label><input type="checkbox" checked={auto} onChange={e=>toggle(e.target.checked)}/>自动补样</label>
          </div>
          <small>仅向市集发送筛选条件。自动补样只在本页更换物品或交易区时查严格条件。</small>
        </>}
        {current.pending&&<small role="status">正在查询国服挂牌…</small>}
        {current.error&&<em role="alert">{current.error}</em>}
        {current.strict&&<QuoteResult quote={current.strict}/>}
        {!reason&&current.strict&&!!draft.optional.length&&<>
          <small>可放宽 · {draft.optional.map(r=>r.raw).join('、')}</small>
          <button disabled={current.pending} onClick={()=>request(true)}>放宽次要条件并单独取样</button>
        </>}
        {current.loose&&<QuoteResult quote={current.loose}/>}
      </>}
      </>:<small>{error??'选择或粘贴装备后可查看同类挂牌。'}</small>}
      <QueryTemplates url={url}/>
    </div>
  </section>
}
