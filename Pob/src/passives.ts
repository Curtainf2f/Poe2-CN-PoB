import {aspectOfTheSistersNode,defaultTreeBudget,giantsBloodNode,weaponMasterNode,supportMilestones,supportResistance} from './passiveRules.ts'
import snapshot from '../data/passives.json' with {type:'json'}
import {anointmentOnly} from './anointments.ts'
import {socketJewel,type JewelSlot} from './jewelStats.ts'
import type {Item} from './equipment.ts'
import {passiveEffect,type PassiveEffect} from './passiveConditions.ts'
import {expandedModifier} from './passiveExpansion.ts'
import {secondaryModifier} from './passiveMechanics.ts'
import {eventTrial} from './passiveEvents.ts'
import {trialFor,type Trial} from './passiveTrials.ts'

import byKeystone from '../data/passiveRadius.json' with {type:'json'}
const keystonesInRadius:Record<number,number[]>=byKeystone
function nearby(k:number,ids:Set<number>){
  return ids.has(32905)&&!node(k).branch&&!!keystonesInRadius[k]?.some(v=>ids.has(v))
}
export const kinds={start:'起点',small:'小型',notable:'核心',key:'基石',attribute:'属性',socket:'珠宝'}
export type Mode=0|1|2|3
export type Effect={id:number,stats:string[],englishStats:string[]}
type Description={name:string,en:string,stats:string[],englishStats?:string[],cn?:boolean,fallback?:boolean,options?:Effect[]}
export type Passive=Description & {
  id:number,x:number,y:number,kind:keyof typeof kinds,links:number[],branch?:string,
  requires?:number[],variant?:[number,number],parent?:number,specialCost?:boolean,grants?:number
}
export type Role={id:string,name:string,start:number,attributes:number[],asc:{id:string,branch:string,name:string,start:number,en:string}[]}
export type Route={
  version:string,role:string,asc:string,ids:number[],choices:Record<number,number>,
  weapons:Record<number,Mode>,jewels:Record<number,JewelSlot>,budget:number
}
const data=snapshot as unknown as {version:string,nodes:Passive[],classes:Role[],overrides:Record<string,Record<number,Description>>}
export const roles=data.classes
export const treeVersion=data.version
export const replacements=data.overrides
export const tree=new Map(data.nodes.map(n=>[n.id,n]))
export const node=(id:number)=>tree.get(id)!
export function sharedOnly(n:Passive){
  return !n.branch&&(n.kind==='socket'||n.kind==='key')
}
export const sharedRule='珠宝插槽和基石只能分配在共享天赋上，必须有完整的共享路径。'
export class WeaponTreeError extends Error{
  constructor(id:number,context='',reason='不能作为武器组专属天赋。'+sharedRule){
    super(context+'天赋路线无效，'+node(id).name+' #'+id+' '+reason)
  }
}
export const attributes=['力量','敏捷','智慧']
export const attributeStep=5
export function emptyRoute(role='Duelist'):Route{
  return {version:treeVersion,role,asc:'',ids:[],choices:{},weapons:{},jewels:{},budget:defaultTreeBudget}
}
export function profession(r:Route){
  const role=roles.find(c=>c.id===r.role)!
  return {role,asc:role.asc.find(a=>a.id===r.asc)}
}
export function active(r:Route,id:number,mode:Mode){return !r.weapons[id]||r.weapons[id]===mode}
export function bondedActive(r:Route|undefined,mode:Mode){
  return !!r&&r.ids.includes(42253)&&active(r,42253,mode)&&inBranch(r,resolve(r,42253))
}
export type PassiveAdjustment=`passiveMore:${number}:${string}:${number}`
export function passiveAdjustment(r:Route,id:number):PassiveAdjustment{
  const variant=data.overrides[r.asc]?.[id]?r.asc:data.overrides[r.role]?.[id]?r.role:'base'
  return `passiveMore:${id}:${variant}:${r.choices[id]??0}`
}
export function validAdjustment(key:string,value:unknown):key is PassiveAdjustment{
  if(typeof value!=='number'||!Number.isInteger(value)||value< -99||value>500)return false
  const m=key.match(/^passiveMore:(\d+):([A-Za-z0-9]+):(\d+)$/)
  if(!m)return false
  const n=m[2]==='base'?tree.get(+m[1])??anointmentOnly.get(+m[1]):data.overrides[m[2]]?.[+m[1]]
  return !!n&&(n.options?n.options.some(o=>o.id===+m[3]):m[3]==='0')
}
export function resolve(r:Route,id:number):Passive{
  const n=tree.get(id)??anointmentOnly.get(id)!
  const override=data.overrides[r.asc]?.[id]??data.overrides[r.role]?.[id]
  if(override) return {...n,cn:false,fallback:false,options:undefined,englishStats:[],...override}
  if(n.kind==='start'){
    const {role,asc}=profession(r)
    if(id===role.start) return {...n,name:role.name,en:role.id}
    if(id===asc?.start) return {...n,name:asc.name,en:asc.en}
  }
  return n
}
export function inBranch(r:Route,n:Passive){
  return !n.branch||n.branch===profession(r).asc?.branch
}
export function unlocked(r:Route,n:Passive,ids:Set<number>){
  return (!n.requires||n.requires.every(i=>ids.has(i)))&&
    (!n.variant||(ids.has(n.variant[0])&&r.choices[n.variant[0]]===n.variant[1]))
}
export function nodeText(n:Passive,choice?:number,english=false){
  if(n.kind==='attribute' && choice!=null) return ['+'+attributeStep+' '+(english?['Strength','Dexterity','Intelligence'][choice]:attributes[choice])]
  const variant=n.options?.find(o=>o.id===choice)
  return [...(english?n.englishStats??[]:n.stats),...(variant?(english?variant.englishStats:variant.stats):[])]
}
export function price(n:Passive){
  return n.kind==='start'||n.parent?0:1
}
export function counts(r:Route){
  let shared=0,first=0,second=0,asc=0,sockets=0,granted=0
  for(const id of r.ids){
    const n=node(id)
    if(n.branch) asc+=price(n)
    else if(r.weapons[id]===1) first++
    else if(r.weapons[id]===2) second++
    else shared++
    if(n.kind==='socket') sockets++
    granted+=n.grants??0
  }
  return {shared,first,second,asc,sockets,granted,total:shared+Math.max(first,second)}
}

