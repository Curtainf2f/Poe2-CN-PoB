import {weaponTypes} from './equipment.ts'
import {readCandidate} from './rating.ts'
import {listingKey,listingLimit,type Listing} from './tradeListings.ts'
import {createDiscovery,type Discovery,type Measure} from './tradeDiscovery.ts'
import {baseRound,bestBases,pickBases,roundSize,searchRounds,type Round,type Search,type SearchMode} from './tradeRounds.ts'

export type Page={total:number,requested:number,items:{raw:string,price:string,marketDps?:number,travelId?:string}[],cursor?:string,queryId?:string,travelSupported?:boolean}
export type Session={connected:boolean,verified:boolean}
export class MarketFailure extends Error {
  status:number
  constructor(status:number,message:string){super(message);this.status=status}
}
export async function tradeRequest<T=Session>(body:object,signal?:AbortSignal):Promise<T>{
  const response=await fetch('/api/trade',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,redirect:'error'})
  if(response.status===404)throw new MarketFailure(404,'当前服务尚未支持自动搜索，请重启本机服务后刷新。')
  const data=await response.json()
  if(!response.ok)throw new MarketFailure(response.status,data.error||'国服市集连接失败。')
  return data
}

export type LiveMode=SearchMode|'adaptive'
type Options={
  search?:Search,discovery?:Discovery,part:string,league:string,mode:LiveMode,signal:AbortSignal,
  score:Measure,update:(listings:Listing[])=>void,
  request?:(body:{action:'search',league:string,query:Round['query'],sort:string,limit:number}|{action:'next',cursor:string},signal:AbortSignal)=>Promise<Page>,
  progress:(value:Progress)=>void
}
export type Progress={round:number,name:string,read:number,total?:number,unique:number,added:number,skipped:number,duplicates:number,queryId?:string,note?:string}
export async function autoSearch({search,discovery,part,league,mode,signal,score,update,progress,request=tradeRequest<Page>}:Options){
  const limit=mode==='adaptive'?30:roundSize(mode)
  const found:Listing[]=[],seen=new Map<string,number>()
  let skipped=0,duplicates=0,round=0
  async function collect(stage:Round){
    const name=stage.byBase?'补搜 · '+stage.query.type:stage.name
    let read=0,total:number|undefined,cursor:string|undefined,covered=true,queryId:string|undefined
    const initial=found.length
    const report=()=>progress({round,name,read,total,unique:found.length,added:found.length-initial,skipped,duplicates,queryId,note:stage.note})
    report()
    do{
      signal.throwIfAborted()
      const page=await request(cursor?{action:'next',cursor}:
        {action:'search',league,query:stage.query,sort:stage.sort??'price',limit},signal)
      signal.throwIfAborted()
      total=page.total
      queryId=page.queryId
      read+=page.requested
      skipped+=page.requested-page.items.length
      if(page.items.length!==page.requested)covered=false
      for(const record of page.items){
        const item=readCandidate(record.raw)
        if(!item||item.category!==part||Object.hasOwn(weaponTypes,part)&&
          (!item.attacksPerSecond||item.criticalChance==null||!Object.keys(item.damage).length)){
          skipped++
          covered=false
          continue
        }
        const listing:Listing={item,price:record.price,marketDps:record.marketDps,source:name,queryId:page.queryId,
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
      if(cursor&&read>=limit)throw new MarketFailure(502,'分页超出本次搜索范围，已停止。')
    }while(cursor)
    return covered&&read===total
  }
  if(mode==='adaptive'){
    if(!discovery)throw Error('缺少自适应搜索配置')
    signal.throwIfAborted()
    const next=createDiscovery(discovery,(items,probe)=>{
      signal.throwIfAborted()
      return score(items,probe)
    })
    while(!signal.aborted){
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
    round++
    if(stage.byBase){
      const picks=pickBases(mode==='quick'?[]:bestBases(await score(found),new Set(seen.keys())),3,search.supplement?.pinned)
      signal.throwIfAborted()
      for(const pick of picks)await collect(baseRound(search,pick.name))
    }else{
      const full=await collect(stage)
      if(full&&stage.query===search.primary)break
    }
  }
  return found.length
}
