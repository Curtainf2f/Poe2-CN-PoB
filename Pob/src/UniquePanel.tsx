import {addCache,mergeCache} from './portableMarket'
import {usePreferences} from './usePreferences'
import {useEffect,useMemo,useRef,useState} from 'react'
import {localService} from './runtime'
import {useLeagues} from './useLeagues'
import {tradeRequest} from './tradeAuto'
import {followFeed} from './rateUpdates'
import {rateLeague,readExchange,type Exchange} from './tradeRates'
import {filterPricePath,type FilterPrices} from './filterPrices'
import {uniqueChecks} from './uniqueChecks'
import {uniqueEstimate,validUnique,filterRates,filterRateLabel,beijingRateTime,type Prices,type MarketData,type Limits} from './uniqueFilter'
import type {Filter} from './itemFilter'
import {styles,labelBackground} from './filterRules'
import {categoryStyle} from './filterHighlights'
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
      if(data.league!==league||!data.prices||!Number.isFinite(data.nextUpdate))throw Error()
      return data
    },data=>{update(data);note(data.warning?data.warning+'，沿用已有报价':'')},()=>note('行情服务暂不可用，沿用已有报价')):undefined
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
    if(!localService){report('离线版使用上次报价和参考分组');return}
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
            if(validUnique(p,league,p.base,now)&&p.at>=(quotes[en]?.at??0))quotes[en]=p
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
  const cached=prefs.automatic&&Object.values(snapshot.quotes).some(p=>validUnique(p,league,p.base,snapshot.now))
  return {region,valid,configure,forExport,enabled:enabled||cached,data:snapshot,status,priceStatus,failed,paused,pause,retry:()=>restart(n=>n+1),exporting,reserve}
}

const markerColors:Record<string,[string,string]>={
  Cyan:['青色','#3ff4f5'],Yellow:['黄色','#ffeb56'],Pink:['粉色','#ff8ccb']
}
const utilityExamples=[
  ['top','重点材料','参考分组中优先保留的站外材料。'],
  ['pin','T16 引路石','高阶引路石、手动关注、额外插槽和超品质装备等。'],
  ['special','腐化引路石','特殊状态、终局引路石和赛季道具等。'],
  ['supply','2,000 金币','达到门槛的大堆金币、高阶未鉴定装备和稀有珠宝等。'],
  ['weapon','目标武器','方案需要的武器、副手或指定目标基底。'],
  ['gap','补抗性基底','用于补足属性或抗性的换装候选。'],
  ['armour','防具基底','防具、药剂升级和部分做装候选。'],
  ['gem','任务物品','任务物品、普通引路石、珠宝和遗物等。'],
  ['currency','常规通货','未按行情分档、由通货或材料规则保留的物品。'],
  ['rare','过渡稀有装备','开荒或初入异界时保留的过渡黄装。'],
  ['subdued','回收插槽装备','可回收的插槽、品质装备和低优先级材料。']
] as const

export function UtilityLegend({filter}:{filter:Filter}){
  const used=new Set(filter.rules.filter(r=>!r.hide).map(r=>r.style))
  return <details className="utilityLegend">
    <summary>非估价掉落预览 <small>任务、换装、特殊保留和回收</small></summary>
    <p>非估价掉落使用透明底，字色和边框区分用途。宝石和门票可在上方单独设置。米白底白菱形表示等待估价，另见「掉落样式与音效」。</p>
    <small>实际效果可在模拟掉落中查看。未标注光柱或音效时，过滤器不额外添加该效果。</small>
    <div className="utilityGrid">
      {utilityExamples.map(([key,label,description])=>{
        const style=styles[key]
        const [size,color,shape]=style.icon?.split(' ')??[]
        return <div key={key} data-style={key}>
          <div className="utilitySample">
            {shape&&<span aria-hidden="true" style={{color:markerColors[color][1],fontSize:22-Number(size)*4}}>{shape==='Square'?'■':'✚'}</span>}
            <span className="dropLabel" style={{background:labelBackground(style),color:'rgb('+style.text+')',borderColor:'rgb('+style.border+')',fontSize:style.size*.4}}>{label}</span>
          </div>
          <div>{description}</div>
          <small>{shape?markerColors[color][0]+['大','中','小'][Number(size)]+(shape==='Square'?'方块':'十字'):'无地图标记'}
            {style.beam&&' · '+markerColors[style.beam.split(' ')[0]][0]+'短光柱'}{style.sound&&(filter.sound?' · 音效 '+style.sound:' · 提示音已关闭')}
            {!used.has(style)&&' · 当前方案未使用'}
          </small>
        </div>
      })}
    </div>
  </details>
}

