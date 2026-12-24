import catalog from '../data/trade.json' with {type:'json'}
import bases from '../data/filterBases.json' with {type:'json'}
import {affixWeight,corrections} from './affixWeights.ts'
import {parseStat} from './affixes.ts'
import {assessPlan,baseline,fitSwap,gearRequirements} from './assessment.ts'
import {type Conditions} from './battleRules.ts'
import type {Combo} from './comboSteps.ts'
import {giantsBlood,gearFor,withGear,targets,tryEquip,weaponTypes,type Item} from './equipment.ts'
import type {Link} from './gems.ts'
import {parseItem} from './parser.ts'
import {sceneConditions,type Library} from './plans.ts'
import {measures,scenePreferences,rate,type Preferences} from './rating.ts'
import {effectOf,speedId,trialItem,type TrialRules} from './tradeScoring.ts'

export const tradeSlots=['主手','副手','左戒','右戒','项链','头盔','胸甲','手套','鞋子','腰带'] as const
export type TradeSlot=typeof tradeSlots[number]
export const goals={score:'综合',output:'输出',dps:'战斗秒伤',defence:'生存',travel:'跑图'}
export type Goal=keyof typeof goals
export const defaultTradeGoal:Goal='score'
const categories:Record<string,string>=catalog.categories
// Multiple shield bases share one market category.
const byCategory=new Map<string,typeof catalog.stats>()
for(const stat of catalog.stats)for(const category of new Set(stat.parts.map(p=>categories[p]))){
  if(!category)continue
  if(!byCategory.has(category))byCategory.set(category,[])
  byCategory.get(category)!.push(stat)
}
export const marketStats=(part:string)=>byCategory.get(categories[part])??[]
export const excludedStats=(part:string,rules:TrialRules)=>marketStats(part)
  .filter(s=>rules.excluded?.has(effectOf(s.text))).map(s=>s.id)

function withoutIgnored(opts:Preferences,rules?:TrialRules){
  const ignored=corrections(opts).filter(([,n])=>!n).map(([id])=>id)
  return ignored.length?{...rules,effects:new Set([...(rules?.effects??[]),...ignored])}:rules
}

export function tradePolicy(part:string,goal:Goal,opts:Preferences,local:TrialRules,muted:string[]=[]){
  const adjusted=withoutIgnored(opts,local)!
  const skipSpeed=[...adjusted.effects].some(id=>id===speedId||id.startsWith('added_')||id==='mod:物理伤害提高#%')
  const rules=goal==='score'?local:adjusted
  // Adaptive probes may use sources absent from the displayed value table.
  const skip=marketStats(part).filter(s=>{
    const effect=effectOf(s.text)
    return (local.potential&&s.id.startsWith('rune.'))||muted.includes(s.id)||adjusted.effects.has(effect)
  }).map(s=>s.id)
  return {rules,skipSpeed,skip,ignoredEffects:adjusted.effects}
}
const handTypes={
  单手近战:['单手剑','单手斧','单手锤','匕首','爪类','连枷','战矛'],
  双手近战:['双手剑','双手斧','双手锤','节杖','魔符'],
  远程:['弓类','战弩','陷阱'],
  施法:['法杖','权杖','长杖'],
  副手装备:['盾牌','轻盾','法器','箭袋']
}
const aliases:Record<string,string>={弓:'弓类',爪:'爪类',短杖:'权杖',盾:'盾牌',塔盾:'盾牌',圆盾:'盾牌',纹章盾:'盾牌'}
export const canonicalPart=(part:string)=>Object.hasOwn(aliases,part)?aliases[part]:part
const labels:Record<string,string>={弓类:'弓',爪类:'爪',权杖:'权杖（短杖）',盾牌:'盾'}
export const handLabel=(part:string)=>labels[part]??part
const choices=Object.entries(handTypes).map(([name,parts])=>({name,parts:parts.filter(p=>categories[p])}))
export function handChoices(giant=false){return {
  主手:choices.filter(g=>g.name!=='副手装备'),
  副手:choices.map(({name,parts})=>({name,parts:parts.filter(category=>
    targets({...parseItem(''),name:'市集试算',category},giant).includes('副手'))})).filter(g=>g.parts.length)
}}
export const handOptions=handChoices()

function referenceBase(part:string,level:number){
  return bases.bases.filter(b=>b.weapon&&b.category===part&&b.level<=level)
    .sort((a,b)=>b.level-a.level)[0]
}
const defences:Record<string,string>={armour:'护甲',evasion:'闪避值',energy_shield:'能量护盾'}
const increases:Record<string,string>={'mod:护甲提高#%':'护甲','mod:闪避值提高#%':'闪避值',energy_shield_increased:'能量护盾'}

