import {parseStat} from './affixes.ts'
import {twoHanded,weaponTypes,type Item} from './equipment.ts'
import {categoryName,runes,runeEffects} from './equipmentLibrary.ts'
import type {Listing} from './tradeListings.ts'
import bases from '../data/filterBases.json' with {type:'json'}

export const runeChoices=['身躯','沙漠','冰川','风暴','钢铁'] as const
export type Potential={rune?:typeof runeChoices[number],level?:number,replaceRunes?:boolean}
export type Projection={item:Item,note:string}
const armour=['头盔','护甲','胸甲','鞋子','手套','盾牌','塔盾','圆盾','纹章盾','轻盾','法器']
const caster=['法杖','长杖','权杖']
export function upgradeOptions(part:string){
  const defence=armour.includes(part)
  const martial=Object.hasOwn(weaponTypes,part)
  const sockets=part==='权杖'?0:(martial&&twoHanded.includes(part))||['护甲','胸甲'].includes(part)?2:defence||martial||caster.includes(part)?1:0
  const choices=defence?['身躯','沙漠','冰川','风暴','钢铁'] as const:martial?['钢铁','风暴','沙漠','冰川'] as const:
    sockets?['钢铁'] as const:[] as const
  return {defence,martial,sockets,choices,enabled:defence||martial||caster.includes(part)}
}
const cache=new Map<string,{name:string,line:string,level:number}>()
function runeFor(part:string,name:string,level:number){
  const category=part==='盾牌'||part==='圆盾'?'塔盾':categoryName(part)
  const key=category+name+level
  if(!cache.has(key)){
    const rune=runes.filter(r=>['完美','高级','','次级'].some(prefix=>r.name===prefix+name+'符文')&&(r.level??0)<=level)
      .sort((a,b)=>(b.level??0)-(a.level??0))[0]
    const line=rune&&runeEffects(rune,category,'镶嵌效果')[0]?.text
    if(line)cache.set(key,{name:rune.name,line,level:rune.level??0})
  }
  return cache.get(key)
}

// Multiple identical socketables may be merged into a single market line.
const iron='mod:护甲、闪避和能量护盾提高#%'
const replaceable=new Set(['maximum_life','fire_resistance','cold_resistance','lightning_resistance',
  'chaos_resistance','strength','dexterity','intelligence',iron])
