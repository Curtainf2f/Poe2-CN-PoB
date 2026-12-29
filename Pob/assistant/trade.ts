import {z} from 'zod'
import catalog from '../data/trade.json' with {type:'json'}
import {runeChoices,upgradeOptions,type Projection} from '../src/tradePotential.ts'
import {itemSearch,rankItems} from '../src/itemTrade.ts'
import {weaponTypes} from '../src/equipment.ts'
import {marketURL} from '../src/valuation.ts'
import {handChoices,tradeSlots,canonicalPart,tradeGains,tradeTarget,goals,defaultTradeGoal,marketStats,excludedStats,tradePolicy} from '../src/tradeGains.ts'
import {createDiscovery,discoveryBudget} from '../src/tradeDiscovery.ts'
import {ranked,tradeLink,validLeague,panelFields,type Filters} from '../src/tradeSearch.ts'
import {baseChoices,probeBases,suggestPanel,panelOptions,makeSearch,itemPanel} from '../src/tradeStrategy.ts'
import {allowedListings,rankTrials,scoredTrials,scoringBaseline} from '../src/tradeWeapons.ts'
import {effectOf,speedId,trialItem} from '../src/tradeScoring.ts'
import {searchRounds} from '../src/tradeRounds.ts'
import {autoSearch,liveBudget,liveRoundSize,MarketFailure,type Progress} from '../src/tradeAuto.ts'
import type {Listing} from '../src/tradeListings.ts'
import {searchCurrencies} from '../src/tradePrices.ts'
import {rateLeague,readExchange,resolveRates} from '../src/tradeRates.ts'
import {bulkQuotes,createExchangeRates} from '../src/exchangeRates.ts'
import {load,tradeContext} from './plans.ts'
import {snapshotPath} from './snapshot.ts'
import {weaponComparison} from '../src/weaponComparison.ts'
import {rotationScenario} from './combat.ts'
import {name,tool} from './common.ts'
import {itemInfo,projectRoot} from './saves.ts'
import {weightInput} from './weights.ts'
import {baseline} from '../src/assessment.ts'
import {restoreFocus} from '../src/encounter.ts'
import {emptySlots,optimizeOutfit,outfitNeeds,outfitChoices,dimensions} from '../src/outfit.ts'
import {collectOutfit,outfitRounds} from '../src/outfitSearch.ts'
import {shoppingLink} from '../src/purchase.ts'
import {jewelNotice,jewelSearch,rankJewels} from '../src/jewelTrade.ts'
import {jewelSearchStats} from '../src/jewelStats.ts'

const origin='http://127.0.0.1:18742'
const settings=origin+'/#trade'
// No session needed for public rates. With an old or stopped tray service,
// keep a one-hour on-demand cache in this MCP process.
// Never bypass the local market queue to refresh leagues. The public rate
// feed still checks its season against the bundled league snapshot.
const standaloneRates=createExchangeRates(async()=>catalog.leagues,false)
const pacing=z.object({wait:z.int().nonnegative(),windows:z.array(z.object({
  max:z.int().positive(),seconds:z.int().positive(),used:z.int().nonnegative()
})).optional()})
const status=z.object({connected:z.boolean(),verified:z.boolean(),retryAfter:z.int().positive().optional(),
  traffic:z.object({mode:z.enum(['slow','normal','fast','paused']),active:z.boolean(),queued:z.int().nonnegative(),wait:z.int().nonnegative()}).optional(),
  pacing:z.object({search:pacing.optional(),fetch:pacing.optional()}).optional()})
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,1024}$/)
const page=z.object({
  total:z.int().nonnegative(),requested:z.int().min(0).max(10),cursor:z.uuid().optional(),queryId:id.optional(),
  items:z.array(z.object({raw:z.string().max(32768),price:z.string().max(100),socketCount:z.int().nonnegative().optional(),occupied:z.int().nonnegative().optional(),marketDps:z.number().optional()})).max(10)
})
const leagueList=z.object({leagues:z.array(z.string().refine(validLeague)).min(1)})
const link=(league:string,queryId?:string)=>queryId?marketURL+encodeURIComponent(league)+'/'+encodeURIComponent(queryId):undefined

