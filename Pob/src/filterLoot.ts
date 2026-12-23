import reference from '../data/filterReference.json' with {type:'json'}
import {addNames,styles,type Rule} from './filterRules.ts'
import {activePrices,type MaterialPrice} from './filterPrices.ts'
import {premium,noteworthy,tiers,type gradeUniques,type MarketData} from './uniqueFilter.ts'
import {whiteRules,type gradeWhites} from './whiteFilter.ts'
import type {FilterBuild} from './filterBuild.ts'

export const profiles=['起步','宽松','标准','精选','严格','极严','速刷'] as const
export type LootOptions={
  profile?:number,minSkill?:number,minSpirit?:number,minGold?:number,minWaystone?:number,minValue?:number
  salvage?:boolean,prices:boolean,replaceMaps:boolean,replaceCampaign:boolean
}
export function lootOptions(v?:Partial<LootOptions>):LootOptions{
  const number=(n:number|undefined,min:number,max:number)=>n!=null&&Number.isInteger(n)&&n>=min&&n<=max?n:undefined
  return {profile:number(v?.profile,0,6),minSkill:number(v?.minSkill,1,20),minSpirit:number(v?.minSpirit,1,20),
    minGold:number(v?.minGold,0,5000),minWaystone:number(v?.minWaystone,1,16),
    minValue:v?.minValue!=null&&Number.isFinite(v.minValue)&&v.minValue>=0&&v.minValue<=100?v.minValue:undefined,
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
  const value=v.minValue??(leveling?0:[0,0,0,0,0.25,0.5,1][profile])
  const salvage=v.salvage??profile<3
  return {replace,profile,skill,spirit,waystone,gold,value,salvage,adaptiveMaps:!leveling&&v.minWaystone==null&&profile>=3}
}
type Plan=ReturnType<typeof lootPlan>
type Grades=ReturnType<typeof gradeUniques>
const large=['Body Armours','Bows','Crossbows','Quarterstaves','Staves','Talismans','Traps','Two Hand Maces','Two Hand Swords']
const small=['Boots','Bucklers','Crest Shields','Daggers','Foci','Gloves','Helmets','One Hand Maces','One Hand Swords',
  'Sceptres','Spears','Targes','Tower Shields','Wands']

export function uniqueRules(rules:Rule[],worn:string[],grades?:Grades){
  // No market tier can suppress special versions or an equipped unique.
  const protect={name:'特殊传奇',rarity:'传奇',style:styles.pin,reason:'特殊状态、超品质或额外插槽，不套用普通挂牌。'} as const
  for(const flag of ['twice','vaal','vaalUnique','enchanted'] as const)rules.push({...protect,when:[[flag,true]]})
  rules.push({...protect,when:[['quality','>=',21]]},{...protect,classes:large,when:[['sockets','>=',3]]},
    {...protect,classes:small,when:[['sockets','>=',2]]},{...protect,bases:['Ring'],when:[['sockets','>=',1]]})
  const grade=(tier:string)=>grades?.rows.filter(r=>r.tier===tier)??[]
  const addTier=(tier:typeof tiers[number])=>{
    const style=tier==='S'?styles.top:tier==='A'?styles.pin:tier==='B'?{...styles.unique,beam:undefined,sound:undefined}:styles.currency
    for(const hide of [true,false]){
      const names=grade(tier).filter(r=>r.hide===hide).map(r=>r.base.en)
      addNames(rules,{name:(hide?'隐藏':'')+'传奇 '+tier,rarity:'传奇',hide,style:hide?undefined:style},names)
    }
  }
  if(grades)addTier('S')
  addNames(rules,{name:'BD 在用传奇',rarity:'传奇',style:styles.pin,reason:'当前方案的任一武器组正在使用同底传奇。'},worn)
  addNames(rules,{name:'重点传奇候选',rarity:'传奇',style:styles.top,reason:'高价值候选或共用底子，实际传奇与价格需鉴定后核对。'},[...premium])
  if(grades)addTier('A')
  addNames(rules,{name:'稀有传奇候选',rarity:'传奇',style:styles.pin,reason:'保留稀有或共用底子，参考分组不代表国服成交价。'},[...noteworthy])
  if(grades){
    const possible=grades.rows.filter(r=>r.peak>=grades.high&&!r.hide)
    addNames(rules,{name:'传奇高报价待核',rarity:'传奇',style:styles.special},possible.map(r=>r.base.en))
    for(const tier of ['B','C','低于 C'] as const)addTier(tier)
  }
  rules.push({name:'传奇优先',rarity:'传奇',style:styles.unique})
}

export function protectGear(rules:Rule[],plan:Plan,gear:string[],whites:ReturnType<typeof gradeWhites>,grades?:Grades){
  rules.push({name:'双重腐化装备',when:[['twice',true]],style:styles.special},
    {name:'超品质装备',when:[['quality','>=',21]],style:styles.pin,reason:'品质超过 20%，独立于 BD 和物等保护。'},
    {name:'额外插槽',classes:large,when:[['sockets','>=',3]],style:styles.pin},
    {name:'额外插槽',classes:small,when:[['sockets','>=',2]],style:styles.pin})
  whiteRules(rules,whites)
  addNames(rules,{name:'特殊基底',style:styles.special,reason:'特殊来源的底子，即使当前 BD 用不到也保留。'},reference.exotic)
  const white:Rule={name:'机会石候选',rarity:'普通',when:[['mirrored',false],['corrupted',false]],style:styles.special,
    reason:'稀有传奇的普通底子。是否能点出目标和实际收益需另行核对。'}
  addNames(rules,white,reference.chance)
  if(grades)addNames(rules,{...white,name:'高价传奇同底白装',reason:'同底传奇有多位卖家报高价，不代表白装等价或能用机会石获得。'},
    grades.rows.filter(r=>r.tier==='S'||r.tier==='A').map(r=>r.base.en))
  rules.push({name:'高阶未鉴定装备',classes:gear,when:[['tier','>=',plan.profile>=5?4:3]],style:styles.supply,
    reason:'仅依据掉落可见阶级，未推断具体词缀。'})
}
export function extraGear(rules:Rule[],plan:Plan,gear:string[],skip:string[]){
  for(const {bases,level} of reference.craft){
    addNames(rules,{name:'热门做装白底',rarity:'普通',minLevel:level,when:[['mirrored',false],['corrupted',false]],
      style:styles.armour,reason:'参考热门做装底材和物等，不代表国服价格。'},bases.filter(en=>!skip.includes(en)))
  }
  if(plan.salvage)rules.push(
    {name:'回收插槽装备',classes:gear,when:[['sockets','>=',1]],style:styles.subdued},
    {name:'回收品质装备',classes:gear,when:[['quality','>=',10]],style:styles.subdued})
}
export function progression(rules:Rule[],plan:Plan){
  const {skill,spirit,waystone,gold,adaptiveMaps}=plan
  const gems=['Uncut Skill Gem','Uncut Spirit Gem']
  rules.push({name:'最高级未切割宝石',contains:gems,when:[['gemLevel','>=',20]],style:styles.top})
  for(const [i,min] of [skill,spirit].entries()){
    if(min>1)rules.push({name:'隐藏低等级'+(i?'精魂':'技能')+'宝石',contains:[gems[i]],when:[['gemLevel','<',min]],
      hide:true,reason:'未切割宝石等级低于 '+min+'，辅助、血脉和已切割宝石不受影响。'})
  }
  rules.push({name:'高等级未切割宝石',contains:gems,when:[['gemLevel','>=',19]],style:styles.pin},
    {name:'未切割宝石',contains:[...gems,'Uncut Support Gem'],style:styles.gem})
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
    {name:'终局钥匙',classes:['Pinnacle Keys','Vault Keys','Expedition Logbook'],style:styles.pin},
    {name:'珍稀钥匙',bases:["Olroth's Reliquary Key","Ritualistic Reliquary Key","Twilight Reliquary Key"],style:styles.pin},
    {name:'高阶试炼',bases:['Inscribed Ultimatum','Djinn Barya'],minLevel:75,style:styles.special},
    {name:'试炼道具',bases:['Inscribed Ultimatum','Djinn Barya','Test of Cunning Barya','Test of Strength Barya','Test of Time Barya','Test of Will Barya'],style:styles.gem},
    {name:'特殊珠宝',bases:['Time-Lost Emerald','Time-Lost Ruby','Time-Lost Sapphire'],style:styles.special},
    {name:'稀有珠宝',classes:['Jewels'],rarity:'稀有',style:styles.supply},
    {name:'珠宝',classes:['Jewels'],style:styles.gem},
    {name:'遗物',bases:['Amphora Relic','Coffer Relic','Incense Relic','Seal Relic','Tapestry Relic','Urn Relic','Vase Relic'],style:styles.gem})
}

