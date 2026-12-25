import {readFileSync} from 'node:fs'
import {saveMarketFile} from './marketFile.mjs'
import {frequencies} from './src/marketFrequency.ts'

// A service preference, never part of a character save or a filter plan.
export function frequencyStore(file){
  return {
    load(){
      try{
        const mode=readFileSync(file,'utf8').trim()
        return Object.hasOwn(frequencies,mode)?mode:'paused'
      }catch(e){return e.code==='ENOENT'?'normal':'paused'}
    },
    save(mode){saveMarketFile(file,mode)}
  }
}

// One clock for the local service. Search, fetch and whisper may advertise
// different policies, or share one. Never use the session value as a key.
function triples(header){
  const rows=[]
  for(const value of header?.split(',')??[]){
    if(!/^\d+:\d+:\d+$/.test(value.trim()))continue
    const row=value.trim().split(':').map(Number)
    if(row.every(n=>Number.isSafeInteger(n)&&n<=2147483647)&&row[1])rows.push(row)
  }
  return rows
}

function retryDelay(headers,now){
  const raw=headers.get('retry-after')?.trim()
  if(!raw)return 0
  if(/^\d+(\.\d+)?$/.test(raw)&&Number(raw)<=2147483647)return Math.ceil(Number(raw)*1000)
  if(!raw.endsWith('GMT'))return 0
  const server=Date.parse(headers.get('date'))
  return Math.max(0,Date.parse(raw)-(Number.isFinite(server)?server:now))||0
}

export function marketLimits(interval=frequencies.normal.ms,state={},store){
  const policies=new Map(state.policies)
  const routes=new Map(state.routes)
  let {next=0,blocked=0,backoff=1,until=0,last,mode=store?.load()??'normal'}=state
  const gap=()=>mode==='normal'?interval:frequencies[mode].ms
  function configure(value){
    if(!Object.hasOwn(frequencies,value))throw Error('无效市集频率')
    store?.save(value)
    mode=value
    // A change may lengthen the current wait but cannot clear a cooldown.
    if(last!=null)next=Math.max(next,last+gap()*backoff)
  }
  const route=path=>path.split('/',1)[0]
  function delay(path,now){
    const policy=routes.get(route(path))
    const ready=policy?policies.get(policy).next:Math.max(0,...[...policies.values()].map(p=>p.fullUntil??0))
    return Math.max(0,next-now,blocked-now,ready-now)
  }
  function sent(now){
    if(now>=until)backoff=1
    last=now
    next=now+gap()*backoff
  }
  function observe(path,{headers,status},now){
    const name=headers.get('x-rate-limit-policy')?.trim()||routes.get(route(path))||'default'
    const rules=headers.get('x-rate-limit-rules')?.split(',')??['ip','account','client']
    const policy=policies.get(name)??{next:0,hits:[]}
    policy.hits.push(now)
    policy.windows=[]
    let restriction=status===429?retryDelay(headers,now):0
    let spacing=0,period=0,estimated=0,full=false
    for(const rule of rules){
      if(!/^[\w-]+$/.test(rule.trim()))continue
      const key='x-rate-limit-'+rule.trim()
      const limits=triples(headers.get(key))
      const states=triples(headers.get(key+'-state'))
      for(const [,,seconds] of states)restriction=Math.max(restriction,seconds*1000)
      for(const [i,[max,seconds]] of limits.entries()){
        if(!max)continue
        const window=seconds*1000
        period=Math.max(period,window)
        // Some policies have two different limits for the same period.
        const count=states[i]?.[1]===seconds?states[i][0]:states.find(([,s])=>s===seconds)?.[0]
        const used=count??policy.hits.filter(t=>t>now-window).length
        // Pace short windows continuously. A multi-hour quota allows short
        // interactive searches. Taper as its second half fills, falling back
        // to the sustainable rate if the upstream counter is unavailable.
        const scale=seconds<=300||count==null?1:Math.max(0,Math.min(1,4*used/max-2))
        spacing=Math.max(spacing,Math.ceil(window/max*scale)+100)
        policy.windows.push({max,seconds,used})
        if(used>=max){
          full=true
          // With unknown external hits, wait a full window. Otherwise the
          // oldest of the last max requests bounds the next free slot.
          const oldest=policy.hits.at(-max)
          estimated=Math.max(estimated,(oldest!=null&&oldest>now-window?oldest:now)+window+100-now)
        }else if(used>policy.hits.length&&used>=max*0.9){
          estimated=Math.max(estimated,Math.ceil(window/(max-used+1))+100)
        }
      }
    }
    // An explicit 429 countdown already accounts for earlier requests made
    // outside this process. Do not restart a whole multi-hour window locally.
    if(status!==429||!restriction)spacing=Math.max(spacing,estimated)
    if(full)policy.fullUntil=now+spacing
    if(period||policies.has(name)){
      routes.set(route(path),name)
      policy.next=Math.max(policy.next,now+spacing)
      policy.hits=policy.hits.filter(t=>t>now-period).slice(-1024)
      policies.set(name,policy)
      for(const id of policies.keys())if(![...routes.values()].includes(id))policies.delete(id)
    }
    if(status===429){
      restriction=restriction||60000
      // Some gateways omit the counters. Slow down after the ban expires too.
      backoff=Math.min(4,2*backoff)
      until=now+restriction+600000
    }
    blocked=Math.max(blocked,now+restriction)
  }
  // Local diagnostics contain counts only. Never relay arbitrary upstream headers.
  function status(now){
    if(!routes.size)return
    return Object.fromEntries([...routes].map(([path,name])=>[path,{
      wait:Math.ceil(delay(path,now)/1000),windows:policies.get(name).windows
    }]))
  }
  function separateTradeQuotas(){
    return routes.has('search')&&routes.has('fetch')&&routes.get('search')!==routes.get('fetch')
  }
  return {delay,sent,observe,status,separateTradeQuotas,retryAfter:now=>Math.max(0,Math.ceil((blocked-now)/1000)),
    configure,get mode(){return mode},wait:now=>Math.max(0,Math.ceil((Math.max(next,blocked)-now)/1000)),
    snapshot:()=>({next,blocked,backoff,until,last,mode,policies:[...policies],routes:[...routes]})}
}
