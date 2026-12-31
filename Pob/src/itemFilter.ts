import {ticketRules} from './filterHighlights.ts'
import {addNames,lines,matches,rarities,ruleLabel,styles,type Drop,type Rarity,type Rule} from './filterRules.ts'
import {stackLimit,stackValue} from './filterPrices.ts'
import {dropStyle} from './filterPresentation.ts'
export {rarities,type Drop,type Rarity} from './filterRules.ts'
import {byEnglish,filterBases,identifyBase,type FilterBase,type FilterBuild} from './filterBuild.ts'
import type {Item} from './equipment.ts'
import {gradeUniques,beijingRateTime,filterRateLabel,type MarketData} from './uniqueFilter.ts'
import {chanceItems,gradeCraft,gradeWhites,whiteTargets} from './whiteFilter.ts'
import {craftTier} from './baseTiers.ts'
import {extraGear,lootPlan,marketRules,materialRules,notice,profiles,progression,protectGear,uniqueRules} from './filterLoot.ts'

import {settings,type FilterSettings,type Preset} from './filterSettings.ts'
export {settings,strategies,type FilterSettings,type Preset} from './filterSettings.ts'

export type Filter=ReturnType<typeof generateFilter>
const gearClasses=[...new Set(filterBases.map(b=>b.cls))]
const gearGroups:Record<string,string[]>={
  武器与副手:['One Hand Swords','Two Hand Swords','One Hand Maces','Two Hand Maces','Daggers','Spears',
    'Bows','Crossbows','Traps','Staves','Quarterstaves','Talismans','Wands','Sceptres','Quivers',
    'Tower Shields','Bucklers','Targes','Crest Shields','Foci'],
  头盔:['Helmets'],胸甲:['Body Armours'],手套:['Gloves'],鞋子:['Boots'],戒指:['Rings'],项链:['Amulets'],腰带:['Belts']
}
const lowCurrency=[
  ['Scroll of Wisdom','知识卷轴'],['Transmutation Shard','蜕变石碎片'],
  ['Regal Shard','富豪石碎片'],['Alchemy Shard','点金石碎片'],["Artificer's Shard",'巧匠石碎片']
].map(([en,name])=>({en,name}))
export const effectivePreset=(build:FilterBuild,preset:Preset)=>preset==='自动'?(build.endgame?'成型':'开荒'):preset

