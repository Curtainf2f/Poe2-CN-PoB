import catalogue from '../data/filterStacks.json' with {type:'json'}
import {hour,rateLeague,type Exchange,type Quote} from './tradeRates.ts'

export const filterPricePath='/api/filter-prices'
export const marketItems=new Map<string,{name:string,category:string,cap:number}>(Object.entries(catalogue))
export const stackLimit=(en?:string)=>marketItems.get(en??'')?.cap
// Remove floating point noise at exact price boundaries (e.g. 0.29 × 20 = 5.8).
export const stackValue=(unit:number,count:number)=>Number((unit*count).toPrecision(14))
export type MaterialPrice=Quote&{name:string,category:string,unit:'e'|'d',raw:number,rawSell?:number,ceiling?:number,active?:boolean,quotedAt?:number}
export type HistoricalPrice=Pick<MaterialPrice,'unit'|'raw'|'rawSell'|'at'>
export function materialBook(q:HistoricalPrice){
  const unit=q.unit.toUpperCase()
  const sell=q.rawSell
  return '买入 '+q.raw+unit+(sell!=null&&Number.isFinite(sell)&&sell>0&&sell<=q.raw?' · 卖出 '+sell+unit:'')+' / 件'
}
export type FilterPrices={league:string,fetchedAt:number,nextUpdate:number,prices:Record<string,MaterialPrice>,history?:Record<string,HistoricalPrice>,warning?:string}
// These snapshots can style drops but cannot authorize a low-price hide.
export function historicalPrices(rows:unknown,now:number){
  const history:Record<string,HistoricalPrice>={}
  if(!Array.isArray(rows))return history
  for(const group of rows){
    if(!Array.isArray(group?.items))continue
    for(const r of group.items){
      const item=marketItems.get(r?.engname)
      if(!item||item.name!==r.item_name||item.category!==group.category_label||
        r.error!==true||r.error_info!=='数据已过时超过24h')continue
      const {currency_unit:unit,latest_buy1:raw,latest_sell1:sell}=r
      const at=Date.parse(String(r.latest_datetime).replace(' ','T')+'+08:00')
      if((unit!=='e'&&unit!=='d')||!filterQuote({buy:raw,at},now)||now-at<24*hour||sell>raw)continue
      history[r.engname]={unit,raw,at,...(Number.isFinite(sell)&&sell>0?{rawSell:sell}:{})}
    }
  }
  return history
}
// Refresh deadlines belong to the reader, never to a drop rule.
// Trading still uses validQuote and its own rate freshness checks.
export function filterQuote(q:Quote|undefined,now:number):q is Quote{
  return !!q&&Number.isFinite(q.buy)&&q.buy>0&&Number.isFinite(q.at)&&q.at>0&&q.at<=now
}
function currentFeed(feed:FilterPrices|undefined,league:string,now:number){
  return feed&&league===rateLeague&&feed.league===league&&feed.fetchedAt<=now?feed.prices:undefined
}
export function expiredPrices(feed:FilterPrices|undefined,league:string,now:number){
  const result=new Map<string,HistoricalPrice>()
  if(currentFeed(feed,league,now)){
    for(const [en,q] of Object.entries(feed?.history??{})){
      if(marketItems.has(en)&&now-q.at>=24*hour&&q.raw>0&&Number.isFinite(q.raw))result.set(en,q)
    }
  }
  return result
}
function checked(en:string,q:MaterialPrice|undefined,now:number){
  const item=marketItems.get(en)
  return item&&q&&item.name===q.name&&item.category===q.category&&filterQuote(q,now)&&
    (q.unit==='e'||q.unit==='d')&&Number.isFinite(q.raw)&&q.raw>0&&
    (q.quotedAt==null||q.quotedAt>0&&q.quotedAt<=now)?q:undefined
}
export function bookRate(feed:FilterPrices|undefined,league:string,now:number,en:string){
  const q=checked(en,currentFeed(feed,league,now)?.[en],now)
  return q?.unit==='e'&&(q.active||q.ceiling)?q:undefined
}
export function activePrices(feed:FilterPrices|undefined,league:string,now:number){
  const prices=new Map<string,MaterialPrice>()
  for(const [en,q] of Object.entries(currentFeed(feed,league,now)??{})){
    if(checked(en,q,now))prices.set(en,q)
  }
  return prices
}

// The archive is also read by the shopping page. Leave its live rates
// untouched and keep per-currency fallbacks for the filter only.
type Currency='divine'|'chaos'|'regal'
export type FilterExchange=Exchange&{previous?:Partial<Record<Currency,Quote>>}
export function filterRate(feed:FilterExchange|undefined,key:Currency,now:number){
  const live=feed?.[key],saved=feed?.previous?.[key]
  if(filterQuote(saved,now)&&(!filterQuote(live,now)||saved.at>live.at))return saved
  return filterQuote(live,now)?live:undefined
}
export function mergeFilterRates(old:FilterExchange|undefined,next:FilterExchange,now:number){
  const [latest,prior]=old&&old.fetchedAt>next.fetchedAt?[old,next]:[next,old]
  const result={...latest}
  delete result.previous
  for(const key of ['divine','chaos','regal'] as const){
    const a=filterRate(prior,key,now),b=filterRate(latest,key,now)
    const best=a&&(!b||a.at>b.at)?a:b
    if(best&&best!==latest[key])(result.previous??={})[key]=best
  }
  return result
}

