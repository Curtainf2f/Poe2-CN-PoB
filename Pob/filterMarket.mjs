import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {z} from 'zod'
import {uniqueBases,fresh,lifetime,filterRates,limits,uniqueStopped,uniqueStopPrice} from './src/uniqueFilter.ts'
import {whiteBases,whiteTargets,whitePrefs,freshWhite,whiteStopped,whiteEstimate} from './src/whiteFilter.ts'
import {hour,rateLeague} from './src/tradeRates.ts'
import {validLeague} from './src/tradeSearch.ts'

const unique=new Map(uniqueBases.map(({base})=>[base.name,base.en]))
const league=z.string().refine(validLeague)
const options=z.object({
  league,uniqueStopBelow:z.number().nonnegative().default(limits().stopBelow),stopBelow:z.number().nonnegative().default(whitePrefs().stopBelow),unique:z.boolean(),hours:z.literal([1,6,24]),
  targets:z.array(z.tuple([z.string().refine(s=>whiteBases.has(s)),z.int().min(1).max(100),z.boolean()])).max(800)
})
const defaults={uniqueStopBelow:limits().stopBelow,stopBelow:whitePrefs().stopBelow,league:rateLeague,unique:true,hours:6,
  targets:whiteTargets(whitePrefs(),[],()=>1).map(t=>[t.base.name,t.minLevel,false])}
const key=q=>JSON.stringify([q.league,q.base,q.minLevel??0])
const interval=30000

// One queue per local market, independent of browser lifetime. Never persist
// trade credentials, listing IDs or travel tokens in the filter cache.
export function filterMarket(market,file,clock=Date.now,separate=()=>false,getRates=async()=>undefined){
  let plan=defaults,next=clock()+interval,idle=next,turn=0,job,warning='',failed=false
  const samples=new Map(),attempts=new Map()
  function remember(p){
    if(!p||typeof p.league!=='string'||!Number.isFinite(p.at)||p.at>clock()||!validLeague(p.league))return
    const base=whiteBases.get(p.base)
    if(p.minLevel!=null?!(base&&Number.isInteger(p.minLevel)&&freshWhite(p,{base,minLevel:p.minLevel},p.league,p.at)):
      !(unique.has(p.base)&&fresh(p,p.league,p.base,p.at)))return
    if(clock()-p.at>=7*24*hour&&!(p.minLevel
      ?whiteStopped(p,{base,minLevel:p.minLevel},p.league,clock(),plan.stopBelow)
      :uniqueStopped(p,p.league,p.base,clock(),plan.uniqueStopBelow)))return
    samples.delete(key(p))
    samples.set(key(p),p)
    if(samples.size>3000)samples.delete(samples.keys().next().value)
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
        samples.set(key(p),{...p,sampledE})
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
    remember(p)
    return p
  }
  function save(){
    for(const [k,t] of attempts)if(t<=clock())attempts.delete(k)
    try{
      mkdirSync(dirname(file),{recursive:true})
      writeFileSync(file+'.tmp',JSON.stringify({plan,next,samples:[...samples.values()],attempts:[...attempts]}),{mode:0o600})
      renameSync(file+'.tmp',file)
      failed=false
    }catch{failed=true}
  }
  function snapshot(region){
    const white={},quotes={}
    for(const p of samples.values())if(p.league===region){
      if(p.minLevel)white[whiteBases.get(p.base).en+'@'+p.minLevel]=p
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
        freshWhite(p,{base:whiteBases.get(q.base),minLevel:q.minLevel},league,now,hours)))return
      if(p&&now-p.at<hour)return
      if(q.minLevel&&whiteStopped(p,{base:whiteBases.get(q.base),minLevel:q.minLevel},league,now,plan.stopBelow))return
      if(!q.minLevel&&uniqueStopped(p,league,q.base,now,plan.uniqueStopBelow))return
      queue.push({q,at:p?.at??0,watched})
    }
    for(const [base,minLevel,watch] of targets)add({action:'whiteBase',league,base,minLevel},white,hours*hour,watch)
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
    if(!state.connected){warning='市集未连接';return}
    if(state.retryAfter){warning='市集冷却中';next=now+state.retryAfter*1000;return}
    const cost=separate()?1:2
    let gap=interval
    for(const [route,policy] of Object.entries(state.pacing??{})){
      if(!['search','fetch'].includes(route))continue
      if(policy.wait>0)return
      for(const {max,seconds,used} of policy.windows){
        // Budget at most half the advertised sustained throughput, even
        // when search and details count against the same upstream quota.
        gap=Math.max(gap,Math.ceil(2000*cost*seconds/max))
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
    if(body?.action==='status')return market(body,signal)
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
