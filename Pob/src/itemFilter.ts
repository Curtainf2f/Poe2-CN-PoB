import {byEnglish,filterBases,identifyBase,type FilterBase,type FilterBuild} from './filterBuild.ts'
import type {Item} from './equipment.ts'
import {gradeUniques,limits,tiers,type Limits,type MarketData} from './uniqueFilter.ts'

export const rarities=['普通','魔法','稀有','传奇'] as const
export type Rarity=typeof rarities[number]
const tokens={普通:'Normal',魔法:'Magic',稀有:'Rare',传奇:'Unique'}
export type Preset='自动'|'开荒'|'成型'
export const strategies=['自动','基底优先','保留黄装','只留好底','直接换装优先'] as const
export type FilterSettings={
  unique:Limits
  strategy:typeof strategies[number]
  preset:Preset,minLevel?:number,sound:boolean,watch:string[],skip:string[]
}
export function settings(raw?:unknown):FilterSettings{
  const value=raw as Partial<FilterSettings>|undefined
  const level=value?.minLevel
  const list=(v:unknown)=>Array.isArray(v)?[...new Set<string>(v.filter(s=>byEnglish.has(s)))]:[]
  return {
    unique:limits(value?.unique),
    strategy:value?.strategy&&strategies.includes(value.strategy)?value.strategy:'自动',
    preset:value?.preset==='成型'||value?.preset==='开荒'?value.preset:'自动',
    minLevel:level!==undefined&&Number.isInteger(level)&&level>=1&&level<=100?level:undefined,
    sound:value?.sound!==false,watch:list(value?.watch),skip:list(value?.skip)
  }
}

type Style={text:string,border:string,bg:string,size:number,icon?:string,beam?:string,sound?:number}
const styles:Record<string,Style>={
  unique:{text:'255 180 116',border:'238 144 76',bg:'59 30 13',size:43,icon:'1 Orange Star',beam:'Orange',sound:3},
  top:{text:'53 16 28',border:'255 255 255',bg:'255 163 179',size:45,icon:'0 Red Star',beam:'Red',sound:6},
  pin:{text:'24 16 35',border:'255 255 255',bg:'222 188 255',size:45,icon:'0 Purple Diamond',beam:'Purple',sound:2},
  weapon:{text:'160 252 243',border:'82 223 206',bg:'10 53 54',size:42,icon:'1 Cyan Diamond',beam:'Cyan Temp'},
  gap:{text:'182 215 255',border:'124 174 255',bg:'22 40 74',size:40,icon:'2 Blue Circle'},
  armour:{text:'212 242 190',border:'141 194 115',bg:'27 53 27',size:38},
  currency:{text:'255 224 155',border:'207 169 105',bg:'56 40 16',size:37},
  gem:{text:'207 191 255',border:'166 142 225',bg:'45 30 63',size:39},
  rare:{text:'252 231 151',border:'153 134 87',bg:'30 29 22',size:35}
}
export type Drop={name:string,en?:string,cls?:string,rarity:Rarity,level?:number}
type Rule={
  name:string,hide?:boolean,style?:Style,bases?:string[],classes?:string[],contains?:string[],rarity?:Rarity,minLevel?:number
}
export type Filter=ReturnType<typeof generateFilter>
const gearClasses=[...new Set(filterBases.map(b=>b.cls))]
const gearGroups:Record<string,string[]>={
  武器与副手:['One Hand Swords','Two Hand Swords','One Hand Maces','Two Hand Maces','Daggers','Spears',
    'Bows','Crossbows','Traps','Staves','Quarterstaves','Talismans','Wands','Sceptres','Quivers',
    'Tower Shields','Bucklers','Targes','Crest Shields','Foci'],
  头盔:['Helmets'],胸甲:['Body Armours'],手套:['Gloves'],鞋子:['Boots'],戒指:['Rings'],项链:['Amulets'],腰带:['Belts']
}
const valuable=['Mirror of Kalandra','Divine Orb','Perfect Jeweller\'s Orb','Perfect Exalted Orb','Perfect Chaos Orb']
const lowCurrency=[
  ['Scroll of Wisdom','知识卷轴'],['Transmutation Shard','蜕变石碎片'],
  ['Regal Shard','富豪石碎片'],['Alchemy Shard','点金石碎片'],["Artificer's Shard",'巧匠石碎片']
].map(([en,name])=>({en,name}))
const label=(s:string)=>'"'+s+'"'
function lines(rule:Rule,sound:boolean){
  const {style:s}=rule
  const rows=[rule.hide?'Hide':'Show']
  if(rule.classes)rows.push('Class == '+rule.classes.map(label).join(' '))
  if(rule.bases)rows.push('BaseType == '+rule.bases.map(label).join(' '))
  if(rule.contains)rows.push('BaseType '+rule.contains.map(label).join(' '))
  if(rule.rarity)rows.push('Rarity '+tokens[rule.rarity])
  if(rule.minLevel)rows.push('ItemLevel >= '+rule.minLevel)
  if(s){
    rows.push('SetFontSize '+s.size,'SetTextColor '+s.text,'SetBorderColor '+s.border,'SetBackgroundColor '+s.bg)
    if(s.icon)rows.push('MinimapIcon '+s.icon)
    if(s.beam)rows.push('PlayEffect '+s.beam)
    if(sound&&s.sound)rows.push('PlayAlertSound '+s.sound+' 180')
  }
  return rows.join('\r\n    ')
}

