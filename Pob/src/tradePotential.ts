import {parseStat} from './affixes.ts'
import {twoHanded,weaponTypes,type Item} from './equipment.ts'
import {categoryName,runes,runeEffects} from './equipmentLibrary.ts'
import type {Listing} from './tradeListings.ts'

export const runeChoices=['身躯','沙漠','冰川','风暴','钢铁'] as const
export type Potential={rune?:typeof runeChoices[number],level?:number}
export type Projection={item:Item,note:string}
const armour=['头盔','护甲','胸甲','鞋子','手套','盾牌','塔盾','圆盾','纹章盾','轻盾','法器']
const caster=['法杖','长杖','权杖']
export function upgradeOptions(part:string){
  const defence=armour.includes(part)
  const martial=Object.hasOwn(weaponTypes,part)
  const sockets=part==='权杖'?0:(martial&&twoHanded.includes(part))||['护甲','胸甲'].includes(part)?2:defence||martial||caster.includes(part)?1:0
  const choices=defence?['身躯','沙漠','冰川','风暴'] as const:martial?['钢铁','风暴','沙漠','冰川'] as const:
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

export function projectListing(listing:Listing,config?:Potential):Projection|undefined{
  if(!config)return
  const source=listing.item,part=source.category
  const {enabled,martial,choices,sockets}=upgradeOptions(part)
  if(!enabled)return
  if(/^\s*(已腐化|被腐化|已腐败|已镜像|已复制|Corrupted|Mirrored)\s*$/im.test(source.raw))return {item:source,note:'已腐化或镜像，按原样计算'}
  const q=source.quality??0,quality=Math.max(q,20),factor=(100+quality)/(100+q)
  const notes:string[]=[]
  const item={...source,quality,properties:source.properties.filter(s=>!/^品质\s*[:：]/.test(s)),
    defences:{...source.defences},damage:{...source.damage},mods:[...source.mods]}
  item.properties.unshift('品质 +'+quality+'%')
  if(q<quality)notes.push('品质 '+q+'% → '+quality+'%')
  for(const [key,n] of Object.entries(source.defences))item.defences[key]=Math.round(n*factor)
  item.unmatched=source.unmatched.map(s=>s.replace(/^(符文结界\s*[:：]\s*)(\d+)/,(_,prefix,n)=>prefix+Math.round(+n*factor)))
  if(caster.includes(part)&&q<quality)notes.push('自带技能品质未折算')
  const occupied=listing.occupied??source.mods.filter(m=>m.type==='rune').length
  const free=listing.unknownSockets?0:Math.max(0,sockets-occupied)
  if(listing.unknownSockets&&sockets)notes.push('孔位不明，未补符文')
  const name=choices.find(v=>v===config.rune)??choices[0]
  const rune=free&&name?runeFor(part,name,config.level??100):undefined
  let localPhys=1
  if(rune){
    const stat=parseStat(rune.line)
    if(martial&&name==='钢铁'){
      const existing=source.mods.flatMap(m=>m.stats).reduce((n,s)=>n+(s.statId==='mod:物理伤害提高#%'?(s.value??0):0),0)
      localPhys=1+(stat.value??0)/(100+existing)
    }else if(martial&&stat.element&&stat.low&&stat.high){
      const old=source.damage[stat.element]
      item.damage[stat.element]={min:(old?.min??0)+stat.low.value*free,max:(old?.max??0)+stat.high.value*free,augmented:true}
    }
    for(let i=0;i<free;i++)item.mods.push({type:'rune',name:rune.name,header:rune.name,tier:null,tags:[],stats:[stat]})
    notes.push('补至 '+sockets+' 孔 · '+rune.name+' × '+free)
  }
  if(martial&&source.damage.物理){
    const d=source.damage.物理,k=factor*(1+(localPhys-1)*free)
    item.physicalDamage=item.damage.物理={...d,min:Math.round(d.min*k),max:Math.round(d.max*k)}
  }
  return {item,note:notes.join(' · ')||'已满，按原样计算'}
}
