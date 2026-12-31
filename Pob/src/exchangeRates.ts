import {hour,rateLeague,rateSeason,retryDelay,validQuote,type Exchange} from './tradeRates.ts'
import {bookRate,historicalPrices,marketItems,mergeMaterials,parseMaterials,type FilterPrices} from './filterPrices.ts'

// https://poecurrency.top/api.html#price — public OCR snapshots, for personal non-commercial use.
// Only fixed public URLs are used here. No access to the market session or build.
const api='https://poecurrency.top/api/'
const positive=(n:number)=>Number.isFinite(n)&&n>0
async function read(path:string,allowMissing=false){
  const r=await fetch(api+path,{redirect:'error',credentials:'omit',headers:{Accept:'application/json'},
    signal:AbortSignal.timeout(6000)})
  if(allowMissing&&r.status===404&&(await r.text()).trim()==='no data found')return null
  if(!r.ok)throw Error()
  return r.json()
}

export async function bulkQuotes(category:string,names:string[]){
  const seasons=await read('season_list?version=poe2')
  if(!Array.isArray(seasons)||seasons[0]!==rateSeason)throw Error('请核对国服赛季')
  const quotes=[]
  for(const name of new Set(names)){
    const params=new URLSearchParams({version:'2',category_label:category,item_name:name})
    const r=await read('db/latest?'+params,true).catch(()=>undefined)
    const at=Date.parse(String(r?.datetime).replace(' ','T')+'+08:00')
    if(!r){
      const known=r===null&&Array.from(marketItems.values()).some(item=>item.category===category&&item.name===name)
      quotes.push({name,warning:known?'本地目录已收录，行情站暂无报价，不能按零价估算':r===null?
        '未取得报价，请核对分类、名称和等级':'行情请求失败，请稍后重试'})
      continue
    }
    if(r.item_name===name&&r.category_label===category&&Date.now()-at>3*hour){
      quotes.push({name,time:r.datetime,warning:'报价已超过 3 小时'})
      continue
    }
    if(r.item_name!==name||r.category_label!==category||r.error||r.error_info||!['e','d'].includes(r.currency_unit)||
      !validQuote({buy:1,at},Date.now())||positive(r.buy1)&&r.sell1>r.buy1){
      quotes.push({name,warning:'报价异常或与查询条件不符'})
      continue
    }
    const side=(price:number,volume:number)=>positive(price)&&positive(volume)?{price,volume}:null
    quotes.push({name,time:r.datetime,unit:r.currency_unit,buy:side(r.buy1,r.buy1_vol),sell:side(r.sell1,r.sell1_vol)})
  }
  // Preserve input order in quotes and rank sell offers within each currency.
  const bids=quotes.flatMap(q=>q.sell?[{name:q.name,unit:q.unit,time:q.time,...q.sell}]:[])
  const quickSell=['e','d'].flatMap(unit=>bids.filter(q=>q.unit===unit)
    .sort((a,b)=>b.price-a.price||b.volume-a.volume))
  return {league:rateLeague,category,source:'poecurrency.top OCR 北京时间',quotes,quickSell}
}

type OrderBook={
  item_name:string,category_label:string,currency_unit:string,datetime:string,error?:boolean,error_info?:string
  buy1:number,sell1:number,buy1_vol:number,sell1_vol:number,buy2:number,sell2:number
}
function bookQuote(name:string,r:OrderBook|undefined,now:number){
  if(r?.item_name!==name||r.category_label!=='通货仓库'||r.currency_unit!=='e'||r.error||r.error_info||
    !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.datetime))return
  const q={buy:r.buy1,at:Date.parse(r.datetime.replace(' ','T')+'+08:00')}
  // Fractional regal trades (e.g. 1/3 vs 1/4 E) have coarser price steps.
  const spread=name==='富豪石'&&q.buy<1?1.4:1.2
  if(!validQuote(q,now)||![r.sell1,r.buy1_vol,r.sell1_vol].every(positive)||
    q.buy<r.sell1||q.buy>r.sell1*spread||positive(r.buy2)&&r.buy2<q.buy||positive(r.sell2)&&r.sell2>r.sell1)return
  return q
}

async function quote(name:string,now:number){
  const params=new URLSearchParams({version:'2',category_label:'通货仓库',item_name:name})
  const rows=await read('db/price?'+params+'&order=DESC&limit=1').catch(()=>null)
  const history=bookQuote(name,Array.isArray(rows)?rows[0]:undefined,now)
  // The two public feeds can be cached independently. Check the live book
  // when history has missed an hourly update, even before the 3h safety limit.
  if(history&&(name==='富豪石'||now-history.at<hour))return history
  const latest=bookQuote(name,await read('db/latest?'+params).catch(()=>undefined),now)
  return latest&&(!history||latest.at>history.at)?latest:history
}

async function load(leagues:()=>Promise<string[]>,now:number){
  try{
    const [names,seasons]=await Promise.all([leagues(),read('season_list?version=poe2')])
    if(!names.includes(rateLeague)||!Array.isArray(seasons)||seasons[0]!==rateSeason)
      return {warning:'当前赛季与国服交易区不匹配，请手动填写'}
    const [divine,chaos,regal]=await Promise.all(['神圣石','混沌石','富豪石'].map(name=>quote(name,now).catch(()=>undefined)))
    const missing=[!divine&&'神圣石',!chaos&&'混沌石'].filter(Boolean).join('、')
    return {seasonVerified:true,divine,chaos,regal,warning:missing?missing+' 报价缺失、过期或异常，请手动核对':undefined}
  }catch{return {warning:'未能读取国服行情，请手动核对'}}
}

