import {z} from 'zod'
import {filterBases,filterBuild,upgrades} from '../src/filterBuild.ts'
import {rateLeague} from '../src/tradeRates.ts'
import {strategies,generateFilter,inspectDrop,samples,settings} from '../src/itemFilter.ts'
import {name,numberOrName,tool} from './common.ts'
import {selection} from './combat.ts'
import {buildInput} from './saves.ts'

function baseName(value:string){
  const found=filterBases.filter(b=>b.name===value||b.en.toLowerCase()===value.toLowerCase())
  if(!found.length)throw Error('未收录的过滤器基底「'+value+'」')
  if(found.length>1)throw Error('同名基底，请指定英文名 '+found.map(b=>b.en).join('、'))
  return found[0].en
}
export const filter=tool('按磁盘 BD 生成 PoE2 过滤器文本与命中预览，不写入文件或游戏目录。',{
  strategy:z.enum(strategies).optional(),
  profile:z.int().min(0).max(6).optional().describe('整体严格度从 0 到 6，默认自动'),
  replace:z.boolean().optional().describe('换装总开关，默认开荒开启，成型只看价值'),
  upgrade:z.partialRecord(z.enum(['1','2','3']),z.enum(upgrades)).optional().describe('各武器组换装策略，自动跳过已装备的传奇槽'),
  minSkill:z.int().min(1).max(20).optional(),minSpirit:z.int().min(1).max(20).optional(),
  minGearTier:z.int().min(0).max(5).optional(),minWaystone:z.int().min(1).max(16).optional(),minGold:z.int().min(0).max(5000).optional(),
  minPrice:z.number().nonnegative().optional().describe('装备单件门槛，单位 E，0 关闭'),
  minStack:z.number().nonnegative().optional().describe('全站行情满堆门槛，单位 E，0 关闭'),
  prices:z.boolean().optional().describe('使用存档内上次采集的行情，不额外联网'),
  salvage:z.boolean().optional(),
  ...buildInput,skill:numberOrName.optional().describe('指定启用的技能组。省略时跟随默认连招或第一个输出技能'),
  preset:z.enum(['自动','开荒','成型']).optional(),
  minLevel:z.int().min(1).max(100).optional().describe('自动推荐的最低物等。成型装备基底还须达到最高阶有效词缀所需物等，含手动关注'),
  watch:z.array(name).max(100).optional().describe('固定关注的完整中文或英文基底名，优先于 skip'),
  skip:z.array(name).max(100).optional().describe('移出自动推荐的基底名，仍受拾取策略影响'),
  sound:z.boolean().optional(),preview:z.boolean().optional().describe('附带模拟掉落及命中规则')
},args=>{
  const {library,plan,source,g,choice,saved}=selection(args)
  const stored=plan.preferences?.filter
  const league=library.preferences?.league??rateLeague
  const cache=args.prices===false?undefined:library.marketCache?.[league]
  const market=cache?{...cache,league,now:Date.now()}:undefined
  const prefs=settings(stored)
  const enabled=prefs.unique.automatic?!!cache&&Object.keys(cache.quotes).length>0:prefs.unique.enabled
  const build=filterBuild(library,g,g?{enabled:false,steps:[]}:saved?.combo,choice,args.upgrade)
  const result=generateFilter(build,{strategy:args.strategy,preset:args.preset,minLevel:args.minLevel,sound:args.sound??prefs.sound,
    minPrice:args.minPrice??library.preferences?.filterMinPrice??prefs.minPrice,
    minStack:args.minStack??library.preferences?.filterMinStack??prefs.minStack,
    unique:{...prefs.unique,enabled},white:prefs.white,prices:args.prices??prefs.prices,
    replaceMaps:args.replace,replaceCampaign:args.replace,
    minGearTier:args.minGearTier??prefs.minGearTier,
    profile:args.profile,highlights:prefs.highlights,minSkill:args.minSkill??prefs.minSkill,minSpirit:args.minSpirit??prefs.minSpirit,minWaystone:args.minWaystone,minGold:args.minGold,salvage:args.salvage,
    watch:args.watch?.map(baseName)??prefs.watch,skip:args.skip?.map(baseName)??prefs.skip},market)
  const preview=args.preview?samples(result,build.level??1).map(drop=>{
    const {rule,reason,misses,also}=inspectDrop(result,drop)
    return {...drop,rule:rule.name,style:rule.style,reason,hidden:!!rule.hide,misses,also:also.map(i=>result.rules[i].name)}
  }):undefined
  return {source,skill:build.source,types:build.types,stage:build.stage,preset:result.preset,minLevel:result.minLevel,
    watch:result.watched.map(b=>b.en),watchLevels:result.watched.map(b=>({en:b.en,...result.thresholds.get(b.en)})),
    targets:result.targets.map(({base:b,reason})=>({name:b.name,en:b.en,reason,...result.thresholds.get(b.en)})),
    strategy:result.strategy,hiddenGroups:result.hiddenGroups,keepGroups:result.keepGroups,hiddenCurrency:result.hiddenCurrency,
    sets:build.sets,loot:result.plan,marketItems:result.prices.size,
    notes:[...build.notes,result.supplyNote,'助手仅使用存档内上次采集的行情和离线参考分组，保留超品质、额外插槽、高阶未鉴定和特殊底子。符合物等要求的'+
      (result.preferBases?'推荐或关注':'手动关注')+'基底优先。未鉴定物品不判断已生成的词缀，国服客户端加载效果待实测。'],preview,text:result.text}
})
