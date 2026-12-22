import {useEffect,useState} from 'react'
import {localService} from './runtime'
import {useLeagues} from './useLeagues'
import {MarketFailure,tradeRequest} from './tradeAuto'
import {rateLeague,readExchange} from './tradeRates'
import {fresh,tiers,uniqueBases,type Prices,type MarketData,type Limits} from './uniqueFilter'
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

export function useUniqueMarket(enabled:boolean){
  const region=useLeagues(enabled)
  const {league,online}=region
  const [data,set]=useState(()=>read(league))
  const [status,report]=useState('')
  const [paused,pause]=useState(false)
  const [retry,restart]=useState(0)
  const [failed,fail]=useState(false)
  const valid=!online||online.includes(league)
  useEffect(()=>{
    if(!enabled)return
    let current=read(league)
    set(previous=>paused&&previous.league===league?{...previous,now:Date.now()}:current)
    const controller=new AbortController(),{signal}=controller
    let timer:number
    const tick=window.setInterval(()=>set(d=>({...d,now:Date.now()})),30000)
    async function run(){
      if(!localService){report('离线版无法联网，请在本机服务中更新并导出。');return}
      if(!valid){report('请重新选择国服交易区');return}
      if(paused){report('已暂停');return}
      let delay=3000
      try{
        if(league===rateLeague&&(!current.rates||current.rates.nextUpdate<=Date.now())){
          const rates=await readExchange(signal)
          if(signal.aborted)return
          current={...current,rates,now:Date.now()}
          set(current)
        }
        const target=uniqueBases.find(({base})=>!fresh(current.quotes[base.en],league,base.name,Date.now()))
        if(!target){
          report('本轮已完成，每 6 小时更新')
          delay=30000
        }else{
          const {base}=target
          report('正在查询 '+base.name)
          const p=await tradeRequest<Prices>({action:'uniqueBase',league,base:base.name},signal)
          if(signal.aborted)return
          if(!fresh(p,league,base.name,Date.now()))throw Error('返回的行情无效')
          current={...current,now:Date.now(),quotes:{...current.quotes,[base.en]:p}}
          set(current)
          try{localStorage.setItem(cacheKey(league),JSON.stringify(current.quotes));fail(false)}catch{fail(true)}
        }
      }catch(e){
        if(signal.aborted)return
        const code=e instanceof MarketFailure?e.status:0
        if(code===401||code===403||code===404||code===400){
          report(code===400?'请重启本机服务并核对交易区。':e instanceof Error?e.message:'请检查市集连接')
          return
        }
        const message=e instanceof Error?e.message:'行情暂不可用'
        delay=code===429?Math.max(60,Number(message.match(/(\d+) 秒/)?.[1])||0)*1000:code===409?10000:60000
        report(message+' · '+delay/1000+' 秒后重试')
      }
      if(!signal.aborted)timer=window.setTimeout(run,delay)
    }
    void run()
    return ()=>{controller.abort();window.clearTimeout(timer);window.clearInterval(tick)}
  },[league,valid,enabled,paused,retry])
  return {region,data:data.league===league&&valid?data:read(''),status,failed,paused,pause,retry:()=>restart(n=>n+1)}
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
      <label><input type="checkbox" checked={prefs.enabled} onChange={e=>change({enabled:e.target.checked})}/>传奇价值过滤</label>
      {!prefs.enabled?<small>保留全部传奇。开启后在此页自动分批查询国服市集。</small>:<>
        <select aria-label="传奇行情交易区" value={region.league} onChange={e=>region.choose(e.target.value)}>
          {!region.leagues.includes(region.league)&&<option>{region.league}</option>}
          {region.leagues.map(l=><option key={l}>{l}</option>)}
        </select>
        <small>已查 {rows.filter(r=>r.known).length}/{rows.length} · {status} {latest>0&&' · 最近 '+new Date(latest).toLocaleTimeString()}</small>
        {localService&&<><button onClick={()=>pause(!paused)}>{paused?'继续更新':'暂停更新'}</button>
          {!paused&&<button onClick={market.retry}>重试</button>}</>}
      </>}
    </div>
    {prefs.enabled&&grades&&<>
      <div className="uniqueLevels">
        {([['S','s'],['A','a'],['B','b'],['C','c']] as const).map(([t,k])=><div key={k}>
          <label>{t} ≥
          <input aria-label={'传奇 '+t+' 门槛'} type="number" min={k==='c'?0:0.01} step="any" key={prefs[k]}
            defaultValue={prefs[k]} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
            onBlur={e=>{const n=e.target.valueAsNumber;if((n>0||k==='c'&&n===0)&&Number.isFinite(n))change({[k]:n});else e.target.value=String(prefs[k])}}/>
          {k==='s'?<select aria-label="传奇 S 单位" value={prefs.divine?'D':'E'} onChange={e=>change({divine:e.target.value==='D'})}><option>D</option><option>E</option></select>:'E'}
          </label>{visibility(t)}
        </div>)}
        {prefs.c>0&&<div><small>低于 C（{prefs.c} E）</small>{visibility('低于 C')}</div>}
      </div>
      <small>{grades.d?'1D ≈ '+grades.d+' E':'无 D 汇率'} · {grades.c?'1C ≈ '+grades.c+' E':'无混沌石汇率'} · {grades.regal?'1 富豪石 ≈ '+grades.regal+' E':'无富豪石汇率'}</small>
      {grades.invalid&&<em>请设置 S ≥ A ≥ B ≥ C，当前保留全部传奇。</em>}
      {market.failed&&<em>行情缓存写入失败，离开页面可能丢失进度。</em>}
      <small>按近一天最新 10 条即时挂牌中不同卖家的第三高价分级。各档独立隐藏。手动关注、样本不足、词条组合不同或有更高档报价时仍显示。未知保留，罕见高数值可能未被采到。更新后需重新导出。</small>
      <details><summary>查看底子与价格　{groups.map(t=>t+' '+count(t)).join('　')} · 隐藏 {rows.filter(r=>r.hide).length}</summary>
        <div className="filterLine"><input type="search" placeholder="搜索传奇或底子" value={term} onChange={e=>search(e.target.value)}/>
          <select aria-label="传奇分级" value={tier} onChange={e=>pick(e.target.value)}><option value="">全部</option>{groups.map(t=><option key={t}>{t}</option>)}</select>
          <small>点击底子模拟掉落，可在预览中关注以免隐藏。</small></div>
        <div className="uniqueRows">{shown.map(r=><button key={r.base.en} onClick={()=>simulate(r.base)}>
          <b>{r.hide?'隐藏 · ':''}{r.tier} · {r.base.name}</b><span>{r.names.join('、')}</span>
          <small>{r.count} 位卖家 {r.price?'· 第三高 '+r.price.toFixed(2)+' E ':''}{r.peak?'· 最高 '+r.peak.toFixed(2)+' E ':''}· {r.reason}</small>
        </button>)}{!shown.length&&<small>暂无匹配底子</small>}</div>
      </details>
    </>}
  </section>
}
