import {weaponTypes} from './equipment.ts'
import type {Traffic} from './marketFrequency.ts'
import {readCandidate} from './rating.ts'
import {listingKey,listingLimit,type Listing} from './tradeListings.ts'
import {checkedCost,searchRates} from './tradePrices.ts'
import {createDiscovery,discoveryBudget,type Discovery,type Measure} from './tradeDiscovery.ts'
import {baseRound,bestBases,pickBases,roundSize,searchRounds,type Round,type Search,type SearchMode} from './tradeRounds.ts'

export type Page={total:number,requested:number,items:{raw:string,price:string,socketCount?:number,occupied?:number,marketDps?:number,travelId?:string}[],cursor?:string,queryId?:string,travelSupported?:boolean}
export type Session={connected:boolean,verified:boolean,retryAfter?:number,traffic?:Traffic}
export class MarketFailure extends Error {
  status:number
  retryAfter?:number
  cursor?:string
  constructor(status:number,message:string,data?:{retryAfter?:number,cursor?:string}){
    super(message)
    this.status=status
    if(status===429&&data?.retryAfter&&Number.isSafeInteger(data.retryAfter)&&data.retryAfter>0){
      this.retryAfter=data.retryAfter
      if(typeof data.cursor==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(data.cursor))this.cursor=data.cursor
    }
  }
}
export function waitForMarket(seconds:number,signal:AbortSignal){
  signal.throwIfAborted()
  return new Promise<void>((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(signal.reason)}
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},seconds*1000)
    signal.addEventListener('abort',abort,{once:true})
  })
}
let readingStatus:Promise<Session>|undefined
export async function tradeRequest<T=Session>(body:object,signal?:AbortSignal):Promise<T>{
  signal?.throwIfAborted()
  if('action' in body){
    if(body.action==='status'){
      // The toolbar and the active page mount together. Only share a read
      // while it is in flight. One unmount must not cancel another reader.
      if(!readingStatus){
        const read=postTrade<Session>(body,AbortSignal.timeout(5000)).finally(()=>{
          if(readingStatus===read)readingStatus=undefined
        })
        readingStatus=read
      }
      const state=await readingStatus
      signal?.throwIfAborted()
      return state as T
    }
    if(['connect','disconnect','frequency'].includes(String(body.action)))readingStatus=undefined
  }
  return postTrade<T>(body,signal)
}
async function postTrade<T>(body:object,signal?:AbortSignal):Promise<T>{
  const response=await fetch('/api/trade',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,redirect:'error'})
  if(response.status===404)throw new MarketFailure(404,'当前服务尚未支持自动搜索，请重启本机服务后刷新。')
  const data=await response.json()
  if(response.status===400&&data.error==='请检查市集筛选条件或会话格式。'&&
    'query' in body&&(body.query as Round['query']).filters.type_filters.filters.category.option==='jewel')
    throw new MarketFailure(400,'本机服务未接受珠宝查询。请在装备解析器托盘菜单点「重启服务」，再刷新页面。')
  if(response.status===400&&data.error==='请检查市集筛选条件或会话格式。'&&
    'query' in body&&(body.query as Round['query']).stats.some(g=>g.type==='and'))
    throw new MarketFailure(400,'本机服务未接受必选词条。请在装备解析器托盘菜单点「重启服务」，再刷新页面。')
  if(!response.ok)throw new MarketFailure(response.status,data.error||'国服市集连接失败。',data)
  return data
}

