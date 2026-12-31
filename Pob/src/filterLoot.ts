import {categoryStyle,gemRules,highlight,marketStyle,marketTickets,supportAction,type Highlights} from './filterHighlights.ts'
import {bands,dropBands,dropStyle,steps,type Presentation} from './filterPresentation.ts'
import reference from '../data/filterReference.json' with {type:'json'}
import {addNames,styles,type Rule,type Style} from './filterRules.ts'
import {activePrices,expiredPrices,marketItems,stackValue,type MaterialPrice,type HistoricalPrice} from './filterPrices.ts'
import {hour} from './tradeRates.ts'
import {filterRates,premium,noteworthy,type gradeUniques,type MarketData} from './uniqueFilter.ts'
import {whiteRules,pendingFloorRules,type gradeWhites,type chanceItems} from './whiteFilter.ts'
import type {FilterBuild} from './filterBuild.ts'

export const profiles=['起步','宽松','标准','精选','严格','极严','速刷'] as const
export type LootOptions={
  profile?:number,minSkill?:number,minSpirit?:number,minGold?:number,minGearTier?:number,minWaystone?:number,minStack:number
  salvage?:boolean,prices:boolean,replaceMaps:boolean,replaceCampaign:boolean
}
export function lootOptions(v?:Partial<LootOptions>):LootOptions{
  const number=(n:number|undefined,min:number,max:number)=>n!=null&&Number.isInteger(n)&&n>=min&&n<=max?n:undefined
  return {profile:number(v?.profile,0,6),minSkill:number(v?.minSkill,1,20),minSpirit:number(v?.minSpirit,1,20),
    minGearTier:number(v?.minGearTier,1,5),minGold:number(v?.minGold,0,5000),minWaystone:number(v?.minWaystone,1,16),
    minStack:v?.minStack!=null&&Number.isFinite(v.minStack)&&v.minStack>=0?v.minStack:5,
    salvage:typeof v?.salvage==='boolean'?v.salvage:undefined,prices:v?.prices!==false,
    replaceMaps:v?.replaceMaps===true,replaceCampaign:v?.replaceCampaign!==false}
}
export function lootPlan(build:FilterBuild,v:LootOptions,leveling:boolean){
  const replace=leveling?v.replaceCampaign:v.replaceMaps
  const profile=v.profile??(!replace?4:leveling?build.pastStart?1:0:build.ready.length>=6&&(build.level??0)>=85?4:3)
  const upgrade=(levels:number[])=>leveling||profile<2?1:!replace?19:levels.length?Math.min(19,Math.min(...levels)+1):1
  const skill=v.minSkill??upgrade(build.gemLevels.skill),spirit=v.minSpirit??upgrade(build.gemLevels.spirit)
  const waystone=v.minWaystone??(leveling?1:reference.maps[profile])
  const gold=v.minGold??[0,0,0,0,0,150,650][profile]
  const salvage=v.salvage??profile<3
  return {minGearTier:v.minGearTier,replace,profile,skill,spirit,waystone,gold,minStack:v.minStack,salvage,adaptiveMaps:!leveling&&v.minWaystone==null&&profile>=3}
}
type Plan=ReturnType<typeof lootPlan>
type Grades=ReturnType<typeof gradeUniques>
const large=['Body Armours','Bows','Crossbows','Quarterstaves','Staves','Talismans','Traps','Two Hand Maces','Two Hand Swords']
const small=['Boots','Bucklers','Crest Shields','Daggers','Foci','Gloves','Helmets','One Hand Maces','One Hand Swords',
  'Sceptres','Spears','Targes','Tower Shields','Wands']

