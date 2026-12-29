import {campaignBonus,elementalResists} from './campaign.ts'
import type {Library,Plan} from './plans.ts'
import {gearFor,slots,weapons,weaponSets,type WeaponSet,type Gear,type Slot,type Item} from './equipment.ts'
import {applyReservationSupports,combat,groupReservation} from './mechanics.ts'
import {summarize} from './totals.ts'
import {giantsBlood,restore,weaponTypes} from './equipment.ts'
import {limitedAugments} from './equipmentLibrary.ts'
import {treeFor} from './weaponTrees.ts'
import {active,attributes,bondedActive,bonuses,profession,type Route} from './passives.ts'
import {recipes} from './anointments.ts'
import {grantedSkills,weaponSkills,supportCounts} from './weaponSkills.ts'
import {attributeRequirement,emptyLoadout,spiritBudget} from './gems.ts'
import filterBases from '../data/filterBases.json' with {type:'json'}

export const round=(v:number)=>Math.round(v*100)/100
// A hypothetical socket trial only. Neither stored notes nor JSON imports can set this.
export const trialJewel=Symbol('trialJewel')
export function resistanceCap(p:{skillStats:Map<string,number>},type:string){
  const stats=p.skillStats
  const elemental=type==='混沌'?0:stats.get('元素抗性上限%')??0
  return Math.min(90,stats.get('固定抗性上限%')??(combat.playerResistanceCap+
    (stats.get('全部抗性上限%')??0)+(stats.get(type+'抗性上限%')??0)+elemental))
}
const penalties:Record<string,number>=combat.movementPenalties
function movementPenalty(item:Item|undefined,shield:boolean){
  if(!item||shield&&!['塔盾','圆盾','轻盾','纹章盾','盾牌'].includes(item.category))return 0
  const exact=penalties[item.base]??penalties[item.name]
  if(typeof exact==='number')return exact
  const req=item.requirements,def=item.defences
  const str=!!(req.力量||def.护甲||['塔盾','圆盾','纹章盾'].includes(item.category))
  const other=!!(req.敏捷||req.智慧||def.闪避值||def.能量护盾||['圆盾','纹章盾'].includes(item.category))
  if(shield)return str?(other?1.5:3):0
  return str?(other?4:5):other?3:0
}
export function movementSpeed(body:Item|undefined,off:Item|undefined,increased:number,ignore=false){
  const chest=movementPenalty(body,false),shield=movementPenalty(off,true)
  return movementFromPenalties({chest,shield,ignore},increased)
}
export function movementFromPenalties({chest,shield,ignore}:{chest:number,shield:number,ignore:boolean},increased:number){
  const penalty=ignore?0:chest+shield
  const raw=round((100-penalty)*(100+increased)/100-100)
  // Keep the base penalty (including 1.5% on hybrid shields). The CN
  // character screen rounds the contribution of increases in our sample.
  const value=Math.round(raw+penalty)-penalty
  return {chest,shield,penalty,increased,raw,value,ignore}
}
export const displayMovement=(n:number)=>(n>0?'+':'')+n.toFixed(1)+'%'
export type Row={name:string,base:number,gear:number,flat:number,story:number,penalty:number,storyInc:number,inc:number,value:number,percent?:boolean,
  evasionForArmour?:{global:number,slots:number[]}}