// Each search has a single domain. Paid nodes already connected to its start are free sources.
function alternateStart(r:Route,active:Set<number>){
  if(!active.has(16433))return
  return roles.find(role=>role.id===(r.choices[16433]===12795?'Sorceress':r.choices[16433]===57253?'Warrior':''))?.start
}
export function paths(r:Route,mode:Mode,ascendancy=false,allow?:(n:Passive)=>boolean,weapon=false){
  // Split trees have no per-node weapon markers. A paid shared node is
  // still a valid starting point, but never a new step on a weapon path.
  const permitted=(n:Passive)=>!((weapon||mode)&&sharedOnly(n))&&(!allow||allow(n))
  const {role,asc}=profession(r)
  const start=ascendancy?asc?.start:role.start
  const selected=new Set(r.ids)
  const legal=new Set(r.ids.filter(i=>active(r,i,ascendancy?0:mode)))
  const previous=new Map<number,number>()
  const distance=new Map<number,number>()
  if(start!==undefined){
    const alt=alternateStart(r,legal)
    const queue=[start,...(!ascendancy&&alt?[alt]:[]),...[...legal].filter(i=>node(i).branch===node(start).branch)]
    for(const id of queue) distance.set(id,0)
    // Only keystones already paid for in this set may serve as extra roots.
    if(!ascendancy&&legal.has(32905))for(const key of Object.keys(keystonesInRadius)){
      const k=Number(key),next=node(k)
      if(!selected.has(k)&&nearby(k,legal)&&unlocked(r,next,legal)&&permitted(next)){
        previous.set(k,start)
        distance.set(k,price(next))
        queue.push(k)
      }
    }
    for(let i=0;i<queue.length;i++){
      const id=queue[i]
      for(const other of node(id).links){
        if(distance.has(other)||selected.has(other)) continue
        const next=node(other)
        if(next.kind==='start'||!permitted(next)||!unlocked(r,next,legal)) continue
        if(next.parent&&r.ids.some(k=>node(k).parent===next.parent)) continue
        previous.set(other,id)
        distance.set(other,distance.get(id)!+price(next))
        queue.push(other)
      }
    }
  }
  function to(id:number){
    const path:number[]=[]
    while(previous.has(id)){
      path.push(id)
      id=previous.get(id)!
    }
    return path.reverse()
  }
  // The planner evaluates many destinations from one fixed starting tree.
  function extend(id:number,attr=0,option?:number){
    const path=to(id)
    if(!path.length) throw Error('路线未解锁')
    return appendPath(r,path,ascendancy?0:mode,attr,option)
  }
  return {distance,to,extend}
}

function subset(r:Route,keep:Set<number>):Route{
  function select<T>(obj:Record<number,T>){
    return Object.fromEntries(Object.entries(obj).filter(([id])=>keep.has(+id))) as Record<number,T>
  }
  return {...r,ids:r.ids.filter(id=>keep.has(id)),choices:select(r.choices),weapons:select(r.weapons),jewels:select(r.jewels)}
}

// Start with roots only. Each pass attaches reachable nodes whose dependencies already
// hold. A disconnected cycle can never validate itself, even after a refund.
export function prune(r:Route){
  const {role,asc}=profession(r)
  const wanted=new Set(r.ids)
  const keep=new Set<number>()
  for(const mode of [0,1,2] as const){
    const reached=new Set([role.start,...(asc?[asc.start]:[]),...keep].filter(i=>active(r,i,mode)))
    let changed=true
    while(changed){
      changed=false
      const alt=alternateStart(r,reached)
      if(alt)reached.add(alt)
      if(reached.has(32905))for(const k of wanted){
        if(reached.has(k)||(r.weapons[k]??0)!==mode||(mode&&sharedOnly(node(k)))||!nearby(k,reached)||!unlocked(r,node(k),reached))continue
        reached.add(k);keep.add(k);changed=true
      }
      for(const id of reached){
        for(const k of node(id).links){
          if(!wanted.has(k)||reached.has(k)||(r.weapons[k]??0)!==mode) continue
          const n=node(k)
          if(n.kind==='start'||(mode&&(n.branch||sharedOnly(n))))continue
          // Unlocking the centre still requires three independent allocations.
          // After a refund the centre can connect the other two notables, but
          // only when entering through a reachable neighbour in this tree.
          if(!unlocked(r,n,reached)&&!(k===aspectOfTheSistersNode&&n.requires?.every(other=>
            reached.has(other)||wanted.has(other)&&(r.weapons[other]??0)===mode)))continue
          reached.add(k);keep.add(k);changed=true
        }
      }
    }
  }
  return subset(r,keep)
}
export function refund(r:Route,id:number){
  return prune({...r,ids:r.ids.filter(i=>i!==id)})
}
export function changeAsc(r:Route,asc:string){
  if(asc===r.asc) return r
  if(asc&&!profession(r).role.asc.some(a=>a.id===asc)) throw Error('升华不属于当前职业')
  return prune({...r,asc,ids:r.ids.filter(i=>!node(i).branch)})
}
export function changeRole(r:Route,role:string){
  return {...emptyRoute(role),budget:r.budget}
}
export function chooseEffect(r:Route,id:number,value:number){
  const n=resolve(r,id)
  if(!r.ids.includes(id)||!(n.kind==='attribute'?Object.hasOwn(attributes,value):n.options?.some(o=>o.id===value)))
    throw Error('选项无效')
  return prune({...r,choices:{...r.choices,[id]:value}})
}
export function allocate(r:Route,id:number,mode:Mode=0,attr=0,option?:number):Route{
  const n=tree.get(id)
  if(!n||n.kind==='start'||r.ids.includes(id)||!inBranch(r,n)) throw Error('无法分配该节点')
  if(mode&&sharedOnly(n))throw new WeaponTreeError(id)
  return paths(r,mode,!!n.branch).extend(id,attr,option)
}
export function appendPath(r:Route,path:number[],mode:Mode,attr:number,option?:number):Route{
  const choices={...r.choices}, weapons={...r.weapons}
  for(const k of path){
    const step=resolve(r,k)
    if(mode&&sharedOnly(step))throw new WeaponTreeError(k)
    if(mode) weapons[k]=mode
    if(step.kind==='attribute'){
      if(!Object.hasOwn(attributes,attr)) throw Error('属性选项无效')
      choices[k]=attr
    }
    if(step.options){
      const value=(k===path.at(-1)?option:undefined)??step.options[0].id
      if(!step.options.some(o=>o.id===value)) throw Error('天赋选项无效')
      choices[k]=value
    }
  }
  return {...r,ids:[...r.ids,...path],choices,weapons}
}

