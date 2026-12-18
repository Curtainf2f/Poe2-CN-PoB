import {z} from 'zod'
import catalog from '../data/trade.json' with {type:'json'}
import {weaponTypes} from '../src/equipment.ts'
import {marketURL} from '../src/valuation.ts'
import {tradeSlots,canonicalPart,tradeGains,tradeTarget,goals,defaultTradeGoal,marketStats,excludedStats,tradePolicy} from '../src/tradeGains.ts'
import {createDiscovery,discoveryBudget} from '../src/tradeDiscovery.ts'
import {ranked,tradeLink,validLeague,panelFields,type Filters} from '../src/tradeSearch.ts'
import {baseChoices,probeBases,suggestPanel,panelOptions,makeSearch,itemPanel} from '../src/tradeStrategy.ts'
import {allowedListings,rankTrials,scoredTrials,scoringBaseline} from '../src/tradeWeapons.ts'
import {effectOf,speedId,trialItem} from '../src/tradeScoring.ts'
import {searchRounds,roundSize} from '../src/tradeRounds.ts'
import {autoSearch,MarketFailure,type Progress} from '../src/tradeAuto.ts'
import type {Listing} from '../src/tradeListings.ts'
import {tradeContext} from './plans.ts'
import {rotationScenario} from './combat.ts'
import {name,tool} from './common.ts'
import {itemInfo} from './saves.ts'
import {weightInput} from './weights.ts'

const origin='http://127.0.0.1:18742'
const settings=origin+'/#trade'
const status=z.object({connected:z.boolean(),verified:z.boolean()})
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,1024}$/)
const page=z.object({
  total:z.int().nonnegative(),requested:z.int().min(0).max(10),cursor:z.uuid().optional(),queryId:id.optional(),
  items:z.array(z.object({raw:z.string().max(32768),price:z.string().max(100),marketDps:z.number().optional()})).max(10)
})
const leagueList=z.object({leagues:z.array(z.string().refine(validLeague)).min(1)})
const link=(league:string,queryId?:string)=>queryId?marketURL+encodeURIComponent(league)+'/'+encodeURIComponent(queryId):undefined

// The running service owns the cookie, pacing, cursor, filters and upstream host.
// No MCP inputs can select a URL, supply a credential or connect/disconnect.
async function post<T>(schema:z.ZodType<T>,signal:AbortSignal,body?:object):Promise<T>{
  try{
    const response=await fetch(origin+(body?'/api/trade':'/api/trade-leagues'),{
      method:'POST',headers:{origin,'Content-Type':'application/json'},redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(36000)]),body:body&&JSON.stringify(body)
    })
    const data=await response.json()
    if(!response.ok){
      const advice:Record<number,string>={
        400:'市集未接受查询条件，请调整筛选或排序。',
        401:'请在 '+settings+' 的「POESESSID 设置」中连接市集。',
        403:'市集拒绝访问，请检查登录状态。',
        409:'本机市集正在查询或分页已失效，请稍后重试。',
        429:'市集限流，请稍后重试。'
      }
      const wait=response.status===429&&String(data?.error).match(/(\d+) 秒/)
      throw new MarketFailure(response.status,wait?'市集限流，等待 '+wait[1]+' 秒后再搜。':advice[response.status]??'市集服务请求失败，请检查本机服务与网络。')
    }
    const parsed=schema.safeParse(data)
    if(!parsed.success)throw new MarketFailure(502,'本机市集响应不完整，请检查服务版本。')
    return parsed.data
  }catch(e){
    signal.throwIfAborted()
    if(e instanceof MarketFailure)throw e
    throw new MarketFailure(503,'无法读取本机市集，请启动国服 PoB 本机服务并检查 '+settings)
  }
}