export function selfBlind(stats:Map<string,number>){
  if(!stats.get('自身常驻致盲')||stats.get('自身免疫致盲%'))return 0
  return stats.get('自身致盲反转')?20:-20
}
// Gain is based on unscaled Evasion. Scale each slot and the global pool
// with Armour modifiers, truncating their contributions as in the CN sample.
export function extraArmour(r:Omit<Row,'value'>,stats:Map<string,number>){
  const sources=r.evasionForArmour
  if(!sources)return 0
  const rate=(stats.get('闪避提供护甲%')??0)*(100+r.inc+r.storyInc)*(100+(stats.get('护甲总增%')??0))
  const gain=(n:number)=>Math.floor(n*Math.max(0,rate)/1e6)
  return sources.slots.reduce((sum,n)=>sum+gain(n),gain(sources.global))
}
// Final restrictions apply again after conditional modifiers have changed a row.
export function rowValue(r:Omit<Row,'value'>,stats:Map<string,number>){
  const name=r.name
  if(name==='能量护盾上限'&&stats.get('无能量护盾')||name==='魔力上限'&&stats.get('无魔力')||
    name==='闪电抗性'&&stats.get('无闪电抗性'))return 0
  let value=r.base+r.gear+r.flat+r.story+r.penalty
  if(name==='生命上限'){
    if(stats.get('生命固定为一'))return 1
    value*=Math.max(0,100-(stats.get('生命转护盾%')??0))/100
  }
  if(name==='混沌抗性'&&stats.get('混沌抗性翻倍'))value*=2
  if(r.percent)return Math.floor(value)
  const more=stats.get(name+'总增%')??0
  let total=Math.max(0,value*(100+r.inc+r.storyInc)/100*(100+more)/100)
  if(name==='闪避值')total=total*(100+selfBlind(stats))/100
  if(r.evasionForArmour)total+=extraArmour(r,stats)
  return attributes.includes(name)||name==='生命上限'||name==='魔力上限'?Math.round(total):Math.floor(total)
}
// A rounded attribute reaches an integer requirement at the half point.
export const requiredFlatAttribute=(required:number,ratio:number)=>Math.ceil((required-0.5)/ratio-1e-8)
export function lifeRecovery(gear:ReturnType<typeof summarize>,stats:Map<string,number>,life:number){
  const value=(k:string)=>stats.get(k)??0
  const blocked=value('无法回复生命')||value('仅生命偷取')
  const raw=(gear.totals.life_regeneration_per_second+value('每秒生命再生')+life*value('每秒再生生命上限%')/100)*
    Math.max(0,1+value('生命再生率%')/100)*Math.max(0,1+value('生命再生速度总增%')/100)
  const regen=blocked||value('生命再生不生效')?0:raw
  const pulse=gear.pulse
  const pulseLife=!blocked&&pulse?Math.floor(raw/pulse.step+1e-9)*pulse.amount:0
  return {regen,pulseLife}
}
type Character=ReturnType<typeof computeCharacter>&{sets:readonly WeaponSet[],alternate:(mode?:WeaponSet)=>Character}

// Resolve wear before counting native sockets. None of the colour bonuses
// grant attributes, so they cannot enable the weapons that supply them.
export function character(library:Library,index=library.active,mode=library.plans[index].skills?.mode??1):Character{
  const plan=library.plans[index],sets=weaponSets(plan)
  const profiles=new Map<WeaponSet,Character>()
  function profile(n:WeaponSet):Character{
    if(!sets.includes(n))throw Error('武器组 Ⅲ 需要武器大师点出多面大师')
    if(!profiles.has(n)){
      const base=computeCharacter(library,index,n)
      const rows=plan.skills?.weaponLinks?.some(w=>w.mode===n)
        ?weaponSkills(plan,library.items,m=>m===n?base.activeGear:{}) : []
      const colors=rows.length?supportCounts(base.loadout,[...rows,...base.grantedSkills]):undefined
      const values=colors?calculate(library,index,n,base.activeGear,colors):base
      profiles.set(n,{...base,...values,sets,alternate:(target=n===1?2:1)=>profile(target)})
    }
    return profiles.get(n)!
  }
  return profile(mode)
}
function computeCharacter(library:Library,index:number,mode:WeaponSet,allowSwap=true){
  const plan=library.plans[index],gear=gearFor(plan,mode)
  const activeGear={...gear}
  if(gear.副手!=null&&!giantsBlood(plan,mode)&&restore(library.items,gear).副手==null)delete activeGear.副手
  // Shared gear can be equipped in the other set first. Verify that set
  // independently so two sets cannot bootstrap each other.
  const others=new Map<WeaponSet,Gear>()
  const canKeep=(slot:Slot)=>{
    if(!allowSwap||slot==='主手'||slot==='副手'||activeGear[slot]==null)return false
    return weaponSets(plan).some(n=>{
      if(n===mode)return false
      if(!others.has(n))others.set(n,computeCharacter(library,index,n,false).activeGear)
      return others.get(n)![slot]===activeGear[slot]
    })
  }
  // Removing an attribute source may disable another item. Restart from the
  // saved slots on every weapon change, never modifying either saved set.
  for(;;){
    const profile=calculate(library,index,mode,activeGear)
    const failures=wearFailures(library.items,gear,profile,!!plan.skills,canKeep)
    let changed=false
    for(const {slot} of failures)if(activeGear[slot]!=null){
      delete activeGear[slot]
      changed=true
    }
    if(!changed)return {...profile,gear,activeGear,failures}
  }
}

