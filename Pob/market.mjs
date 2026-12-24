export {filterMarket} from './filterMarket.mjs'
import {uniqueBases} from './src/uniqueFilter.ts'
import {whiteBases} from './src/whiteFilter.ts'
import {hour} from './src/tradeRates.ts'
import {marketLimits} from './marketLimits.mjs'
import {matchesPrice} from './src/tradePrices.ts'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {z} from 'zod'
import catalog from './data/trade.json' with {type:'json'}
import {jewelSearchStats} from './src/jewelStats.ts'
import {consumableCategories,purchaseStats} from './src/purchaseStats.ts'
import {readCandidate} from './src/rating.ts'
import {priceDraft,comparableItem} from './src/priceDraft.ts'
import {priceGroups,lifetime} from './src/valuation.ts'

const origin='https://poe.game.qq.com'
const categories=new Map(Object.entries(catalog.categories).map(([key,id])=>[id,key]))
categories.set('jewel','珠宝')
for(const [part,id] of Object.entries(consumableCategories))categories.set(id,part)
const currencies=new Map(catalog.currencies.map(c=>[c.id,c.text]))
const stats=new Set(catalog.stats.map(s=>s.id))
const uniqueNames=new Set(uniqueBases.map(x=>x.base.name))
const jewelIds=new Set(jewelSearchStats.map(s=>s.id))
const object=z.strictObject
const positive=z.number().positive()
const panels=['dps','pdps','edps','ar','ev','es','block','spirit']
const querySchema=object({
  status:object({option:z.enum(['securable','any'])}),
  name:z.string().trim().min(1).max(100).regex(/^[^\p{C}]+$/u).optional(),
  type:z.string().min(1).max(100).regex(/^[^\p{C}]+$/u).optional(),
  stats:z.array(z.discriminatedUnion('type',[
    object({type:z.literal('weight'),value:object({min:positive}),
      filters:z.array(object({id:z.string(),value:object({weight:positive})})).min(1).max(36)}),
    object({type:z.literal('and'),filters:z.array(object({id:z.string(),value:object({min:positive})})).min(1).max(36)}),
    object({type:z.literal('not'),filters:z.array(object({id:z.string()})).min(1).max(36)})
  ])).max(3).refine(groups=>{
    const order=['weight','and','not']
    return groups.every((g,i)=>!i||order.indexOf(groups[i-1].type)<order.indexOf(g.type))
  }),
  filters:object({
    type_filters:object({filters:object({category:object({option:z.string().refine(id=>categories.has(id))}),
      rarity:object({option:z.enum(['nonunique','unique'])})})}),
    equipment_filters:object({filters:z.partialRecord(z.enum(panels),object({min:positive}))}).optional(),
    req_filters:object({filters:object({lvl:object({max:z.int().min(1).max(100)})})}).optional(),
    trade_filters:object({filters:object({price:object({option:z.string().refine(id=>currencies.has(id)).optional(),max:positive})})}).optional()
  })
}).refine(q=>{
  const {category:{option:category},rarity}=q.filters.type_filters.filters
  if(rarity.option==='unique'?(!q.name||!q.type||q.status.option!=='securable'):q.name!=null)return false
  const allowed=category==='jewel'?jewelIds:category.startsWith('flask.')?null:stats
  return q.stats.every(g=>g.filters.every(f=>allowed?.has(f.id)||purchaseStats.some(s=>s.id===f.id&&s.categories.includes(category))))
})
const sessionValue=z.string().regex(/^[A-Za-z0-9._~-]{20,256}$/)
const command=z.discriminatedUnion('action',[
  object({action:z.literal('status')}),
  object({action:z.literal('whiteBase'),league:z.string().regex(/^[\p{L}\p{N}（）() ·_-]{1,64}$/u),
    base:z.string().refine(name=>whiteBases.has(name)),minLevel:z.number().int().min(1).max(100)}),
  object({action:z.literal('uniqueBase'),league:z.string().regex(/^[\p{L}\p{N}（）() ·_-]{1,64}$/u),base:z.string().refine(name=>uniqueNames.has(name))}),
  object({action:z.literal('connect'),session:sessionValue}),
  object({action:z.literal('disconnect')}),
  object({action:z.literal('search'),league:z.string().regex(/^[\p{L}\p{N}（）() ·_-]{1,64}$/u),
    query:querySchema,sort:z.enum([...panels,'sum','price']),limit:z.literal([10,30,100])}),
  object({action:z.literal('quote'),league:z.string().trim().regex(/^[\p{L}\p{N}（）() ·_-]{1,64}$/u),
    raw:z.string().min(1).max(32768),relaxed:z.boolean()}),
  object({action:z.literal('uniqueOffers'),league:z.string().trim().regex(/^[\p{L}\p{N}（）() ·_-]{1,64}$/u),
    raw:z.string().min(1).max(32768),budget:positive}),
  object({action:z.literal('next'),cursor:z.uuid()}),
  object({action:z.literal('travel'),travelId:z.uuid()})
])