export function uniqueRules(rules:Rule[],worn:string[],unpriced:Style,grades?:Grades){
  // No market tier can suppress special versions or an equipped unique.
  const protect={name:'特殊传奇',rarity:'传奇',style:styles.pin,reason:'特殊状态、超品质或额外插槽，不套用普通挂牌。'} as const
  for(const flag of ['twice','vaal','vaalUnique','enchanted'] as const)rules.push({...protect,when:[[flag,true]]})
  rules.push({...protect,when:[['quality','>=',21]]},{...protect,classes:large,when:[['sockets','>=',3]]},
    {...protect,classes:small,when:[['sockets','>=',2]]},{...protect,bases:['Ring'],when:[['sockets','>=',1]]})
  if(grades){
    addNames(rules,{name:'隐藏低价传奇',rarity:'传奇',hide:true},grades.rows.filter(r=>r.hide).map(r=>r.base.en))
    for(const tier of bands)for(const step of steps){
      const names=grades.rows.filter(r=>!r.hide&&r.tier===tier&&r.step===step).map(r=>r.base.en)
      addNames(rules,{name:'传奇 '+tier,rarity:'传奇',style:categoryStyle(dropStyle(tier,grades.config,step),'传奇')},names)
    }
  }
  addNames(rules,{name:'BD 在用传奇',rarity:'传奇',style:styles.pin,reason:'当前方案的任一武器组正在使用同底传奇。'},worn)
  addNames(rules,{name:'重点传奇候选',rarity:'传奇',style:unpriced,reason:'高价值候选或共用底子，实际传奇与价格需鉴定后核对。'},[...premium])
  addNames(rules,{name:'稀有传奇候选',rarity:'传奇',style:unpriced,reason:'保留稀有或共用底子，参考分组不代表国服成交价。'},[...noteworthy])
  rules.push({name:'传奇优先',rarity:'传奇',style:unpriced})
}

type AddCraft=(rule:Rule,names:string[])=>void
export function protectGear(rules:Rule[],plan:Plan,gear:string[],whites:ReturnType<typeof gradeWhites>,
  floors:ReturnType<typeof gradeWhites>,chance:ReturnType<typeof chanceItems>,quotes:ReturnType<typeof gradeWhites>,addCraft:AddCraft,unpriced:Style){
  rules.push({name:'双重腐化装备',when:[['twice',true]],style:styles.special},
    {name:'超品质装备',when:[['quality','>=',21]],style:styles.pin,reason:'品质超过 20%，独立于 BD 和物等保护。'},
    {name:'额外插槽',classes:large,when:[['sockets','>=',3]],style:styles.pin},
    {name:'额外插槽',classes:small,when:[['sockets','>=',2]],style:styles.pin})
  rules.push({name:'畸变项链',bases:['Twisted Amulet'],style:styles.special,
    reason:'价值取决于实际基底词条，保留后查看词条，不按做装物等或同底均价过滤。'})
  whiteRules(rules,[...whites,...floors])
  whiteRules(rules,quotes,true)
  pendingFloorRules(rules,floors)
  const excluded=new Set(quotes.filter(q=>q.excluded).map(q=>q.base.en))
  const candidates=chance.rows.filter(r=>!r.skip&&!excluded.has(r.base.en))
  const white:Rule={name:'机会石候选',rarity:'普通',when:[['mirrored',false],['corrupted',false]],style:unpriced,
    reason:'稀有传奇的普通底子。是否能点出目标和实际收益需另行核对。'}
  addNames(rules,white,candidates.map(r=>r.base.en))
  addCraft({name:'特殊基底',style:styles.special,reason:'特殊来源的底子，白装按做装物等筛选。'},
    reference.exotic.filter(en=>en!=='Twisted Amulet'))
  rules.push({name:'高阶未鉴定装备',classes:gear,when:[['tier','>=',plan.minGearTier??(plan.profile>=5?4:3)]],style:styles.supply,
    reason:'仅依据掉落可见阶级，未推断具体词缀。'})
  // Qualifying tiers already matched above. Include unranked drops here.
  if(plan.minGearTier)for(const rarity of ['魔法','稀有'] as const)
    rules.push({name:'隐藏低阶未鉴定装备',classes:gear,rarity,when:[['identified',false]],hide:true,
      reason:'未鉴定装备无等阶或低于 '+plan.minGearTier+' 阶，优先于关注、换装和回收规则。'})
}
export function extraGear(rules:Rule[],plan:Plan,gear:string[],skip:string[],addCraft:AddCraft){
  const bases=[...new Set(reference.craft.flatMap(r=>r.bases))].filter(en=>!skip.includes(en))
  addCraft({name:'热门做装白底',rarity:'普通',when:[['mirrored',false],['corrupted',false]],
    style:styles.armour,reason:'达到该底子所有常规词缀的最高阶物等，实际价格需另行核对。'},bases)
  if(plan.salvage)rules.push(
    {name:'回收插槽装备',classes:gear,when:[['sockets','>=',1]],style:styles.subdued},
    {name:'回收品质装备',classes:gear,when:[['quality','>=',10]],style:styles.subdued})
}
export function progression(rules:Rule[],plan:Plan,opts:Highlights){
  const {waystone,gold,adaptiveMaps}=plan
  rules.push(...gemRules(opts,plan))
  const map={classes:['Waystones']}
  rules.push({...map,name:'高阶引路石',when:[['waystone','>=',16]],style:styles.pin},
    {...map,name:'附魔引路石',when:[['enchanted',true]],style:styles.special},
    {...map,name:'腐化引路石',when:[['corrupted',true]],style:styles.special})
  if(waystone>1)rules.push({...map,name:'隐藏低阶引路石',when:[['waystone','<',waystone]],hide:true,
    reason:'低于 T'+waystone+'，附魔、腐化和传奇已优先保留。'})
  if(adaptiveMaps&&waystone===1){
    // Use actual area instead of inferring atlas progress from character level.
    for(const [area,min] of [[79,plan.profile===4?12:9],[75,6],[70,3]])
      rules.push({...map,name:'按区域过滤引路石',when:[['area','>=',area],['waystone','<',min]],hide:true,
        reason:'当前区域 ≥ '+area+'，过滤低于 T'+min+' 的普通进度引路石。'})
  }
  rules.push({...map,name:'终局引路石',when:[['waystone','>=',14]],style:styles.special},
    {...map,name:'引路石',style:styles.gem})
  if(gold>0)rules.push({name:'隐藏小堆金币',bases:['Gold'],when:[['stack','<',gold]],hide:true,reason:'此堆金币少于 '+gold+'。'})
  rules.push({name:'大堆金币',bases:['Gold'],when:[['stack','>=',2000]],style:styles.supply},
    {name:'金币原样显示',bases:['Gold']},
    {name:'先祖秘藏日志',classes:['Expedition Logbook'],style:styles.pin},
    {name:'试炼道具',bases:['Test of Cunning Barya','Test of Strength Barya','Test of Time Barya','Test of Will Barya'],style:styles.gem},
    {name:'特殊珠宝',bases:['Time-Lost Emerald','Time-Lost Ruby','Time-Lost Sapphire'],style:styles.special},
    {name:'稀有珠宝',classes:['Jewels'],rarity:'稀有',style:styles.supply},
    {name:'珠宝',classes:['Jewels'],style:styles.gem},
    {name:'遗物',bases:['Amphora Relic','Coffer Relic','Incense Relic','Seal Relic','Tapestry Relic','Urn Relic','Vase Relic'],style:styles.gem})
}