// The running service owns the cookie, pacing, cursor, filters and upstream host.
// No MCP inputs can select a URL, supply a credential or connect/disconnect.
async function post<T>(schema:z.ZodType<T>,signal:AbortSignal,body?:object):Promise<T>{
  try{
    const response=await fetch(origin+(body?'/api/trade':'/api/trade-leagues'),{
      method:'POST',headers:{origin,'Content-Type':'application/json'},redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(65000)]),body:body&&JSON.stringify(body)
    })
    const data=await response.json()
    if(!response.ok){
      if(response.status===400&&data?.error==='请检查市集筛选条件或会话格式。'&&body&&'query' in body&&
        (body.query as ReturnType<typeof itemSearch>['primary']).filters.type_filters.filters.category.option==='jewel')
        throw new MarketFailure(400,'本机服务未接受珠宝查询。助手可调用 pob_restart_service 加载新版后重试。')
      if(response.status===400&&data?.error==='请检查市集筛选条件或会话格式。'&&body&&'query' in body&&
        (body.query as ReturnType<typeof itemSearch>['primary']).stats.some(g=>g.type==='and'))
        throw new MarketFailure(400,'本机服务未接受必选词条。助手可调用 pob_restart_service 加载新版后重试。')
      const advice:Record<number,string>={
        400:'市集未接受查询条件，请调整筛选或排序。',
        401:'请在 '+settings+' 的「POESESSID 设置」中连接市集。',
        403:'市集拒绝访问，请检查登录状态。',
        409:'本机市集正在查询或分页已失效，请稍后重试。',
        423:'市集查询已全局暂停，请在本机网页顶部的「市集频率」中恢复。',
        429:'市集限流，请稍后重试。'
      }
      const wait=response.status===429&&String(data?.error).match(/(\d+) 秒/)
      const seconds=Number.isSafeInteger(data?.retryAfter)&&data.retryAfter>0?data.retryAfter:wait&&wait[1]
      throw new MarketFailure(response.status,response.status===429&&seconds?'市集限流，等待 '+seconds+' 秒后再搜。':
        advice[response.status]??'市集服务请求失败，请检查本机服务与网络。',data)
    }
    const parsed=schema.safeParse(data)
    if(!parsed.success)throw new MarketFailure(502,'本机市集响应不完整，请检查服务版本。')
    return parsed.data
  }catch(e){
    signal.throwIfAborted()
    if(e instanceof MarketFailure)throw e
    throw new MarketFailure(503,'无法读取本机市集。若服务未运行，助手可调用 pob_restart_service 启动并检查 '+settings)
  }
}