export function readRoute(r:Route):Route{
  function invalid():never{throw Error('天赋路线或数据版本不兼容')}
  if(!r||r.version!==treeVersion||!roles.some(c=>c.id===r.role)||
    (r.asc!==''&&!profession(r).asc)||!Number.isInteger(r.budget)||r.budget<1||r.budget>999||
    !Array.isArray(r.ids)||r.ids.length>tree.size||r.ids.length!==new Set(r.ids).size) invalid()
  const ids=new Set(r.ids)
  for(const map of [r.weapons,r.choices,r.jewels]){
    if(!map||typeof map!=='object'||Array.isArray(map)||
      Object.keys(map).some(key=>!ids.has(+key)||String(+key)!==key)) invalid()
  }
  const parents=new Set<number>()
  for(const id of ids){
    if(!tree.has(id)) invalid()
    const n=resolve(r,id)
    if(n.kind==='start'||!inBranch(r,n)) invalid()
    if(n.parent){
      if(parents.has(n.parent)) invalid()
      parents.add(n.parent)
    }
    if(id in r.weapons&&(n.branch||![1,2].includes(r.weapons[id]))) invalid()
    if(r.weapons[id]&&sharedOnly(n))throw new WeaponTreeError(id)
    if(id in r.jewels){
      const slot=r.jewels[id]
      if(n.kind!=='socket')invalid()
      if(typeof slot==='string'){
        if(slot.length>120)invalid()
      }else if(!slot||!Number.isSafeInteger(slot.item)||slot.item<0||
        slot.note!==undefined&&(typeof slot.note!=='string'||slot.note.length>120))invalid()
    }
    const choice=r.choices[id]
    if(n.kind==='attribute' ? !Number.isInteger(choice)||choice<0||choice>2 :
      n.options ? !n.options.some(o=>o.id===choice) : choice!==undefined) invalid()
  }
  const clean=prune(r)
  if(clean.ids.length!==r.ids.length){
    const broken=r.ids.find(id=>sharedOnly(node(id))&&!clean.ids.includes(id))
    if(broken!=null&&Object.keys(r.weapons).length)throw new WeaponTreeError(broken)
    invalid()
  }
  return clean
}