// Later downloads can contain older OCR rows or only some pages.
// Compare the item's timestamp independently of the conversion rate.
export function mergeMaterials(previous:FilterPrices|undefined,next:FilterPrices,now:number){
  const prices:FilterPrices['prices']={}
  const newest=previous&&previous.fetchedAt>next.fetchedAt?previous:next
  for(const feed of newest===next?[previous,next]:[next,previous]){
    for(const [en,q] of activePrices(feed,rateLeague,now)){
      const old=prices[en]
      if(!old||(q.quotedAt??q.at)>=(old.quotedAt??old.at))prices[en]=q
    }
  }
  const history:Record<string,HistoricalPrice>={}
  for(const feed of [previous,next]){
    if(!currentFeed(feed,rateLeague,now))continue
    for(const [en,q] of Object.entries(feed?.history??{})){
      const price=prices[en]
      if(marketItems.has(en)&&q.at<=now&&q.at>Math.max(price?.quotedAt??price?.at??0,history[en]?.at??0))history[en]=q
    }
  }
  return {...newest,prices,history}
}

// The site's summary can mix days, units and stale OCR rows. Only exact names
// from the checked-in catalogue may reach the filter. Validate current order
// quantities or corroborating quotes before allowing a low-price hide.
export function parseMaterials(rows:unknown,rates:Exchange,now:number,detail=false){
  const prices:Record<string,MaterialPrice>={}
  if(!Array.isArray(rows)||rates.league!==rateLeague)return prices
  const seen=new Set<string>()
  const divine=filterQuote(rates.divine,now)?rates.divine:undefined
  const groups=detail?rows.map(r=>({category_label:r?.category_label,items:[r]})):rows
  for(const group of groups){
    if(typeof group?.category_label!=='string'||!Array.isArray(group.items))continue
    for(const r of group.items){
      const en=detail?r?.eng_name:r?.engname
      const item=marketItems.get(en)
      if(!item)continue
      if(seen.has(en)){delete prices[en];continue}
      seen.add(en)
      const unit=r.currency_unit,raw=r.latest_buy1
      const name=detail?r.name:r.item_name
      if(name!==item.name||group.category_label!==item.category||(detail?r.error:r.error!==false)||r.error_info||
        !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.latest_datetime)||!Number.isFinite(raw)||raw<=0)continue
      const at=Date.parse(r.latest_datetime.replace(' ','T')+'+08:00')
      const rate=unit==='e'?1:unit==='d'?divine?.buy:undefined
      if(!rate)continue
      const buy=stackValue(raw,rate)
      if(!filterQuote({buy,at},now))continue
      const sell=r.latest_sell1
      const book=Number.isFinite(sell)&&sell>0&&sell<=raw&&(!detail||r.latest_sell1_vol>0)?{rawSell:sell}:{}
      if(detail){
        // An active listing is enough for the full-stack threshold. Stopping
        // chance-base searches also needs a matching previous snapshot.
        const active=Number.isFinite(r.latest_buy1_vol)&&r.latest_buy1_vol>0&&!(r.latest_sell1>raw)
        let ceiling:number|undefined
        if(active&&Array.isArray(r.history_rows)){
          let previous=0
          for(const h of r.history_rows){
            if(h?.item_name!==name||h.category_label!==item.category||h.currency_unit!==unit||h.error||h.error_info||
              !h.datetime||typeof h.datetime!=='string'||!(h.buy1_vol>0)||h.sell1>h.buy1)continue
            const stamp=Date.parse(h.datetime.replace(' ','T')+'+08:00')
            if(!filterQuote({buy:h.buy1,at:stamp},now)||stamp>=at||stamp<=previous)continue
            previous=stamp
            ceiling=h.buy1>=raw*.67&&h.buy1<=raw*1.5?stackValue(Math.max(raw,h.buy1),rate):undefined
          }
        }
        prices[en]={name,category:item.category,unit,raw,buy,at,...book,ceiling,active}
        continue
      }
      const checks=[r.latest_sell1,r.buy_avg,r.buy_avg_12h,r.prev_buy1]
      const confirmed=r.anomaly_count===0&&checks.every(n=>Number.isFinite(n)&&n>=raw*.67&&n<=raw*1.5)
        &&r.latest_sell1<=raw
      prices[en]={name,category:item.category,unit,raw,buy,at,...book,
        ceiling:confirmed?stackValue(Math.max(raw,...checks),rate):undefined}
    }
  }
  return prices
}
