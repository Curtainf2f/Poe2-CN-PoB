import {campaignBonus,elementalResists} from './campaign.ts'
import type {Library} from './plans.ts'
import {gearFor,weapons,type Item} from './equipment.ts'
import {combat} from './mechanics.ts'
import {summarize} from './totals.ts'
import {treeFor} from './weaponTrees.ts'
import {attributes,bonuses,profession} from './passives.ts'
import {emptyLoadout,ledger} from './gems.ts'

export const round=(v:number)=>Math.round(v*100)/100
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
type Character=ReturnType<typeof computeCharacter>&{alternate:()=>Character}

// Build the second profile lazily. Most trials only use one set. The two
// profiles share skill identities so a saved step always resolves the same gem.
export function character(library:Library,index=library.active,mode=library.plans[index].skills?.mode??1):Character{
  const base=computeCharacter(library,index,mode)
  let other:Character|undefined
  return {...base,alternate:()=>other??=character(library,index,mode===1?2:1)}
}
function computeCharacter(library:Library,index:number,mode:1|2){
  const plan=library.plans[index],skills=plan.skills??emptyLoadout(),route=treeFor(plan,mode)
  const loadout=skills.mode===mode?skills:{...skills,mode}
  const worn=gearFor(plan,mode)
  const {role,asc}=profession(route)
  const hands=weapons(library.items,worn)
  const {totals,extra,recentKillDamage,ignoreArmourPenalty,conditional,scaling}=bonuses(route,loadout.mode,hands)
  const get=(key:string)=>totals.get(key)??0
  const equipment=summarize(library.items,worn)
  const {totals:gear,excluded}=equipment
  const gearBonus=(key:string)=>equipment.bonuses.get(key)??0
  const skillStats=new Map(totals)
  for(const [key,n] of equipment.bonuses)skillStats.set(key,get(key)+n)
  if(equipment.preventIncreasedRarity)skillStats.set('物品稀有度%',Math.min(0,skillStats.get('物品稀有度%')??0))
  skillStats.set('攻击速度%',get('攻击速度%')+gear.attack_speed_increased)
  const campaign=campaignBonus(plan.campaign)
  const storySpirit=campaign.mods['精魂']??0
  const spiritTotal=loadout.spirit||(storySpirit+gearBonus('精魂'))
  const rows:Row[]=[]
  function add(name:string,base:number,equipment:number,percent=false){
    const flat=get(name+(percent?'%':'')),inc=percent?0:get(name+'%')+gearBonus(name+'%')
    const story=campaign.mods[name+(percent?'%':'')]??0
    const storyInc=percent?0:campaign.mods[name+'%']??0
    const penalty=elementalResists.includes(name)?campaign.penalty:0
    const value=Math.floor((base+equipment+flat+story+penalty)*(100+inc+storyInc)/100)
    rows.push({name,base,gear:equipment,flat,story,penalty,storyInc,inc,value,percent})
    return value
  }
  const [str,dex,int]=attributes.map((key,i)=>add(key,role.attributes[i],[gear.strength,gear.dexterity,gear.intelligence][i]))
  const level=loadout.level
  add('生命上限',16+12*level+2*str,gear.maximum_life)
  const mana=add('魔力上限',30+4*level+2*int,gear.maximum_mana)
  if(scaling.length){
    const shield=hands.shield?library.items[worn.副手!].defences:undefined
    const sources:Record<string,number>={力量:str,敏捷:dex,智慧:int,魔力上限:mana,最低属性:Math.min(str,dex,int),
      盾牌护甲闪避:(shield?.护甲??0)+(shield?.闪避值??0)}
    for(const {stat,source,step,value,cap} of scaling){
      const inc=Math.min(cap??Infinity,Math.floor(sources[source]/step)*value)
      totals.set(stat,get(stat)+inc)
      skillStats.set(stat,(skillStats.get(stat)??0)+inc)
    }
  }
  add('能量护盾上限',0,gear.energy_shield)
  add('护甲',0,gear.armour)
  add('闪避值',7,gear.evasion)
  add('火焰抗性',0,gear.fire_resistance,true)
  add('冰霜抗性',0,gear.cold_resistance,true)
  add('闪电抗性',0,gear.lightning_resistance,true)
  add('混沌抗性',0,gear.chaos_resistance,true)
  const moveGear=gear.movement_speed_increased,movePassive=get('移动速度%'),moveStory=campaign.mods['移动速度%']??0
  const movement=movementSpeed(library.items[worn.胸甲!],library.items[worn.副手!],
    moveGear+movePassive+moveStory,ignoreArmourPenalty||equipment.ignoreArmourPenalty)
  skillStats.set('移动速度%',movement.value)
  rows.push({name:'移动速度修正',base:-movement.penalty,gear:moveGear,flat:movePassive,story:moveStory,
    penalty:0,inc:movement.increased,storyInc:0,value:movement.value,percent:true})
  const byName=(name:string)=>rows.find(r=>r.name===name)!.value
  const regen=(gear.life_regeneration_per_second+byName('生命上限')*get('每秒再生生命上限%')/100)*(1+(skillStats.get('生命再生率%')??0)/100)
  const weapon=hands.main
  const physical=weapon?.physicalDamage,aps=weapon?.attacksPerSecond
  return {role,asc,rows,hands,gear:worn,equipment,skillStats,regen,excluded,extra,totals,recentKillDamage,conditional,movement,loadout,campaign,storySpirit,spiritTotal,spirit:ledger({...loadout,spirit:spiritTotal}),route,
    weapon:physical&&aps?{...physical,aps,dps:round((physical.min+physical.max)/2*aps)}:null}
}