const flat:Record<string,string>={
  'Maximum Fire Resistance':'火焰抗性上限','Maximum Cold Resistance':'冰霜抗性上限',
  'Maximum Lightning Resistance':'闪电抗性上限','Maximum Chaos Resistance':'混沌抗性上限',
  'Maximum Elemental Resistances':'元素抗性上限','Maximum Block chance':'格挡率上限',
  'Shade Limit':'幽影上限','Maximum Darkness':'黑暗上限',
  'Strength':'力量','Dexterity':'敏捷','Intelligence':'智慧','Armour':'护甲','Evasion Rating':'闪避值','Spirit':'精魂',
  'maximum Energy Shield':'能量护盾上限','maximum Life':'生命上限','maximum Mana':'魔力上限',
  'Fire Resistance':'火焰抗性','Lightning Resistance':'闪电抗性','Cold Resistance':'冰霜抗性','Chaos Resistance':'混沌抗性'
}
const increases:Record<string,string>={
  'amount of Life Leeched':'生命偷取量','amount of Mana Leeched':'魔力偷取量',
  'Magnitude of Poison you inflict':'中毒强度','Poison Duration':'中毒持续时间','Shock Duration':'感电持续时间',
  'Mana Cost Efficiency':'魔力消耗效能','Warcry Cooldown Recovery Rate':'战吼冷却回复速度',
  'Cost Efficiency of Attacks':'攻击消耗效能','Mana Cost Efficiency of Channelling Skills':'引导消耗效能',
  'Mana Cost of Skills':'魔力消耗','Life Cost of Skills':'生命消耗','Spirit':'精魂',
  'Spirit Reservation Efficiency of Skills':'精魂保留效能',
  'Glory generation':'荣耀产生速度','Glory generation for Banner Skills':'旗帜荣耀产生速度',
  'Parried Debuff Duration':'被招架持续时间','Parried Debuff Magnitude':'被招架强度',
  'Armour, Evasion and Energy Shield from Equipped Shield':'盾牌防御',
  'Armour from Equipped Body Armour':'胸甲护甲','Evasion Rating from Equipped Body Armour':'胸甲闪避',
  'Energy Shield from Equipped Body Armour':'胸甲护盾','Energy Shield from Equipped Focus':'法器护盾',
  'Energy Shield from Equipped Helmet':'头盔护盾',
  'Magnitude of Impale':'穿刺强度','Impale Magnitude':'穿刺强度','Glory Generation':'荣耀产生速度',
  'Shade duration':'幽影持续时间',
  'maximum Energy Shield':'能量护盾上限','Evasion Rating':'闪避值','Armour':'护甲','Deflection Rating':'偏转值',
  'Attack Speed':'攻击速度','Cast Speed':'施法速度','Movement Speed':'移动速度',
  'Attack Damage':'攻击伤害','Projectile Damage':'投射物伤害','Melee Damage':'近战伤害',
  'Grenade Damage':'榴弹伤害','Bolt Speed':'弩箭速度','Grenade Area of Effect':'榴弹范围效果',
  'Crossbow Reload speed':'战弩装填速度',
  'Cooldown Recovery Rate for Grenade Skills':'榴弹冷却回复速度',
  'Physical Damage':'物理伤害','Lightning Damage':'闪电伤害','Cold Damage':'冰霜伤害',
  'Fire Damage':'火焰伤害','Elemental Damage':'元素伤害','Spell Damage':'法术伤害',
  'Chaos Damage':'混沌伤害','Damage':'伤害','Critical Hit Chance':'暴击率',
  'Damage with Plant Skills':'植物技能伤害','Damage with Shield Skills':'盾牌技能伤害','Damage with Warcries':'战吼伤害',
  'Skill Speed with Channelling Skills':'引导技能速度','Cast Speed with Cold Skills':'冰霜技能施法速度',
  'Attack and Cast Speed with Elemental Skills':'元素技能攻击与施法速度','Attack and Cast Speed with Lightning Skills':'闪电技能攻击与施法速度',
  'Elemental Damage with Attacks':'攻击元素伤害',
  'Critical Spell Damage Bonus':'法术暴击伤害加成','Warcry Speed':'战吼速度',
  'Attack Area Damage':'攻击范围伤害','Spell Area Damage':'法术范围伤害','Melee Attack Speed':'近战攻击速度',
  'Attack Physical Damage':'攻击物理伤害','Attack Cold Damage':'攻击冰霜伤害',
  'Life Recovery from Flasks':'药剂生命回复','Mana Recovery from Flasks':'药剂魔力回复',
  'Flask Charges gained':'获得的药剂充能','Life Flask Charges gained':'获得的生命药剂充能','Mana Flask Charges gained':'获得的魔力药剂充能',
  'Blind Effect':'致盲效果','Thorns damage':'荆棘伤害',
  'Totem Damage':'图腾伤害','Area of Effect of Curses':'诅咒范围效果','Hazard Area of Effect':'危害范围效果',
  'Charm Charges gained':'获得的咒符充能','Flask Effect Duration':'药剂持续时间','Charm Effect Duration':'咒符持续时间',
  'Flask Charges used':'使用的药剂充能','Charm Charges used':'使用的咒符充能',
  'Duration of Damaging Ailments on Enemies':'伤害型异常持续时间','Bleeding Duration':'流血持续时间',
  'Ignite Duration on Enemies':'点燃持续时间','Magnitude of Damaging Ailments you inflict':'伤害型异常强度',
  'Magnitude of Ailments you inflict':'异常状态强度',
  'Magnitude of Bleeding you inflict':'流血强度','Flammability Magnitude':'易燃强度',
  'Ignite Magnitude':'点燃强度','Magnitude of Shock you inflict':'感电强度',
  'Critical Damage Bonus':'暴击伤害加成','Mana Regeneration Rate':'魔力再生率',
  'maximum Mana':'魔力上限','maximum Life':'生命上限','Block chance':'格挡率',
  'Flask Life Recovery rate':'药剂生命回复速度','Critical Hit Chance for Spells':'法术暴击率',
  'Critical Damage Bonus for Attack Damage':'攻击暴击伤害加成','Critical Hit Chance for Attacks':'攻击暴击率',
  'Critical Damage Bonus for Spells':'法术暴击伤害加成','Area Damage':'范围伤害',
  'Accuracy Rating':'命中值','Stun Buildup':'眩晕积累','Stun Threshold':'晕眩阈值',
  'Rarity of Items found':'物品稀有度','Rarity of Items Dropped by Slain Enemies':'物品稀有度',
  'Stun Buildup with Melee Damage':'近战眩晕积累',
  'Electrocute Buildup':'触电积蓄','Electrocution Duration':'触电持续时间',
  'Freeze Buildup':'冻结积累','Skill Effect Duration':'技能效果持续时间','Skill Speed':'技能速度',
  'Damage with Hits against Rare and Unique Enemies':'对稀有或传奇击中伤害',
  'damage with Hits against Unique enemies':'对传奇击中伤害',
  'Attack Damage against Rare or Unique Enemies':'对稀有或传奇攻击伤害',
  'Critical Damage Bonus against Unique Enemies':'对传奇暴击伤害加成',
  'chance to inflict Ailments against Rare or Unique Enemies':'对稀有或传奇异常几率',
  'chance to inflict Ailments':'异常几率','chance to Shock':'感电几率',
  'Exposure Effect':'曝露效果','total Power counted by Warcries':'战吼计算威力',
  'Life Regeneration rate':'生命再生率','Cooldown Recovery Rate':'冷却回复速度','Area of Effect':'范围效果',
  'Area of Effect for Attacks':'攻击范围效果',
  'Strength':'力量','Dexterity':'敏捷','Intelligence':'智慧'
}
const defenceCombos:Record<string,string[]>={
  'Armour and Evasion Rating':['护甲','闪避值'],
  'Armour, Evasion and Energy Shield':['护甲','闪避值','能量护盾上限'],
  'Armour and Energy Shield':['护甲','能量护盾上限'],
  'Evasion and Energy Shield':['闪避值','能量护盾上限']
}
type WeaponContext={dual:boolean,oneHand:boolean,twoHand:boolean,shield?:boolean,main?:{category:string},off?:{category:string}}
const kindsByWeapon:Record<string,string>={Swords:'剑',Bows:'弓',Maces:'锤',Axes:'斧',Flails:'连枷',Quarterstaves:'节杖',Daggers:'匕首',Spears:'战矛',Crossbows:'战弩'}
// Giant's Blood permits a two-handed weapon and a one-handed weapon together.
// Keep "with" modifiers local to the matching weapon on mixed pairs.
function mixedModifier(line:string,w:WeaponContext){
  if(!w.dual||!w.main||!w.off||w.main.category===w.off.category)return
  const m=line.match(/^(\+?\d+)% (increased|reduced|to) (Damage|Attack Speed|Critical Hit Chance|Critical Damage Bonus|Accuracy Rating|Stun Buildup) with (.+)$/)
  if(!m)return
  const matches=(category:string)=>/^Two Handed (?:Melee )?Weapons$/.test(m[4])?category.startsWith('双手'):
    /^One Handed (?:Melee )?Weapons$/.test(m[4])?!category.startsWith('双手'):
    Object.hasOwn(kindsByWeapon,m[4])&&category.includes(kindsByWeapon[m[4]])
  const main=matches(w.main.category),off=matches(w.off.category)
  if(main===off)return
  const stat=m[2]==='to'?'额外暴击伤害加成':increases[m[3]]
  return {key:(main?'主手':'副手')+stat+'%',value:+m[1]*(m[2]==='reduced'?-1:1)}
}
function applicable(line:string,w?:WeaponContext):string{
  if(!w)return line
  const heavyMelee=w.twoHand&&!['弓','弓类','战弩','长杖'].includes(w.main?.category??'')
  const suffixes:[string,boolean][]=[
    ['while holding a Shield',!!w.shield],['with One Handed Weapons',w.oneHand],
    ['while wielding a Martial Weapon',w.oneHand||w.twoHand||['弓','弓类','战弩'].includes(w.main?.category??'')],
    ['while wielding a Quarterstaff',w.main?.category==='节杖'],
    ['while wielding a Dagger',w.main?.category==='匕首'||w.off?.category==='匕首'],
    ['with Two Handed Weapons',heavyMelee||['弓','弓类','战弩','长杖'].includes(w.main?.category??'')],
    ['while Dual Wielding',w.dual],['with One Handed Melee Weapons',w.oneHand],
    ['with Two Handed Melee Weapons',heavyMelee],['while wielding a Two Handed Melee Weapon',heavyMelee]
  ]
  for(const [type,name] of Object.entries(kindsByWeapon)){
    const match=(s?:string)=>!!s?.includes(name)
    suffixes.push(['with '+type,match(w.main?.category)&&(!w.dual||match(w.off?.category))])
  }
  for(const [condition,active] of suffixes)if(active&&line.endsWith(' '+condition)){
    const base=line.slice(0,-condition.length-1).replace(/^Attack Skills deal (\d+% increased) Damage$/,'$1 Attack Damage')
      .replace('Attack Area of Effect','Area of Effect for Attacks')
      .replace(/^(\d+% increased) Physical Damage$/,'$1 Attack Physical Damage')
      .replace(/^(\d+% more) Damage against /,'$1 Attack Damage against ')
    // Weapon-specific hit modifiers must not leak into spell hits.
    return base.replace(/^(\d+% (?:increased|reduced)) (Damage|Critical Hit Chance|Critical Damage Bonus)$/,(_,prefix,what)=>
      prefix+(what==='Damage'?' Attack Damage':what==='Critical Hit Chance'?' Critical Hit Chance for Attacks':' Critical Damage Bonus for Attack Damage'))
  }
  // Some weapon constraints precede the event or counter in the stat text.
  if(/^(\d+)% increased (Attack Speed with Swords per |Damage with Crossbows for each |(?:Melee|Projectile) Damage with Spears while )/.test(line)){
    const cut=line.search(/ (?:per |for each |while )/)
    return applicable(line.slice(0,cut),w)+line.slice(cut)
  }
  return line
}
const fixedPassives:Record<string,string>={
  'Physical Damage with Hits is Lucky':'物理幸运','Warcries Empower an additional Attack':'战吼额外强化',
  'Cannot gain Spirit from Equipment':'无法从装备获得精魂',
  'Parried Debuff lasts for an additional +1 second':'被招架减益额外持续（秒）',
  'Accuracy Rating is Doubled':'命中值翻倍','Never deal Critical Hits':'无法暴击',
  'You have no Spirit':'无精魂','You have no Mana':'无魔力','Skill Mana Costs Converted to Life Costs':'全部魔力消耗转生命',
  'Deal no Non-Fire Damage':'仅火焰伤害','You deal no Damage over Time':'无持续伤害',
  'Cannot use Charms':'无法使用咒符','Chaos Resistance is doubled':'混沌抗性翻倍',
  'Chance to Evade is Unlucky':'闪避不幸','Chance to Deflect is Lucky':'偏转幸运%','Cannot Recover Life other than from Leech':'仅生命偷取',
}
const damageNames:Record<string,string>={Physical:'物理',Fire:'火焰',Cold:'冰霜',Lightning:'闪电',Chaos:'混沌',Elemental:'元素'}
// The source is the item's own defence, before character-wide increases.
const itemGrants:Record<string,[string,number]>={
  '+2 to Armour per 1 Item Energy Shield on Equipped Boots':['每点鞋子护盾提供护甲',2],
  '+1 to Evasion Rating per 1 Item Armour on Equipped Gloves':['每点手套护甲提供闪避',1],
  '+1 to Evasion Rating per 1 Item Energy Shield on Equipped Helmet':['每点头盔护盾提供闪避',1],
  '+1 to Maximum Energy Shield per 8 Item Armour on Equipped Helmet':['每8点头盔护甲提供护盾',1],
  '+1 to Maximum Energy Shield per 12 Item Evasion on Equipped Body Armour':['每12点胸甲闪避提供护盾',1],
  '+1 to Spirit for every 8 Item Energy Shield on Equipped Body Armour':['每8点胸甲护盾提供精魂',1],
  '+1 to Spirit for every 20 Evasion Rating on Equipped Body Armour':['每20点胸甲闪避提供精魂',1],
  'Gain additional maximum Life equal to 100% of the Item Energy Shield on Equipped Body Armour':['每点胸甲护盾提供生命',1],
  '50% more Armour from Equipped Body Armour':['胸甲护甲总增%',50],
  '50% less Spirit':['精魂总增%',-50],
  'Evasion Rating from Equipped Helmet, Gloves and Boots is doubled':['头手鞋闪避总增%',100],
  'Evasion Rating from Equipped Body Armour is halved':['胸甲闪避总增%',-50]
}
export type SupportCounts={red:number,green:number,blue:number}
export function bonuses(r:Route,mode:Mode,context?:WeaponContext,colors?:SupportCounts,items?:Item[]){
  const totals=new Map<string,number>()
  const conditional:PassiveEffect[]=[]
  const scaling:{stat:string,source:string,step:number,value:number,cap?:number}[]=[]
  let recentKillDamage=0
  let ignoreArmourPenalty=false
  const extra:{id:number,lines:string[]}[]=[]
  const inactive:{id:number,line:string}[]=[]
  const trials:Trial[]=[]
  const enhanced=r.ids.includes(30115)&&active(r,30115,mode)
  let small=false
  const scale=(n:number)=>Number.isInteger(n)?Math.trunc(n*1.5):n*1.5
  const add=(key:string,amount:number)=>totals.set(key,(totals.get(key)??0)+(small?scale(amount):amount))
  for(const id of r.ids){
    if(!active(r,id,mode)||id===giantsBloodNode) continue
    const n=resolve(r,id)
    small=enhanced&&n.kind==='small'&&!n.branch
    if(n.kind==='socket'){
      const jewel=socketJewel(r.jewels[id],items)
      if(jewel){
        for(const [key,value] of jewel.values)add(key,value)
        if(jewel.unknown.length)extra.push({id,lines:jewel.unknown})
      }
      continue
    }
    if(n.kind==='attribute'){add(attributes[r.choices[id]],attributeStep);continue}
    // Restraint's life loss clause spans two lines in the tree snapshot.
    if(id===57008&&r.choices[id]===60964){
      add('每点怒火延后生命损失%',0.5)
      add('怒火效果总增%',-30)
      continue
    }
    if(colors&&id===supportMilestones.node){
      const {entries,threshold,bonus}=supportMilestones
      for(const [,key,stat] of entries)if(colors[key]>=threshold)add(stat+'%',bonus)
      continue
    }
    if(colors&&id===36728){
      add('火焰抗性上限%',Math.floor(colors.red/3))
      add('冰霜抗性上限%',Math.floor(colors.blue/3))
      add('闪电抗性上限%',Math.floor(colors.green/3))
      continue
    }
    if(colors&&id===32151){
      if(Math.min(colors.red,colors.green,colors.blue)>=5)add('元素抗性上限%',1)
      continue
    }
    const omitted:string[]=[]
    const cn=nodeText(n,r.choices[id]),en=nodeText(n,r.choices[id],true)
    if(colors&&(id===30996||id===5332)){
      const best=Math.max(colors.red,colors.green,colors.blue)
      const unique=Object.values(colors).filter(x=>x===best).length===1
      if(best&&(id===30996||unique)){
        if(colors.red===best)add(id===30996?'禁止受暴击加成':'免疫点燃',1)
        if(colors.green===best)add(id===30996?'移动施放惩罚总降%':'免疫感电%',id===30996?40:100)
        if(colors.blue===best)add(id===30996?'技能消耗总降%':'免疫冰缓',id===30996?30:1)
      }
      continue
    }
    if(id===32905&&n.en==='Entwined Realities'){
      const ids=new Set(r.ids.filter(k=>active(r,k,mode)))
      add('基石中范围可直连未点天赋',Object.keys(keystonesInRadius).filter(k=>!ids.has(+k)&&nearby(+k,ids)&&unlocked(r,node(+k),ids)).length)
      continue
    }
    if(id===5571&&n.en==='The Unseen Path'){
      add('可解锁先知天赋数量',Array.from(tree.values()).filter(t=>t.requires?.includes(id)).length)
      continue
    }
    if(id===16433&&alternateStart(r,new Set([id]))){
      add(r.choices[id]===12795?'开启女术士起点':'开启战士起点',1)
      continue
    }
    if(id===7062){conditional.push({id,name:n.name,key:'reloadedRecently',stat:'弹药免耗',value:30});continue}
    if(id===41008){add('武器命中提供附加物理%',25);continue}
    if(id===11526){add('箭矢七米暴击伤害%',50);continue}
    if(id===38570){conditional.push({id,name:n.name,key:'grenadeTypes8s',stat:'全部额外火焰',value:4});continue}
    if(id===56857){add('当前护盾提供物理护甲%',60);continue}
    if(id===16249){add('友军获得主手伤害%',25);continue}
    const event=eventTrial(id,r.choices[id],en,cn)
    if(event){
      trials.push(event);omitted.push(...event.covered!)
      const when=(key:PassiveEffect['key'],stat:string,value:number)=>conditional.push({id,name:n.name,key,stat,value})
      if(id===55958)when('enemyBloodGround','血热每秒腐化之血',2)
      if(id===55450)when('shapeshifted','伙伴攻击速度',20)
      if(id===61991)when('sprinting','免疫重晕',100)
      if(id===23557)when('overgrownTotem','图腾蔓生',1)
      if(id===36776)add('灵体幽影',1)
      if(id===29322)add('灵体穿刺',1)
      if(id===39595)add('手套免属性需求',1)
      if(id===61942)add('非召唤保留效能总降%',50)
      if(id===37688||id===27417||id===47994)when('trapOrder',id===37688?'陷阱重置顺序':id===27417?'陷阱幸运顺序':'陷阱强化顺序',1)
      if(id===33755)when('necroticPoisons','击中凋零几率',10)
      if(id===2877)add('奉献改为作用自身',1)
      if(id===39935)add('项链作用召唤生物',1)
    }
    for(const [idx,original] of en.entries()){
      if(event?.indices?.includes(idx))continue
      // Keep manual baselines available alongside the new real actor model.
      if(original.includes("Life before you")||original.endsWith('Totem Placement speed')||/^(Minions|Companions|Shades|Offerings) have \d+% increased maximum Life$/i.test(original)||/^\d+% increased Totem Life$/.test(original)){
        const sample=trialFor(id,cn[id===27096?2:idx],original)
        if(sample)trials.push(sample)
      }
      if(id===635&&idx<2&&n.options?.some(o=>o.id===r.choices[id]))continue
      if(id===15622&&idx===0&&original.startsWith('You infiltrated'))continue
      if(id===34566&&original.startsWith('Choose a culture')){add('战斗传统解锁',1);continue}
      if(original==='Bow Attacks have Culling Strike'&&context&&!context.main?.category.includes('弓')){
        inactive.push({id,line:cn[idx]??original});continue
      }
      if(original==='additional Elemental Infusion of the same type'&&en[idx-1]?.endsWith('Elemental Infusion to gain an'))continue
      const infusion=original.match(/^(\d+)% chance when collecting an Elemental Infusion to gain an$/)
      if(infusion&&en[idx+1]==='additional Elemental Infusion of the same type'){
        add('额外元素灌注几率%',+infusion[1]);continue
      }
      const boosted=original.match(/^Empowered Attacks Gain (\d+)% of (Physical )?Damage as Extra (Fire|Cold) damage$/i)
      if(boosted){
        conditional.push({id,name:n.name,key:'attackEmpowered',stat:'攻击'+(boosted[2]?'物理':'全部')+'额外'+damageNames[boosted[3]],value:+boosted[1]})
        continue
      }
      const ailment=original.match(/^Enemies (Frozen|Ignited) by you have -(\d+)% to (Cold|Fire) Resistance$/)
      if(ailment){
        conditional.push({id,name:n.name,key:ailment[1]==='Frozen'?'enemyFrozen':'enemyIgnited',stat:'敌人'+damageNames[ailment[3]]+'抗性',value:-Number(ailment[2])})
        continue
      }
      // A few stats occupy two exported lines. Only join known pairs, as
      // the CN label may itself occupy either one or two lines.
      if(original==="used a Mana Flask in the past 8 seconds"&&en[idx-1]?.endsWith(" if you've")||
        original==='your maximum number of Power Charges'&&en[idx-1]?.endsWith('instead gain up to'))continue
      if(original.endsWith(" if you've")&&en[idx+1]==='used a Mana Flask in the past 8 seconds'){
        const effect=passiveEffect(original+' '+en[idx+1],id,n.name)
        if(effect){conditional.push(effect);continue}
      }
      if(original.endsWith('instead gain up to')&&en[idx+1]==='your maximum number of Power Charges'&&
        secondaryModifier(original+' '+en[idx+1],add))continue
      if(original==='Gain 1 Rage on Melee Axe Hit'||original==='Gain 2 Rage on Melee Axe Hit'||original==='+10 to Maximum Rage while wielding an Axe'){
        const axe=(type?:string)=>type?.includes('斧')
        const max=original.startsWith('+')
        if(context&&(axe(context.main?.category)||axe(context.off?.category))){
          if(max)add('怒火上限',10)
          else if(!context.dual||axe(context.main?.category)&&axe(context.off?.category))add('近战击中获得怒火',Number(original[5]))
          else omitted.push(cn[idx]??original)
        }else inactive.push({id,line:cn[idx]??original})
        continue
      }
      if(id===30726&&original==='Select a clever trick learned in your youth'&&n.options?.some(o=>o.id===r.choices[id]))continue
      if(id===30726&&original==='Grants Skill: Blood of the Arena'){
        add('赋予斗场之血',1)
        continue
      }
      const side=context&&mixedModifier(original,context)
      if(side){add(side.key,side.value);continue}
      const line=applicable(original,context)
      const bonus=line.match(/^\+(\d+)% to Critical Damage Bonus$/)
      if(bonus){add(original.includes(' with ')?'攻击额外暴击伤害加成%':'额外暴击伤害加成%',+bonus[1]);continue}
      if(Object.hasOwn(itemGrants,line)){add(...itemGrants[line]);continue}
      const heavy=line.match(/^Gain Armour equal to (\d+)% of total Strength Requirements of Equipped Boots, Gloves and Helmet$/)
      if(heavy){add('头手鞋力量需求提供护甲%',+heavy[1]);continue}
      const frenzy=line.match(/^Skills that have consumed a Frenzy Charge Gain (\d+)% of Damage as Extra (Cold|Lightning|Fire) Damage$/)
      if(frenzy){add('消耗狂怒球额外'+damageNames[frenzy[2]]+'%',+frenzy[1]);continue}
      const extraHit=line.match(/^Gain (\d+)% of (?:(Physical|Elemental|Cold) )?Damage as Extra (Physical|Lightning|Cold|Fire|Chaos) Damage$/)
      if(extraHit){add((damageNames[extraHit[2]]??'全部')+'额外'+damageNames[extraHit[3]]+'%',+extraHit[1]);continue}
      const convert=line.match(/^(\d+)% of (Skill Mana Costs Converted to Life Costs|Spell Mana Cost Converted to Life Cost)$/)
      if(convert){add((convert[2].startsWith('Spell')?'法术':'')+'魔力消耗转生命%',+convert[1]);continue}
      const rule=colors&&supportResistance(line)
      if(colors&&rule){
        if(colors[rule.color]>=rule.threshold)add(rule.stat,rule.bonus)
        continue
      }
      // Weapon set availability and point conversion are handled by equipment and weaponTrees.
      if(n.grants===1&&line==='Grants 1 Passive Skill Point')continue
      if(id===8272&&line==='100 Passive Skill Points become Weapon Set Skill Points')continue
      if(line==='+200 to Armour for each Connected Notable Passive Skill Allocated'){
        add('护甲',200*n.links.filter(k=>r.ids.includes(k)&&active(r,k,mode)&&node(k).kind==='notable').length)
        continue
      }
      if(id===weaponMasterNode&&(line==='Gain an additional Weapon Set'||line==='Select 1 free Weapon Mastery for each Weapon Set'||
        line==='6 Passive Skill Points become Weapon Set Skill Points'))continue
      const reduction=line.match(/^(Martial Weapons|Equipment and Skill Gems) have (\d+)% reduced Attribute Requirements$/)
      if(reduction){
        add(reduction[1]==='Martial Weapons'?'战斗武器属性需求降低%':'装备与技能宝石属性需求降低%',+reduction[2])
        continue
      }
      if(line==='Deflect all Hits while in Stealth'||line==="Deflect Hits you take if you haven't Deflected Recently"){
        conditional.push({id,name:n.name,key:line.endsWith('Stealth')?'stealth':'notDeflected',stat:'必定偏转',value:100})
        continue
      }
      const heat=line.match(/^Skills consuming Heat Gain (\d+)% of Damage as Extra Fire damage$/i)
      if(heat){add('消耗热度时全部额外火焰%',+heat[1]);continue}
      const gain=line.match(/^Gain Deflection Rating equal to (\d+)% of (Evasion Rating|Armour)$/)
      if(gain){add(gain[2]==='Armour'?'护甲获得偏转%':'闪避获得偏转%',+gain[1]);continue}
      const prevent=line.match(/^Prevent ([+-]\d+)% of Damage from Deflected Hits$/)
        ??line.match(/^([+-]\d+)% to amount of Damage Prevented by Deflection$/)
      if(prevent){add('偏转阻挡%',+prevent[1]);continue}
      const applied=line.match(/^\+(\d+)% of Armour also applies to Elemental Damage$/)
      if(applied){add('护甲作用于元素%',+applied[1]);continue}
      const minion=line.match(/^Minions (?:deal|have) (\d+)% (increased|reduced) (Damage|Physical Damage|Attack and Cast Speed|Attack Speed|Area of Effect|Critical Damage Bonus|Critical Hit Chance)$/)
      if(minion){
        const stat:Record<string,string>={Damage:'伤害','Physical Damage':'物理伤害','Attack and Cast Speed':'攻击速度',
          'Attack Speed':'攻击速度','Area of Effect':'效果区域','Critical Damage Bonus':'暴击伤害加成','Critical Hit Chance':'暴击率'}
        add('召唤生物'+stat[minion[3]]+'%',+minion[1]*(minion[2]==='increased'?1:-1))
        if(minion[3]==='Attack and Cast Speed')add('召唤生物施法速度%',+minion[1]*(minion[2]==='increased'?1:-1))
        continue
      }
      const reserve=line.match(/^(\d+)% (increased|reduced) Reservation Efficiency of Minion Skills$/)
      if(reserve){add('召唤生物保留效能%',+reserve[1]*(reserve[2]==='increased'?1:-1));continue}
      const recentMinion=line.match(/^Minions deal (\d+)% increased Damage if you've Hit Recently$/)
      if(recentMinion){
        conditional.push({id,name:n.name,key:'hitRecently',stat:'召唤生物伤害',value:+recentMinion[1]})
        continue
      }
      const effect=context&&passiveEffect(line,id,n.name)
      if(effect){
        conditional.push(effect)
        if(effect.key==='recent'&&effect.stat==='伤害')recentKillDamage+=effect.value
        continue
      }
      if(line==='4% chance that if you would gain Rage on Hit, you instead gain up to your maximum Rage'){add('击中回怒时满怒几率%',4);continue}
      if(line==='Gain 1 Rage when your Hit Ignites a target'){add('击中点燃获得怒火',1);continue}
      if(line==='Gain 1 Rage on Melee Hit'){add('近战击中获得怒火',1);continue}
      if(line==='No Rage effect'){add('无怒火效果',1);continue}
      if(line==='Every Rage also grants 1% increased Fire Damage'){add('每点怒火火焰伤害%',1);continue}
      const maxRage=line.match(/^\+(\d+) to Maximum Rage$/i)
      if(maxRage){add('怒火上限',+maxRage[1]);continue}
      if(line==='100% more Maximum Rage'){add('怒火上限总增%',100);continue}
      const groundArea=line.match(/^(\d+)% more Area of Effect of Ground Surfaces you create$/)
      if(groundArea){add('地面效果区域总增%',+groundArea[1]);continue}
      if(id===42253&&bondedActive(r,mode))continue // applied to the socketed runes in summarize()
      if(Object.hasOwn(fixedPassives,line)){add(fixedPassives[line],1);continue}
      if(line==='Your Hits cannot be Evaded by Heavy Stunned Enemies'){
        conditional.push({id,name:n.name,key:'enemyHeavyStunned',stat:'必定命中',value:100})
        continue
      }
      if(line==='75% of Damage Converted to Fire Damage'){add('全部转火焰%',75);continue}
      if(line==='30% more Recovery from Flasks'){add('药剂回复总增%',30);continue}
      if(line==='50% more amount of Life Leeched'){add('生命偷取总增%',50);continue}
      if(line==='Leech Life 67% less quickly'){add('生命偷取速度总增%',-67);continue}
      const darkness=line.match(/^Skills that consume Darkness count as consuming (\d+)% increased amount of Darkness$/)
      if(darkness){add('黑暗效果%',+darkness[1]);continue}
      const channel=line.match(/^Channelling Skills deal (\d+)% increased Damage$/)
      if(channel){add('引导技能伤害%',+channel[1]);continue}
      const flask=line.match(/^(\d+)% increased Life and Mana Recovery from Flasks$/)
      if(flask){add('药剂生命回复%',+flask[1]);add('药剂魔力回复%',+flask[1]);continue}
      const charges=line.match(/^(\d+)% increased Flask and Charm Charges gained$/)
      if(charges){add('获得的药剂充能%',+charges[1]);add('获得的咒符充能%',+charges[1]);continue}
      const recover=line.match(/^Recover (\d+)% of maximum (Life|Mana|Life and Mana) (on Kill|when you use a Warcry)$/)
      if(recover){
        for(const pool of recover[2].split(' and '))add((recover[3]==='on Kill'?'击败':'战吼')+'回复'+(pool==='Life'?'生命':'魔力')+'%',+recover[1])
        continue
      }
      const scaled=line.match(/^(\d+)% increased (Damage|Spell Damage|Evasion Rating|Attack Speed|Attack Damage) per (\d+) (Strength|Intelligence|Dexterity|maximum Mana|of your lowest Attribute|Item Armour and Evasion on Equipped Shield)(?:, up to a maximum of (\d+)%)?$/)
      if(scaled){
        scaling.push({stat:increases[scaled[2]]+'%',source:flat[scaled[4]]??(scaled[4].startsWith('Item')?'盾牌护甲闪避':'最低属性'),
          step:+scaled[3],value:+scaled[1],cap:scaled[5]?+scaled[5]:undefined})
        continue
      }
      const area=line.match(/^(Spell|Slam|Warcry) Skills have (\d+)% (increased|reduced) Area of Effect$/)
      if(area){
        const kind=area[1]==='Spell'?'法术':area[1]==='Slam'?'猛击':'战吼'
        add(kind+'范围效果%',+area[2]*(area[3]==='increased'?1:-1))
        continue
      }
      const readyArea=line.match(/^Skills used while Readied have (\d+)% increased Area of Effect$/)
      if(readyArea){add('就绪范围效果%',+readyArea[1]);continue}
      const readyCrit=line.match(/^Skills used while Readied have (\d+)% increased Critical Damage Bonus$/)
      if(readyCrit){add('就绪暴击伤害加成%',+readyCrit[1]);continue}
      const readyPhys=line.match(/^Skills used while Readied Gain (\d+)% of Damage as Extra Physical Damage$/)
      if(readyPhys){add('就绪额外物理%',+readyPhys[1]);continue}
      const linked=line.match(/^Skills (?:deal|have) (\d+)% increased (Damage|Critical Hit Chance|Skill Speed) per Connected (Red|Blue|Green) Support Gem$/)
      if(linked){add(({Red:'红色',Blue:'蓝色',Green:'绿色'}[linked[3]]??'')+'辅助'+increases[linked[2]]+'%',+linked[1]);continue}
      const penetration=line.match(/^(Attack )?Damage Penetrates (\d+)% (?:of Enemy )?(Fire|Cold|Lightning|Elemental) Resistances?$/)
      if(penetration){
        const element=penetration[3]==='Elemental'?'元素':flat[penetration[3]+' Resistance'].slice(0,2)
        add((penetration[1]?'攻击':'')+element+'穿透%',+penetration[2])
        continue
      }
      const extraLightning=line.match(/^Gain (\d+)% of Physical Damage as Extra Lightning Damage against Electrocuted Enemies$/)
      if(extraLightning){add('对触电敌人物理额外闪电%',+extraLightning[1]);continue}
      const taken=line.match(/^Enemies you Electrocute have (\d+)% increased Damage taken$/)
      if(taken){add('触电承伤%',+taken[1]);continue}
      const elite=line.match(/^(\d+)% more Damage against Rare and Unique enemies$/)
      if(elite){add('对稀有或传奇伤害总增%',+elite[1]);continue}
      const exposure=line.match(/^Exposure you inflict lowers Resistances by an additional (\d+)%$/)
      if(exposure){add('额外曝露%',+exposure[1]);continue}
      if(line==='Ignore all Movement Penalties from Armour'){ignoreArmourPenalty=true;continue}
      const regen=line.match(/^Regenerate ([\d.]+)% of maximum Life per second$/)
      const fixed=line.match(/^([+-]\d+)(%?) to (.+)$/)
      const inc=line.match(/^(\d+)% (increased|reduced) (.+)$/)
      const burn=line.match(/^Ignites you inflict deal Damage (\d+)% faster$/)
      const faster=line.match(/^Damaging Ailments deal damage (\d+)% faster$/i)
      const igniteDuration=line.match(/^(\d+)% more Ignite duration$/i)
      if(burn)add('点燃加速%',+burn[1])
      else if(faster)add('伤害型异常加速%',+faster[1])
      else if(igniteDuration)add('点燃持续时间总增%',+igniteDuration[1])
      else if(line==='30% chance when you Reload a Crossbow to be immediate')add('立即装填几率%',30)
      else if(line==='Grenade Skills have +1 Cooldown Use')add('榴弹冷却使用次数',1)
      else if(regen)add('每秒再生生命上限%',+regen[1])
      else if(fixed && fixed[3]==='all Maximum Elemental Resistances')add('元素抗性上限%',+fixed[1])
      else if(fixed && Object.hasOwn(flat,fixed[3])) add(flat[fixed[3]]+fixed[2],+fixed[1])
      else if(fixed && fixed[3]==='all Attributes') for(const key of attributes) add(key,+fixed[1])
      else if(fixed && !fixed[2] && /^(Strength|Dexterity) and (Dexterity|Intelligence)$/.test(fixed[3]))
        for(const key of fixed[3].split(' and ')) add(flat[key],+fixed[1])
      else if(fixed && fixed[3]==='all Elemental Resistances') for(const key of ['火焰','闪电','冰霜']) add(key+'抗性%',+fixed[1])
      else if(inc && inc[3]==='Attributes') for(const key of attributes) add(key+'%',+inc[1]*(inc[2]==='reduced'?-1:1))
      else if(inc && Object.hasOwn(increases,inc[3])) add(increases[inc[3]]+'%',+inc[1]*(inc[2]==='reduced'?-1:1))
      else if(inc && Object.hasOwn(defenceCombos,inc[3]))
        for(const key of defenceCombos[inc[3]]) add(key+'%',+inc[1]*(inc[2]==='reduced'?-1:1))
      else if(secondaryModifier(line,add)||expandedModifier(id,n.name,original,add,conditional,context))continue
      else if(context&&line===original&&/^\d+% increased Projectile Speed while wielding a Dagger$/.test(line))
        inactive.push({id,line:cn[idx]??original})
      else if(context&&line===original&&/^\+[\d.]+ metres to Melee Strike Range with (Swords|Daggers|One Handed Weapons|Two Handed Weapons)$/.test(line))
        inactive.push({id,line:cn[idx]??original})
      else if(context&&line===original&&/^\d+% increased (?:Area of Effect|Attack Area of Effect) while wielding a (?:Two Handed Melee Weapon|Quarterstaff)$/.test(line))
        inactive.push({id,line:cn[idx]??original})
      else if(context&&line===original&&/^(?:Attack Skills deal )?\d+% (?:increased|reduced) (?:Damage|Attack Speed|Critical Hit Chance|Critical Damage Bonus|Accuracy Rating) (?:with (?:One Handed (?:Melee )?Weapons|Two Handed (?:Melee )?Weapons|Swords|Crossbows|Axes|Flails|Maces|Bows|Daggers|Spears|Quarterstaves)|while holding a Shield|while Dual Wielding)$/.test(line))
        inactive.push({id,line:cn[idx]??original})
      else{
        // Keep these in extra so main scoring and MCP never imply that an
        // isolated projection was part of the rotation.
        const sourceIndex=id===27096?[2,0,1][idx]:idx
        const aligned=cn.length===en.length||cn.length===en.length+1&&cn.at(-1)?.startsWith('需要')
        const trial=aligned?trialFor(id,cn[sourceIndex],original):undefined
        if(trial)trials.push(trial)
        omitted.push(cn[sourceIndex]??original)
      }
    }
    if(omitted.length) extra.push({id,lines:omitted})
  }
  if(enhanced)for(const e of conditional){
    const n=resolve(r,e.id)
    if(n.kind==='small'&&!n.branch){
      e.value=scale(e.value)
      if(e.cap!=null)e.cap=scale(e.cap)
    }
  }
  return {totals,extra,inactive,trials,recentKillDamage,ignoreArmourPenalty,conditional,scaling}
}
