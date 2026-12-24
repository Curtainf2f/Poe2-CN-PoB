import {tradeQuery,validLeague,packTradeData,unpackTradeData} from './tradeSearch.ts'
import {priceDraft} from './priceDraft.ts'
import {readCandidate,unidentified} from './rating.ts'
import {tradeSlots,type TradeSlot} from './tradeGains.ts'
import {listingBase,priceAmount,type Listing} from './tradeListings.ts'
import {jewelSearchStats} from './jewelStats.ts'
import {consumableCategories,purchaseStats} from './purchaseStats.ts'
import {readPage,tradeRequest,type Page} from './tradeAuto.ts'

const shoppingSlots=[...tradeSlots,'二组主手','二组副手','三组主手','三组副手','珠宝','生命药剂','魔力药剂','咒符一','咒符二','咒符三'] as const
export type ShoppingItem={slot:typeof shoppingSlots[number],listing:Listing}
export const evaluationSlot=(slot:ShoppingItem['slot'])=>tradeSlots.includes(slot as TradeSlot)?slot as TradeSlot:undefined
export async function shoppingLink(league:string,lines:ShoppingItem[]){
  const items=lines.map(({slot,listing:l})=>({slot,price:l.price,raw:l.item.raw}))
  return 'http://127.0.0.1:18742/#buy='+await packTradeData({league,items})
}
export async function readShoppingList(code:string){
  const data=await unpackTradeData(code)
  const error=()=>Error('购买清单无效，请重新生成。')
  if(typeof data?.league!=='string'||!validLeague(data.league)||!Array.isArray(data.items)||!data.items.length||data.items.length>shoppingSlots.length)throw error()
  const lines:ShoppingItem[]=[]
  for(const record of data.items){
    if(typeof record?.raw!=='string'||typeof record.price!=='string'||!shoppingSlots.includes(record.slot))throw error()
    const item=readCandidate(record.raw)
    if(!item||record.price.length>100||lines.some(x=>x.slot===record.slot))throw error()
    const listing={item,price:record.price}
    locateQuery(listing)
    lines.push({slot:record.slot,listing})
  }
  return {league:data.league as string,lines}
}

const compact=(s:string)=>s.replace(/[+\s]/g,'')
function additionalRolls({item}:Listing,category:string){
  const stats=category==='jewel'?jewelSearchStats:purchaseStats.filter(s=>s.categories.includes(category))
  const required:Record<string,number>={}
  for(const mod of item.mods){
    if(!['explicit','unique','prefix','suffix'].includes(mod.type))continue
    for(const {raw} of mod.stats){
      const value=raw.match(/[+-]?\d+(?:\.\d+)?/)
      if(!value||!(Number(value[0])>0))continue
      const label=compact(raw.replace(value[0],'#'))
      const stat=stats.find(s=>compact(s.text)===label)
      if(stat)required[stat.id]=Number(value[0])
    }
  }
  return required
}

// Use only locally reconstructed filters. No arbitrary query, remote URL,
// session, seller, item ID or travel token is accepted from a shopping link.
export function locateQuery(listing:Listing){
  const {item,price}=listing
  const unit=price.trim().split(/[\s×]+/).slice(1).join('')
  const currency=unit==='崇高石'?'exalted':unit==='神圣石'?'divine':unit==='混沌石'?'chaos':''
  if(!currency||!Number.isFinite(priceAmount(price)))throw Error('重新定位仅支持崇高石、神圣石或混沌石挂牌。')
  const base=listingBase(item)
  if(!base||base.length>100||/\p{C}/u.test(base)||unidentified(item))throw Error('请核对已鉴定的装备基底。')
  const special=item.category==='珠宝'?'jewel':Object.hasOwn(consumableCategories,item.category)?consumableCategories[item.category]:undefined
  if(special&&!['普通','魔法','稀有'].includes(item.rarity))throw Error('该类别仅支持非传奇挂牌。')
  const {category,used,unique}=special?{category:special,used:[],unique:false}:priceDraft(item)
  const required={...Object.fromEntries(used.slice(0,10).map(s=>[s.id,s.value])),...additionalRolls(listing,category)}
  // The two parry duration lines share a parser effect but have different
  // market IDs. Do not apply the rare base's filter to the unique version.
  if(required['implicit.stat_1156833964']&&item.mods.some(m=>m.type==='implicit'&&m.stats.some(s=>s.raw.includes('被招架额外持续')))){
    required['implicit.stat_2427429583']=required['implicit.stat_1156833964']
    delete required['implicit.stat_1156833964']
  }
  const query=tradeQuery({category,status:'securable',base,price:priceAmount(price),currency,required},null)
  if(unique){
    query.filters.type_filters.filters.rarity.option='unique'
    return {...query,name:item.name}
  }
  return query
}
export async function locateListing(league:string,listing:Listing,signal:AbortSignal,
  request:(body:object,s:AbortSignal)=>Promise<Page>=tradeRequest<Page>){
  const query=locateQuery(listing)
  let cursor:string|undefined
  for(let i=0;i<3;i++){
    signal.throwIfAborted()
    const page:Page=await readPage(request,cursor?{action:'next',cursor}:{action:'search',league,query,sort:'price',limit:30},signal)
    signal.throwIfAborted()
    const match=page.items.find(v=>v.price===listing.price&&v.raw===listing.item.raw)
    if(match)return {...listing,queryId:page.queryId,travelSupported:page.travelSupported,travelId:match.travelId}
    cursor=page.cursor
    if(!cursor)break
  }
  return undefined
}