type WearFailure={slot:Slot,message:string,attribute?:string,gap?:number}
const attributeIds=Object.entries({力量:'strength',敏捷:'dexterity',智慧:'intelligence'} as const)
const requirementBases=new Map(filterBases.bases.map(b=>[b.category+'/'+b.name,b]))
function clientAdjusted(item:Item,key:string){
  return item.properties.some(line=>/^\s*需求\s*[:：]/.test(line)&&
    line.normalize('NFKC').match(/\d+\s*\((?:augmented|已增强)\)\s*(?:力量|敏捷|智慧)/gi)?.some(field=>field.endsWith(key)))
}
// The advanced client clipboard can show a character-adjusted requirement.
// Keep the displayed value on the item. Rebuild from an identified base so
// each weapon set can apply its own reductions and Giant's Blood exactly once.
export function equipmentRequirement(item:Item,key:string,p:{giant:boolean,skillStats:ReadonlyMap<string,number>}){
  const martial=Object.hasOwn(weaponTypes,item.category)
  const factor=martial&&p.giant?3:1
  const shown=item.requirements[key]??0
  if(!shown)return 0
  const base=requirementBases.get(item.category+'/'+item.base)
  const raw=key==='力量'?base?.str:key==='敏捷'?base?.dex:base?.int
  if(raw&&item.rarity!=='传奇'&&item.requiredLevel===base?.level&&
     (shown===raw||clientAdjusted(item,key))&&!item.mods.some(m=>m.stats.some(s=>s.raw.includes('属性需求')))){
    return attributeRequirement(raw*factor,p.skillStats,martial,Math.round)
  }
  return attributeRequirement(shown*factor,p.skillStats,martial)
}
// Ignoring an equip check does not erase the printed requirement used by armour bonuses.
export function wearRequirement(item:Item,key:string,p:Parameters<typeof equipmentRequirement>[2]){
  return item.category==='手套'&&p.skillStats.has('手套免属性需求')?0:equipmentRequirement(item,key,p)
}
// For planning only. A disabled item may come back online after a point change
// and supply attributes to other slots. Always validate with character() again.
export function plannedStats(items:Item[],plan:Library['plans'][number],mode:WeaponSet){
  return calculate({items,plans:[plan],active:0},0,mode,gearFor(plan,mode))
}
export function wearAttributes(p:ReturnType<typeof calculate>,slot:Slot,item:Item){
  const checks=[]
  // An item cannot satisfy its own requirement via an anointment. Keep the
  // passive if it is also granted by the tree or by a different equipped item.
  let ownPassives:Map<string,number>|undefined
  if(item.anointments.length&&Object.keys(item.requirements).length){
    const ids=p.anointments.filter(a=>a.slot===slot&&!a.duplicate&&
      !p.anointments.some(b=>b.slot!==slot&&b.id===a.id)).map(a=>a.id)
    if(ids.length)ownPassives=bonuses({...p.route,ids,weapons:{}},p.loadout.mode,p.hands,p.colors).totals
  }
  for(const [key,id] of attributeIds){
    const needed=wearRequirement(item,key,p)
    if(!needed)continue
    const stat=p.rows.find(r=>r.name===key)!
    // Initial equip excludes the item's own flat and percentage bonuses.
    const own=p.equipment.sources.reduce((n,s)=>n+(s.slot===slot&&s.key===id?s.value:0),0)
    const ownInc=p.equipment.attributeIncreases.get(slot)?.get(key+'%')??0
    const other={...stat,gear:stat.gear-own,flat:stat.flat-(ownPassives?.get(key)??0),
      inc:stat.inc-ownInc-(ownPassives?.get(key+'%')??0)}
    checks.push({key,needed,stat,other})
  }
  return checks
}
function wearFailures(items:Item[],gear:Gear,p:ReturnType<typeof calculate>,knownLevel:boolean,canKeep:(slot:Slot)=>boolean){
  const failures:WearFailure[]=[]
  const main=items[gear.主手!],off=items[gear.副手!]
  if(main&&off){
    const used=limitedAugments(main)
    if(used.size)for(const name of limitedAugments(off))if(used.has(name))
      failures.push({slot:'副手',message:'主手和副手重复镶嵌「'+name+'」，仅限 1 枚，副手未计入。'})
  }
  for(const slot of slots){
    const item=items[gear[slot]!]
    if(!item)continue
    if(slot==='胸甲'&&p.skillStats.has('仅可普通胸甲')&&item.rarity!=='普通')failures.push({slot,message:'匠人的杰作只能装备普通胸甲'})
    if(item.category==='箭袋'&&!p.hands.main)failures.push({slot,message:'箭袋需要弓作为主手'})
    if(!knownLevel)continue
    if(item.requiredLevel!=null&&item.requiredLevel>p.loadout.level)
      failures.push({slot,message:slot+'需要等级 '+item.requiredLevel+'，当前 '+p.loadout.level})
    for(const {key,needed,stat,other} of wearAttributes(p,slot,item)){
      const available=rowValue(other,p.skillStats)
      if(available<needed){
        if(stat.value>=needed&&canKeep(slot))continue
        failures.push({slot,attribute:key,gap:needed-available,message:slot+'需要'+key+' '+needed+'，其他来源提供 '+available})
      }
    }
  }
  return failures
}