export function generateFilter(build:FilterBuild,options:Partial<FilterSettings>={},market?:MarketData){
  // Both the file and preview consume this ordered list. Never interpolate
  // user-entered labels, clipboard text or plan names into a filter block.
  const prefs=settings(options)
  const preset=effectivePreset(build,prefs.preset)
  const leveling=preset==='开荒'
  const plan=lootPlan(build,prefs,leveling)
  if(prefs.strategy==='直接换装优先'&&prefs.salvage==null)plan.salvage=false
  const auto=prefs.strategy==='自动'
  const strict=prefs.strategy==='只留好底'||auto&&plan.profile>=3
  const allSlots=strict||prefs.strategy==='保留黄装'||auto&&plan.profile===2
  const preferBases=allSlots||(!leveling&&prefs.strategy!=='直接换装优先')
  const groups=Object.keys(gearGroups)
  const hiddenGroups=groups.filter(g=>allSlots||prefs.strategy==='直接换装优先'||
    (auto&&plan.profile>0&&build.pastStart&&build.ready.includes(g)))
  const strategy=strict?'只留好底':allSlots?'保留黄装':!hiddenGroups.length?'基底优先':!preferBases&&hiddenGroups.length===groups.length?'直接换装优先':'按部位换装'
  const keepGroups=groups.filter(g=>!hiddenGroups.includes(g))
  const watched=prefs.watch.map(en=>byEnglish.get(en)!)
  // Campaign upgrades depend on equipped flasks. Endgame must also work with empty slots.
  const manualClasses=!leveling||strict?['Life Flasks','Mana Flasks']:[]
  if(strict)manualClasses.push('Charms')
  const supplyNote=(manualClasses.length?
    (strict?'严格档药剂和咒符':'成型药剂')+'只显示传奇和手动关注的基底。':
    '开荒药剂按实装分槽筛选，空槽保留全部。')+'已装备的同阶及以下药剂即使关注也只显示传奇。'
  const suggestions=plan.replace?build.suggestions.filter(({base})=>!manualClasses.includes(base.cls)&&!build.hiddenFlasks.includes(base)):[]
  const targets=suggestions.filter(({base})=>!prefs.skip.includes(base.en)&&!prefs.watch.includes(base.en))
  const thresholds=new Map<string,{minLevel:number,tier?:ReturnType<FilterBuild['tierFor']>}>()
  for(const base of new Set([...watched,...suggestions.map(s=>s.base)])){
    const tier=leveling?undefined:build.tierFor(base)
    // Preserve the separate flask upgrade and campaign watch policies.
    const fallback=watched.includes(base)?1:prefs.minLevel??(leveling?1:Math.max(1,Math.min(75,(build.level??1)-5)))
    thresholds.set(base.en,{tier,minLevel:tier?Math.max(tier.level,prefs.minLevel??1):fallback})
  }
  const levelFor=(b:FilterBase)=>thresholds.get(b.en)?.minLevel??1
  const equipment=[...watched,...targets.map(t=>t.base)].filter(b=>thresholds.get(b.en)?.tier)
  const levels=[...new Set(equipment.map(levelFor))].sort((a,b)=>a-b)
  const minLevel=levels[0]??prefs.minLevel??1
  const worn=plan.replace?build.wornUniques:[]
  const grades=prefs.unique.enabled&&market?gradeUniques(prefs.unique,prefs.watch,market,worn):undefined
  const candidates=whiteTargets(prefs.white,watched,levelFor)
  const {whites,floors}=gradeCraft(candidates,prefs.white,market,prefs.unique)
  const excludedCraft=new Set(whites.filter(t=>t.excluded).map(t=>t.base.en))
  const chance=chanceItems(market)
  const chanceQuotes=gradeWhites(chance.targets,prefs.white,market,prefs.unique)
  const craftLevel=(b:FilterBase)=>Math.max(craftTier(b)?.level??1,levelFor(b))
  const rules:Rule[]=[]
  rules.push({name:'任务物品',classes:['Quest Items','Instance Local Items'],style:styles.gem},
    {name:'强制显示物品',when:[['always',true]],style:styles.special})
  const unpriced=dropStyle('未知',prefs.unique)
  rules.push(...ticketRules(prefs.highlights))
  const {prices,expired}=marketRules(rules,plan,prefs.unique,prefs.prices?market:undefined,prefs.highlights)
  uniqueRules(rules,worn,unpriced,grades)
  const gear=Object.values(gearGroups).flat()
  // Separate Normal drops from magic/rare upgrades whenever the full
  // crafting pool requires a higher floor. Leave unlisted special items alone.
  function addCraft(rule:Rule,names:string[],forValue=false){
    const groups=new Map<number,string[]>()
    for(const name of names){
      const base=byEnglish.get(name)
      const n=base?craftLevel(base):1
      if(!groups.has(n))groups.set(n,[])
      groups.get(n)!.push(name)
    }
    for(const [n,names] of groups){
      if(n===1){addNames(rules,rule,names);continue}
      addNames(rules,{...rule,rarity:'普通',minLevel:n,style:forValue?unpriced:rule.style},
        forValue?names.filter(en=>!excludedCraft.has(en)):names)
      if(!rule.rarity)for(const rarity of ['魔法','稀有'] as const)addNames(rules,{...rule,rarity},names)
    }
  }
  const valueBases=(rule:Rule,names:string[])=>addCraft(rule,names,true)
  protectGear(rules,plan,gear,whites,floors,chance,chanceQuotes,valueBases,unpriced)
  const hiddenCurrency=leveling||plan.profile<2?[]:lowCurrency.filter(c=>!stackLimit(c.en))
  if(hiddenCurrency.length)
    rules.push({name:'隐藏低价值通货',hide:true,bases:hiddenCurrency.map(c=>c.en)})
  if(build.hiddenFlasks.length)
    rules.push({name:'隐藏过时药剂',hide:true,bases:build.hiddenFlasks.map(b=>b.en)})
  const pendingWhite=new Set(whites.filter(q=>!q.excluded&&q.tier==='未知').map(q=>q.base.en))
  function addBases(rule:Rule,bases:FilterBase[]){
    // Keep the original eligibility and precedence. A missing quote changes
    // only the style of a white base the current rule already accepts.
    if(!leveling)addCraft({...rule,style:unpriced,rarity:'普通',when:[['mirrored',false],['corrupted',false]]},
      bases.filter(b=>pendingWhite.has(b.en)).map(b=>b.en))
    const groups=new Map<number,string[]>()
    const split:string[]=[]
    for(const b of bases){
      const n=levelFor(b)
      if(!leveling&&craftLevel(b)>n)split.push(b.en)
      if(!groups.has(n))groups.set(n,[])
      groups.get(n)!.push(b.en)
    }
    if(split.length)addCraft({...rule,rarity:'普通'},split)
    for(const [n,names] of groups){
      const entry={...rule,minLevel:n>1?n:undefined}
      addNames(rules,entry,names.filter(name=>!split.includes(name)))
      if(split.length)for(const rarity of ['魔法','稀有'] as const)
        addNames(rules,{...entry,rarity},names.filter(name=>split.includes(name)))
    }
  }
  addBases({name:'手动关注',style:styles.pin},watched.filter(b=>!build.hiddenFlasks.includes(b)))
  if(manualClasses.length)
    rules.push({name:strict?'隐藏未关注药剂和咒符':'隐藏未关注药剂',hide:true,classes:manualClasses})
  progression(rules,plan,prefs.highlights)
  materialRules(rules,plan,build,prefs.highlights)
  function hideLowValue(){
    // A cheap chance base can still be a valuable high-level crafting
    // base or a watched upgrade. Evaluate those protections first.
    for(const q of [...whites,...floors,...chanceQuotes])if(q.below){
      const chance=!q.lower&&q.minLevel===1
      const label=chance?'机会石白装':'做装白底'
      rules.push({name:'隐藏低价'+label,hide:true,bases:[q.base.en],rarity:'普通',
        minLevel:chance?undefined:q.minLevel,maxLevel:q.lower?craftTier(q.base)!.level-1:undefined,when:[['mirrored',false],['corrupted',false]],
        reason:label+'估价 '+Number(q.price!.toFixed(2))+' E，低于通用门槛 '+prefs.minPrice+' E。'})
    }
  }
  function hideGear(){
    if(!hiddenGroups.length)return
    const classes=hiddenGroups.flatMap(g=>gearGroups[g])
    for(const rarity of rarities.slice(0,strict?3:2))
      rules.push({name:'隐藏'+rarity+'装备',hide:true,classes,rarity})
  }
  // In maps a recommended crafting base must beat the automatic slot hide.
  // Explicit direct-upgrade mode keeps its existing rarity restriction.
  const skipCraft=plan.replace?[...prefs.skip,...thresholds.keys(),...build.lockedBases.map(b=>b.en)]:[...thresholds.keys()]
  if(!preferBases){
    if(plan.salvage)extraGear(rules,plan,gear,skipCraft,valueBases)
    hideGear()
  }
  for(const topic of ['goal','weapon','gap','armour','flask'] as const){
    const bases=targets.filter(t=>t.topic===topic).map(t=>t.base)
    const name={goal:'目标基底',weapon:'武器与副手',gap:'属性与抗性',armour:'防具基底',flask:'药剂升级'}[topic]
    addBases({name,style:topic==='flask'?styles.armour:topic==='goal'?styles.weapon:styles[topic]},bases)
  }
  if(preferBases){
    if(auto&&!leveling&&plan.profile===3&&prefs.minLevel==null){
      addNames(rules,{name:'初入异界过渡黄装',rarity:'稀有',when:[['area','<',79]],style:styles.rare,
        reason:'区域低于 79，保留适配 BD 的稀有过渡装。最高阶做装物等仍单独标记。'},
        targets.filter(t=>t.topic!=='goal').map(t=>t.base.en))
    }
    extraGear(rules,plan,gear,skipCraft,valueBases)
  }
  hideLowValue()
  if(preferBases)hideGear()
  if(leveling&&!strict)rules.push({name:'其他稀有装备',classes:gearClasses,rarity:'稀有',style:styles.rare})
  rules.push({name:'原样显示'})
  const blocks=rules.map((r,i)=>'# '+(i+1)+' '+ruleLabel(r)+'\r\n'+lines(r,prefs.sound))
  const summary=levels.length?'装备基底最低物等 '+levels.join(' / '):'BD 最低物等 '+minLevel
  const header=['# PoB CN | '+preset+' | '+(plan.replace?summary:'只看价值')+' | '+strategy+' | '+profiles[plan.profile],
    '# 行情物品满堆门槛 '+(plan.minStack?plan.minStack+' E':'关闭')+' | 通用低价门槛 '+(prefs.minPrice?prefs.minPrice+' E':'关闭')+' | 机会石白装已查 '+chanceQuotes.filter(q=>q.at).length+'/'+chanceQuotes.length,
    ...(plan.minGearTier?['# 未鉴定蓝黄装备 ≥ '+plan.minGearTier+' 阶']:[]),
    '# 未切割技能 ≥ '+plan.skill+' | 精魂 ≥ '+plan.spirit+' | 国服行情 '+prices.size+' 项 | 传奇已查 '+(grades?.rows.filter(r=>r.known).length??0),
    ...market?['# 汇率快照 '+filterRateLabel(market)]:[],
    ...whites.length?['# 白底已查 '+whites.filter(r=>r.at).length+'/'+whites.length]:[],
    '# Reference groups adapted from NeverSink PoE2 1.0.1a',notice].join('\r\n')
  const text=[header,...blocks].join('\r\n\r\n')+'\r\n'
  return {plan,prices,expired,grades,whites,floors,candidates,chance,chanceQuotes,craftLevel,preset,strategy,suggestions,supplyNote,preferBases,hiddenGroups,hiddenCurrency,keepGroups,minLevel,thresholds,watched,targets,rules,blocks,text,sound:prefs.sound}
}