const defenceKeys={护甲:['ar','armour'],闪避值:['ev','evasion'],能量护盾:['es','energy_shield']} as const
// Iron runes are already in the panel. Only remove them if we can
// reconstruct the actual listed panel from its base and local rolls.
function ironPanel(item:Item,quality:number,added=0,keep=false){
  const base=bases.bases.find(b=>b.name===item.base&&categoryName(b.category)===categoryName(item.category))
  if(!base?.panel||!Object.keys(item.defences).length)return
  const stats=item.mods.filter(m=>m.type!=='rune').flatMap(m=>m.stats)
  const removed=item.mods.filter(m=>m.type==='rune').flatMap(m=>m.stats)
    .reduce((n,s)=>n+(s.statId===iron?s.value??0:0),0)
  if(!removed&&!added)return
  const defences={...item.defences}
  for(const [name,listed] of Object.entries(item.defences)){
    if(!Object.hasOwn(defenceKeys,name))return
    const [field,flat]=defenceKeys[name as keyof typeof defenceKeys]
    const original=base.panel[field]
    if(!original)return
    let amount=original,inc=0
    for(const stat of stats){
      if(stat.statId===flat)amount+=stat.value??0
      const match=stat.statId?.match(/^mod:(护甲|闪避值|能量护盾|护甲与闪避|护甲与能量护盾|闪避与能量护盾|护甲、闪避和能量护盾|护甲,闪避与能量护盾)提高#%$/)
      if(match?.[1].includes(name.replace('闪避值','闪避')))inc+=stat.value??0
    }
    const expected=amount*(100+inc+removed)*(100+(item.quality??0))/10000
    if(Math.abs(expected-listed)>1)return
    defences[name]=Math.round(amount*(100+inc+added+(keep?removed:0))*(100+quality)/10000)
  }
  return defences
}
function replacement(listing:Listing,normal:number,corrupt:boolean){
  const {item,occupied,unknownSockets}=listing
  const printed=(item.panel.插槽??item.panel.符文插槽)?.match(/s/gi)?.length
  const count=listing.socketCount??printed
  const mods=item.mods.filter(m=>m.type==='rune')
  const used=occupied??mods.length
  if(unknownSockets||/插槽绑定|无法(?:被)?替换|增幅器效果|符文效果/.test(item.raw)||
    (count!=null&&(count<used||count>6))||used>6||used<mods.length||(!mods.length&&used)||
    mods.some(m=>m.stats.length!==1||!replaceable.has(m.stats[0].statId??'')))return
  // Without occupancy data a single merged +150 life line may represent
  // two runes. Don't infer a second free socket from that line.
  if(occupied==null&&mods.length&&mods.length!==(count??normal))return
  const local=mods.some(m=>m.stats[0].statId===iron)
  const defences=local?ironPanel(item,corrupt?item.quality??0:Math.max(20,item.quality??0)):undefined
  if(local&&!defences)return
  return {used,total:corrupt?count??used:Math.max(normal,count??used),defences}
}

export function projectListing(listing:Listing,config?:Potential):Projection|undefined{
  if(!config)return
  const source=listing.item,part=source.category
  const {enabled,defence,martial,choices,sockets}=upgradeOptions(part)
  if(!enabled)return
  const corrupt=/^\s*(已腐化|被腐化|已腐败|Corrupted)\s*$/im.test(source.raw)
  const swap=defence&&config.replaceRunes
  if(/^\s*(已镜像|已复制|Mirrored)\s*$/im.test(source.raw)||corrupt&&!swap)return {item:source,note:'已腐化或镜像，按原样计算'}
  const replace=swap?replacement(listing,sockets,corrupt):undefined
  if(corrupt&&!replace?.total)return {item:source,note:'已腐化，未确认可用孔位，按原样计算'}
  const q=source.quality??0,quality=corrupt?q:Math.max(q,20),factor=(100+quality)/(100+q)
  const notes:string[]=[]
  const item={...source,quality:corrupt?source.quality:quality,properties:corrupt?[...source.properties]:source.properties.filter(s=>!/^品质\s*[:：]/.test(s)),
    defences:{...source.defences},damage:{...source.damage},mods:[...source.mods]}
  if(!corrupt)item.properties.unshift('品质 +'+quality+'%')
  else notes.push('已腐化，仅用现有孔')
  if(q<quality)notes.push('品质 '+q+'% → '+quality+'%')
  for(const [key,n] of Object.entries(source.defences))item.defences[key]=Math.round(n*factor)
  item.unmatched=source.unmatched.map(s=>s.replace(/^(符文结界\s*[:：]\s*)(\d+)/,(_,prefix,n)=>prefix+Math.round(+n*factor)))
  if(caster.includes(part)&&q<quality)notes.push('自带技能品质未折算')
  const occupied=listing.occupied??source.mods.filter(m=>m.type==='rune').length
  const free=swap?replace?.total??0:listing.unknownSockets?0:Math.max(0,sockets-occupied)
  if(swap&&!replace)notes.push('孔位或原镶嵌无法确认，跳过换符文')
  else if(listing.unknownSockets&&sockets)notes.push('孔位不明，未补符文')
  const name=choices.find(v=>v===config.rune)??choices[0]
  const rune=free&&name?runeFor(part,name,config.level??100):undefined
  let localPhys=1
  if(rune){
    const stat=parseStat(rune.line)
    if(defence&&name==='钢铁'){
      const panel=ironPanel(source,quality,(stat.value??0)*free,!swap)
      if(!panel||/增幅器效果|符文效果/.test(source.raw))return {item,note:[...notes,'无法核实防御面板，跳过钢铁符文'].join(' · ')}
      item.defences=panel
    }
    if(replace?.used){
      item.mods=item.mods.filter(m=>m.type!=='rune')
      if(replace.defences&&name!=='钢铁'){
        item.defences=replace.defences
        notes.push('已扣除原符文的局部防御')
      }
      notes.push('覆盖原镶嵌 × '+replace.used)
    }
    if(martial&&name==='钢铁'){
      const existing=source.mods.flatMap(m=>m.stats).reduce((n,s)=>n+(s.statId==='mod:物理伤害提高#%'?(s.value??0):0),0)
      localPhys=1+(stat.value??0)/(100+existing)
    }else if(martial&&stat.element&&stat.low&&stat.high){
      const old=source.damage[stat.element]
      item.damage[stat.element]={min:(old?.min??0)+stat.low.value*free,max:(old?.max??0)+stat.high.value*free,augmented:true}
    }
    for(let i=0;i<free;i++)item.mods.push({type:'rune',name:rune.name,header:rune.name,tier:null,tags:[],stats:[stat]})
    notes.push((replace?'使用 '+replace.total:'补至 '+sockets)+' 孔 · '+rune.name+' × '+free)
  }
  if(martial&&source.damage.物理){
    const d=source.damage.物理,k=factor*(1+(localPhys-1)*free)
    item.physicalDamage=item.damage.物理={...d,min:Math.round(d.min*k),max:Math.round(d.max*k)}
  }
  return {item,note:notes.join(' · ')||'已满，按原样计算'}
}