export const effectivePreset=(build:FilterBuild,preset:Preset)=>preset==='自动'?(build.endgame?'成型':'开荒'):preset

export function generateFilter(build:FilterBuild,options:Partial<FilterSettings>={},market?:MarketData){
  // Both the file and preview consume this ordered list. Never interpolate
  // user-entered labels, clipboard text or plan names into a filter block.
  const prefs=settings(options)
  const preset=effectivePreset(build,prefs.preset)
  const leveling=preset==='开荒'
  const strict=prefs.strategy==='只留好底'||(!leveling&&prefs.strategy==='自动')
  const allSlots=strict||prefs.strategy==='保留黄装'
  const preferBases=allSlots||(!leveling&&prefs.strategy!=='直接换装优先')
  const groups=Object.keys(gearGroups)
  const hiddenGroups=groups.filter(g=>allSlots||prefs.strategy==='直接换装优先'||
    (prefs.strategy==='自动'&&build.pastStart&&build.ready.includes(g)))
  const strategy=strict?'只留好底':allSlots?'保留黄装':!hiddenGroups.length?'基底优先':!preferBases&&hiddenGroups.length===groups.length?'直接换装优先':'按部位换装'
  const keepGroups=groups.filter(g=>!hiddenGroups.includes(g))
  const watched=prefs.watch.map(en=>byEnglish.get(en)!)
  // Campaign upgrades depend on equipped flasks. Endgame must also work with empty slots.
  const manualClasses=!leveling||strict?['Life Flasks','Mana Flasks']:[]
  if(strict)manualClasses.push('Charms')
  const supplyNote=(manualClasses.length?
    (strict?'严格档药剂和咒符':'成型药剂')+'只显示传奇和手动关注的基底。':
    '开荒药剂按实装分槽筛选，空槽保留全部。')+'已装备的同阶及以下药剂即使关注也只显示传奇。'
  const suggestions=build.suggestions.filter(({base})=>!manualClasses.includes(base.cls)&&!build.hiddenFlasks.includes(base))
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
  const grades=prefs.unique.enabled&&market?gradeUniques(prefs.unique,prefs.watch,market):undefined
  const rules:Rule[]=[]
  if(grades)for(const tier of tiers)for(const hide of [true,false]){
    const bases=grades.rows.filter(r=>r.tier===tier&&r.hide===hide).map(r=>r.base.en)
    const style=tier==='S'?styles.top:tier==='A'?styles.pin:tier==='B'?{...styles.unique,beam:undefined,sound:undefined}:styles.currency
    for(let i=0;i<bases.length;i+=20)
      rules.push({name:(hide?'隐藏':'')+'传奇 '+tier,rarity:'传奇',bases:bases.slice(i,i+20),hide,style:hide?undefined:style})
  }
  rules.push(
    {name:'传奇优先',rarity:'传奇',style:styles.unique},
    {name:'重点通货',bases:valuable,style:styles.top},
    {name:'任务物品',classes:['Quest Items','Instance Local Items'],style:styles.gem}
  )
  const hiddenCurrency=leveling?[]:lowCurrency
  if(hiddenCurrency.length)
    rules.push({name:'隐藏低价值通货',hide:true,bases:hiddenCurrency.map(c=>c.en)})
  if(build.hiddenFlasks.length)
    rules.push({name:'隐藏过时药剂',hide:true,bases:build.hiddenFlasks.map(b=>b.en)})
  function addBases(rule:Rule,bases:FilterBase[]){
    const groups=new Map<number,string[]>()
    for(const b of bases){
      const n=levelFor(b)
      if(!groups.has(n))groups.set(n,[])
      groups.get(n)!.push(b.en)
    }
    for(const [n,names] of groups)for(let i=0;i<names.length;i+=20)
      rules.push({...rule,bases:names.slice(i,i+20),minLevel:n>1?n:undefined})
  }
  addBases({name:'手动关注',style:styles.pin},watched.filter(b=>!build.hiddenFlasks.includes(b)))
  if(manualClasses.length)
    rules.push({name:strict?'隐藏未关注药剂和咒符':'隐藏未关注药剂',hide:true,classes:manualClasses})
  rules.push(
    {name:'未切割宝石',contains:['Uncut Skill Gem','Uncut Spirit Gem','Uncut Support Gem'],style:styles.gem},
    {name:'宝石与增幅器',classes:['Skill Gems','Support Gems','Augment'],style:styles.gem},
    {name:'地图与珠宝',classes:['Waystones','Jewels'],style:styles.gem},
    {name:'金币原样显示',bases:['Gold']},
    {name:'常规通货',classes:['Stackable Currency','Incubators'],style:styles.currency}
  )
  function hideGear(){
    if(!hiddenGroups.length)return
    const classes=hiddenGroups.flatMap(g=>gearGroups[g])
    for(const rarity of rarities.slice(0,strict?3:2))
      rules.push({name:'隐藏'+rarity+'装备',hide:true,classes,rarity})
  }
  // In maps a recommended crafting base must beat the automatic slot hide.
  // Explicit direct-upgrade mode keeps its existing rarity restriction.
  if(!preferBases)hideGear()
  for(const topic of ['goal','weapon','gap','armour','flask'] as const){
    const bases=targets.filter(t=>t.topic===topic).map(t=>t.base)
    const name={goal:'目标基底',weapon:'武器与副手',gap:'属性与抗性',armour:'防具基底',flask:'药剂升级'}[topic]
    addBases({name,style:topic==='flask'?styles.armour:topic==='goal'?styles.weapon:styles[topic]},bases)
  }
  if(preferBases)hideGear()
  if(leveling&&!strict)rules.push({name:'其他稀有装备',classes:gearClasses,rarity:'稀有',style:styles.rare})
  rules.push({name:'原样显示'})
  const blocks=rules.map((r,i)=>'# '+(i+1)+' '+r.name+'\r\n'+lines(r,prefs.sound))
  const summary=levels.length?'装备基底最低物等 '+levels.join(' / '):'BD 最低物等 '+minLevel
  const text=['# PoB CN | '+preset+' | '+summary+' | '+strategy,...blocks].join('\r\n\r\n')+'\r\n'
  return {grades,preset,strategy,suggestions,supplyNote,preferBases,hiddenGroups,hiddenCurrency,keepGroups,minLevel,thresholds,watched,targets,rules,blocks,text,sound:prefs.sound}
}