function singlePoint(text:string,amount=1){
  const pair=text.match(/^\+# (力量|敏捷|智慧)和(力量|敏捷|智慧)$/)
  if(pair)return pair.slice(1).map(name=>parseStat('+'+amount+' '+name))
  const res=text.match(/^\+#% (火焰|冰霜|闪电)与(冰霜|闪电|混沌)抗性$/)
  if(res)return res.slice(1).map(name=>parseStat(name+'抗性 +'+amount+'%'))
  return [parseStat(text.replaceAll('#',String(amount)))]
}

// The parser normally gets local rolls baked into the item panel. Apply them
// there once, never as a global bonus to both hands or every armour piece.
export function addRoll(base:Item,text:string,amount=1){
  const stats=singlePoint(text,amount),stat=stats[0],id=stat.statId
  if(!id)return
  const item={...base}
  const weapon=Object.hasOwn(weaponTypes,base.category)
  const defence=categories[base.category]?.startsWith('armour.')&&base.category!=='箭袋'
  if(weapon&&stat.scope==='weapon'&&stat.element){
    const element=stat.element,d=base.damage[element]
    const out={min:(d?.min??0)+amount,max:(d?.max??0)+amount,augmented:true}
    item.damage={...base.damage,[element]:out}
    if(element==='物理')item.physicalDamage=out
  }else if(weapon&&id==='mod:物理伤害提高#%'&&base.damage.物理){
    const d=base.damage.物理
    item.physicalDamage={...d,min:d.min*(1+amount/100),max:d.max*(1+amount/100)}
    item.damage={...base.damage,物理:item.physicalDamage}
  }else if(weapon&&id==='attack_speed_increased'&&base.attacksPerSecond){
    const existing=base.mods.flatMap(m=>m.stats).reduce((n,s)=>n+(s.statId===speedId?s.value??0:0),0)
    const speed=1+amount/(100+existing)
    item.attacksPerSecond=base.attacksPerSecond*speed
    const reload=parseFloat(base.panel.装填时间)
    if(reload>0)item.panel={...base.panel,装填时间:String(reload/speed)}
    item.mods=[...base.mods,{type:'explicit',header:'',name:null,tier:null,tags:[],stats}]
  }else if(weapon&&id==='critical_chance_increased'&&base.criticalChance){
    item.criticalChance=base.criticalChance*(1+amount/100)
  }else if(defence&&(defences[id]||increases[id])){
    const key=defences[id]??increases[id],value=base.defences[key]??0
    item.defences={...base.defences,[key]:value+amount*(defences[id]?1:value/100)}
  }else{
    item.mods=[...base.mods,{type:'explicit',header:'',name:null,tier:null,tags:[],stats}]
  }
  return item
}

function onWeaponPanel(text:string){
  const stat=singlePoint(text)[0]
  return stat.scope==='weapon'||['attack_speed_increased','mod:物理伤害提高#%','critical_chance_increased','critical_chance_flat'].includes(stat.statId??'')
}

type Scenario={standalone?:boolean,c?:Conditions,group?:Link,choice?:number,combo?:Combo,opts?:Preferences,weaponType?:string,level?:number,extrasOnly?:boolean,rules?:TrialRules}
export function tradeTarget(library:Library,slot:TradeSlot,scenario:Scenario={}){
  const plan=library.plans[library.active],equipped=gearFor(plan),worn=library.items[equipped[slot]!]
  const hand=slot==='主手'||slot==='副手'
  const current=canonicalPart(worn?.category??'')
  const requested=scenario.weaponType||current
  const part=hand?(handChoices(scenario.standalone||giantsBlood(plan))[slot].some(g=>g.parts.includes(requested))?requested:''):
    slot==='左戒'||slot==='右戒'?'戒指':slot==='胸甲'?'护甲':slot
  const category=categories[part]
  const same=!hand||part===current
  const base=hand&&!same?referenceBase(part,scenario.level??plan.skills?.level??100):undefined
  return {plan,equipped,worn,hand,current,part,category,same,base}
}
// The loot filter can probe the actual white base and stop at the first useful tier.
export function affixProbe(library:Library,slot:TradeSlot,shell:Item,scenario:Scenario){
  const plan=library.plans[library.active],equipped=gearFor(plan)
  const opts=scenario.opts??scenePreferences({...library.weights,attackSkill:plan.attackSkill},library.scene)
  const c=scenario.c??sceneConditions(library)
  const items=[...library.items,shell]
  const {next:gear,blocked}=tryEquip(equipped,items,slot,library.items.length,giantsBlood(plan))
  const removedOffhand=slot==='主手'&&equipped.副手!=null&&gear.副手==null
  const stripped=withGear(plan,gear)
  const initial=baseline(items,stripped,c,scenario.group,scenario.choice,undefined,scenario.combo,'cycles',library)
  // Keep a single feasible distribution for the marginal affix probes.
  const fit=fitSwap(initial,stripped)
  const start=fit.shift?baseline(items,fit.plan,c,scenario.group,scenario.choice,undefined,scenario.combo,'cycles',library):initial
  const {before}=start
  const original=measures(before,gear,start.items,start,opts)
  const {gaps}=gearRequirements(start.items,start.plan,before)
  const resists=original.survival.lines.filter(l=>l.resist!=null).map(l=>({name:l.type+'抗性',gap:l.maxRes-l.resist!}))
  const calculate=(text:string,amount=1)=>{
    const item=addRoll(shell,text,amount)
    if(!item)return
    const items=[...library.items,item]
    const change=assessPlan({...start,items},start.plan)
    // An unsupported implicit already present on a white base cancels out.
    if(change.after.excluded.some(e=>e.slot===slot&&!(e.code==='weapon'&&effectOf(text)===speedId)&&
      !before.excluded.some(old=>old.slot===slot&&old.code===e.code&&old.raw===e.raw)))return
    const next=measures(change.after,gear,items,start,opts)
    const {score,output,dps,defence,travel}=rate(original,next,change,opts)
    const weight=affixWeight(opts,effectOf(text))
    return {score:score==null||weight===100?score:score*weight/100,output,dps,defence,travel}
  }
  // Timed attacks and rounded evade/hit chances have breakpoints. A single
  // point can miss them all, or get credit for an entire extra attack or %.
  function sample(text:string,amount?:number){
    const id=effectOf(text)
    if(affixWeight(opts,id)===0)return {score:0,output:0,dps:0,defence:0,travel:0}
    if(amount!=null)return calculate(text,amount)
    const amounts=id==='evasion'||id==='accuracy'?[25,50,100,150]:
      id===speedId||id==='mod:闪避值提高#%'||/偏转值/.test(text)?[5,10,15,20]:undefined
    if(!amounts)return calculate(text)
    const trials=amounts.map(n=>calculate(text,n))
    const points=amounts.reduce((n,v)=>n+v,0)
    function perPoint(goal:Goal){
      let total=0
      for(const trial of trials){
        const value=trial?.[goal]
        if(value==null)return null
        total+=value
      }
      return total/points
    }
    return {score:perPoint('score'),output:perPoint('output'),dps:perPoint('dps'),defence:perPoint('defence'),travel:perPoint('travel')}
  }
  return {start,gaps,resists,blocked,removedOffhand,attributeShift:fit.shift,sample}
}
export function tradeGains(library:Library,slot:TradeSlot,scenario:Scenario={}){
  const {plan,worn,hand,current,part,category,same,base}=tradeTarget(library,slot,scenario)
  const opts=scenario.opts??scenePreferences({...library.weights,attackSkill:plan.attackSkill},library.scene)
  const rules=withoutIgnored(opts,scenario.rules)
  const reference=same&&worn?trialItem(worn,rules):undefined
  const shell:Item={...parseItem(''),name:'市集试算',category:part,defences:reference?.defences??{}}
  if(base?.weapon){
    Object.assign(shell,base.weapon)
    shell.physicalDamage=shell.damage.物理??null
  }else if(hand&&reference)Object.assign(shell,{damage:reference.damage,physicalDamage:reference.physicalDamage,unknownElements:reference.unknownElements,
    attacksPerSecond:reference.attacksPerSecond,criticalChance:reference.criticalChance,panel:{格挡率:reference.panel.格挡率??reference.panel.格挡几率}})
  if(shell.attacksPerSecond&&scenario.rules?.fixedRate)shell.attacksPerSecond=scenario.rules.fixedRate
  const {sample,blocked,...probe}=affixProbe(library,slot,shell,{...scenario,opts})
  const cache=new Map<string,ReturnType<typeof sample>>()
  const rows=marketStats(part).flatMap(({id,text})=>{
    if(blocked)return []
    if(scenario.extrasOnly&&Object.hasOwn(weaponTypes,part)&&onWeaponPanel(text))return []
    if(!cache.has(text))cache.set(text,sample(text))
    const result=cache.get(text)
    return result?[{id,text,effect:effectOf(text),...result}]:[]
  })
  // Both the local and global market IDs are labelled 暴击率提高 #% in
  // the CN snapshot. Show its local value without sending an ambiguous ID.
  const trialRows:typeof rows=[]
  if(category&&!blocked&&!scenario.extrasOnly&&Object.hasOwn(weaponTypes,part)&&shell.criticalChance&&
    !rows.some(r=>r.effect==='critical_chance_increased')){
    const text='暴击率提高 #%'
    const result=sample(text)
    if(result)trialRows.push({id:'trial.critical_chance_increased',text,effect:effectOf(text),...result})
  }
  return {...probe,worn,category,rows,trialRows,part,current,base,blocked}
}
export type TradeRow=ReturnType<typeof tradeGains>['rows'][number]
