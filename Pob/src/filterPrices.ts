import reference from '../data/filterReference.json' with {type:'json'}
import {hour,rateLeague,validQuote,type Exchange,type Quote} from './tradeRates.ts'

export const filterPricePath='/api/filter-prices'
export const materialNames=new Set([...reference.materials.flatMap(g=>g.bases),'Verisium','Breach Splinter','Simulacrum Splinter'])
export type MaterialPrice=Quote&{name:string,category:string,unit:'e'|'d',raw:number,ceiling?:number}
export type FilterPrices={league:string,fetchedAt:number,nextUpdate:number,prices:Record<string,MaterialPrice>,warning?:string}
export function activePrices(feed:FilterPrices|undefined,league:string,now:number){
  const prices=new Map<string,MaterialPrice>()
  if(!feed||league!==rateLeague||feed.league!==league||!(feed.fetchedAt<=now&&feed.nextUpdate>now&&
    feed.nextUpdate<=feed.fetchedAt+hour))return prices
  for(const [en,q] of Object.entries(feed.prices??{})){
    if(materialNames.has(en)&&validQuote(q,now))prices.set(en,q)
  }
  return prices
}

// The site's summary can mix days, units and stale OCR rows. Only exact names
// from the checked-in catalogue may reach the filter. Price alone never
// authorizes hiding: require corroboration and use the highest recent mark.
export function parseMaterials(rows:unknown,rates:Exchange,now:number){
  const prices:Record<string,MaterialPrice>={}
  if(!Array.isArray(rows)||rates.league!==rateLeague||rates.nextUpdate<=now)return prices
  const seen=new Set<string>()
  const divine=rates.divine&&validQuote(rates.divine,now)?rates.divine:undefined
  for(const group of rows){
    if(typeof group?.category_label!=='string'||!Array.isArray(group.items))continue
    for(const r of group.items){
      const en=r?.engname
      if(!materialNames.has(en))continue
      if(seen.has(en)){delete prices[en];continue}
      seen.add(en)
      const unit=r.currency_unit,raw=r.latest_buy1
      if(typeof r.item_name!=='string'||!r.item_name||r.error!==false||r.error_info||
        !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.latest_datetime)||!Number.isFinite(raw)||raw<=0)continue
      const time=Date.parse(r.latest_datetime.replace(' ','T')+'+08:00')
      if(!validQuote({buy:raw,at:time},now))continue
      const rate=unit==='e'?1:unit==='d'&&divine&&Math.abs(time-divine.at)<=hour?divine.buy:undefined
      if(!rate)continue
      const buy=raw*rate,at=unit==='e'?time:Math.min(time,divine!.at)
      if(!validQuote({buy,at},now))continue
      const checks=[r.latest_sell1,r.buy_avg,r.buy_avg_12h,r.prev_buy1]
      const confirmed=r.anomaly_count===0&&checks.every(n=>Number.isFinite(n)&&n>=raw*.67&&n<=raw*1.5)
        &&r.latest_sell1<=raw
      prices[en]={name:r.item_name.slice(0,60),category:group.category_label.slice(0,30),unit,raw,buy,at,
        ceiling:confirmed?Math.max(raw,...checks)*rate:undefined}
    }
  }
  return prices
}
