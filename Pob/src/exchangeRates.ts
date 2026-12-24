import {hour,rateLeague,rateSeason,validQuote,type Exchange} from './tradeRates.ts'
import {parseMaterials,type FilterPrices} from './filterPrices.ts'

// https://poecurrency.top/api.html#price — public OCR snapshots, for personal non-commercial use.
// Only fixed public URLs are used here. No access to the market session or build.
const api='https://poecurrency.top/api/'
const positive=(n:number)=>Number.isFinite(n)&&n>0
export async function readTradeLeagues():Promise<string[]>{
  const response=await fetch('https://poe.game.qq.com/api/trade2/data/leagues',{redirect:'error',signal:AbortSignal.timeout(6000)})
  if(!response.ok)throw Error()
  const {result}=await response.json()
  const names=Array.isArray(result)?result.filter(l=>l?.realm==='poe2'&&typeof l.id==='string').map(l=>l.id):[]
  if(!names.length)throw Error()
  return names
}
async function read(path:string){
  const r=await fetch(api+path,{redirect:'error',credentials:'omit',headers:{Accept:'application/json'},
    signal:AbortSignal.timeout(6000)})
  if(!r.ok)throw Error()
  return r.json()
}

export async function bulkQuotes(category:string,names:string[]){
  const seasons=await read('season_list?version=poe2')
  if(!Array.isArray(seasons)||seasons[0]!==rateSeason)throw Error('请核对国服赛季')
  const quotes=[]
  for(const name of new Set(names)){
    const params=new URLSearchParams({version:'2',category_label:category,item_name:name})
    const r=await read('db/latest?'+params).catch(()=>null)
    const at=Date.parse(String(r?.datetime).replace(' ','T')+'+08:00')
    if(!r){
      quotes.push({name,warning:'未取得报价，请核对分类、名称和等级或稍后重试'})
      continue
    }
    if(r.item_name===name&&r.category_label===category&&Date.now()-at>3*hour){
      quotes.push({name,time:r.datetime,warning:'报价已超过 3 小时'})
      continue
    }
    if(r.item_name!==name||r.category_label!==category||r.error||!['e','d'].includes(r.currency_unit)||
      !validQuote({buy:1,at},Date.now())||positive(r.buy1)&&r.sell1>r.buy1){
      quotes.push({name,warning:'报价异常或与查询条件不符'})
      continue
    }
    const side=(price:number,volume:number)=>positive(price)&&positive(volume)?{price,volume}:null
    quotes.push({name,time:r.datetime,unit:r.currency_unit,buy:side(r.buy1,r.buy1_vol),sell:side(r.sell1,r.sell1_vol)})
  }
  return {league:rateLeague,category,source:'poecurrency.top OCR 北京时间',quotes}
}

async function quote(name:string,now:number){
  const params=new URLSearchParams({version:'2',category_label:'通货仓库',item_name:name,order:'DESC',limit:'1'})
  const rows=await read('db/price?'+params)
  const r=Array.isArray(rows)&&rows[0]
  if(r?.item_name!==name||r.category_label!=='通货仓库'||r.currency_unit!=='e'||r.error||
    !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.datetime))return
  const q={buy:r.buy1,at:Date.parse(r.datetime.replace(' ','T')+'+08:00')}
  // Fractional regal trades (e.g. 1/3 vs 1/4 E) have coarser price steps.
  const spread=name==='富豪石'&&q.buy<1?1.4:1.2
  if(!validQuote(q,now)||![r.sell1,r.buy1_vol,r.sell1_vol].every(positive)||
    q.buy<r.sell1||q.buy>r.sell1*spread||positive(r.buy2)&&r.buy2<q.buy||positive(r.sell2)&&r.sell2>r.sell1)return
  return q
}

async function load(leagues:typeof readTradeLeagues,now:number){
  try{
    const [names,seasons]=await Promise.all([leagues(),read('season_list?version=poe2')])
    if(!names.includes(rateLeague)||!Array.isArray(seasons)||seasons[0]!==rateSeason)
      return {warning:'当前赛季与国服交易区不匹配，请手动填写'}
    const [divine,chaos,regal]=await Promise.all(['神圣石','混沌石','富豪石'].map(name=>quote(name,now).catch(()=>undefined)))
    const missing=[!divine&&'神圣石',!chaos&&'混沌石'].filter(Boolean).join('、')
    return {divine,chaos,regal,warning:missing?missing+' 报价缺失、过期或异常，请手动核对':undefined}
  }catch{return {warning:'未能读取国服行情，请手动核对'}}
}

// Fetch the public bulk feed only when the filter is open. Reuse the league
// and exchange checks and coalesce concurrent tabs without a background job.
export function createFilterPrices(exchange:ReturnType<typeof createExchangeRates>){
  let cached:FilterPrices|undefined,pending:Promise<FilterPrices>|undefined
  async function fetchPrices(now:number):Promise<FilterPrices>{
    const result={league:rateLeague,fetchedAt:now,nextUpdate:now+hour,prices:{}}
    try{
      const rates=await exchange.get()
      if(!rates.divine&&!rates.chaos&&!rates.regal)
        return {...result,warning:rates.warning??'无法确认国服赛季'}
      result.nextUpdate=Math.min(rates.nextUpdate,result.nextUpdate)
      const prices=parseMaterials(await read('summary?version=2'),rates,now)
      return {...result,prices,warning:Object.keys(prices).length?undefined:'暂无有效国服报价'}
    }catch{return {...result,nextUpdate:now+300000,warning:'国服物价暂不可用'}}
  }
  return async()=>{
    const now=Date.now()
    if(cached&&cached.nextUpdate>now)return cached
    pending??=fetchPrices(now).then(data=>cached=data).finally(()=>{pending=undefined})
    return pending
  }
}

// Activate on first use. Browsers and concurrent MCP requests share the same
// in-flight read and refresh clock. Cache failures too, to avoid retry storms.
export function createExchangeRates(leagues=readTradeLeagues,refresh=true){
  let cached:Exchange|undefined,pending:Promise<Exchange>|undefined,timer:NodeJS.Timeout|undefined
  function schedule(next:number){
    if(refresh&&!timer)timer=setTimeout(()=>{
      timer=undefined
      void get()
    },Math.max(1,next-Date.now())).unref()
  }
  async function get():Promise<Exchange>{
    if(pending)return pending
    const now=Date.now()
    if(cached&&now<cached.nextUpdate){
      schedule(cached.nextUpdate)
      return cached
    }
    clearTimeout(timer)
    timer=undefined
    pending=load(leagues,now).then(data=>{
      cached={league:rateLeague,fetchedAt:now,nextUpdate:now+hour,...data}
      schedule(cached.nextUpdate)
      return cached
    }).finally(()=>{pending=undefined})
    return pending
  }
  return {get,close(){refresh=false;clearTimeout(timer)}}
}