// Gain uses final ratings without consuming either source. Round only the final row.
export function deflectionBase(rows:Row[],stats:Map<string,number>){
  const from=(name:string,key:string)=>(rows.find(r=>r.name===name)?.value??0)*(stats.get(key)??0)
  return (from('闪避值','闪避获得偏转%')+from('护甲','护甲获得偏转%'))/100
}

// The temporary IDs are for evaluation only. Never put them in the plan,
// spend points on them, or use them as anchors for pathfinding.
function equippedPassives(items:Item[],worn:Gear,route:Route,mode:WeaponSet){
  const anointments:{slot:Slot,id:number,name:string,duplicate?:'tree'|'gear'}[]=[]
  const granted:number[]=[]
  const toMinions=route.ids.includes(39935)&&active(route,39935,mode)
  for(const slot of slots){
    const index=worn[slot]
    if(index==null||slot==='项链'&&toMinions)continue
    for(const key of items[index].anointments){
      const {passive:id,name}=recipes.get(key)!
      const duplicate=route.ids.includes(id)&&active(route,id,mode)?'tree':granted.includes(id)?'gear':undefined
      anointments.push({slot,id,name,duplicate})
      if(!duplicate)granted.push(id)
    }
  }
  if(!granted.length)return {anointments,effectRoute:route}
  // Legacy saves can keep an inactive, weapon-specific copy of this ID.
  const ids=route.ids.filter(id=>!granted.includes(id))
  const weapons={...route.weapons}
  for(const id of granted)delete weapons[id]
  return {anointments,effectRoute:{...route,ids:ids.concat(granted),weapons}}
}