function resolveRequired(part:string,values?:Record<string,number>){
  const stats=part==='珠宝'?jewelSearchStats:marketStats(part)
  const required:Record<string,number>={}
  for(const [key,min] of Object.entries(values??{})){
    const label=key==='移速'||key==='移动速度'?'移动速度提高':key==='攻速'?'攻击速度提高':key
    const matches=stats.filter(s=>s.id===key||s.id.startsWith('explicit.')&&
      (s.text===label||s.text.replace(/[+#%\s-]/g,'')===label||part==='珠宝'&&s.text.replace(/提高 #%$/,'')===label))
    if(matches.length!==1)throw Error('无法唯一匹配必选词条「'+key+'」，请核对部位或使用市集编号。')
    const id=matches[0].id
    if(Object.hasOwn(required,id))throw Error('重复的必选词条「'+key+'」')
    required[id]=min
  }
  return required
}

async function collectMarket(options:Omit<Parameters<typeof autoSearch>[0],'progress'|'request'|'update'>){
  const {league}=options
  let items:Listing[]=[],partial:string|undefined,last:Progress|undefined
  const stages=new Map<string,Progress>()
  const at=new Date().toISOString()
  try{
    await autoSearch({...options,update:v=>{items=v},
      progress:p=>{last=p;stages.set(p.name,p)},request:(body,signal)=>post(page,signal,body)})
  }catch(e){
    if(!(e instanceof MarketFailure)||!items.length)throw e
    partial=e.message
  }
  return {items,at,partial,unique:items.length,duplicates:last?.duplicates,skipped:last?.skipped,outside:last?.outside,
    readTotal:last?.readTotal??0,rounds:[...stages.values()].map(({name,total,read,added,queryId,note})=>({name,total,read,added,note,url:link(league,queryId)})),
  }
}

const input={
  weaponSort:z.enum(['dps','pdps','edps']).optional().describe('只看装备时按武器总、物理或元素 DPS 取样和排名，同分低价优先。'),
  searchMode:z.enum(['character','item','outfit','jewel']).optional().describe('默认 character 角色试穿。item 只看装备。outfit 按总预算搜索整套。jewel 按一个共享空孔试算非传奇珠宝，无需 slot，默认 30 崇高石。'),
  slots:z.array(z.enum(tradeSlots)).min(1).max(10).optional().describe('outfit 需要购买的部位，未选部位锁定。主副手可用 weaponType 指定同一类型。'),
  roundNumbers:z.array(z.int().positive()).min(1).optional().describe('仅 outfit。按完整预览中从 1 开始的编号选取搜索轮次。保留原顺序，只比较本次取回的挂牌。'),
  lockAttributes:z.boolean().optional().describe('outfit 保持已选属性点不变，缺少的属性全部由装备补足。'),
  rate:z.number().positive().optional().describe('手动指定 1D 折多少 E。默认自动获取国服买入价，失败时标明参考值和原因。'),
  chaosRate:z.number().positive().nullable().optional().describe('手动指定 1C 折多少 E。默认自动获取，null 表示跳过混沌石。'),
  equivalent:z.boolean().optional().describe('所有模式均可按崇高石等价物搜索，按自动或手填汇率复核限价。单件上限用 E，整套预算也可用 D。'),
  dualLeech:z.boolean().optional().describe('outfit 选中手套时，要求同时具有物理攻击生命偷取和魔力偷取。'),
  lifeArmour:z.boolean().optional().describe('outfit 优先生命与护甲，按能量护盾耗尽评分，多轮时补搜高生命护甲和首饰。'),
  perItem:z.number().positive().optional().describe('outfit 每件附加限价，单位崇高石。'),
  weaponBudget:z.number().positive().optional().describe('outfit 武器合计限价，单位崇高石，计入整套总预算。'),
  keepWeapons:z.boolean().optional().describe('outfit 同时选择主副手时可将现有两把按零花费参与组合。'),
  minSpeed:z.number().nonnegative().optional().describe('outfit 鞋子显式移速下限，默认不限。'),
  compareWeapon:z.boolean().optional().describe('item 主副手搜索时读取角色，对比挂牌原件单把物理 DPS、整套装备属性缺口并提示与另一手重复的原文。不改变排名。'),
  ...rotationScenario,file:name.optional().describe('省略时优先读取 pob_context 同步草稿。指定 file 读取磁盘。'),
  action:z.enum(['status','rates','bulk','preview','search']).optional().describe('默认 search。status 查看连接，rates 查汇率，bulk 查同类物品买卖盘口，preview 预览条件和链接。'),
  bulk:z.object({category:z.string().trim().min(1).max(30),names:z.array(z.string().trim().min(1).max(80)).min(1).max(12)}).optional().describe('如分类符文和国服物品全名。sell 为玩家卖出价，null 表示无有效报价。'),
  slot:z.enum(tradeSlots).optional().describe('单件搜索、预览必填，双戒和双持分别试穿。'),
  weaponType:name.optional().describe('主副手类型，如匕首、单手剑、盾。省略沿用已装备类型。'),
  league:z.string().refine(validLeague).optional().describe('交易区全名，默认取国服列表首项。'),
  status:z.enum(['securable','any']).optional().describe('默认立即购买'),
  price:z.number().positive().nullable().optional().describe('单件默认 1，null 表示不限价。outfit 必填整套总预算。'),
  currency:name.optional().describe('通货中文名或编号，默认崇高石 exalted，选崇高石等价物 equivalent 时自动折价。'),
  potential:z.union([z.boolean(),z.enum(runeChoices)]).optional().describe('模拟满品质并补空孔。true 自动选择，或指定符文。默认保留已有符文，腐化不变。'),
  replaceRunes:z.boolean().optional().describe('配合 potential，替换可核对的生命、属性、抗性或钢铁符文。腐化只用已有孔。'),
  maxLevel:z.int().min(1).max(100).nullable().optional().describe('默认当前等级。null 同时取消市集和候选试穿的等级限制，仍检查属性需求。'),
  base:name.optional().describe('只搜此完整中文基底，所有轮次生效。'),
  floors:z.partialRecord(z.enum(Object.keys(panelFields) as (keyof typeof panelFields)[]),z.number().positive()).optional().describe('所有轮次的市集面板下限，例如 dps、pdps、edps、ar、ev、es'),
  scope:z.enum(['adaptive','quick','normal','deep']).optional().describe('默认 adaptive，按实物试穿反馈选下一轮，最多 5 轮各 30 件。快速只读前 10 件，其余模式合计最多读取 150 件。'),
  goal:z.enum(Object.keys(goals) as (keyof typeof goals)[]).optional().describe('所有部位默认按综合提升 score 排名，使用全局评分权重。仅比较当前场景秒伤时选 dps。'),
  weights:weightInput,
  requiredAffixes:z.record(name,z.number().positive()).optional().describe('各轮必选词条下限，如 {"移速":30,"生命上限":100}。默认显式词条，其他来源请用市集编号。'),
  affixWeights:z.record(name,z.number().min(0).max(10)).optional().describe('按词条名或市集编号设 0–10 倍，例如 {"生命上限":2,"攻速":0.5}。1 默认，0 归零，不排除装备。'),
  excludeAffixes:z.array(name).max(36).optional().describe('排除带任一指定词条的装备，例 ["攻速"]。包括显式、固有及符文来源。'),
  minGain:z.number().nonnegative().optional().describe('目标最低增幅，单位 %，默认只列正提升'),
  minDpsGain:z.number().optional().describe('换装后秒伤变化下限，0 表示不能下降，单位 %'),
  minDefenceGain:z.number().optional().describe('换装后生存变化下限，单位 %'),
  minTravelGain:z.number().optional().describe('换装后跑图变化下限，单位 %'),
  minResists:z.partialRecord(z.enum(['火焰','冰霜','闪电','混沌']),z.number().max(90)).optional().describe('换装后整套抗性下限，单位 %'),
  noLethal:z.boolean().optional().describe('排除新增一击风险'),
  limit:z.int().min(1).max(20).optional().describe('返回前几件，默认 5，不改变搜索批量。'),
  raw:z.boolean().optional().describe('附带可供 pob_swap 使用的装备原文')
}

export const trade=tool('国服市集只读搜索和汇率查询。共用本机网页连接和每小时更新的国服汇率，按同步 BD 分批试穿并排名。禁止传入会话值。',input,async(args,signal=new AbortController().signal)=>{
  const {action='search',slot,scope='adaptive',limit=5}=args
  if(args.roundNumbers&&(args.searchMode!=='outfit'||!['preview','search'].includes(action)))
    throw Error('roundNumbers 仅用于整套选装的预览和搜索。')
  if(action==='bulk'){
    if(!args.bulk||args.league!==undefined&&args.league!==rateLeague)throw Error('请提供 bulk.category 和 bulk.names，仅支持国服当前普通赛季')
    return bulkQuotes(args.bulk.category,args.bulk.names)
  }
  if(args.bulk)throw Error('请使用 action=bulk')
  let leagues=catalog.leagues,leagueSource=catalog.date+' 快照'
  if(action==='search'||action==='status'){
    const session=await post(status,signal,{action:'status'})
    if(action==='search'&&session.traffic?.mode==='paused')throw Error('市集查询已全局暂停，请先在本机网页顶部的「市集频率」中恢复。')
    if(!session.connected&&action==='search')throw Error('请在 '+settings+' 的「POESESSID 设置」中连接市集。无需将会话值发给助手。')
    try{
      leagues=(await post(leagueList,signal)).leagues
      leagueSource='国服市集'
    }catch{signal.throwIfAborted()}
    if(action==='status')return {...session,settings,leagues,leagueSource,currencies:searchCurrencies}
  }
  const league=args.league??leagues[0]
  if(!leagues.includes(league))throw Error('请核对交易区，可选 '+leagues.join('、'))
  async function exchange(){
    const auto=league===rateLeague&&(args.rate===undefined||args.chaosRate===undefined)
    const feed=auto?await readExchange(AbortSignal.any([signal,AbortSignal.timeout(16000)]),origin,standaloneRates.get):undefined
    signal.throwIfAborted()
    return resolveRates(league,args,feed)
  }
  if(action==='rates')return {league,...await exchange()}
  const currency=args.currency??'exalted'
  const unit=searchCurrencies.find(c=>c.id===currency||c.text===currency)
  if(!unit)throw Error('未知通货，请用 action=status 查看可选通货。')
  const equivalent=unit.id==='equivalent'||args.equivalent
  if(unit.id==='equivalent'&&args.equivalent===false)throw Error('崇高石等价物与 equivalent:false 冲突。')
  if(args.searchMode!=='outfit'){
    if(equivalent&&!['equivalent','exalted'].includes(unit.id))throw Error('单件等价物上限以崇高石计，请用 currency: equivalent。')
    if(!equivalent&&(args.rate||args.chaosRate!==undefined))throw Error('单件手动汇率请同时使用 equivalent:true。')
  }
  // Resolve once for the entire search, including adaptive probes and all pages.
  const conversion=equivalent||args.searchMode==='outfit'?await exchange():undefined
  const rates=equivalent?conversion?.rates:undefined
  const pricing={currency:equivalent?'equivalent':unit.id,rates}
  if(args.searchMode==='jewel'){
    const allowed=['file','plan','mode','scene','target','conditions','action','searchMode','league','status','price','currency',
      'scope','limit','raw','weights','goal','base','maxLevel','requiredAffixes','skill','part','combo','minGain','rate','chaosRate','equivalent']
    const extra=Object.keys(args).filter(k=>!allowed.includes(k))
    if(extra.length)throw Error('珠宝不接受这些参数 '+extra.join('、'))
    const {skill,part,combo,goal='score'}=args
    const before=skill!=null||part!=null||combo?{skill,part,combo}:undefined
    const {start,summary,info}=tradeContext({...args,before})
    const required=resolveRequired('珠宝',args.requiredAffixes)
    const level=args.maxLevel===undefined?start.plan.skills?.level:args.maxLevel??undefined
    const price=args.price===undefined?30:args.price??undefined
    const {search,rows:weights}=await jewelSearch(start,info.weights,{level,price,...pricing,
      base:args.base,status:args.status??'securable',required},goal,signal)
    const mode=scope==='adaptive'?'normal':scope
    const header={searchMode:'jewel',source:summary.source,scene:info.scene,goal,league,leagueSource,scope:mode,
      note:jewelNotice(start),price,currency:equivalent?'崇高石等价物':unit.text,...conversion,issues:summary.issues}
    if(action==='preview')return {...header,weights,rounds:await Promise.all(searchRounds(search,mode)
      .map(async({name,query,note})=>({name,query,note,url:await tradeLink(league,query)})))}
    const {items,...result}=await collectMarket({league,mode,part:'珠宝',search,signal,score:async()=>[]})
    const ranked=await rankJewels(start,info.weights,items,goal,signal)
    return {...header,...result,rows:ranked.filter(r=>args.minGain==null||(r.rating[goal]??-Infinity)>=args.minGain)
      .slice(0,limit).map(({listing:l,known,unknown,corrupted,rating,mapping,boss,issues})=>({
        name:l.item.name,base:l.item.base,price:l.price,cost:l.cost,url:link(league,l.queryId),known,unknown,corrupted,issues,
        score:rating.score,output:rating.output,defence:rating.defence,travel:rating.travel,missing:rating.missing,
        mappingDps:mapping?.percent,bossDps:boss?.percent,mappingArea:mapping?.area.percent,raw:args.raw?l.item.raw:undefined
      }))}
  }
  if(args.searchMode==='outfit'){
    const allowed=['file','plan','mode','scene','target','conditions','action','searchMode','league','status','slots','roundNumbers','rate','chaosRate','equivalent','dualLeech','perItem',
      'price','currency','minResists','minSpeed','scope','limit','raw','weights','weaponBudget','keepWeapons','lockAttributes','weaponType','lifeArmour']
    const extra=Object.keys(args).filter(k=>!allowed.includes(k))
    if(extra.length)throw Error('整套选装不接受单件参数 '+extra.join('、'))
    if(!args.price||!['divine','exalted','equivalent'].includes(unit.id))throw Error('请用神圣石或崇高石指定整套总预算 price。')
    const {opened,info}=load(args,projectRoot,snapshotPath)
    const {library,plan,source}=opened
    const {rate,chaosRate}=conversion!.rates
    const options={slots:args.slots??emptySlots(plan),rate,budget:args.price*(unit.id==='divine'?rate:1),
      chaosRate,equivalent,dualLeech:args.dualLeech,lifeArmour:args.lifeArmour,
      perItem:args.perItem,speed:args.minSpeed,minimum:args.minResists,weaponBudget:args.weaponBudget,keepWeapons:args.keepWeapons,
      lockAttributes:args.lockAttributes,weaponType:args.weaponType}
    const search={league,options,deep:scope!=='quick',status:args.status??'securable' as const}
    const full=outfitRounds(library,search).map((r,i)=>({...r,number:i+1}))
    const selected=args.roundNumbers
    if(selected&&(new Set(selected).size!==selected.length||selected.some(n=>n>full.length)))
      throw Error('请按整套预览选择不重复的轮次编号，范围为 1 至 '+full.length+'。')
    const rounds=selected?full.filter(r=>selected.includes(r.number)):full
    if(selected&&full.some(r=>!rounds.some(p=>p.part===r.part)))
      throw Error('每种待购装备类型至少选一轮。只补搜某种装备时请同时调整 slots 并重新预览。')
    const header={searchMode:args.searchMode,source,league,leagueSource,options,scene:info.scene,
      ...conversion,unit:'崇高石',dimensions,at:new Date().toISOString()}
    if(action==='preview')return {...header,need:outfitNeeds(library.items,plan,options).need,
      rounds:await Promise.all(rounds.map(async r=>({...r,url:await tradeLink(league,r.query)})))}
    const {group,choice}=restoreFocus(plan.skills!.groups,info.focus)
    const start=baseline(library.items,plan,info.conditions,group,choice,undefined,info.combo,'cycles',library)
    const {items,history,partial}=await collectOutfit(search,rounds,signal,()=>{},(body,s)=>post(page,s,body))
    const {rows,future,...stats}=optimizeOutfit(start,info.weights,items,options,{group,choice})
    return {...header,...stats,partial,feasible:rows.length,
      future:future&&{issues:future.issues,cost:future.cost,items:future.purchases.map(p=>({slot:p.slot,...itemInfo(p.listing.item)}))},
      rounds:history.map(({queryId,...r},i)=>({...r,number:rounds[i].number,url:link(league,queryId)})),
      note:'仅比较已取回挂牌。referenceCost 存在时原方案有空武器栏或装备失效，评分相对首套可穿搭配。抗性列为未截断值。',
      rows:await Promise.all(outfitChoices(rows,limit).map(async({purchases,...r})=>{
        const paid=purchases.filter(p=>p.cost>0)
        return {...r,shopping:paid.length?await shoppingLink(league,paid):undefined,
          purchases:purchases.map(({slot,cost,listing:l})=>({slot,cost,...itemInfo(l.item),
            price:l.price,source:l.source,url:link(league,l.queryId),raw:args.raw?l.item.raw:undefined}))}
      }))}
  }
  if(args.slots||args.dualLeech!=null||args.lifeArmour!=null||args.perItem||args.minSpeed!=null||args.weaponBudget||args.keepWeapons!=null||args.lockAttributes!=null)throw Error('整套参数请使用 searchMode: outfit')
  if(!slot)throw Error('请指定市集部位 slot')
  const {skill,part:choice,combo,weaponType}=args
  function validateRunes(part:string){
    if(args.replaceRunes&&(!args.potential||!upgradeOptions(part).defence))throw Error('replaceRunes 需要开启防具潜力比较。')
  }
  const potential=args.potential?{rune:args.potential===true?undefined:args.potential,level:args.maxLevel??undefined,replaceRunes:args.replaceRunes}:undefined
  const projected=(p?:Projection)=>p&&{note:p.note,panel:itemPanel(p.item),quality:p.item.quality}
  if(args.weaponSort&&args.searchMode!=='item')throw Error('weaponSort 仅适用于只看装备模式')
  if(args.compareWeapon&&(args.searchMode!=='item'||(slot!=='主手'&&slot!=='副手')))throw Error('compareWeapon 仅适用于只看装备的主副手搜索')
  if(args.searchMode==='item'){
    if(args.goal||args.weights||args.affixWeights||args.excludeAffixes||args.minResists||args.noLethal||
      [args.minGain,args.minDpsGain,args.minDefenceGain,args.minTravelGain].some(v=>v!=null))
      throw Error('只看装备使用固定装备分，请移除角色评分、换装门槛和词条偏好。可设置 requiredAffixes。')
    const hand=slot==='主手'||slot==='副手'
    const part=hand?canonicalPart(weaponType??''):slot==='左戒'||slot==='右戒'?'戒指':slot==='胸甲'?'护甲':slot
    if(hand?!handChoices(true)[slot].some(g=>g.parts.includes(part)):!!weaponType)throw Error('请仅为主手或副手指定有效的 weaponType。')
    validateRunes(part)
    const category=(catalog.categories as Record<string,string>)[part]
    const filters:Filters={category,status:args.status??'securable',...pricing,level:args.maxLevel??undefined,
      price:args.price===undefined?1:args.price??undefined,base:args.base,floors:args.floors,required:resolveRequired(part,args.requiredAffixes)}
    const mode=scope==='adaptive'?'normal':scope
    const options={weaponSort:args.weaponSort,floors:filters.floors}
    const search=itemSearch(part,filters,potential,args.weaponSort)
    const header={searchMode:'item',weaponSort:args.weaponSort,league,leagueSource,slot,part,scope:mode,filters,...conversion,perRound:liveRoundSize(mode),maxRead:liveBudget[mode]}
    if(action==='preview')return {...header,rounds:await Promise.all(searchRounds(search,mode).slice(0,liveBudget[mode]/10).map(async r=>
      ({...r,url:await tradeLink(league,r.query)})))}
    const compare=args.compareWeapon&&hand?weaponComparison(load(args,projectRoot,snapshotPath).opened.library,slot):undefined
    const {items,...batch}=await collectMarket({search,mode,part,league,signal,score:ls=>rankItems(part,ls,potential,options)})
    const rankedItems=rankItems(part,items,potential,options)
    return {...header,...batch,belowFloor:items.length-rankedItems.length,rows:rankedItems.slice(0,limit).map(({listing:l,projection,itemScore,breakdown})=>({
      ...itemInfo(l.item),comparison:compare?.(l.item),potential:projected(projection),price:l.price,cost:l.cost,source:l.source,itemScore,breakdown,panel:itemPanel(l.item),attacksPerSecond:l.item.attacksPerSecond,criticalChance:l.item.criticalChance,
      mods:args.raw?undefined:l.item.mods.flatMap(m=>m.stats.map(s=>s.raw)),raw:args.raw?l.item.raw:undefined
    })),note:args.weaponSort?'按'+panelFields[args.weaponSort]+'排名，同分优先低价。下限核对原始面板，启用潜力时按预测值排名。':
      '按装备分排名，同分优先低价。不检查穿戴，未列入明细的属性不计分。'+(filters.floors?'各项下限均以挂牌当前面板复核，缺项或未达标的计入 belowFloor。':'')}
  }
  const before=skill!=null||choice!=null||combo?{skill,part:choice,combo}:undefined
  const {start,summary,library,info}=tradeContext({...args,before})
  if(!start.plan.skills)throw Error('方案缺少角色等级，无法核对穿戴要求。')
  const level=args.maxLevel===undefined?start.plan.skills.level:args.maxLevel??undefined
  const opts=info.weights
  if(weaponType&&slot!=='主手'&&slot!=='副手')throw Error('仅主手或副手可以指定 weaponType。')
  const scenario={level,weaponType:weaponType&&canonicalPart(weaponType),c:start.c,group:start.active?.g,
    choice:start.active?.selected,combo:start.combo,opts}
  const {category,part,worn,current}=tradeTarget(library,slot,scenario)
  validateRunes(part)
  if(!category)throw Error('请指定该槽位可用的 weaponType。')
  const goal=args.goal??defaultTradeGoal
  if((goal==='dps'||goal==='output')&&start.dps==null)throw Error('当前无法计算输出，请核对技能、武器组或连招。')
  const stats=marketStats(part)
  const resolve=(key:string)=>{
    if(['攻速','攻击速度','攻击速度提高',speedId].includes(key))return speedId
    const matches=new Set(stats.filter(s=>key===s.id||key===s.text||key===effectOf(s.text)||
      key===s.text.replace(/[+#%\s-]/g,'')).map(s=>effectOf(s.text)))
    if(matches.size!==1)throw Error('无法唯一匹配「'+key+'」，请使用该部位的完整词条名或市集编号。')
    return [...matches][0]
  }
  const excludedEffects=new Set(args.excludeAffixes?.map(resolve))
  const effects=new Set<string>(),multipliers:Record<string,number>={}
  for(const [key,n] of Object.entries(args.affixWeights??{})){
    const effect=resolve(key)
    if(effects.has(effect)||Object.hasOwn(multipliers,effect)||excludedEffects.has(effect))throw Error('词条重复或与排除条件冲突「'+key+'」')
    if(n===0)effects.add(effect)
    else if(n!==1)multipliers[effect]=n
  }
  const {rules,skipSpeed,skip,ignoredEffects}=tradePolicy(part,goal,opts,{effects,excluded:excludedEffects,multipliers,ignoreLevel:args.maxLevel===null,
    potential:potential&&{...potential,level:level==null?undefined:Math.min(level,start.plan.skills.level)}})
  const exclude=excludedStats(part,rules)
  const required=resolveRequired(part,args.requiredAffixes)
  const filters:Filters={category,status:args.status??'securable',...pricing,level,
    price:args.price===undefined?1:args.price??undefined,base:args.base,floors:args.floors,...Object.keys(required).length&&{required},...exclude.length&&{exclude}}
  const choices=baseChoices(probeBases(start,slot,part,level,opts,rules),goal)
  const base=args.base?choices.find(b=>b.name===args.base):choices[0]
  if(args.base&&!base)throw Error('未找到当前等级及属性可穿戴的该类基底，请核对名称和需求。')
  const original=part===current&&worn?trialItem(worn,rules):undefined
  const fields=panelOptions(choices,part,original)
  for(const key of Object.keys(args.floors??{}))if(!fields.some(field=>key===field))throw Error('此部位不支持面板下限 '+key)
  const attack=Object.hasOwn(weaponTypes,part)
  const anchor=(part===current?worn:undefined)??base?.item
  if(!anchor)throw Error('缺少可试穿的参考装备，请核对类型和等级。')
  const discovery={filters,part,goal,anchor,byDps:attack&&!skipSpeed,skip,multipliers,minResists:args.minResists}
  const legacy=scope==='adaptive'?undefined:tradeGains(library,slot,{...scenario,rules})
  if(legacy?.blocked)throw Error(legacy.blocked)
  const selected=ranked(legacy?.rows??[],goal,new Set([...skip,...exclude]),multipliers)
  const field=legacy&&suggestPanel(part,base,original,{start,slot,opts})
  const search=legacy&&makeSearch({filters,ignoredEffects,rows:selected,field,base,worn:original,attack,ignoreSpeed:attack&&skipSpeed,
    reference:field&&!base?.panel[field]?choices.find(b=>b.panel[field]):base})
  if(search)search.alternatives=fields
  const {source,skill:active,combo:rotation,conditions,target,issues,notes}=summary
  const header={origin:info.origin,scene:info.scene,syncedAt:info.syncedAt,source,skill:rotation?undefined:active,
    combo:rotation?.steps.map(s=>({group:s.group,name:s.name,mode:s.mode,repeat:s.repeat,untilReady:s.untilReady})),
    target,conditions:{...conditions,flasks:start.c.flasks},weights:opts,dps:start.dps,cycle:start.rotation?.cycle,issues,notes,
    league,leagueSource,slot,part,goal,scope,filters,...conversion,affixWeights:args.affixWeights,excludeAffixes:args.excludeAffixes,
    perRound:liveRoundSize(scope),maxRead:liveBudget[scope],current:worn&&itemInfo(worn)}
  const reference=scoringBaseline(start,slot,rules)
  const trials=new WeakMap<Listing,ReturnType<typeof scoredTrials>[number]>()
  const rank=(input:Listing[],probe=false)=>{
    const items=probe?input:allowedListings(input,rules)
    const fresh=items.filter(l=>!trials.has(l))
    if(fresh.length)for(const row of scoredTrials(start,slot,fresh,opts,rules,reference,probe?undefined:goal))trials.set(row.listing,row)
    return rankTrials(items.map(l=>trials.get(l)!),goal,args)
  }
  if(action==='preview'){
    if(scope==='adaptive'){
      const first=(await createDiscovery(discovery,rank)([]))!
      return {...header,maxRounds:discoveryBudget,rounds:[{...first,url:await tradeLink(league,first.query)}],
        dependsOn:'后续轮次按取回的实物试穿、词缀贡献和前几轮重复程度动态生成。'}
    }
    const rounds=await Promise.all(searchRounds(search!,scope).slice(0,liveBudget[scope]/10).map(async r=>r.byBase?
      {name:r.name,dependsOn:'按前几轮正收益基底补搜'}:
      {name:r.name,sort:r.sort??'price',query:r.query,url:await tradeLink(league,r.query)}))
    return {...header,rounds,weightsByStat:selected.map(({id,text,weight})=>({id,text,weight}))}
  }
  const {items,...batch}=await collectMarket({search,discovery,mode:scope,part,league,signal,score:rank})
  const rankedItems=rank(items)
  const results=rankedItems.filter(r=>r.gain!=null&&r.gain>0)
  const excluded:Record<string,number>={}
  if(items.length>rankedItems.length)excluded['排除词条']=items.length-rankedItems.length
  for(const r of rankedItems){
    if(r.gain!=null&&r.gain>0)continue
    const reason=r.issues[0]??(r.gain==null?'无法计算':'无提升')
    excluded[reason]=(excluded[reason]??0)+1
  }
  return {...header,...batch,upgrades:results.length,excluded,
    rows:results.slice(0,limit).map(({listing:l,projection,gain,rating:r,dps,cycle,actualDps,actualRating,preference,gaps,resists,notes,attributeShift})=>({
      ...itemInfo(l.item),potential:projected(projection),price:l.price,cost:l.cost,source:l.source,gain,dps,cycle,preference,panel:itemPanel(l.item),marketDps:l.marketDps,
      ...rules.effects.size>0&&{actualDps,actualGain:actualRating?.[goal]},
      mods:args.raw?undefined:l.item.mods.flatMap(m=>m.stats.map(s=>s.raw)),
      rating:r&&{score:r.score,speedAdjustment:r.speedAdjustment,affixAdjustment:r.affixAdjustment,dps:r.dps,output:r.output,scenes:r.scenes,defence:r.defence,travel:r.travel,verdict:r.verdict,missing:r.missing,lethal:r.lethal.map(x=>x.type)},
      gaps,resists,notes,attributeShift,unmatched:l.item.unmatched,raw:args.raw?l.item.raw:undefined
    })),note:'仅比较已读取的非传奇挂牌。逐件独立试穿，数值为模型估算。请核对未计入效果、挂牌与库存。'}
})