export function inspectDrop(filter:Filter,drop:Drop){
  const hits:number[]=[],misses:string[]=[]
  filter.rules.forEach((rule,i)=>{
    if(rule.classes&&!rule.classes.includes(drop.cls??''))return
    if(rule.bases&&!rule.bases.includes(drop.en??''))return
    if(rule.contains&&!rule.contains.some(s=>drop.en?.includes(s)))return
    if(rule.rarity&&rule.rarity!==drop.rarity){
      if(rule.bases)misses.push(rule.name+'仅限'+rule.rarity)
      return
    }
    if(rule.minLevel&&(drop.level??0)<rule.minLevel){
      misses.push(drop.level==null?'缺少物等，无法确认「'+rule.name+'」':'物等低于 '+rule.minLevel+'，未命中「'+rule.name+'」')
      return
    }
    hits.push(i)
  })
  const index=hits[0],rule=filter.rules[index]
  const target=filter.targets.find(t=>t.base.en===drop.en)
  const threshold=drop.rarity==='传奇'?undefined:filter.thresholds.get(drop.en??'')
  const grade=drop.rarity==='传奇'&&filter.grades?.rows.find(r=>r.base.en===drop.en)
  const reason=grade?grade.names.join('、')+' · '+grade.reason+(grade.price?' · 第三高 '+grade.price.toFixed(2)+' E':''):
    rule.name==='传奇优先'?'未分级传奇保留独立提示':
    rule.name==='隐藏低价值通货'?'成型预设隐藏知识卷轴和四种基础碎片，开荒预设保留。':
    rule.name.startsWith('隐藏未关注')?filter.supplyNote:
    rule.name==='隐藏过时药剂'?
    '该药剂与现用药剂同阶或更低，仅传奇保留。':
    rule.hide&&filter.strategy==='只留好底'?'未命中达标的推荐或关注基底，隐藏白、蓝、黄装。':
    rule.hide?'此类隐藏白装和蓝装，符合物等要求的'+(filter.preferBases?'推荐或关注':'手动关注')+'基底除外。':
    rule.bases&&target?target.reason:rule.name==='手动关注'?(rule.minLevel?'达到关注基底的物等门槛':'忽略物等与稀有度门槛'):
    !rule.style?'保留游戏默认显示':'通用规则'
  return {index,rule,reason,threshold,misses:drop.rarity==='传奇'?[]:misses,also:hits.slice(1).filter(i=>i!==filter.rules.length-1)}
}

