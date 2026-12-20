import {giantsBloodNode,weaponMasterNode} from './passiveRules.ts'
import type {Plan} from './plans.ts'
import type {parseItem} from './parser'
import type {Simulation} from './craft.ts'
export type Item = ReturnType<typeof parseItem> & {simulation?:Simulation,locked?:boolean}
export const slots = ['主手','头盔','副手','手套','胸甲','项链','左戒','腰带','右戒','生命药剂','鞋子','魔力药剂','咒符一','咒符二','咒符三'] as const
export type Slot = typeof slots[number]
export type Gear = Partial<Record<Slot,number>>
export type WeaponPair = Pick<Gear,'主手'|'副手'>
export const weaponSlots=['主手','副手'] as const
export type WeaponSet=1|2|3
export const weaponLabel=(mode:WeaponSet)=>['Ⅰ','Ⅱ','Ⅲ'][mode-1]
export function weaponSets(plan:Pick<Plan,'route'>):readonly WeaponSet[]{
  return plan.route?.asc==='Duelist1'&&plan.route.ids.includes(weaponMasterNode)?[1,2,3]:[1,2]
}

export function weaponPair(gear:Gear):WeaponPair{
  const result:WeaponPair={}
  for(const slot of weaponSlots)if(gear[slot]!=null)result[slot]=gear[slot]
  return result
}

// Unconfigured sets inherit I. An explicit empty pair is unequipped,
// including after the last item is deleted.
export function gearFor(plan:Plan,mode=plan.skills?.mode??1):Gear{
  const pair=mode===3?plan.weapon3:mode===2?plan.weapon2:undefined
  if(!pair)return plan.gear
  const {主手,副手,...shared}=plan.gear
  return {...shared,...pair}
}
export function withGear(plan:Plan,gear:Gear,mode=plan.skills?.mode??1):Plan{
  // Freeze the old pair on the first weapon change in either set.
  if(mode===3){
    const {主手,副手,...shared}=gear
    return {...plan,gear:{...shared,...weaponPair(plan.gear)},weapon3:weaponPair(gear)}
  }
  if((mode===1||!plan.weapon2)&&weaponSlots.every(s=>gear[s]===plan.gear[s]))return {...plan,gear}
  if(mode===1)return {...plan,gear,weapon2:plan.weapon2??weaponPair(plan.gear),
    ...(!plan.weapon3&&weaponSets(plan).includes(3)?{weapon3:weaponPair(plan.gear)}:{})}
  const {主手,副手,...shared}=gear
  return {...plan,gear:{...shared,...weaponPair(plan.gear)},weapon2:weaponPair(gear)}
}
export function equippedIds(plan:Plan){
  const ids=new Set([...Object.values(plan.gear),...Object.values(plan.weapon2??{}),...Object.values(plan.weapon3??{})])
  for(const route of [plan.route,plan.route2,plan.route3]){
    for(const slot of Object.values(route?.jewels??{}))if(typeof slot==='object')ids.add(slot.item)
  }
  return ids
}

const byCategory = new Map<string, Slot[]>([
  ['单手剑',['主手','副手']], ['盾牌',['副手']], ['头盔',['头盔']],
  ['护甲',['胸甲']], ['胸甲',['胸甲']], ['手套',['手套']], ['鞋子',['鞋子']],
  ['项链',['项链']], ['戒指',['左戒','右戒']], ['腰带',['腰带']],
  ['咒符',['咒符一','咒符二','咒符三']],['生命药剂',['生命药剂']], ['魔力药剂',['魔力药剂']]
])
export const weaponTypes:Record<string,string>={
  单手剑:'One Hand Sword',双手剑:'Two Hand Sword',单手锤:'One Hand Mace',双手锤:'Two Hand Mace',
  单手斧:'One Hand Axe',双手斧:'Two Hand Axe',节杖:'Quarterstaff',战矛:'Spear',匕首:'Dagger',爪类:'Claw',
  弓:'Bow',弓类:'Bow',战弩:'Crossbow',魔符:'Talisman',连枷:'Flail'
}
export function giantsBlood(plan:Plan,mode=plan.skills?.mode??1){
  const route=(mode===3?plan.route3:mode===2?plan.route2:undefined)??plan.route
  return !!route?.ids.includes(giantsBloodNode)&&(!route.weapons[giantsBloodNode]||route.weapons[giantsBloodNode]===mode)
}
const heavyTypes=['双手剑','双手锤','双手斧']
const dualTypes=['单手剑','单手锤','单手斧','匕首','爪类','连枷']
export const twoHanded=['双手剑','双手斧','双手锤','节杖','弓','弓类','战弩','魔符','长杖']
for(const name of [...twoHanded,'战矛','法杖'])byCategory.set(name,['主手'])
// A sceptre can occupy either slot, but never supplies a dual-wield attack.
for(const name of [...dualTypes,'权杖'])byCategory.set(name,['主手','副手'])
for(const name of ['塔盾','圆盾','轻盾','纹章盾','法器','箭袋'])byCategory.set(name,['副手'])
export function weapons(items:Item[],gear:Gear,giant=false){
  const main=items[gear.主手!],off=items[gear.副手!]
  const eligible=(it?:Item)=>!!it&&(dualTypes.includes(it.category)||giant&&heavyTypes.includes(it.category))
  const dual=eligible(main)&&eligible(off)
  return {main,off:dual?off:undefined,dual,parryingShield:off?.category==='轻盾',shield:!!off&&['塔盾','圆盾','轻盾','纹章盾','盾牌'].includes(off.category),
    oneHand:dualTypes.includes(main?.category)||main?.category==='战矛',
    twoHand:twoHanded.includes(main?.category)&&!['弓','弓类','战弩','长杖'].includes(main?.category)}
}
export function targets(item:Item,giant=false):Slot[] {
  if(giant&&heavyTypes.includes(item.category)&&(item.name||item.base))return ['主手','副手']
  return item.name || item.base ? byCategory.get(item.category) ?? [] : []
}
export function tryEquip(gear:Gear, items:Item[], slot:Slot, id?:number, giant=false):{next:Gear,blocked?:string} {
  const next = {...gear}
  if (id === undefined) delete next[slot]
  else {
    if (!items[id] || !targets(items[id],giant).includes(slot)) return {next:gear,blocked:'此装备不适用于该槽位'}
    for (const key of slots) if (next[key] === id) delete next[key]
    const main=items[slot==='主手'?id:next.主手!]?.category
    const off=items[slot==='副手'?id:next.副手!]?.category
    if(main==='权杖'&&off==='权杖'){
      if(slot==='副手')return {next:gear,blocked:'不能同时装备两把权杖'}
      if(slot==='主手')delete next.副手
    }
    if(main&&off&&(twoHanded.includes(main)&&!(giant&&heavyTypes.includes(main))||off==='箭袋')&&!(off==='箭袋'&&['弓','弓类'].includes(main))){
      if(slot==='副手')return {next:gear,blocked:off==='箭袋'?'箭袋需要搭配弓，当前主手为'+main:main+'无法搭配此副手'}
      if(slot==='主手')delete next.副手
    }
    next[slot] = id
  }
  return {next}
}
export function equip(gear:Gear, items:Item[], slot:Slot, id?:number, giant=false):Gear {
  return tryEquip(gear,items,slot,id,giant).next
}
export function restore(items:Item[], saved:Gear,giant=false) {
  let gear:Gear = {}
  for (const slot of slots) {
    const id = saved[slot]
    if (typeof id==='number' && Number.isInteger(id)) gear = equip(gear,items,slot,id,giant)
  }
  return gear
}