// Apply exact site entries before broad rarity/class rules. A stack of 1 and a
// full stack always have the same visibility, but can have different styles.
export function marketRules(rules:Rule[],plan:Plan,config:Presentation,market?:MarketData,opts:Highlights={}){
  const prices=market?activePrices(market.materials,market.league,market.now):new Map<string,MaterialPrice>()
  const expired=market?expiredPrices(market.materials,market.league,market.now):new Map<string,HistoricalPrice>()
  const {d,c,dAt,cAt}=market?filterRates(market):{d:undefined,c:undefined,dAt:undefined,cAt:undefined}
  const scale=dropBands(config,d,c)
  const groups=new Map<string,{rule:Rule,bases:string[],count:number}>()
  function group(en:string,rule:Rule,count=1){
    if(rule.style?.band||rule.style?.unpriced)
      rule.style=marketStyle(en,marketItems.get(en)!.category,rule.style,opts)
    // Set the border after the category tint so the final Continue layer wins.
    if(rule.style?.expired)rule.style.border='255 128 32'
    const key=JSON.stringify([rule.name,rule.style,count])
    if(!groups.has(key))groups.set(key,{rule,bases:[],count})
    groups.get(key)!.bases.push(en)
  }
  for(const [en,{cap}] of marketItems){
    let q=prices.get(en)
    const original=q
    // Revalue D-denominated items using the same snapshot as the bands,
    // including when an exchange update arrives ahead of the item feed.
    if(q?.unit==='d'){
      const quotedAt=q.quotedAt??q.at
      if(!d){
        prices.delete(en)
        q=undefined
      }else{
        const buy=stackValue(q.raw,d)
        q={...q,buy,at:quotedAt,ceiling:q.ceiling&&stackValue(q.ceiling,buy/q.buy)}
        prices.set(en,q)
      }
    }
    // D, C and E can be labelled in their own denomination even offline.
    const nativeD=en==='Divine Orb',nativeC=en==='Chaos Orb'
    let unit=(nativeD?d:nativeC?c:en==='Exalted Orb'?1:undefined)??q?.buy
    const at=nativeD?dAt:nativeC?cAt:undefined
    if(q&&unit&&at!=null)prices.set(en,{...q,buy:unit,raw:unit,unit:'e',at})
    const latest=prices.get(en)??original
    if(latest&&latest.at>=(expired.get(en)?.at??0)){
      if(market&&en!=='Exalted Orb'&&market.now-latest.at>=24*hour)expired.set(en,latest)
      else expired.delete(en)
    }
    const old=expired.get(en)
    if(old)unit=old.unit==='d'&&d?stackValue(old.raw,d):old.raw
    const ticket=marketTickets.get(en),override=ticket?opts[ticket]?.hide:undefined
    if(override){
      group(en,{name:'手动隐藏门票',hide:true})
      continue
    }
    if(!old&&override!==false&&q&&unit&&stackValue(unit,cap)<plan.minStack&&(q.active||q.ceiling!=null&&q.ceiling>=unit&&stackValue(q.ceiling,cap)<plan.minStack)){
      group(en,{name:'隐藏低价行情物品',hide:true,reason:'满堆价值（不可堆叠按一件）低于 '+plan.minStack+' E。'})
      continue
    }
    const native=!unit&&(nativeD||nativeC)
    if(!unit&&!native){
      if(ticket&&override===false){
        group(en,{name:'强制显示门票',style:highlight(ticket,opts),reason:'暂无估价，使用门票提示。'})
        continue
      }
      group(en,{name:'行情物品',style:dropStyle('未知',config),reason:'缺少有效国服行情，保留掉落。'})
      continue
    }
    const grading=old?.unit==='d'&&!d?dropBands(config,1):native?dropBands(config,nativeD?1:undefined,nativeC?1:undefined):scale
    let previous=''
    for(let count=1;count<=cap;count++){
      const price=stackValue(unit??1,count)
      const tier=grading.tier(price),step=grading.step(tier,price)
      const key=tier+step
      if(key===previous)continue
      previous=key
      const style=dropStyle(tier,config,step)
      if(old)style.expired=true
      group(en,{name:(old?'过期行情 ':'行情物品 ')+tier,style,
        when:count>1?[['stack','>=',count]]:undefined},count)
    }
  }
  // First match wins. Larger stack boundaries must precede each base rule.
  for(const {rule,bases} of [...groups.values()].sort((a,b)=>b.count-a.count))addNames(rules,rule,bases)
  return {prices,expired}
}