export function baseDrop(b:FilterBase,rarity:Rarity,level:number):Drop{
  return {en:b.en,cls:b.cls,name:b.name,rarity,level}
}
export function replayItem(item:Item):Drop|undefined{
  const base=identifyBase(item)
  const rarity=rarities.find(r=>r===item.rarity)
  if(!base||!rarity)return
  return {en:base.en,name:base.name,cls:base.cls,rarity,level:item.itemLevel??undefined}
}

export function samples(filter:Filter,level:number):Drop[]{
  const targets=filter.targets.map(t=>t.base)
  const other=filterBases.find(b=>b.category==='鞋子'&&!targets.includes(b)&&!filter.watched.includes(b))??filterBases[0]
  const test=targets[0]??filter.watched[0]??other
  const sampleLevel=(b:FilterBase)=>Math.max(b.level,level,filter.thresholds.get(b.en)?.minLevel??1)
  const drops:Drop[]=[
    {name:'神圣石',en:'Divine Orb',cls:'Stackable Currency',rarity:'普通'},
    baseDrop(byEnglish.get('Shortsword')!,'传奇',level),
    {name:'崇高石',en:'Exalted Orb',cls:'Stackable Currency',rarity:'普通'},
    ...lowCurrency.map(c=>({...c,cls:'Stackable Currency',rarity:'普通' as const})),
    {name:'未切割的技能宝石',en:'Uncut Skill Gem',cls:'Skill Gems',rarity:'普通'},
    {name:'引路石',cls:'Waystones',rarity:'普通'},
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
