import {tradeQuery,validLeague,packTradeData,unpackTradeData} from './tradeSearch.ts'
import {priceDraft} from './priceDraft.ts'
import {readCandidate} from './rating.ts'
import {tradeSlots,type TradeSlot} from './tradeGains.ts'
import {priceAmount,type Listing} from './tradeListings.ts'
import {tradeRequest,type Page} from './tradeAuto.ts'

export type ShoppingItem={slot:TradeSlot,listing:Listing}
export async function shoppingLink(league:string,lines:ShoppingItem[]){
  const items=lines.map(({slot,listing:l})=>({slot,price:l.price,raw:l.item.raw}))
  return 'http://127.0.0.1:18742/#buy='+await packTradeData({league,items})
}
export async function readShoppingList(code:string){
  const data=await unpackTradeData(code)
  const error=()=>Error('购买清单无效，请重新生成。')
  if(typeof data?.league!=='string'||!validLeague(data.league)||!Array.isArray(data.items)||!data.items.length||data.items.length>10)throw error()
  const lines:ShoppingItem[]=[]
  for(const record of data.items){
    if(typeof record?.raw!=='string'||typeof record.price!=='string'||!tradeSlots.includes(record.slot))throw error()
    const item=readCandidate(record.raw)
    if(!item||record.price.length>100||lines.some(x=>x.slot===record.slot))throw error()
    const listing={item,price:record.price}
    locateQuery(listing)
    lines.push({slot:record.slot,listing})
  }
  return {league:data.league as string,lines}
}

// Use only locally reconstructed filters. No arbitrary query, remote URL,
// session, seller, item ID or travel token is accepted from a shopping link.
export function locateQuery({item,price}:Listing){
  const unit=price.trim().split(/[\s×]+/).slice(1).join('')
  const currency=unit==='崇高石'?'exalted':unit==='神圣石'?'divine':''
  if(!currency||!Number.isFinite(priceAmount(price)))throw Error('重新定位仅支持崇高石或神圣石挂牌。')
  const {category,used,unique}=priceDraft(item)
  if(unique)throw Error('重新定位仅支持非传奇挂牌。')
  const required=Object.fromEntries(used.slice(0,10).map(s=>[s.id,s.value]))
  return tradeQuery({category,status:'securable',base:item.base,price:priceAmount(price),currency,required},null)
}
export async function locateListing(league:string,listing:Listing,signal:AbortSignal,
  request:(body:object,s:AbortSignal)=>Promise<Page>=tradeRequest<Page>){
  const query=locateQuery(listing)
  let cursor:string|undefined
  for(let i=0;i<3;i++){
    signal.throwIfAborted()
    const page:Page=await request(cursor?{action:'next',cursor}:{action:'search',league,query,sort:'price',limit:30},signal)
    signal.throwIfAborted()
    const match=page.items.find(v=>v.price===listing.price&&v.raw===listing.item.raw)
    if(match)return {...listing,queryId:page.queryId,travelSupported:page.travelSupported,travelId:match.travelId}
    cursor=page.cursor
    if(!cursor)break
  }
  return undefined
}