export function materialRules(rules:Rule[],plan:Plan,build:FilterBuild,opts:Highlights){
  if(plan.replace){
    const supports=reference.materials.flatMap(g=>g.bases).filter(en=>build.supportNames.includes(en)&&!marketItems.has(en))
    addNames(rules,{name:'BD 在用辅助',...supportAction(opts)},supports)
  }
  for(const g of reference.materials){
    const names=g.bases.filter(en=>!marketItems.has(en))
    if(!names.length)continue
    const style=g.tier==='s'?styles.top:g.tier==='a'?styles.pin:g.tier==='b'?styles.supply:!g.profiles.includes(plan.profile)?styles.subdued:
      g.category.includes('宝石')||g.category==='血脉辅助'||g.category==='增幅器'?styles.gem:styles.currency
    addNames(rules,{name:g.category==='通货'?'常规通货':g.category,style,reason:'站外物品，沿用参考分组。'},names)
  }
  rules.push({name:'技能宝石',classes:['Skill Gems'],style:highlight('skill',opts)},
    {name:'辅助宝石',classes:['Support Gems'],...supportAction(opts)},
    {name:'增幅器',classes:['Augment'],style:styles.gem},
    {name:'地图与赛季道具',classContains:['Map Fragments','Tablet'],style:styles.special},
    {name:'赛季道具',classes:['Omen','Wombgifts','Coin'],style:styles.special},
    {name:'常规通货',classes:['Stackable Currency','Incubators'],style:styles.currency})
}
export const notice=reference.license.trim().split('\n').map(line=>'# '+line).join('\r\n')