export function inspectDrop(filter:Filter,drop:Drop){
  const hits:number[]=[],misses:string[]=[]
  filter.rules.forEach((rule,i)=>{
    if(rule.classes&&!rule.classes.includes(drop.cls??''))return
    if(rule.classContains&&!rule.classContains.some(s=>drop.cls?.includes(s)))return
    if(rule.bases&&!rule.bases.includes(drop.en??''))return
    if(rule.contains&&!rule.contains.some(s=>drop.en?.includes(s)))return
    if(rule.rarity&&rule.rarity!==drop.rarity)return
    if(rule.when&&!rule.when.every(c=>matches(drop,c)))return
    if(rule.maxLevel!=null&&(drop.level==null||drop.level>rule.maxLevel||drop.level<(rule.minLevel??1)))return
    if(rule.minLevel&&(drop.level??0)<rule.minLevel){
      misses.push(drop.level==null?'缺少物等，无法确认「'+rule.name+'」':'物等低于 '+rule.minLevel+'，未命中「'+rule.name+'」')
      return
    }
    hits.push(i)
  })
  const index=hits[0],rule=filter.rules[index]
  const target=filter.targets.find(t=>t.base.en===drop.en)
  const base=byEnglish.get(drop.en??'')
  const craft=base&&drop.rarity==='普通'&&craftTier(base)
  const threshold=craft&&base?{minLevel:filter.craftLevel(base),tier:craft}:
    drop.rarity==='传奇'?undefined:filter.thresholds.get(drop.en??'')
  const grade=drop.rarity==='传奇'&&filter.grades?.rows.find(r=>r.base.en===drop.en)
  const quote=filter.prices.get(drop.en??'')
  const cap=stackLimit(drop.en)
  const old=filter.expired.get(drop.en??'')
  const money=old?' · 过期买入价 '+old.raw+' '+old.unit.toUpperCase()+' × '+(drop.stack??1)+' = '+
    stackValue(old.raw,drop.stack??1)+' '+old.unit.toUpperCase()+' · '+beijingRateTime(old.at)+' 北京时间':
    quote&&cap?' · 国服买入参考 '+Number(quote.buy.toFixed(3))+' E × '+(drop.stack??1)+' ≈ '+
    Number(stackValue(quote.buy,drop.stack??1).toFixed(2))+' E · 满堆 '+cap+' 件 ≈ '+Number(stackValue(quote.buy,cap).toFixed(2))+' E'+
    ' · '+beijingRateTime(quote.at)+' 北京时间'+(quote.active===false?' · 报价待核实，保留掉落':''):''
  const info=grade?grade.names.join('、')+' · '+grade.reason+(grade.price?' · 分级估价 '+grade.price.toFixed(2)+' E':''):''
  const reason=[rule.reason,info].filter(Boolean).join(' · ')||(
    rule.name==='传奇优先'?'未分级传奇保留独立提示':
    rule.name==='隐藏低价值通货'?'成型预设隐藏知识卷轴和四种基础碎片，开荒预设保留。':
    rule.name.startsWith('隐藏未关注')?filter.supplyNote:
    rule.name==='隐藏过时药剂'?
    '该药剂与现用药剂同阶或更低，仅传奇保留。':
    rule.hide&&filter.strategy==='只留好底'?'未命中达标的推荐或关注基底，隐藏白、蓝、黄装。':
    rule.hide?'此类隐藏白装和蓝装，符合物等要求的'+(filter.preferBases?'推荐或关注':'手动关注')+'基底除外。':
    rule.bases&&target?target.reason:rule.name==='手动关注'?(rule.minLevel?'达到关注基底的物等门槛':'忽略物等与稀有度门槛'):
    !rule.style?'保留游戏默认显示':'通用规则')
  return {index,rule,reason:reason+money,threshold,misses:drop.rarity==='传奇'?[]:misses,also:hits.slice(1).filter(i=>i!==filter.rules.length-1)}
}