const plain=s=>typeof s==='string'?s.replace(/\[[^\]|]*\|([^\]]+)\]/g,'$1').replace(/[\r\n]+/g,'').trim():''
const elements={4:'火焰',5:'冰霜',6:'闪电'}
const rarities=['普通','魔法','稀有']
const aliases={弓:'弓类',爪:'爪类',短杖:'权杖',胸甲:'护甲',盾:'盾牌',塔盾:'盾牌',圆盾:'盾牌',纹章盾:'盾牌'}
const panelsCN=/^(品质|物理伤害|元素伤害|火焰伤害|冰霜伤害|闪电伤害|混沌伤害|暴击率|暴击几率|每秒攻击次数|每秒施法次数|装填时间|精魂|武器范围|护甲|闪避值|能量护盾|格挡率|格挡几率|偏转值|符文结界|获得技能)$/

// Translate only item fields. Never forward raw responses, listing tokens, stash or seller details.
export function marketItem(row,league,query){
  const i=row?.item
  if(!i||!row.listing||i.identified===false||i.league&&i.league!==league)return
  const kind=query.filters.type_filters.filters.rarity.option
  const unique=i.frameType===3||i.rarity==='Unique'||i.rarity==='传奇'
  if(unique!==(kind==='unique')||unique&&plain(i.name)!==query.name)return
  const rarity=unique?'传奇':rarities[i.frameType]??({Normal:'普通',Magic:'魔法',Rare:'稀有'})[i.rarity]
  if(kind==='magic'&&rarity!=='魔法'||kind==='rare'&&rarity!=='稀有'||kind==='normal'&&rarity!=='普通')return
  const part=categories.get(query.filters.type_filters.filters.category.option)
  const base=plain(i.baseType||i.typeLine)
  if(!part||!rarity||!base||query.type&&base!==query.type||!Number.isInteger(i.ilvl))return
  const price=row.listing.price,limit=query.filters.trade_filters?.filters.price
  const amount=price?.amount,unit=plain(price?.currency)
  const priced=Number.isFinite(amount)&&amount>0&&unit
  if(limit&&!matchesPrice(amount,unit,limit))return
  const title=kind==='magic'?[plain(i.typeLine)||base,base]:rarity==='稀有'||unique?[plain(i.name),base]:[plain(i.typeLine)||base]
  const lines=['物品类别: '+part,'稀有度: '+rarity,...title,'--------']
  for(const prop of i.properties??[]){
    const key=plain(prop.name),values=prop.values??[]
    if(!values.length){
      const actual=aliases[key]??key
      if(catalog.categories[actual]&&actual!==part)return
      continue
    }
    if(!panelsCN.test(key))continue
    for(const [value,tag] of values){
      const label=key==='元素伤害'&&elements[tag]?elements[tag]+'伤害':key
      lines.push(label+': '+plain(String(value)))
    }
  }
  if((kind==='normal'||kind==='magic'||unique)&&Array.isArray(i.sockets)&&i.sockets.length)lines.push('插槽: '+'S'.repeat(i.sockets.length))
  lines.push('物品等级: '+i.ilvl)
  for(const req of i.requirements??[]){
    const key=plain(req.name),value=req.values?.[0]?.[0]
    if(!['等级','力量','敏捷','智慧'].includes(key))continue
    if(!/^\d+$/.test(String(value)))return
    if(key==='等级'&&+value>query.filters.req_filters?.filters.lvl.max)return
    lines.push(key+': '+value)
  }
  for(const [key,kind] of [['implicitMods','基底词缀'],['runeMods','符文'],['enchantMods','显式词缀'],
    ['fracturedMods','显式词缀'],['explicitMods','显式词缀'],['craftedMods','显式词缀'],['desecratedMods','显式词缀']]){
    for(const m of i[key]??[]){
      const description=m.description??m
      // Keep multi-line unique effects separate, just like copied game text.
      const parts=unique?String(description).split(/\r\n?|\n/).map(plain).filter(Boolean):[]
      const line=parts.length>1&&parts.every(s=>!/^({|---)/.test(s))?parts.join('\n'):plain(description)
      if(!line||/^羁绊\s*[:：]/.test(line))continue
      const affix=m.mods?.[0],tier=/^([PS])(\d+)$/.exec(affix?.tier)
      const header=tier&&kind==='显式词缀'?(tier[1]==='P'?'前缀':'后缀')+' “'+plain(affix.name)+'” (等阶: '+tier[2]+')':kind
      const special={enchantMods:'附魔属性',desecratedMods:'渎灵词缀',fracturedMods:'破碎的 '+(tier?header:'前缀')}
      lines.push('{ '+(kind==='nonunique'?header:special[key]??header)+' }',line)
    }
  }
  if(i.split)lines.push('--------','分裂之物')
  if(i.mirrored||i.duplicated)lines.push('--------','已镜像')
  if(i.corrupted)lines.push('--------','已腐化')
  const raw=lines.join('\n')
  if(raw.length>32768)return
  const dps=i.extended?.dps
  const occupied=Array.isArray(i.socketedItems)&&i.socketedItems.length?i.socketedItems.length:undefined
  // Keep the exact listing text stable for old shopping links.
  const sockets=Array.isArray(i.sockets)?{socketCount:i.sockets.length}:{}
  return {raw,...sockets,...(occupied?{occupied}:{}),price:priced?amount+' '+(currencies.get(unit)??unit):'',marketDps:Number.isFinite(dps)?dps:undefined}
}

class MarketError extends Error{
  constructor(status,message){super(message);this.status=status}
}
const badData=()=>new MarketError(502,'国服市集返回的数据不完整，请稍后重试。')
const login=()=>new MarketError(401,'请重新连接国服市集，登录会话缺失或已失效。')
const expired=()=>new MarketError(410,'藏身处链接已失效，请重新搜索。')
function limited(seconds){
  return Object.assign(new MarketError(429,'市集限流中，请在 '+seconds+' 秒后重试。'),{retryAfter:seconds})
}
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,1024}$/.test(id)

