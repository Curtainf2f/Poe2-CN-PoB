import {readFileSync} from 'node:fs'
import {saveMarketFile} from './marketFile.mjs'
import {z} from 'zod'
import {uniqueBases,fresh,lifetime,filterRates,mergeUnique,uniqueStopped,uniqueStopPrice} from './src/uniqueFilter.ts'
import {chanceBases,chanceItems,belowOrb,craftingNames,minimumWhiteLevel,referenceProbe,whiteKey,whiteBases,whiteTargets,whitePrefs,freshWhite,whiteStopped,whiteEstimate} from './src/whiteFilter.ts'
import {hour,rateLeague} from './src/tradeRates.ts'
import {validLeague} from './src/tradeSearch.ts'
import {frequencies} from './src/marketFrequency.ts'

const unique=new Map(uniqueBases.map(({base})=>[base.name,base.en]))
const league=z.string().refine(validLeague)
const options=z.object({
  league,uniqueStopBelow:z.number().nonnegative().optional(),stopBelow:z.number().nonnegative().optional(),unique:z.boolean(),hours:z.literal([1,6,24]),
  orb:z.object({buy:z.number().positive(),at:z.number(),until:z.number()}).optional(),
  chance:z.array(z.string().refine(s=>chanceBases.has(s))).max(chanceBases.size).default([]),
  probe:z.enum(['all','watched']).optional(),
  targets:z.array(z.tuple([z.string().refine(s=>whiteBases.has(s)),z.int().min(1).max(100),z.boolean()])).max(whiteBases.size)
}).transform(plan=>{
  // Legacy plans mixed unrestricted chance searches and overlapping
  // crafting floors. Never resume unrestricted work from an old tab or disk.
  const targets=new Map()
  for(const [name,level,watched] of plan.targets){
    const floor=minimumWhiteLevel(name)
    if(!floor||level===1&&!watched&&!craftingNames.has(whiteBases.get(name).en))continue
    const prior=targets.get(name)
    targets.set(name,[name,Math.max(floor,level,prior?.[1]??0),watched||!!prior?.[2]])
  }
  const {uniqueStopBelow,stopBelow,...rest}=plan
  const floor=uniqueStopBelow==null?stopBelow:Math.min(uniqueStopBelow,stopBelow??uniqueStopBelow)
  return {...rest,stopBelow:floor??whitePrefs().stopBelow,targets:[...targets.values()],chance:[...new Set(plan.chance)]}
})
const defaults={chance:chanceItems().targets.map(t=>t.base.name),stopBelow:whitePrefs().stopBelow,league:rateLeague,unique:true,hours:6,probe:'all',
  targets:whiteTargets(whitePrefs(),[],()=>1).map(t=>[t.base.name,t.minLevel,false])}
const chanceNames=new Set(defaults.chance)
const key=q=>JSON.stringify([q.league,q.base,q.lower?'>='+q.minLevel:q.minLevel??0])
const interval=30000