function calculate(library:Library,index:number,mode:WeaponSet,worn:Gear,colors?:ReturnType<typeof supportCounts>){
  const plan=library.plans[index],skills=plan.skills??emptyLoadout(),route=treeFor(plan,mode)
  const loadout=skills.mode===mode?skills:{...skills,mode}
  const {anointments,effectRoute}=equippedPassives(library.items,worn,route,mode)
  const granted=grantedSkills(effectRoute,loadout)
  const grantGroups=granted.map(w=>w.group)
  colors??=supportCounts(loadout,granted)
  const {role,asc}=profession(route)
  const giant=giantsBlood(plan,mode)
  const hands=weapons(library.items,worn,giant)
  const {totals,extra,inactive,trials,recentKillDamage,ignoreArmourPenalty,conditional,scaling}=bonuses(effectRoute,loadout.mode,hands,colors,library.items)
  const jewel=(plan as Plan&{[trialJewel]?:ReadonlyMap<string,number>})[trialJewel]
  if(jewel)for(const [key,value] of jewel)totals.set(key,(totals.get(key)??0)+value)
  const get=(key:string)=>totals.get(key)??0
  const minionAmulet=get('项链作用召唤生物')&&worn.项链!=null?summarize(library.items,{项链:worn.项链}):null
  const equipment=summarize(library.items,minionAmulet?{...worn,项链:undefined}:worn,bondedActive(route,mode),totals)
  conditional.push(...equipment.conditional)
  if(equipment.bonuses.has('视为低血持续秒数'))for(const e of conditional)if(e.key==='lowLife')e.afterLowLife=true
  const {totals:gear,excluded}=equipment
  const gearBonus=(key:string)=>equipment.bonuses.get(key)??0
  const skillStats=new Map(totals)
  for(const [key,n] of equipment.bonuses)skillStats.set(key,get(key)+n)
  const combined=(key:string)=>skillStats.get(key)??0
  const grant=(key:string,value:number)=>{
    if(!value)return
    totals.set(key,get(key)+value)
    skillStats.set(key,combined(key)+value)
  }
  // Only use items that survived the current set's equipment checks. Heavy
  // Armour uses reduced non-weapon requirements, rounded up per slot.
  const head=library.items[worn.头盔!],boots=library.items[worn.鞋子!],gloves=library.items[worn.手套!]
  const chest=library.items[worn.胸甲!]?.defences,off=library.items[worn.副手!]
  const minimum=(item?:Item)=>Math.min(item?.defences.护甲??0,item?.defences.闪避值??0)
  if(chest){
    grant('受暴击伤害加成降低%',get('胸甲减少受暴击伤害加成%'))
    grant('护甲作用于混沌%',get('胸甲提供混沌护甲%'))
    grant('护甲作用于元素%',get('胸甲提供元素护甲%'))
    grant('每秒再生生命上限%',get('胸甲提供生命再生%'))
    grant('火焰抗性%',get('胸甲提供火焰抗性%'))
    if(get('胸甲承受物理转火焰%')){grant('承伤转移',1);grant('承受物理转火焰%',get('胸甲承受物理转火焰%'))}
    for(const key of ['生命上限','荣耀产生速度','荆棘伤害','力量','精魂'])grant(key+'%',get('胸甲词条'+key+'%'))
    grant('符文防护上限',Math.floor(((chest.护甲??0)+(chest.闪避值??0))/5)*get('每5胸甲护闪提供符文防护')+
      Math.floor((chest.能量护盾??0)/5)*get('每5胸甲护盾提供符文防护'))
    grant('免疫伤害型异常',get('胸甲免疫伤害型异常'))
  }
  const helmetDiff=(head?.defences.护甲??0)-(head?.defences.闪避值??0)
  if(minionAmulet){
    for(const key of library.items[worn.项链!].anointments)
      excluded.push({slot:'项链',raw:'配置 '+recipes.get(key)!.name,code:'unsupported',reason:'通灵魔符的涂油效果尚未计入召唤生物'})
    excluded.push(...minionAmulet.excluded.filter(e=>e.stat?.anointments))
    for(const [key,n] of minionAmulet.bonuses)grant('召唤生物'+key,n)
    grant('召唤生物攻击速度%',minionAmulet.totals.attack_speed_increased)
    grant('召唤生物固定生命',minionAmulet.totals.maximum_life)
    for(const roll of minionAmulet.added)if(roll.scope==='attack'&&roll.low&&roll.high){
      grant('召唤生物附加'+roll.element+'下限',roll.low.value)
      grant('召唤生物附加'+roll.element+'上限',roll.high.value)
    }
  }
  if(trials.some(t=>t.id===64601)){
    grant('装备防具闪避值',gear.evasion)
    grant('装备防具护盾',gear.energy_shield)
  }
  if(helmetDiff>0&&get('头盔护甲优势免流血'))grant('免疫流血',1)
  if(helmetDiff<0&&get('头盔闪避优势免中毒'))grant('免疫中毒',1)
  if(get('伙伴伤害作用于自身'))grant('伤害%',combined('伙伴伤害%'))
  for(const key of ['冰霜','闪电']){
    grant(key+'抗性%',Math.floor((gear.fire_resistance+get('火焰抗性%'))*get('火焰抗性提供冰电抗性%')/100))
    if(get('火焰上限提供冰电上限'))grant(key+'抗性上限%',combined('火焰抗性上限%'))
  }
  if(get('每个空咒符槽精魂')||get('每个空咒符槽咒符效果%')){
    const empty=Math.max(0,3-equipment.consumables.filter(s=>s.item.category==='咒符').length)
    grant('精魂',get('每个空咒符槽精魂')*empty)
    grant('咒符效果%',get('每个空咒符槽咒符效果%')*empty)
  }
  if(get('每格挡率伤害%')||get('每2格挡率盾牌技能伤害%')){
    const base=hands.shield&&combined('持盾替代格挡率%')||parseFloat(off?.panel.格挡率??off?.panel.格挡几率??'')||0
    const block=combined('无法格挡')?0:Math.min(combined('固定格挡上限%')||Math.min(90,combat.playerBlockCap+combined('格挡率上限%')),Math.floor(base*(1+combined('格挡率%')/100)))
    grant('伤害%',block*get('每格挡率伤害%'))
    grant('盾牌技能伤害%',Math.floor(block/2)*get('每2格挡率盾牌技能伤害%'))
  }
  grant('晕眩阈值',minimum(head)*get('头盔最低防御提供晕眩阈值')+get('防具护甲提供晕眩阈值%')*
    ((head?.defences.护甲??0)+(boots?.defences.护甲??0)+(gloves?.defences.护甲??0)+(chest?.护甲??0))/100)
  grant('异常阈值',minimum(boots)*get('鞋子最低防御提供异常阈值'))
  const heavy=get('头手鞋力量需求提供护甲%')
  if(heavy)for(const item of [head,gloves,boots]){
    const required=item?equipmentRequirement(item,'力量',{giant,skillStats}):0
    grant('护甲',Math.ceil(required*heavy/100))
  }
  grant('护甲',(boots?.defences.能量护盾??0)*get('每点鞋子护盾提供护甲'))
  grant('闪避值',(gloves?.defences.护甲??0)*get('每点手套护甲提供闪避')+(head?.defences.能量护盾??0)*get('每点头盔护盾提供闪避'))
  grant('能量护盾上限',Math.floor((head?.defences.护甲??0)/8)*get('每8点头盔护甲提供护盾')+
    Math.floor((chest?.闪避值??0)/12)*get('每12点胸甲闪避提供护盾'))
  grant('生命上限',(chest?.能量护盾??0)*get('每点胸甲护盾提供生命'))
  grant('精魂',Math.floor((chest?.能量护盾??0)/8)*get('每8点胸甲护盾提供精魂')+
    Math.floor((chest?.闪避值??0)/20)*get('每20点胸甲闪避提供精魂'))
  if(equipment.preventIncreasedRarity)skillStats.set('物品稀有度%',Math.min(0,skillStats.get('物品稀有度%')??0))
  skillStats.set('攻击速度%',get('攻击速度%')+gearBonus('攻击速度%')+gear.attack_speed_increased)
  const campaign=campaignBonus(plan.campaign)
  for(const key of ['闪避获得偏转%','护甲作用于元素%','晕眩阈值%','魔力再生率%','元素异常阈值%','护盾充能提前%']){
    if(campaign.mods[key])skillStats.set(key,(skillStats.get(key)??0)+campaign.mods[key])
  }
  const storySpirit=campaign.mods['精魂']??0
  const rows:Row[]=[]
  function add(name:string,base:number,equipment:number,percent=false){
    const flat=get(name+(percent?'%':'')),inc=percent?0:get(name+'%')+gearBonus(name+'%')
    const story=campaign.mods[name+(percent?'%':'')]??0
    const storyInc=percent?0:campaign.mods[name+'%']??0
    const penalty=elementalResists.includes(name)?campaign.penalty:0
    const value=rowValue({name,base,gear:equipment,flat,story,penalty,storyInc,inc,percent},skillStats)
    rows.push({name,base,gear:equipment,flat,story,penalty,storyInc,inc,value,percent})
    return value
  }
  const [str,dex,int]=attributes.map((key,i)=>add(key,role.attributes[i],[gear.strength,gear.dexterity,gear.intelligence][i]))
  const level=loadout.level
  if(get('最高属性满足技能需求'))skillStats.set('最高属性索引',[str,dex,int].indexOf(Math.max(str,dex,int)))
  if(get('属性固有加成翻倍')){
    grant('生命上限',(giant?1:2)*str)
    if(!combined('无智慧加成'))grant('魔力上限',2*int)
  }
  grant('生命上限',Math.floor(dex/4)*get('每4敏捷生命'))
  const life=add('生命上限',16+12*level+(giant?1:2)*str,gear.maximum_life+gearBonus('每级生命')*level+
    gearBonus('每咒符生命')*equipment.consumables.filter(s=>s.item.category==='咒符').length)
  // Beidat's passives scale from maximum life, not unreserved life.
  if(get('生命固定为一')||get('生命转护盾%')){
    const original=rows[rows.length-1]
    const raw=original.base+original.gear+original.flat+original.story
    if(get('生命固定为一'))skillStats.set('固定前生命上限',Math.round(raw*(100+original.inc+original.storyInc)/100))
    grant('能量护盾上限',raw*get('生命转护盾%')/100)
  }
  grant('魔力上限',Math.floor(life/6)*get('每6生命提供魔力'))
  grant('能量护盾上限',Math.floor(life/8)*get('每8生命提供护盾'))
  grant('精魂',Math.floor(life/25)*get('每25生命提供精魂'))
  const spiritBase=storySpirit+get('精魂')+(get('无法从装备获得精魂')?0:gearBonus('精魂'))
  const autoSpirit=skillStats.get('无精魂')?0:Math.max(0,Math.floor(spiritBase*(100+combined('精魂%'))*(100+get('精魂总增%'))/10000))
  const spiritTotal=skillStats.get('无精魂')?0:loadout.spirit||autoSpirit
  let mana=add('魔力上限',30+4*level+(skillStats.get('无智慧加成')?0:2*int),gear.maximum_mana)
  if(scaling.length||equipment.scaling.length){
    const shield=hands.shield?library.items[worn.副手!].defences:undefined
    const sources:Record<string,number>={力量:str,敏捷:dex,智慧:int,魔力上限:mana,生命上限:life,精魂:spiritTotal,等级:level,最低属性:Math.min(str,dex,int),
      盾牌护甲闪避:(shield?.护甲??0)+(shield?.闪避值??0)}
    for(const {stat,source,step,value,cap} of scaling){
      const inc=Math.min(cap??Infinity,Math.floor(sources[source]/step)*value)
      totals.set(stat,get(stat)+inc)
      skillStats.set(stat,(skillStats.get(stat)??0)+inc)
    }
    for(const {stat,source,step,value} of equipment.scaling){
      const n=Math.floor(sources[source]/step)*value
      skillStats.set(stat,(skillStats.get(stat)??0)+n)
      equipment.bonuses.set(stat,gearBonus(stat)+n)
    }
  }
  const shield=hands.shield?combined('盾牌防御%')/100:0
  let es=add('能量护盾上限',0,gear.energy_shield+gearBonus('能量护盾上限')+
    (chest?.能量护盾??0)*combined('胸甲护盾%')/100+(head?.defences.能量护盾??0)*combined('头盔护盾%')/100+
    (off?.defences.能量护盾??0)*(off?.category==='法器'?combined('法器护盾%')/100:shield))
  if(get('护盾转魔力%')&&es){
    const energy=rows.find(r=>r.name==='能量护盾上限')!,manaRow=rows.find(r=>r.name==='魔力上限')!
    energy.value=es=0
    skillStats.set('无能量护盾',1)
    // Conversion precedes increases to the destination resource.
    manaRow.flat+=energy.base+energy.flat+energy.gear+energy.story
    manaRow.value=mana=rowValue(manaRow,skillStats)
  }
  if(gearBonus('每护盾再生'))skillStats.set('每秒生命再生',(skillStats.get('每秒生命再生')??0)+es*gearBonus('每护盾再生'))
  const slotBonus=(key:string)=>((100+combined(key+'%'))*(100+get(key+'总增%'))-10000)/10000
  add('护甲',0,gear.armour+gearBonus('护甲')+str*gearBonus('每力量护甲')+mana*gearBonus('魔力提供护甲%')/100+
    (chest?.护甲??0)*slotBonus('胸甲护甲')+(off?.defences.护甲??0)*shield)
  add('闪避值',7,gear.evasion+gearBonus('闪避值')+(chest?.闪避值??0)*slotBonus('胸甲闪避')+(off?.defences.闪避值??0)*shield+
    ((head?.defences.闪避值??0)+(gloves?.defences.闪避值??0)+(boots?.defences.闪避值??0))*get('头手鞋闪避总增%')/100)
  if(get('闪避转护甲')){
    const ev=rows.find(r=>r.name==='闪避值')!,ar=rows.find(r=>r.name==='护甲')!
    ar.base+=ev.base+ev.flat+ev.gear+ev.story
    ar.value=rowValue(ar,skillStats)
    ev.value=0
    skillStats.set('无法闪避',1)
  }
  if(combined('闪避提供护甲%')){
    const armour=rows.find(r=>r.name==='护甲')!,ev=rows.find(r=>r.name==='闪避值')!
    const {evasion,evasionBySlot}=equipment.itemDefences
    armour.evasionForArmour={
      global:ev.base+ev.flat+ev.story+gear.evasion-evasion+gearBonus('闪避值'),
      slots:Object.entries(evasionBySlot).map(([slot,n])=>n*(1+(slot==='胸甲'?slotBonus('胸甲护甲'):slot==='副手'?shield:0)))
    }
    armour.value=rowValue(armour,skillStats)
  }
  const armourThorns=Math.floor((chest?.护甲??0)*get('胸甲护甲提供荆棘%')/100)
  for(const end of ['下限','上限'])if(gearBonus('物理荆棘'+end)||armourThorns)
    skillStats.set('物理荆棘'+end,Math.round((gearBonus('物理荆棘'+end)+armourThorns)*(1+combined('荆棘伤害%')/100)))
  add('火焰抗性',0,gear.fire_resistance,true)
  add('冰霜抗性',0,gear.cold_resistance,true)
  add('闪电抗性',0,gear.lightning_resistance,true)
  add('混沌抗性',0,gear.chaos_resistance,true)
  add('偏转值',deflectionBase(rows,skillStats),gearBonus('偏转值'))
  const moveGear=gear.movement_speed_increased,movePassive=get('移动速度%'),moveStory=campaign.mods['移动速度%']??0
  const movement=movementSpeed(library.items[worn.胸甲!],library.items[worn.副手!],
    moveGear+movePassive+moveStory,ignoreArmourPenalty||equipment.ignoreArmourPenalty)
  skillStats.set('移动速度%',movement.value)
  rows.push({name:'移动速度修正',base:-movement.penalty,gear:moveGear,flat:movePassive,story:moveStory,
    penalty:0,inc:movement.increased,storyInc:0,value:movement.value,percent:true})
  const byName=(name:string)=>rows.find(r=>r.name===name)!.value
  const {regen:baseRegen,pulseLife}=lifeRecovery(equipment,skillStats,byName('生命上限'))
  const weapon=hands.main
  const physical=weapon?.physicalDamage,aps=weapon?.attacksPerSecond
  const regen=baseRegen*(1+combined('生命回复速度%')/100)
  const {spirit,reservations}=spiritBudget({...loadout,spirit:spiritTotal},g=>groupReservation(g,skillStats),grantGroups)
  if(spirit.left>=0)applyReservationSupports(loadout,skillStats,1,grantGroups)
  return {giant,role,asc,colors,grantedSkills:granted,grantGroups,rows,hands,equipment,skillStats,regen,pulseLife,excluded,extra,inactive,trials,totals,recentKillDamage,conditional,movement,loadout,campaign,storySpirit,autoSpirit,spiritTotal,spirit,reservations,route,anointments,effectRoute,
    weapon:physical&&aps?{...physical,aps,dps:round((physical.min+physical.max)/2*aps)}:null}
}