// Fetch the public bulk feed only when the filter is open. Reuse the league
// and exchange checks and coalesce concurrent tabs without a background job.
export function createFilterPrices(exchange:ReturnType<typeof createExchangeRates>,initial?:FilterPrices,
  persist?:(data:FilterPrices)=>void){
  let cached=initial,pending:Promise<FilterPrices>|undefined
  async function fetchPrices(now:number):Promise<FilterPrices>{
    const boundary=now-now%hour
    const result={league:rateLeague,fetchedAt:now,nextUpdate:Math.min(boundary+hour,now+retryDelay),prices:{}}
    try{
      const rates=await exchange.get()
      result.nextUpdate=Math.min(rates.nextUpdate,result.nextUpdate)
      if(!rates.seasonVerified&&!rates.divine&&!rates.chaos&&!rates.regal)
        return {...result,warning:rates.warning??'无法确认国服赛季'}
      // All PoE2 categories, not just the currency tab. The summary may lag
      // behind the paginated item feed by hours. Never request individual items.
      const items:{eng_name:string,latest_buy1?:number}[]=[]
      for(let page=1;page<=10;page++){
        const data=await read('db/items?version=2&page='+page+'&limit=600').catch(()=>null)
        if(!Array.isArray(data?.items)||!data.items.length||data.page!==page)break
        items.push(...data.items)
        if(!(page<data.total_pages))break
      }
      // A missing live exchange rate must not block the E-denominated rows.
      // When necessary, take D from this batch or the saved filter snapshot.
      function parse(rows:unknown,detail:boolean){
        const parsed=parseMaterials(rows,rates,now,detail)
        if(rates.divine)return parsed
        const current=bookRate({...result,prices:parsed},rateLeague,now,'Divine Orb')
        const saved=bookRate(cached,rateLeague,now,'Divine Orb')
        const divine=current&&(!saved||current.at>=saved.at)?current:saved
        return divine?parseMaterials(rows,{...rates,divine},now,detail):parsed
      }
      let prices=parse(items,true)
      const empty=!Object.keys(prices).length
      const summary=empty||items.some(r=>marketItems.has(r?.eng_name)&&r.latest_buy1==null)
        ?await read('summary?version=2').catch(()=>null):null
      if(summary){
        for(const [en,q] of Object.entries(parse(summary,false))){
          if(!prices[en]||prices[en].at<q.at)prices[en]=q
        }
      }
      const history=historicalPrices(summary,now)
      // OCR publication can lag the hour. A few discontinued items should
      // not keep the entire catalogue on the faster retry schedule.
      const batch=Object.values(prices)
      if(batch.length&&batch.filter(q=>q.at<boundary).length>batch.length/2)
        result.nextUpdate=Math.min(result.nextUpdate,now+60_000)
      if(Object.keys(prices).length){
        // The site's price unit has no order book against itself.
        prices['Exalted Orb']={name:'崇高石',category:'通货仓库',unit:'e',raw:1,buy:1,ceiling:1,at:now}
        // Bulk pages often lag behind the individual books. Keep cached
        // exports and other readers of this endpoint on the same D/C marks.
        for(const [en,name,q] of [['Divine Orb','神圣石',rates.divine],['Chaos Orb','混沌石',rates.chaos]] as const){
          if(q&&validQuote(q,now)&&!(prices[en]?.at>q.at))
            prices[en]={name,category:'通货仓库',unit:'e',raw:q.buy,buy:q.buy,at:q.at,active:true}
        }
      }
      if(!Object.keys(prices).length)result.nextUpdate=Math.min(result.nextUpdate,now+retryDelay)
      return {...result,prices,history,warning:Object.keys(prices).length?undefined:'暂无有效国服报价'}
    }catch{return {...result,nextUpdate:now+retryDelay,warning:'国服物价暂不可用'}}
  }
  return async()=>{
    const now=Date.now()
    if(cached&&cached.nextUpdate>now&&cached.nextUpdate<=cached.fetchedAt+retryDelay)return cached
    pending??=fetchPrices(now).then(data=>{
      cached=mergeMaterials(cached,data,now)
      if(persist&&Object.keys(data.prices).length){
        try{persist(cached)}catch{cached.warning='本机行情缓存写入失败'}
      }
      return cached
    }).finally(()=>{pending=undefined})
    return pending
  }
}

// Activate on first use. Browsers and concurrent MCP requests share the same
// in-flight read and refresh clock. Cache failures too, to avoid retry storms.
export function createExchangeRates(leagues:()=>Promise<string[]>,refresh=true){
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
      // The source timestamps the hourly snapshot, not the time we opened
      // the page. Retry delayed or incomplete D/C updates on one shared clock.
      const due=data.divine&&data.chaos?Math.min(data.divine.at,data.chaos.at)+hour:now
      const nextUpdate=Math.max(now+retryDelay,due)
      cached={league:rateLeague,fetchedAt:now,nextUpdate,...data}
      schedule(cached.nextUpdate)
      return cached
    }).finally(()=>{pending=undefined})
    return pending
  }
  return {get,close(){refresh=false;clearTimeout(timer)}}
}
