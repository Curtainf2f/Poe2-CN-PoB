import {parseStat,type Stat} from './affixes.ts'
import type {Item} from './equipment.ts'
import {categoryName,runes,runeEffects} from './equipmentLibrary.ts'

// Only reverse a single, identifiable flat elemental roll on a finished weapon.
function flat(s:Stat){
  if(s.scope!=='weapon'||!s.element||!['火焰','冰霜','闪电'].includes(s.element)||!s.low||!s.high)return
  const min=s.low.value,max=s.high.value
  if(Number.isSafeInteger(min)&&Number.isSafeInteger(max)&&min>=0&&max>=min&&max>0)
    return {element:s.element,min,max}
}

export function elementalRunes(category:string){
  return runes.flatMap(r=>runeEffects(r,categoryName(category),'镶嵌效果')
    .filter(e=>flat(parseStat(e.text)))
    .map(e=>({name:r.name,level:r.level,line:e.text})))
    .sort((a,b)=>(a.level??0)-(b.level??0))
}

export function elementalSocket(item:Item){
  if(!item.attacksPerSecond||item.unknownElements.length||item.panel.插槽!=='S')return
  const runes=item.mods.filter(m=>m.type==='rune')
  if(runes.length>1||runes.some(m=>m.stats.length!==1)||item.unmatched.some(s=>/rune/i.test(s)))return
  const damage={...item.damage}
  const current=runes[0]?.stats[0]
  if(current){
    const old=flat(current)
    if(!old)return
    const d=damage[old.element]
    if(!d)return
    const min=d.min-old.min,max=d.max-old.max
    if(min<0||max<min)return
    if(max)damage[old.element]={...d,min,max}
    else delete damage[old.element]
  }
  return {current:current?.raw,replace(line:string):Item|undefined{
    const trial={...item,damage:{...damage},mods:item.mods.filter(m=>m.type!=='rune')}
    if(!line.trim())return trial
    const stat=parseStat(line.trim().replace(/\s*[(（]rune[)）]$/i,''))
    const next=flat(stat)
    if(!next)return
    const d=damage[next.element]
    trial.damage[next.element]={min:(d?.min??0)+next.min,max:(d?.max??0)+next.max,augmented:true}
    trial.mods.push({type:'rune',header:'',name:null,tier:null,tags:[],stats:[stat]})
    return trial
  }}
}