type PageInput={action:'search',league:string,query:Round['query'],sort:string,limit:number}|{action:'next',cursor:string}
type ReadPage=(body:PageInput,signal:AbortSignal)=>Promise<Page>
// Only read operations may resume. A retry consumes neither a new page of
// the sampling budget nor another search when the server saved a cursor.
export async function readPage(request:ReadPage,body:PageInput,signal:AbortSignal,phase?:(label:string)=>void){
  try{return await request(body,signal)}
  catch(e){
    if(!(e instanceof MarketFailure)||!e.retryAfter||e.retryAfter>90)throw e
    phase?.('市集限流，'+e.retryAfter+' 秒后继续读取当前批次')
    await waitForMarket(e.retryAfter,signal)
    signal.throwIfAborted()
    phase?.('继续读取当前批次')
    return request(e.cursor?{action:'next',cursor:e.cursor}:body,signal)
  }
}
export type LiveMode=SearchMode|'adaptive'
type Options={
  search?:Search,discovery?:Discovery,part:string,league:string,mode:LiveMode,signal:AbortSignal,
  score:Measure,update:(listings:Listing[])=>void,
  request?:ReadPage,
  phase?:(label:string)=>void,progress:(value:Progress)=>void
}
// The market returns details in pages of ten. Charge the budget before deduplication,
// so a repeated page or an invalid listing cannot trigger an unbounded refill.
export const liveBudget={quick:10,adaptive:discoveryBudget*30,normal:150,deep:150}
export const liveRoundSize=(mode:LiveMode)=>mode==='adaptive'?30:roundSize(mode)
export type Progress={readTotal:number,limit:number,round:number,name:string,read:number,total?:number,unique:number,added:number,skipped:number,outside?:number,duplicates:number,queryId?:string,note?:string}
export async function autoSearch({search,discovery,part,league,mode,signal,score,update,progress,phase,request=tradeRequest<Page>}:Options){
  const budget=liveBudget[mode]
  let remaining=budget,pages=budget/10
  const exhausted=()=>remaining<=0||pages<=0
  const found:Listing[]=[],seen=new Map<string,number>()
  const rates=mode==='adaptive'&&discovery?searchRates(discovery.filters):search?.rates
  let skipped=0,outside=0,duplicates=0,round=0
  async function collect(stage:Round){
    if(exhausted())return false
    const limit=Math.min(liveRoundSize(mode),remaining>=100?100:remaining>=30?30:10)
    const name=stage.byBase?'补搜 · '+stage.query.type:stage.name
    let read=0,total:number|undefined,cursor:string|undefined,covered=true,queryId:string|undefined
    const initial=found.length
    const report=()=>progress({readTotal:budget-remaining,limit,round,name,read,total,unique:found.length,added:found.length-initial,skipped,outside,duplicates,queryId,note:stage.note})
    report()
    do{
      signal.throwIfAborted()
      phase?.(cursor?'读取第 '+(Math.floor(read/10)+1)+' 批挂牌':'提交筛选条件，等待首批挂牌')
      pages--
      const page=await readPage(request,cursor?{action:'next',cursor}:
        {action:'search',league,query:stage.query,sort:stage.sort??'price',limit},signal,phase)
      signal.throwIfAborted()
      if(page.requested>Math.min(10,remaining,limit-read)||page.items.length>page.requested)
        throw new MarketFailure(502,'市集返回数量超出本次取样上限。')
      remaining-=page.requested
      total=page.total
      queryId=page.queryId
      read+=page.requested
      skipped+=page.requested-page.items.length
      if(page.items.length!==page.requested)covered=false
      for(const record of page.items){
        const cost=checkedCost(record.price,rates,(stage.budgetQuery??stage.query).filters.trade_filters?.filters.price.max)
        if(cost===null){outside++;continue}
        const item=readCandidate(record.raw)
        if(!item||item.category!==part||Object.hasOwn(weaponTypes,part)&&
          (!item.attacksPerSecond||item.criticalChance==null||!Object.keys(item.damage).length)){
          skipped++
          covered=false
          continue
        }
        const listing:Listing={item,price:record.price,cost,socketCount:record.socketCount,occupied:record.occupied,marketDps:record.marketDps,source:name,queryId:page.queryId,
          travelId:record.travelId,travelSupported:page.travelSupported}
        const key=listingKey(listing)
        const index=seen.get(key)
        if(index!=null){
          duplicates++
          if(listing.travelId&&!found[index].travelId)found[index]=listing
          continue
        }
        if(found.length>=listingLimit)throw new Error('已达到候选上限。')
        seen.set(key,found.length)
        found.push(listing)
      }
      update([...found])
      report()
      cursor=page.cursor
    }while(cursor&&read<limit&&!exhausted())
    return covered&&read===total
  }
  if(mode==='adaptive'){
    if(!discovery)throw Error('缺少自适应搜索配置')
    signal.throwIfAborted()
    const next=createDiscovery(discovery,(items,probe)=>{
      signal.throwIfAborted()
      phase?.(probe?(round?'复算高分装备的词条收益':'估算初始词条权重'):'试穿并比较 '+items.length+' 件候选')
      return score(items,probe)
    })
    while(!signal.aborted&&!exhausted()){
      phase?.(round?'选择下一轮筛选条件':'准备市集筛选条件')
      const stage=await next(found)
      signal.throwIfAborted()
      if(!stage)break
      round++
      const full=await collect(stage)
      if(full&&!stage.query.stats.some(g=>g.type==='weight'))break
    }
    signal.throwIfAborted()
    return found.length
  }
  if(!search)throw Error('缺少市集筛选条件')
  for(const stage of searchRounds(search,mode)){
    if(exhausted())break
    round++
    if(stage.byBase){
      phase?.('根据试穿结果选择补搜基底')
      const picks=pickBases(mode==='quick'?[]:bestBases(await score(found),new Set(seen.keys())),3,search.supplement?.pinned)
      signal.throwIfAborted()
      for(const pick of picks){
        if(exhausted())break
        await collect(baseRound(search,pick.name))
      }
    }else{
      const full=await collect(stage)
      if(full&&stage.query===search.primary&&!stage.continueOnFull)break
    }
  }
  return found.length
}