const ranks=new Map(reference.materials.flatMap(g=>g.bases.map(b=>[b,g] as const)))
export function materialRules(rules:Rule[],plan:Plan,build:FilterBuild,market?:MarketData){
  const prices=market?activePrices(market.materials,market.league,market.now):new Map<string,MaterialPrice>()
  const valuable=reference.materials.filter(g=>g.tier==='s').flatMap(g=>g.bases)
  addNames(rules,{name:'重点通货',style:styles.top,reason:'重点物品固定保护，缺少国服行情时也会显示。'},valuable)
  if(plan.replace)addNames(rules,{name:'BD 在用辅助',style:styles.pin},build.supportNames.filter(en=>ranks.has(en)))
  const groups=new Map<string,{rule:Rule,bases:string[]}>()
  function group(en:string,rule:Rule){
    const key=rule.name+JSON.stringify(rule.when)
    if(!groups.has(key))groups.set(key,{rule,bases:[]})
    groups.get(key)!.bases.push(en)
  }
  for(const [en,q] of prices){
    const ref=ranks.get(en)
    if(ref?.tier==='s')continue
    // Use exact names, and promote stacks without downgrading the base's
    // reference style. Group equal stack boundaries into a single filter rule.
    const stackable=!ref||['通货','精华','液化情感','催化剂','赛季材料'].includes(ref.category)
    for(const [cut,name,style] of [[50,'国服高价',styles.top],[10,'国服重点',styles.pin]] as const){
      const count=Math.ceil(cut/q.buy)
      if(count>1&&(!stackable||count>100))continue
      group(en,{name:name+(count>1?'整堆':'物品'),style,when:count>1?[['stack','>=',count]]:undefined})
      if(count===1)break
    }
    if(!ref||!['d','e','supplymagic','supplylow'].includes(ref.tier)||!q.ceiling||q.ceiling<q.buy||q.ceiling>=plan.value)continue
    const threshold=Math.ceil(plan.value/q.ceiling)
    if(threshold<=100)group(en,{name:'隐藏低价材料',hide:true,when:[['stack','<',threshold]],
      reason:'国服近期报价交叉核对后，整堆仍低于 '+plan.value+' E。缺价或异常时保留。'})
  }
  for(const {rule,bases} of groups.values())addNames(rules,rule,bases)
  rules.push({name:'大堆赛季材料',bases:['Verisium'],when:[['stack','>=',150]],style:styles.special},
    {name:'大堆裂隙与幻象碎片',bases:['Simulacrum Splinter','Breach Splinter'],when:[['stack','>=',8]],style:styles.special},
    {name:'裂隙与幻象碎片',bases:['Simulacrum Splinter','Breach Splinter'],style:styles.supply})
  for(const g of reference.materials){
    if(g.tier==='s')continue
    const category=g.category
    const style=g.tier==='a'?styles.pin:g.tier==='b'?styles.supply:!g.profiles.includes(plan.profile)?styles.subdued:
      category.includes('宝石')||category==='血脉辅助'||category==='增幅器'?styles.gem:styles.currency
    const name=g.tier==='a'||g.tier==='b'?category+' '+g.tier.toUpperCase():category==='通货'?'常规通货':category
    addNames(rules,{name,style,reason:'参考分组 · '+category+'。无可靠低价证据时保留。'},g.bases)
  }
  rules.push({name:'宝石与增幅器',classes:['Skill Gems','Support Gems','Augment'],style:styles.gem},
    {name:'地图与赛季道具',classContains:['Map Fragments','Tablet'],style:styles.special},
    {name:'赛季道具',classes:['Omen','Wombgifts','Coin'],style:styles.special},
    {name:'常规通货',classes:['Stackable Currency','Incubators'],style:styles.currency})
  return prices
}
export const notice=reference.license.trim().split('\n').map(line=>'# '+line).join('\r\n')