function LayerPreview({prefs,sound}:{prefs:Limits,sound:boolean}){
  const [tier,setTier]=useState<typeof soundBands[number]>('B')
  const value=dropStyle(tier,prefs)
  return <div className="layerPreview">
    <label>同档对照 <select aria-label="叠加预览档位" value={tier} onChange={e=>setTier(e.target.value as typeof tier)}>
      {soundBands.map(t=><option key={t} value={t}>{bandLabel(t)}</option>)}
    </select></label>
    {(['门票','辅助宝石','通货','碎片','镶嵌物','材料','传奇','做装白底','机会石白装'] as const).map(category=>{
      const s=categoryStyle(value,category)
      return <span key={category} className="dropLabel" style={{color:'rgb('+s.text+')',borderColor:'rgb('+s.border+')',background:labelBackground(s),fontSize:s.size*.4}}>{category}</span>
    })}
    <small>同档共用背景、地图标记、光柱和音效（{sound&&value.sound?'音效 '+value.sound:'静音'}）。边框区分类别，字色随背景明暗调整。</small>
  </div>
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
      return <span key={t} className="bandKey dropLabel" style={{color:'rgb('+style.text+')',background:labelBackground(style),borderColor:'rgb('+style.border+')'}}>
        {t==='未知'?'◆ 暂无估价':t+(cut?' ≥ '+prefs[cut[0]]+cut[1]:' < '+prefs.c+'E')}
      </span>
    })}</small></summary>
    <div className="uniqueLevels">
      {soundBands.map(t=>{
        const style=dropStyle(t,prefs)
        const label=t==='未知'?bandLabel(t):t+' 档'
        const [k,unit]=t==='未知'||t==='D'?[]:thresholds[t]
        return <div key={t}>
          <b className="dropLabel" style={{background:labelBackground(style),color:'rgb('+style.text+')',borderColor:'rgb('+style.border+')',fontSize:style.size*.39}}>{label}</b>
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
    <small>按实际掉落总价分档，每档由暗到亮分四级。预览条越长，越接近下一档。分档不影响隐藏。</small>
    <LayerPreview prefs={prefs} sound={sound}/>
    <small className="filterRateNote">poecurrency.top · {filterRateLabel(data)}
      {localService&&data.league===rateLeague?next&&next>data.now?' · 下次核对 '+beijingRateTime(next):' · 正在核对汇率':' · 使用上次报价'}。导出文件需重新生成才能更新。</small>
    {invalid&&<em>请按 SS ≥ S ≥ A ≥ B ≥ C 设置起价。暂用默认分档。</em>}
  </details>
}

function SpecialQuotes({data}:{data:MarketData}){
  const [busy,setBusy]=useState(false)
  const [results,setResults]=useState<Record<number,string>>({})
  async function check(index:number){
    setBusy(true)
    try{
      const result=await tradeRequest<Pick<Prices,'offers'|'complete'>>({action:'uniqueCheck',league:data.league,index})
      const {variants:[v]}=uniqueEstimate({...result,at:Date.now()},[uniqueChecks[index].name],filterRates(data).scale)
      const units:Record<string,string>={exalted:'E',regal:'富豪石',divine:'D',chaos:'C'}
      const first=result.offers[0]
      const low=first?' · 首条 '+first.amount+' '+(units[first.unit]??first.unit):''
      const text=(v.native??(v.price?Number(v.price.toFixed(2))+' E':'暂无可靠报价'))+low+' · '+v.count+' 位卖家'+(result.complete?'':' · 样本不全')
      setResults(old=>({...old,[index]:text}))
    }catch(e){setResults(old=>({...old,[index]:e instanceof Error?e.message:'查询失败'}))}
    finally{setBusy(false)}
  }
  return <details><summary>高数值与腐化成品比价</summary>
    <small>逐项查询当前交易区的即时挂牌。只核对所列条件，不计入普通底价。减少 5 名单列比价，包围仍至少需要 1 名敌人。</small>
    {uniqueChecks.map((q,i)=><div key={i}><button disabled={busy||!localService||!data.league} onClick={()=>check(i)}>{q.name} · {q.label}</button> {results[i]}</div>)}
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
        <b>{r.hide?'隐藏':bandLabel(r.tier)} · {r.base.name}</b><span>{r.variants.map(v=>v.name+' '+(v.native??(v.price?Number(v.price.toFixed(2))+' E':'待核价'))+(r.names.length>1?'（'+v.count+' 位）':'')).join('、')}</span>
        <small>{r.count} 位卖家 · {r.at&&beijingRateTime(r.at)+' 北京时间 · '}{r.stopped?'已停查 · ':r.due&&r.at?'待更新 · ':''}{r.reason}</small>
      </button>)}{!shown.length&&<small>暂无匹配底子</small>}</div>
      <small>未腐化普通款按名称分别取最低 10 条，每位卖家取最低价。剔除异常后至少 3 位卖家，取中位数且不超过第三低价。同底按较贵款提示。点击名称模拟掉落。</small>
      <SpecialQuotes key={market.data.league} data={market.data}/>
    </>}
  </div>
}
