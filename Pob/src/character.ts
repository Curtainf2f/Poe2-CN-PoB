import {campaignBonus,elementalResists} from './campaign.ts'
import type {Library} from './plans.ts'
import {gearFor,slots,weapons,weaponSets,type WeaponSet,type Gear,type Slot,type Item} from './equipment.ts'
import {combat,groupReservation} from './mechanics.ts'
import {summarize} from './totals.ts'
import {treeFor} from './weaponTrees.ts'
import {attributes,bondedActive,bonuses,profession} from './passives.ts'
import {weaponSkills,supportCounts} from './weaponSkills.ts'
import {emptyLoadout,spiritBudget} from './gems.ts'

export const round=(v:number)=>Math.round(v*100)/100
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
export type Row={name:string,base:number,gear:number,flat:number,story:number,penalty:number,storyInc:number,inc:number,value:number,percent?:boolean}
// Final restrictions apply again after conditional modifiers have changed a row.
export function rowValue(r:Omit<Row,'value'>,stats:Map<string,number>){
  const name=r.name
  if(name==='能量护盾上限'&&stats.get('无能量护盾')||name==='魔力上限'&&stats.get('无魔力')||
    name==='闪电抗性'&&stats.get('无闪电抗性'))return 0
  let value=r.base+r.gear+r.flat+r.story+r.penalty
  if(name==='混沌抗性'&&stats.get('混沌抗性翻倍'))value*=2
  if(r.percent)return Math.floor(value)
  const more=stats.get(name+'总增%')??0
  return Math.floor(Math.max(0,value*(100+r.inc+r.storyInc)/100*(100+more)/100))
}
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
  const raw=new Map<WeaponSet,ReturnType<typeof computeCharacter>>()
  function worn(n:WeaponSet){
    if(!raw.has(n))raw.set(n,computeCharacter(library,index,n))
    return raw.get(n)!
  }
  const linked=plan.skills?.weaponLinks
  const rows=linked?.length?weaponSkills(plan,library.items,n=>linked.some(w=>w.mode===n)?worn(n).activeGear:{}):[]
  const colors=rows.some(w=>w.enabled&&w.supports.length)?supportCounts(plan.skills!,rows):undefined
  function profile(n:WeaponSet):Character{
    if(!sets.includes(n))throw Error('武器组 Ⅲ 需要武器大师点出多面大师')
    if(!profiles.has(n)){
      const base=worn(n)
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
function wearFailures(items:Item[],gear:Gear,p:ReturnType<typeof calculate>,knownLevel:boolean,canKeep:(slot:Slot)=>boolean){
  const failures:WearFailure[]=[]
  for(const slot of slots){
    const item=items[gear[slot]!]
    if(!item)continue
    if(item.category==='箭袋'&&!p.hands.main)failures.push({slot,message:'箭袋需要弓作为主手'})
    if(!knownLevel)continue
    if(item.requiredLevel!=null&&item.requiredLevel>p.loadout.level)
      failures.push({slot,message:slot+'需要等级 '+item.requiredLevel+'，当前 '+p.loadout.level})
    for(const [key,id] of attributeIds){
      const needed=item.requirements[key]
      if(!needed)continue
      const stat=p.rows.find(r=>r.name===key)!
      // Initial equip excludes the item's own stats. After switching, the
      // current set must still meet the requirement with the item active.
      const own=p.equipment.sources.reduce((n,s)=>n+(s.slot===slot&&s.key===id?s.value:0),0)
      const ownInc=p.equipment.attributeIncreases.get(slot)?.get(key+'%')??0
      const available=rowValue({...stat,gear:stat.gear-own,inc:stat.inc-ownInc},p.skillStats)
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

function calculate(library:Library,index:number,mode:WeaponSet,worn:Gear,colors=supportCounts(library.plans[index].skills??emptyLoadout(),[])){
  const plan=library.plans[index],skills=plan.skills??emptyLoadout(),route=treeFor(plan,mode)
  const loadout=skills.mode===mode?skills:{...skills,mode}
  const {role,asc}=profession(route)
  const hands=weapons(library.items,worn)
  const {totals,extra,recentKillDamage,ignoreArmourPenalty,conditional,scaling}=bonuses(route,loadout.mode,hands,colors)
  const get=(key:string)=>totals.get(key)??0
  const equipment=summarize(library.items,worn,bondedActive(route,mode))
  conditional.push(...equipment.conditional)
  if(equipment.bonuses.has('视为低血持续秒数'))for(const e of conditional)if(e.key==='lowLife')e.afterLowLife=true
  const {totals:gear,excluded}=equipment
  const gearBonus=(key:string)=>equipment.bonuses.get(key)??0
  const skillStats=new Map(totals)
  for(const [key,n] of equipment.bonuses)skillStats.set(key,get(key)+n)
  if(equipment.preventIncreasedRarity)skillStats.set('物品稀有度%',Math.min(0,skillStats.get('物品稀有度%')??0))
  skillStats.set('攻击速度%',get('攻击速度%')+gearBonus('攻击速度%')+gear.attack_speed_increased)
  const campaign=campaignBonus(plan.campaign)
  for(const key of ['闪避获得偏转%','护甲作用于元素%']){
    if(campaign.mods[key])skillStats.set(key,(skillStats.get(key)??0)+campaign.mods[key])
  }
  const storySpirit=campaign.mods['精魂']??0
  const autoSpirit=skillStats.get('无精魂')?0:Math.max(0,Math.floor((storySpirit+gearBonus('精魂'))*(1+gearBonus('精魂%')/100)))
  const spiritTotal=skillStats.get('无精魂')?0:loadout.spirit||autoSpirit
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
  const life=add('生命上限',16+12*level+2*str,gear.maximum_life+gearBonus('每级生命')*level+
    gearBonus('每咒符生命')*equipment.consumables.filter(s=>s.item.category==='咒符').length)
  const mana=add('魔力上限',30+4*level+(skillStats.get('无智慧加成')?0:2*int),gear.maximum_mana)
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
  const chest=library.items[worn.胸甲!]?.defences,off=library.items[worn.副手!]
  const shield=hands.shield?gearBonus('盾牌防御%')/100:0
  const es=add('能量护盾上限',0,gear.energy_shield+gearBonus('能量护盾上限')+
    (off?.defences.能量护盾??0)*(off?.category==='法器'?gearBonus('法器护盾%')/100:shield))
  if(gearBonus('每护盾再生'))skillStats.set('每秒生命再生',(skillStats.get('每秒生命再生')??0)+es*gearBonus('每护盾再生'))
  add('护甲',0,gear.armour+gearBonus('护甲')+str*gearBonus('每力量护甲')+mana*gearBonus('魔力提供护甲%')/100+
    (chest?.护甲??0)*gearBonus('胸甲护甲%')/100+(off?.defences.护甲??0)*shield)
  add('闪避值',7,gear.evasion+gearBonus('闪避值')+(chest?.闪避值??0)*gearBonus('胸甲闪避%')/100+(off?.defences.闪避值??0)*shield)
  for(const end of ['下限','上限'])if(gearBonus('物理荆棘'+end))
    skillStats.set('物理荆棘'+end,Math.round(gearBonus('物理荆棘'+end)*(1+gearBonus('荆棘伤害%')/100)))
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
  const {regen,pulseLife}=lifeRecovery(equipment,skillStats,byName('生命上限'))
  const weapon=hands.main
  const physical=weapon?.physicalDamage,aps=weapon?.attacksPerSecond
  const {spirit,reservations}=spiritBudget({...loadout,spirit:spiritTotal},g=>groupReservation(g,skillStats))
  return {role,asc,colors,rows,hands,equipment,skillStats,regen,pulseLife,excluded,extra,totals,recentKillDamage,conditional,movement,loadout,campaign,storySpirit,autoSpirit,spiritTotal,spirit,reservations,route,
    weapon:physical&&aps?{...physical,aps,dps:round((physical.min+physical.max)/2*aps)}:null}
}