// One local service owns one in-memory session and one outstanding result set.
// The browser may continue that set, but cannot supply detail IDs or remote URLs.
export function createMarket(request=fetch,interval=2200,store,limits=marketLimits(interval)){
  const saved=sessionValue.safeParse(store?.load())
  let session=saved.success?saved.data:'',verified=false,pending,active,samplePage
  // Only a hideout token from this session's fetched listings can be used.
  // The regular whisper token would contact the seller and is never accepted.
  const destinations=new Map()
  const quotes=new Map()
  const whiteSamples=[]
  const uniqueSamples=new Map()
  function destination(token,league,queryId){
    if(typeof token!=='string'||!token.trim()||token.length>8192)return
    const now=Date.now()
    for(const [id,entry] of destinations){
      if(entry.expires>now&&destinations.size<1600)break
      destinations.delete(id)
    }
    const id=randomUUID()
    destinations.set(id,{token,referer:origin+'/trade2/search/poe2/'+encodeURIComponent(league)+'/'+queryId,expires:now+240000})
    return id
  }
  function clear(){
    active?.abort()
    pending=undefined
    samplePage=undefined
    destinations.clear()
    quotes.clear()
    whiteSamples.length=0
    uniqueSamples.clear()
    session=''
    verified=false
  }
  async function call(path,signal,payload,destination){
    const now=Date.now(),delay=limits.delay(path,now)
    if(destination&&destination.expires<=now+delay)throw expired()
    // Release the shared request slot for long waits. Search clients can
    // resume a detail page by cursor without repeating the original POST.
    if(delay>15000)throw limited(Math.ceil(delay/1000))
    if(delay>0)await sleep(delay,undefined,{signal})
    signal.throwIfAborted()
    if(destination&&destination.expires<=Date.now())throw expired()
    limits.sent(Date.now())
    const response=await request(origin+'/api/trade2/'+path,{
      method:payload?'POST':'GET',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
      headers:{Accept:'application/json','User-Agent':'Poe2CN-PoB/0.11 (local trade search)',
        Cookie:'POESESSID='+session,...payload&&{'Content-Type':'application/json'},
        ...destination&&{Origin:origin,Referer:destination.referer,'X-Requested-With':'XMLHttpRequest'}},
      body:payload&&JSON.stringify(payload)
    })
    limits.observe(path,response,Date.now())
    signal.throwIfAborted()
    if(response.status===401){
      clear()
      try{store?.remove()}catch{throw new MarketError(401,'会话已失效，本机记录清除失败，请重新设置。')}
      throw login()
    }
    if(response.status===403)throw new MarketError(403,destination?
      '市集拒绝传送（403）。请确认游戏角色在线、网页与游戏登录同一账号，再重试或打开该轮市集。':
      '国服市集拒绝访问，请核对登录状态或稍后再试。')
    if(response.status===429)throw limited(Math.max(1,Math.ceil(limits.delay(path,Date.now())/1000)))
    if(path==='whisper'){
      if([404,410].includes(response.status))throw expired()
      if(!response.ok)throw new MarketError(502,'未能确认传送。请先检查游戏状态，再重试或重新搜索。')
      const body=await response.text()
      const data=body.trim()?JSON.parse(body):{}
      signal.throwIfAborted()
      if(!data||typeof data!=='object'||Array.isArray(data)||data.error||data.success===false||data.result===false)
        throw new MarketError(400,'市集未接受传送。请确认角色在线后重试，挂牌失效时请重新搜索。')
      return {sent:true}
    }
    if(response.status===400)throw new MarketError(400,'市集未接受本轮条件，请减少筛选项或调整排序。')
    if(!response.ok)throw badData()
    const data=await response.json()
    signal.throwIfAborted()
    if(!Array.isArray(data?.result))throw badData()
    verified=true
    return data
  }
  // Higher floors are subsets only when the entire result was fetched, or all ten
  // lowest listings still qualify. Never fill gaps in a truncated page by guessing.
  function cachedWhite({league,base,minLevel}){
    const now=Date.now()
    for(const {sample,levels,complete} of whiteSamples){
      if(sample.league!==league||sample.base!==base||sample.minLevel>minLevel||
        sample.at>now||now-sample.at>=hour)continue
      const offers=sample.offers.filter((_,i)=>levels[i]>=minLevel)
      if(minLevel!==sample.minLevel&&!complete&&offers.length!==10)continue
      if(offers.some(o=>now-o.indexed>24*hour))continue
      return {...sample,minLevel,offers}
    }
  }
  // Only return numeric seller IDs scoped to this sample.
  async function sampleBase({action,league,base,minLevel},signal){
    const white=action==='whiteBase'
    const query={status:{option:'securable'},type:base,stats:[],filters:{
      type_filters:{filters:white?{rarity:{option:'normal'},ilvl:{min:minLevel}}:{rarity:{option:'unique'}}},
      ...white&&{misc_filters:{filters:{corrupted:{option:'false'}}}},
      trade_filters:{filters:{indexed:{option:'1day'}}}}}
    // A rate-limited detail request should not cost another search on resume.
    const key=JSON.stringify([action,league,base,minLevel])
    if(samplePage?.key!==key||samplePage.expires<=Date.now()){
      const search=await call('search/poe2/'+encodeURIComponent(league),signal,{query,sort:white?{price:'asc'}:{indexed:'desc'}})
      const ids=search.result.slice(0,10)
      if(!ids.every(validId)||ids.length&&!validId(search.id))throw badData()
      samplePage={key,ids,id:search.id,complete:search.total===ids.length&&search.result.length===ids.length,expires:Date.now()+120000}
    }
    const {ids,id,complete:full}=samplePage
    let rows
    try{rows=ids.length?(await call('fetch/'+ids.join(',')+'?query='+id,signal)).result:[]}
    catch(e){
      if(e.status!==429)samplePage=undefined
      throw e
    }
    samplePage=undefined
    const offers=[],levels=[],seen=new Set(),accounts=new Map(),patterns=new Map(),at=Date.now()
    let variants=false
    for(const row of rows){
      const i=row?.item,p=row?.listing?.price,account=plain(row?.listing?.account?.name).toLowerCase()
      const date=Date.parse(row?.listing?.indexed)
      if(!i||!ids.includes(row.id)||seen.has(row.id)||i.league!==league||plain(i.baseType||i.typeLine)!==base||
        (!white&&!(i.frameType===3||i.rarity==='Unique'||i.rarity==='传奇'))||
        !account||!Number.isFinite(date)||date>at||at-date>86400000||
        !Number.isFinite(p?.amount)||p.amount<=0||typeof p.currency!=='string')continue
      seen.add(row.id)
      if(!accounts.has(account))accounts.set(account,accounts.size)
      if(white){
        // Exclude socket, quality and special-state premiums from the plain base floor.
        if(i.frameType!==0||i.identified===false||!Number.isInteger(i.ilvl)||i.ilvl<minLevel||i.ilvl>100||
          i.quality||i.craftedMods?.length||i.desecratedMods?.length||
          i.corrupted||i.mirrored||i.duplicated||i.split||i.sockets?.length||i.socketedItems?.length||
          i.runeMods?.length||i.enchantMods?.length||i.explicitMods?.length||i.fracturedMods?.length||
          i.properties?.some(prop=>['品质','Quality'].includes(plain(prop.name))))continue
        offers.push({unit:p.currency,amount:p.amount,seller:accounts.get(account),indexed:date})
        levels.push(i.ilvl)
        continue
      }
      const name=i.identified===false?'':plain(i.name)
      // Protect varying explicit modifiers even if the local catalogue lacks a random marker.
      if(name&&Array.isArray(i.explicitMods)){
        const pattern=i.explicitMods.map(line=>plain(line).replace(/\d+(?:\.\d+)?/g,'#')).sort().join('\n')
        if(patterns.has(name)&&patterns.get(name)!==pattern)variants=true
        patterns.set(name,pattern)
      }
      offers.push({name,unit:p.currency,amount:p.amount,seller:accounts.get(account)})
    }
    if(white){
      const sample={league,base,minLevel,at,offers}
      const complete=full&&seen.size===ids.length
      whiteSamples.unshift({sample,levels,complete})
      if(whiteSamples.length>256)whiteSamples.pop()
      return sample
    }
    const sample={league,base,at,offers,variants,complete:ids.length>0&&offers.length===ids.length}
    // Multiple tabs walk the same catalogue. Keep their sample time unchanged.
    if(uniqueSamples.size>=512)uniqueSamples.delete(uniqueSamples.keys().next().value)
    uniqueSamples.set(JSON.stringify([league,base]),sample)
    return sample
  }
  // Read the lowest identified instant listing independently of roll and quality filters.
  async function uniqueOffers(league,query,signal,budget){
    const floorQuery={...query,status:{option:'securable'},stats:[],filters:{
      type_filters:query.filters.type_filters,trade_filters:{filters:{price:{option:'exalted',...budget&&{max:budget}}}}}}
    const search=await call('search/poe2/'+encodeURIComponent(league),signal,{query:floorQuery,sort:{price:'asc'}})
    const ids=search.result.slice(0,budget?60:10)
    if(!ids.every(validId)||ids.length&&!validId(search.id))throw badData()
    const prices=[],offers=[],seen=new Set()
    for(let n=0;n<ids.length;n+=10){
      const batch=ids.slice(n,n+10)
      const data=await call('fetch/'+batch.join(',')+'?query='+search.id,signal)
      for(const row of data.result){
      const i=row?.item,p=row?.listing?.price
      if(!batch.includes(row?.id)||seen.has(row.id)||!i||i.league!==league||i.identified===false||
        !(i.frameType===3||i.rarity==='Unique'||i.rarity==='传奇')||
        plain(i.name)!==query.name||plain(i.baseType||i.typeLine)!==query.type||
        p?.currency!=='exalted'||!Number.isFinite(p.amount)||p.amount<=0)continue
      seen.add(row.id)
      prices.push(p.amount)
      if(budget&&p.amount<=budget){
        const item=marketItem(row,league,floorQuery)
        if(item)offers.push({raw:item.raw,price:p.amount})
      }
      }
    }
    if(budget)return {offers,requested:ids.length,total:search.total,queryId:validId(search.id)?search.id:undefined}
    return prices.length?{price:Math.min(...prices),queryId:search.id,requested:ids.length}:null
  }
  // Quote searches never touch the purchase cursor, create travel tokens or forward item text.
  async function quote({league,raw,relaxed},signal){
    const target=readCandidate(raw)
    let draft
    try{draft=target&&priceDraft(target)}catch{}
    if(!draft||draft.blocked||relaxed&&!draft.optional.length)
      throw new MarketError(400,draft?.blocked||'请核对估价物品和可放宽的属性。')
    const query=draft.query(relaxed)
    const key=JSON.stringify([league,raw,relaxed])
    const search=await call('search/poe2/'+encodeURIComponent(league),signal,{query,sort:{price:'asc'}})
    const ids=search.result.slice(0,30)
    if(!ids.every(validId)||ids.length&&!validId(search.id))throw badData()
    const rows=[]
    for(let start=0;start<ids.length;start+=10){
      const slice=ids.slice(start,start+10)
      const data=await call('fetch/'+slice.join(',')+'?query='+search.id,signal)
      rows.push(...data.result.slice(0,slice.length))
    }
    const collected=Date.now(),excluded={},listed=new Map()
    function omit(reason,n=1){excluded[reason]=(excluded[reason]??0)+n}
    if(rows.length<ids.length)omit('挂牌已失效',ids.length-rows.length)
    for(const row of rows){
      if(!row?.item||!row.listing||!validId(row.id)||!ids.includes(row.id)){omit('挂牌标识缺失或不符');continue}
      if(row.item.league!==league){omit('交易区不符或缺失');continue}
      const date=row.listing.indexed
      const at=typeof date==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(date)?Date.parse(date):NaN
      if(!Number.isFinite(at)||at>collected){omit('挂牌时间无效');continue}
      if(collected-at>lifetime){omit('超过 48 小时');continue}
      if(listed.has(row.id)){
        omit('重复挂牌')
        if(listed.get(row.id).at>=at)continue
      }
      listed.set(row.id,{row,at})
    }
    const sellers=new Map()
    for(const [id,{row,at}] of listed){
      const {amount:price,currency:unit}=row.listing.price??{}
      if(!Number.isFinite(price)||price<=0||typeof unit!=='string'||!/^[a-z0-9_-]{1,64}$/i.test(unit)){
        omit('无有效标价');continue
      }
      const item=marketItem(row,league,query)
      const candidate=item&&readCandidate(item.raw)
      if(!candidate){omit('名称、基底、稀有度不符或无法解析');continue}
      const reason=comparableItem(target,candidate,draft,relaxed)
      if(reason){omit(reason);continue}
      const seller=plain(row.listing.account?.name).toLowerCase()
      const sellerKey=JSON.stringify([unit,seller?'account':'listing',seller||id])
      const prev=sellers.get(sellerKey)
      if(prev){
        omit('同卖家同币种')
        if(prev.price<=price)continue
      }
      sellers.set(sellerKey,{price,at,unit,byListing:!seller})
    }
    const byCurrency=new Map()
    for(const {unit,...sample} of sellers.values()){
      if(!byCurrency.has(unit))byCurrency.set(unit,[])
      byCurrency.get(unit).push(sample)
    }
    const groups=priceGroups(byCurrency).map(group=>{
      const samples=byCurrency.get(group.currency)
      if(group.excluded)omit('异常价格',group.excluded)
      return {...group,unit:group.currency,currency:currencies.get(group.currency)??group.currency,
        byListing:samples.filter(r=>r.byListing).length,samples:samples.map(({price,at})=>({price,at}))}
    })
    let floor
    if(draft.unique)try{floor=await uniqueOffers(league,query,signal)}catch(e){
      if(signal.aborted||e.status===401||e.status===403)throw e
      floor={error:'同名低价查询暂不可用，以下保留严格估价。'}
    }
    const result={league,relaxed,query,floor,queryId:validId(search.id)?search.id:undefined,
      total:Number.isSafeInteger(search.total)?search.total:ids.length,requested:ids.length,collected,groups,excluded}
    const expires=Math.min(collected+120000,...[...sellers.values()].map(r=>r.at+lifetime))
    for(const [k,v] of quotes)if(v.expires<=collected)quotes.delete(k)
    if(quotes.size>=32)quotes.delete(quotes.keys().next().value)
    quotes.set(key,{result,expires})
    return result
  }
  async function batch(input,signal){
    let state=pending
    if(input.action==='search'){
      const {league,sort,query,limit}=input
      if(sort==='sum'&&query.stats[0]?.type!=='weight')throw new MarketError(400,'缺少加权条件。')
      const order=sort==='price'?{price:'asc'}:{[sort==='sum'?'statgroup.0':sort]:'desc'}
      const result=await call('search/poe2/'+encodeURIComponent(league),signal,{query,sort:order})
      const ids=result.result.slice(0,limit)
      if(!ids.every(validId)||ids.length&&!validId(result.id))throw badData()
      const total=Number.isSafeInteger(result.total)?result.total:result.result.length
      state={league,query,ids,id:result.id,total,cursor:randomUUID()}
    }
    const {league,query,ids,id,total}=state
    const items=[],slice=ids.slice(0,10)
    if(slice.length){
      let data
      try{data=await call('fetch/'+slice.join(',')+'?query='+id,signal)}
      catch(e){
        if(!signal.aborted&&e.status===429){
          pending=state
          e.cursor=state.cursor
        }
        throw e
      }
      for(const row of data.result.slice(0,slice.length)){
        const item=marketItem(row,league,query)
        if(item)items.push({...item,travelId:destination(row.listing.hideout_token,league,id)})
      }
    }
    pending=ids.length>10?{...state,ids:ids.slice(10),cursor:randomUUID()}:undefined
    return {total,items,requested:slice.length,cursor:pending?.cursor,queryId:id,travelSupported:true}
  }
  return async (body,clientSignal=new AbortController().signal)=>{
    const parsed=command.safeParse(body)
    if(!parsed.success)return [400,{error:'请检查市集筛选条件或会话格式。'}]
    const input=parsed.data
    if(input.action==='connect'||input.action==='disconnect'){
      try{
        if(input.action==='connect')store?.save(input.session)
        else store?.remove()
      }catch{
        return [500,{error:'无法保存或清除本机会话，请检查 Windows 加密服务和本地目录权限后重试。'}]
      }
      clear()
      if(input.action==='connect')session=input.session
    }
    const retryAfter=limits.retryAfter(Date.now())
    if(['status','connect','disconnect'].includes(input.action)){
      const pacing=input.action==='status'&&limits.status(Date.now())
      return [200,{connected:!!session,verified,...retryAfter&&{retryAfter},...pacing&&{pacing}}]
    }
    if(!session)return [401,{error:login().message}]
    if(input.action==='whiteBase'){
      const cached=cachedWhite(input)
      if(cached)return [200,cached]
    }
    if(input.action==='uniqueBase'){
      const cached=uniqueSamples.get(JSON.stringify([input.league,input.base]))
      const now=Date.now()
      if(cached&&cached.at<=now&&now-cached.at<hour)return [200,cached]
    }
    if(input.action==='quote'){
      const cached=quotes.get(JSON.stringify([input.league,input.raw,input.relaxed]))
      if(cached&&cached.expires>Date.now())return [200,{...cached.result,cached:true}]
    }
    if(active)return [409,{error:'已有市集请求正在运行，请稍后重试。'}]
    if(input.action==='next'&&pending?.cursor!==input.cursor)return [409,{error:'上一次查询已结束，请重新搜索。'}]
    if(retryAfter)return [429,{error:limited(retryAfter).message,retryAfter}]
    active=new AbortController()
    const signal=AbortSignal.any([active.signal,clientSignal])
    try{
      if(input.action==='uniqueBase'||input.action==='whiteBase')return [200,await sampleBase(input,signal)]
      if(input.action==='uniqueOffers'){
        const target=readCandidate(input.raw)
        let draft
        try{draft=target&&priceDraft(target)}catch{}
        if(!draft?.unique)throw new MarketError(400,'请选择已鉴定的传奇装备。')
        return [200,await uniqueOffers(input.league,draft.query(false),signal,input.budget)]
      }
      if(input.action==='quote')return [200,await quote(input,signal)]
      if(input.action==='travel'){
        const entry=destinations.get(input.travelId)
        if(!entry)throw expired()
        // The active request lock prevents double clicks. Only a confirmed
        // success consumes the entry. Never resend a travel request automatically.
        const result=await call('whisper',signal,{token:entry.token},entry)
        destinations.delete(input.travelId)
        return [200,result]
      }
      return [200,await batch(input,signal)]
    }
    catch(e){
      if(input.action==='travel'&&e instanceof MarketError&&e.status===410)destinations.delete(input.travelId)
      if(e instanceof MarketError)return [e.status,{error:e.message,...e.retryAfter&&{retryAfter:e.retryAfter},...e.cursor&&{cursor:e.cursor}}]
      if(input.action==='travel')return [502,{error:'未能确认前往请求，请先检查游戏状态。'}]
      return [502,{error:signal.aborted?'市集搜索已停止。':'未能读取国服市集，请检查网络或稍后重试。'}]
    }finally{active=undefined}
  }
}