// One queue per local market, independent of browser lifetime. Never persist
// trade credentials, listing IDs or travel tokens in the filter cache.
export function filterMarket(market,file,clock=Date.now,separate=()=>false,getRates=async()=>undefined){
  let plan=defaults,next=clock()+interval,idle=next,turn=0,job,warning='',failed=false
  const samples=new Map(),attempts=new Map()
  function remember(p){
    if(!p||typeof p.league!=='string'||!Number.isFinite(p.at)||p.at>clock()||!validLeague(p.league))return
    const base=whiteBases.get(p.base)
    if(p.minLevel!=null?!(base&&Number.isInteger(p.minLevel)&&freshWhite(p,{base,minLevel:p.minLevel,lower:p.lower},p.league,p.at)):
      !(unique.has(p.base)&&fresh(p,p.league,p.base,p.at)))return
    // Previous releases sorted by recency. Their low quotes must not stop a peak search.
    if(!p.minLevel){
      if(!p.identifiedPeak)return
      p=mergeUnique(p,samples.get(key(p)))
    }
    if(clock()-p.at>=7*24*hour&&!(p.minLevel
      ?whiteStopped(p,{base,minLevel:p.minLevel,lower:p.lower},p.league,clock(),plan.stopBelow)
      :p.lowestE))return
    samples.delete(key(p))
    samples.set(key(p),p)
    if(samples.size>3000)samples.delete(samples.keys().next().value)
    return p
  }
  try{
    const saved=JSON.parse(readFileSync(file,'utf8'))
    plan=options.parse(saved.plan)
    if(Number.isFinite(saved.next))next=Math.max(next,saved.next)
    for(const p of saved.samples)remember(p)
    for(const [k,t] of saved.attempts)if(t>clock())attempts.set(k,t)
  }catch(e){failed=e.code!=='ENOENT'}
  // Older caches contain the original currencies only. Reuse one exchange
  // snapshot for all still-current quotes before scheduling their first renewal.
  let nextConversion=0
  async function convertLegacy(now){
    if(!plan.unique||plan.league!==rateLeague||now<nextConversion)return
    nextConversion=now+hour
    const pending=[...samples.values()].filter(p=>!p.minLevel&&p.sampledE==null&&
      fresh(p,rateLeague,p.base,now)&&p.complete&&p.offers.length>=3&&
      p.offers.some(o=>['divine','chaos','regal'].includes(o.unit)))
    if(!pending.length)return
    const rates=await getRates().catch(()=>undefined)
    if(!rates)return
    const {scale}=filterRates({league:rateLeague,rates,now:clock()})
    let changed=false
    for(const p of pending){
      const sampledE=uniqueStopPrice(p,scale)
      if(sampledE!=null&&samples.get(key(p))===p){
        remember({...p,sampledE})
        changed=true
      }
    }
    if(changed)save()
  }
  async function record(p){
    if(p?.league===rateLeague&&p.offers?.length>=3&&
      p.offers.some(o=>['divine','chaos','regal'].includes(o.unit))){
      const rates=await getRates().catch(()=>undefined)
      const {scale}=filterRates({league:p.league,rates,now:clock()})
      const price=p.minLevel?whiteEstimate(p,scale).price:uniqueStopPrice(p,scale)
      if(price!=null)p={...p,sampledE:price}
    }
    return remember(p)??p
  }
  function save(){
    for(const [k,t] of attempts)if(t<=clock())attempts.delete(k)
    try{
      saveMarketFile(file,JSON.stringify({plan,next,samples:[...samples.values()],attempts:[...attempts]}))
      failed=false
    }catch{failed=true}
  }
  function snapshot(region){
    const white={},quotes={}
    for(const p of samples.values())if(p.league===region){
      if(p.minLevel)white[whiteKey(whiteBases.get(p.base),p)]=p
      else quotes[unique.get(p.base)]=p
    }
    return [200,{league:region,white,quotes,warning,failed}]
  }
  function choose(now){
    const {league,hours,targets}=plan
    const white=[],gold=[]
    function add(q,queue,ttl,watched=false){
      const id=key(q),p=samples.get(id)
      if(attempts.get(id)>now)return
      // Renew before expiry, but never ask twice within the market's hour cache.
      if(p&&now-p.at<Math.max(hour,ttl*0.8)&&(!q.minLevel||
        freshWhite(p,{base:whiteBases.get(q.base),minLevel:q.minLevel,lower:q.lower},league,now,hours)))return
      if(p&&now-p.at<hour)return
      if(q.minLevel&&whiteStopped(p,{base:whiteBases.get(q.base),minLevel:q.minLevel,lower:q.lower},league,now,plan.stopBelow))return
      if(!q.minLevel&&uniqueStopped(p,league,q.base,now,plan.stopBelow))return
      queue.push({q,at:p?.at??0,watched})
    }
    for(const base of plan.chance){
      const quote=samples.get(key({league,base}))
      if(!chanceNames.has(base)||belowOrb(plan.orb,quote,league,now))continue
      add({action:'whiteBase',league,base,minLevel:1,chance:true},white,hours*hour,false)
    }
    for(const [base,minLevel,watch] of targets)add({action:'whiteBase',league,base,minLevel},white,hours*hour,watch)
    // Spend spare white-base slots on at most one lower level per base.
    // A reference level is only a lead. Never copy its higher-level price.
    if(plan.probe&&!white.length){
      const probes=new Map(),watched=new Set(targets.filter(t=>t[2]).map(t=>t[0]))
      const viable=p=>p&&now-p.at<7*24*hour&&(p.sampledE??whiteEstimate(p).price??-1)>=plan.stopBelow
      for(const [base,minLevel] of targets){
        if(plan.probe==='watched'&&!watched.has(base))continue
        const t=referenceProbe(whiteBases.get(base))
        if(t&&viable(samples.get(key({league,base,minLevel}))))probes.set(base,t.minLevel)
      }
      const proven=new Map(),cheap=new Map()
      for(const p of samples.values()){
        if(!p.minLevel||p.league!==league||plan.probe==='watched'&&!watched.has(p.base))continue
        if(p.lower&&viable(p))proven.set(p.base,Math.min(proven.get(p.base)??Infinity,p.minLevel))
        const t={base:whiteBases.get(p.base),minLevel:p.minLevel,lower:p.lower}
        if((p.lower||p.minLevel>=minimumWhiteLevel(p.base))&&freshWhite(p,t,league,now,hours)&&
          whiteStopped(p,t,league,now,plan.stopBelow))cheap.set(p.base,Math.max(cheap.get(p.base)??0,p.minLevel))
      }
      // Prefer the broadest proven floor. Never spend a probe below a live
      // higher-level alternative that already costs less than the threshold.
      for(const [base,n] of proven)probes.set(base,n)
      for(const [base,minLevel] of probes){
        if(cheap.get(base)>=minLevel)continue
        const q={action:'whiteBase',league,base,minLevel,lower:true}
        const p=samples.get(key(q))
        // Sparse or empty probes do not warrant another search every few hours.
        if(p&&!viable(p)&&now-p.at<24*hour)continue
        add(q,white,hours*hour)
      }
    }
    if(plan.unique)for(const base of unique.keys())add({action:'uniqueBase',league,base},gold,lifetime)
    const w=white.sort((a,b)=>b.watched-a.watched||a.at-b.at)[0]
    const u=gold.sort((a,b)=>a.at-b.at)[0]
    return (turn%3===0?w??u:u??w)?.q
  }
  async function tick(){
    const now=clock()
    if(job||now<Math.max(idle,next))return
    const [,state]=await market({action:'status'})
    if(job||now<Math.max(idle,next))return
    const mode=state.traffic?.mode??'normal'
    if(mode==='paused'||state.traffic?.active||state.traffic?.queued||state.traffic?.wait)return
    if(!state.connected){warning='市集未连接';return}
    if(state.retryAfter){warning='市集冷却中';next=now+state.retryAfter*1000;return}
    const cost=separate()?1:2
    let gap=frequencies[mode].background
    for(const [route,policy] of Object.entries(state.pacing??{})){
      if(!['search','fetch'].includes(route))continue
      if(policy.wait>0)return
      for(const {max,seconds,used} of policy.windows){
        // Budget 50% normally or 80% in fast mode, even
        // when search and details count against the same upstream quota.
        gap=Math.max(gap,Math.ceil((mode==='fast'?1250:2000)*cost*seconds/max))
        if(used>=max*0.85)gap=Math.max(gap,Math.min(600000,seconds*1000))
        if(used>=max*0.7)gap=Math.max(gap,Math.ceil(4000*cost*seconds/max))
      }
    }
    await convertLegacy(now)
    if(job||now<Math.max(idle,next))return
    const q=choose(now)
    warning=''
    if(!q)return
    turn++
    next=now+gap
    attempts.set(key(q),now+15*60000)
    save()
    const controller=new AbortController()
    const promise=market(q,controller.signal)
    job={controller,promise}
    try{
      const [code,result]=await promise
      if(controller.signal.aborted)return
      if(code===200){
        await record(result)
        attempts.delete(key(q))
      }else if(code===423){
        attempts.delete(key(q))
      }else if(code!==409){
        warning=code===403?'市集拒绝访问，后台暂缓':code===429?'市集限流，后台暂缓':'后台查价暂缓'
        next=Math.max(next,clock()+Math.max(result.retryAfter||0,code===403?3600:code===429?900:120)*1000)
      }
    }finally{job=undefined;save()}
  }
  async function handle(body,signal){
    if(body?.action==='filterCache'){
      const parsed=league.safeParse(body.league)
      if(!parsed.success)return [400,{}]
      if(body.plan){
        const input=options.safeParse({...body.plan,league:body.league})
        if(!input.success)return [400,{}]
        if(JSON.stringify(input.data)!==JSON.stringify(plan)){
          plan=input.data
          save()
        }
      }
      return snapshot(body.league)
    }
    if(['status','frequency','leagues'].includes(body?.action))return market(body,signal)
    idle=clock()+60000
    if(job){
      job.controller.abort()
      await job.promise
    }
    try{
      const response=await market(body,signal)
      if(response[0]===200&&['whiteBase','uniqueBase'].includes(body?.action)){
        const sample=await record(response[1])
        save()
        return [200,sample]
      }
      return response
    }finally{idle=clock()+60000}
  }
  return {handle,tick,stop:()=>job?.controller.abort()}
}