const input={
  ...rotationScenario,file:name.optional().describe('省略时优先读取 pob_context 同步草稿。指定 file 读取磁盘。'),
  action:z.enum(['status','preview','search']).optional().describe('默认 search。status 查看本机连接，preview 只生成筛选和链接。'),
  slot:z.enum(tradeSlots).optional().describe('搜索、预览必填，双戒和双持分别试穿。'),
  weaponType:name.optional().describe('主副手类型，如匕首、单手剑、盾。省略沿用已装备类型。'),
  league:z.string().refine(validLeague).optional().describe('交易区全名，默认取国服列表首项。'),
  status:z.enum(['securable','any']).optional().describe('默认立即购买'),
  price:z.number().positive().nullable().optional().describe('默认 1，null 表示不限价。'),
  currency:name.optional().describe('通货中文名或编号，默认崇高石 exalted'),
  maxLevel:z.int().min(1).max(100).nullable().optional().describe('需求等级上限默认当前等级，null 取消市集上限，试穿仍检查等级。'),
  base:name.optional().describe('只搜此完整中文基底，所有轮次生效。'),
  floors:z.partialRecord(z.enum(Object.keys(panelFields) as (keyof typeof panelFields)[]),z.number().positive()).optional().describe('所有轮次的市集面板下限，例如 dps、pdps、edps、ar、ev、es'),
  scope:z.enum(['adaptive','quick','normal','deep']).optional().describe('默认 adaptive，按实物试穿反馈选下一轮，最多 5 轮各 30 件。传统策略 quick 取 10 件，normal 每轮 30 件，deep 每轮 100 件。'),
  goal:z.enum(Object.keys(goals) as (keyof typeof goals)[]).optional().describe('所有部位默认按综合提升 score 排名，使用全局评分权重。仅比较当前场景秒伤时选 dps。'),
  weights:weightInput,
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

export const trade=tool('国服市集只读搜索。共用本机网页连接，按同步 BD 分批试穿并排名。禁止传入会话值。',input,async(args,signal=new AbortController().signal)=>{
  const {action='search',slot,scope='adaptive',limit=5}=args
  let leagues=catalog.leagues,leagueSource=catalog.date+' 快照'
  if(action!=='preview'){
    const session=await post(status,signal,{action:'status'})
    if(!session.connected&&action==='search')throw Error('请在 '+settings+' 的「POESESSID 设置」中连接市集。无需将会话值发给助手。')
    try{
      leagues=(await post(leagueList,signal)).leagues
      leagueSource='国服市集'
    }catch{signal.throwIfAborted()}
    if(action==='status')return {...session,settings,leagues,leagueSource,currencies:catalog.currencies}
  }
  if(!slot)throw Error('请指定市集部位 slot')
  const league=args.league??leagues[0]
  if(!leagues.includes(league))throw Error('请核对交易区，可选 '+leagues.join('、'))
  const currency=args.currency??'exalted'
  const unit=catalog.currencies.find(c=>c.id===currency||c.text===currency)
  if(!unit)throw Error('未知通货，请用 action=status 查看可选通货。')
  const {skill,part:choice,combo,weaponType}=args
  const before=skill!=null||choice!=null||combo?{skill,part:choice,combo}:undefined
  const {start,summary,library,info}=tradeContext({...args,before})
  if(!start.plan.skills)throw Error('方案缺少角色等级，无法核对穿戴要求。')
  const level=args.maxLevel===undefined?start.plan.skills.level:args.maxLevel??undefined
  const opts=info.weights
  if(weaponType&&slot!=='主手'&&slot!=='副手')throw Error('仅主手或副手可以指定 weaponType。')
  const scenario={level,weaponType:weaponType&&canonicalPart(weaponType),c:start.c,group:start.active?.g,
    choice:start.active?.selected,combo:start.combo,opts}
  const {category,part,worn,current}=tradeTarget(library,slot,scenario)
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
  const {rules,skipSpeed,skip,ignoredEffects}=tradePolicy(part,goal,opts,{effects,excluded:excludedEffects,multipliers})
  const exclude=excludedStats(part,rules)
  const filters:Filters={category,status:args.status??'securable',currency:unit.id,level,
    price:args.price===undefined?1:args.price??undefined,base:args.base,floors:args.floors,...exclude.length&&{exclude}}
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
    league,leagueSource,slot,part,goal,scope,filters,affixWeights:args.affixWeights,excludeAffixes:args.excludeAffixes,
    perRound:scope==='adaptive'?30:roundSize(scope),current:worn&&itemInfo(worn)}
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
    const rounds=await Promise.all(searchRounds(search!,scope).map(async r=>r.byBase?
      {name:r.name,dependsOn:'按前几轮正收益基底补搜'}:
      {name:r.name,sort:r.sort??'price',query:r.query,url:await tradeLink(league,r.query)}))
    return {...header,rounds,weightsByStat:selected.map(({id,text,weight})=>({id,text,weight}))}
  }
  let items:Listing[]=[],partial:string|undefined,last:Progress|undefined
  const stages=new Map<string,Progress>()
  const at=new Date().toISOString()
  try{
    await autoSearch({search,discovery,mode:scope,part,league,signal,score:rank,update:v=>{items=v},
      progress:p=>{last=p;stages.set(p.name,p)},request:(body,signal)=>post(page,signal,body)})
  }catch(e){
    if(!(e instanceof MarketFailure)||!items.length)throw e
    partial=e.message
  }
  const rankedItems=rank(items)
  const results=rankedItems.filter(r=>r.gain!=null&&r.gain>0)
  const excluded:Record<string,number>={}
  if(items.length>rankedItems.length)excluded['排除词条']=items.length-rankedItems.length
  for(const r of rankedItems){
    if(r.gain!=null&&r.gain>0)continue
    const reason=r.issues[0]??(r.gain==null?'无法计算':'无提升')
    excluded[reason]=(excluded[reason]??0)+1
  }
  return {...header,at,partial,unique:items.length,duplicates:last?.duplicates,skipped:last?.skipped,upgrades:results.length,excluded,
    rounds:[...stages.values()].map(({name,total,read,added,queryId,note})=>({name,total,read,added,note,url:link(league,queryId)})),
    rows:results.slice(0,limit).map(({listing:l,gain,rating:r,dps,cycle,actualDps,actualRating,preference,gaps,resists,notes})=>({
      ...itemInfo(l.item),price:l.price,source:l.source,gain,dps,cycle,preference,panel:itemPanel(l.item),marketDps:l.marketDps,
      ...rules.effects.size>0&&{actualDps,actualGain:actualRating?.[goal]},
      mods:args.raw?undefined:l.item.mods.flatMap(m=>m.stats.map(s=>s.raw)),
      rating:r&&{score:r.score,speedAdjustment:r.speedAdjustment,affixAdjustment:r.affixAdjustment,dps:r.dps,output:r.output,scenes:r.scenes,defence:r.defence,travel:r.travel,verdict:r.verdict,missing:r.missing,lethal:r.lethal.map(x=>x.type)},
      gaps,resists,notes,unmatched:l.item.unmatched,raw:args.raw?l.item.raw:undefined
    })),note:'仅比较已读取的非传奇挂牌。按当前品质逐件独立试穿，数值为模型估算。请核对未计入效果、挂牌与库存。'}
})