export function baseDrop(b:FilterBase,rarity:Rarity,level:number):Drop{
  return {en:b.en,cls:b.cls,name:b.name,rarity,level}
}
export function replayItem(item:Item):Drop|undefined{
  const base=identifyBase(item)
  const rarity=rarities.find(r=>r===item.rarity)
  if(!base||!rarity)return
  const sockets=item.panel.插槽??item.panel.符文插槽
  return {en:base.en,name:base.name,cls:base.cls,rarity,level:item.itemLevel??undefined,quality:item.quality??undefined,
    sockets:sockets&&/^[Ss -]+$/.test(sockets)?sockets.match(/[Ss]/g)?.length:undefined,
    identified:!/^未鉴定$/m.test(item.raw),
    corrupted:/^已腐化$/m.test(item.raw),mirrored:/^已(?:复制|镜像)$/m.test(item.raw)}
}

export function samples(filter:Filter,level:number):Drop[]{
  const targets=filter.targets.map(t=>t.base)
  const other=filterBases.find(b=>b.category==='鞋子'&&!targets.includes(b)&&!filter.watched.includes(b))??filterBases[0]
  const test=targets[0]??filter.watched[0]??other
  const sampleLevel=(b:FilterBase)=>Math.max(b.level,level,filter.craftLevel(b))
  const drops:Drop[]=[
    {name:'神圣石',en:'Divine Orb',cls:'Stackable Currency',rarity:'普通'},
    baseDrop(byEnglish.get('Shortsword')!,'传奇',level),
    {name:'崇高石',en:'Exalted Orb',cls:'Stackable Currency',rarity:'普通'},
    ...lowCurrency.map(c=>({...c,cls:'Stackable Currency',rarity:'普通' as const})),
    {name:'辛格拉的发辫',en:"Hinekora's Lock",cls:'Stackable Currency',rarity:'普通'},
    baseDrop(byEnglish.get('Heavy Belt')!,'传奇',level),
    {name:'未切割的技能宝石',en:'Uncut Skill Gem',cls:'Skill Gems',rarity:'普通',gemLevel:Math.max(1,filter.plan.skill-1)},
    {name:'未切割的技能宝石',en:'Uncut Skill Gem',cls:'Skill Gems',rarity:'普通',gemLevel:filter.plan.skill},
    {name:'未切割的精魂宝石',en:'Uncut Spirit Gem',cls:'Skill Gems',rarity:'普通',gemLevel:filter.plan.spirit},
    {name:'未切割的辅助宝石',en:'Uncut Support Gem',cls:'Support Gems',rarity:'普通'},
    {name:'巨灵币',en:'Djinn Barya',rarity:'普通',level:75},
    {name:'贪婪战书',en:'Inscribed Ultimatum',rarity:'普通',level:80},
    {name:'引路石',cls:'Waystones',rarity:'普通',waystone:5,area:79},
    {name:'引路石',cls:'Waystones',rarity:'普通',waystone:16,area:79},
    {name:'金币',en:'Gold',rarity:'普通',stack:100},
    {name:'裂隙碎片',en:'Breach Splinter',rarity:'普通',stack:15},
    {...baseDrop(other,'魔法',level),quality:23},
    {...baseDrop(other,'稀有',level),tier:5},
    {...baseDrop(other,'普通',level),sockets:2},
    ...['Colossal Life Flask','Gargantuan Mana Flask','Transcendent Mana Flask','Transcendent Life Flask','Golden Charm','Ultimate Life Flask','Ultimate Mana Flask'].map(en=>baseDrop(byEnglish.get(en)!,'魔法',level)),
    ...filter.watched.map(b=>baseDrop(b,'普通',sampleLevel(b))),
    ...targets.map(b=>baseDrop(b,'稀有',sampleLevel(b))),
    baseDrop(test,'普通',filter.preferBases?sampleLevel(test):level),baseDrop(other,'魔法',level)
  ]
  const seen=new Set<number>()
  for(const b of [...targets,...filter.watched]){
    const n=filter.thresholds.get(b.en)!.minLevel
    if(n>1&&!seen.has(n))drops.push(baseDrop(b,'稀有',n-1))
    seen.add(n)
  }
  return drops
}
