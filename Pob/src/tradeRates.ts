import {defaultRate,type Rates} from './tradePrices.ts'

// The source only identifies a season, not hardcore or permanent leagues.
export const rateLeague='瓦尔克拉斯征服者'
export const rateSeason='conquerors_of_wraeclast'
export const hour=3600000
export const retryDelay=5*60_000
export const ratePath='/api/trade-rates'
export type Quote={buy:number,at:number}
export type Exchange={league:string,seasonVerified?:boolean,fetchedAt:number,nextUpdate:number,divine?:Quote,chaos?:Quote,regal?:Quote,warning?:string}
export type Overrides={rate?:number,chaosRate?:number|null}

export function validQuote(q:Quote,now:number){
  return Number.isFinite(q?.buy)&&q.buy>0&&Number.isFinite(q.at)&&q.at<=now&&now-q.at<=3*hour
}

// Both the browser and MCP use the same local endpoint, never the trade cookie.
export async function readExchange(signal:AbortSignal,origin='',standalone?:()=>Promise<Exchange>):Promise<Exchange>{
  try{
    const response=await fetch(origin+ratePath,{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json',...origin&&{origin}},signal})
    if(response.status===404&&standalone)return standalone()
    if(!response.ok)throw Error()
    const data:Exchange=await response.json()
    const now=Date.now()
    if(data.league!==rateLeague||!Number.isFinite(data.fetchedAt)||data.fetchedAt>now||
      !Number.isFinite(data.nextUpdate)||data.nextUpdate<=now||data.nextUpdate>now+hour||
      data.warning!=null&&typeof data.warning!=='string')throw Error()
    return data
  }catch(e){
    signal.throwIfAborted()
    if(standalone&&e instanceof TypeError&&(e.cause as NodeJS.ErrnoException)?.code==='ECONNREFUSED')return standalone()
    const now=Date.now()
    return {league:rateLeague,fetchedAt:now,nextUpdate:now+retryDelay,warning:'本机汇率服务不可用，请检查或重启服务'}
  }
}

export function resolveRates(league:string,manual:Overrides,feed?:Exchange,now=Date.now()){
  const enabled=league===rateLeague
  const current=enabled&&feed?.league===league&&feed.nextUpdate>now?feed:undefined
  const d=manual.rate===undefined&&current?.divine&&validQuote(current.divine,now)?current.divine:undefined
  const c=manual.chaosRate===undefined&&current?.chaos&&validQuote(current.chaos,now)?current.chaos:undefined
  const rates:Rates={rate:manual.rate??d?.buy??defaultRate,
    chaosRate:manual.chaosRate===null?undefined:manual.chaosRate??c?.buy}
  const divine=d?'自动':manual.rate!==undefined?'手动':'参考值，非实时'
  const chaos=c?'自动':manual.chaosRate!=null?'手动':'不计入'
  const missing=manual.rate===undefined&&!d||manual.chaosRate===undefined&&!c
  const warning=missing?(!enabled?'此交易区没有自动行情':current?.warning??'未取得有效报价，请手动核对'):undefined
  const rateSource='1D '+divine+' · 1C '+chaos+(d||c?' · poecurrency.top 买入价':'')
  return {rates,rateSource,rateWarning:warning,rateTimes:d||c?{
    divine:d&&new Date(d.at).toISOString(),chaos:c&&new Date(c.at).toISOString(),
    nextUpdate:new Date(current!.nextUpdate).toISOString()}:undefined}
}
