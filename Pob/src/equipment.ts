import type {parseItem} from './parser'
import type {Simulation} from './craft.ts'
export type Item = ReturnType<typeof parseItem> & {simulation?:Simulation,locked?:boolean}
export const slots = ['主手','头盔','副手','手套','胸甲','项链','左戒','腰带','右戒','生命药剂','鞋子','魔力药剂','咒符一','咒符二','咒符三'] as const
export type Slot = typeof slots[number]
export type Gear = Partial<Record<Slot,number>>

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
const dualTypes=['单手剑','单手锤','单手斧','匕首','爪类','连枷']
const twoHanded=['双手剑','双手斧','双手锤','节杖','弓','弓类','战弩','魔符','长杖']
for(const name of [...twoHanded,'战矛','法杖','权杖'])byCategory.set(name,['主手'])
for(const name of dualTypes)byCategory.set(name,['主手','副手'])
for(const name of ['塔盾','圆盾','轻盾','纹章盾','法器','箭袋'])byCategory.set(name,['副手'])
export function weapons(items:Item[],gear:Gear){
  const main=items[gear.主手!],off=items[gear.副手!]
  const dual=dualTypes.includes(main?.category)&&dualTypes.includes(off?.category)
  return {main,off:dual?off:undefined,dual,oneHand:dualTypes.includes(main?.category)||main?.category==='战矛',
    twoHand:twoHanded.includes(main?.category)&&!['弓','弓类','战弩','长杖'].includes(main?.category)}
}
export function targets(item:Item) {
  return item.name || item.base ? byCategory.get(item.category) ?? [] : []
}
export function tryEquip(gear:Gear, items:Item[], slot:Slot, id?:number):{next:Gear,blocked?:string} {
  const next = {...gear}
  if (id === undefined) delete next[slot]
  else {
    if (!items[id] || !targets(items[id]).includes(slot)) return {next:gear,blocked:'此装备不适用于该槽位'}
    for (const key of slots) if (next[key] === id) delete next[key]
    const main=items[slot==='主手'?id:next.主手!]?.category
    const off=items[slot==='副手'?id:next.副手!]?.category
    if(main&&off&&(twoHanded.includes(main)||off==='箭袋')&&!(off==='箭袋'&&['弓','弓类'].includes(main))){
      if(slot==='副手')return {next:gear,blocked:off==='箭袋'?'箭袋需要搭配弓，当前主手为'+main:main+'无法搭配此副手'}
      if(slot==='主手')delete next.副手
    }
    next[slot] = id
  }
  return {next}
}
export function equip(gear:Gear, items:Item[], slot:Slot, id?:number):Gear {
  return tryEquip(gear,items,slot,id).next
}
export function restore(items:Item[], saved:Gear) {
  let gear:Gear = {}
  for (const slot of slots) {
    const id = saved[slot]
    if (typeof id==='number' && Number.isInteger(id)) gear = equip(gear,items,slot,id)
  }
  return gear
}
