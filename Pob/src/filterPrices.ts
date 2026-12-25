import catalogue from '../data/filterStacks.json' with {type:'json'}
import {hour,rateLeague,validQuote,type Exchange,type Quote} from './tradeRates.ts'

export const filterPricePath='/api/filter-prices'
export const marketItems=new Map<string,{name:string,category:string,cap:number}>(Object.entries(catalogue))
export const stackLimit=(en?:string)=>marketItems.get(en??'')?.cap
// Remove floating point noise at exact price boundaries (e.g. 0.29 × 20 = 5.8).
export const stackValue=(unit:number,count:number)=>Number((unit*count).toPrecision(14))
export type MaterialPrice=Quote&{name:string,category:string,unit:'e'|'d',raw:number,ceiling?:number,active?:boolean,quotedAt?:number}
export type FilterPrices={league:string,fetchedAt:number,nextUpdate:number,prices:Record<string,MaterialPrice>,warning?:string}
function currentFeed(feed:FilterPrices|undefined,league:string,now:number){
  return feed&&league===rateLeague&&feed.league===league&&feed.fetchedAt<=now&&feed.nextUpdate>now&&
    feed.nextUpdate<=feed.fetchedAt+hour?feed.prices:undefined
}
function checked(en:string,q:MaterialPrice|undefined,now:number){
  const item=marketItems.get(en)
  return item&&q&&item.name===q.name&&item.category===q.category&&validQuote(q,now)?q:undefined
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

// The site's summary can mix days, units and stale OCR rows. Only exact names
// from the checked-in catalogue may reach the filter. Validate current order
// quantities or corroborating quotes before allowing a low-price hide.
export function parseMaterials(rows:unknown,rates:Exchange,now:number,detail=false){
  const prices:Record<string,MaterialPrice>={}
  if(!Array.isArray(rows)||rates.league!==rateLeague||rates.nextUpdate<=now)return prices
  const seen=new Set<string>()
  const divine=rates.divine&&validQuote(rates.divine,now)?rates.divine:undefined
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
      const time=Date.parse(r.latest_datetime.replace(' ','T')+'+08:00')
      if(!validQuote({buy:raw,at:time},now))continue
      const rate=unit==='e'?1:unit==='d'&&divine&&Math.abs(time-divine.at)<=hour?divine.buy:undefined
      if(!rate)continue
      const buy=stackValue(raw,rate),at=unit==='e'?time:Math.min(time,divine!.at)
      if(!validQuote({buy,at},now))continue
      if(detail){
        // An active listing is enough for the full-stack threshold. Stopping
        // chance-base searches also needs a matching previous snapshot.
        const active=Number.isFinite(r.latest_buy1_vol)&&r.latest_buy1_vol>0&&!(r.latest_sell1>raw)
        let ceiling:number|undefined
        if(active&&Array.isArray(r.history_rows)){
          let previous=0
          for(const h of r.history_rows){
            if(h?.item_name!==name||h.category_label!==item.category||h.currency_unit!==unit||h.error||
              !h.datetime||typeof h.datetime!=='string'||!(h.buy1_vol>0)||h.sell1>h.buy1)continue
            const stamp=Date.parse(h.datetime.replace(' ','T')+'+08:00')
            if(!validQuote({buy:h.buy1,at:stamp},now)||stamp>=time||stamp<=previous)continue
            previous=stamp
            ceiling=h.buy1>=raw*.67&&h.buy1<=raw*1.5?stackValue(Math.max(raw,h.buy1),rate):undefined
          }
        }
        prices[en]={name,category:item.category,unit,raw,buy,at,quotedAt:unit==='d'?time:undefined,ceiling,active}
        continue
      }
      const checks=[r.latest_sell1,r.buy_avg,r.buy_avg_12h,r.prev_buy1]
      const confirmed=r.anomaly_count===0&&checks.every(n=>Number.isFinite(n)&&n>=raw*.67&&n<=raw*1.5)
        &&r.latest_sell1<=raw
      prices[en]={name,category:item.category,unit,raw,buy,at,quotedAt:unit==='d'?time:undefined,
        ceiling:confirmed?stackValue(Math.max(raw,...checks),rate):undefined}
    }
  }
  return prices
}
