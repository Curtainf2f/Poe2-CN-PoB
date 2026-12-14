import snapshot from '../data/equipmentLibrary.json' with {type:'json'}
import {parts,special} from './affixes.ts'

export const equipmentVersion=snapshot.version
const english=(slug:string)=>decodeURIComponent(slug).replaceAll('_',' ')
export const categoryName=(s:string)=>s==='护甲'?'胸甲':s==='弓'?'弓类':s
export const levelLabel=(level:number|null)=>level===null?'未标等级':'等级 '+level
function augmentType(name:string){
  if(name.endsWith('符文'))return '符文'
  if(name.endsWith('灵核'))return '灵核'
  if(name.endsWith('雕像'))return '雕像'
  if(name.endsWith('之遗产'))return '遗产'
  return '其他增幅器'
}
const byId=new Map(special.map(s=>[s.id,s]))
export const runes=snapshot.runes.map(r=>{
  const effects=r.effects.map(({key,targets})=>{
    const m=byId.get(key)!
    const categories=[...new Set(m.pools.map(p=>categoryName(parts[p])))]
    return {key,targets,categories,text:m.text,group:m.group,kind:m.kind==='绑定词缀'?'羁绊效果':'镶嵌效果'}
  })
  return {...r,en:english(r.id),type:augmentType(r.name),effects}
})
export type Rune=typeof runes[number]
export type RuneEffect=Rune['effects'][number]
export const runeCategories=new Set(runes.flatMap(r=>r.effects.flatMap(e=>e.categories)))
export function runeEffects(r:Rune,part='',kind=''){
  return r.effects.filter(e=>(!part||e.categories.includes(part))&&(!kind||e.kind===kind))
}
export function runeSummary(r:Rune,part='',kind=''){
  const effects=runeEffects(r,part,kind||'镶嵌效果')
  const label=part?effects.map(e=>e.text).join(' · '):[...new Set(effects.flatMap(e=>e.targets))].join('、')
  return levelLabel(r.level)+' · '+label
}
export function runeSeries(r:Rune){
  const family=(id:string)=>id.replace(/^(Lesser|Greater|Perfect)_/,'')
  return runes.filter(row=>family(row.id)===family(r.id)).sort((a,b)=>(a.level??0)-(b.level??0))
}

function equipmentGroup(category:string){
  if(['手套','头盔','胸甲','鞋子'].includes(category))return '防具'
  if(['戒指','腰带','项链'].includes(category))return '首饰'
  if(category.endsWith('盾')||['箭袋','法器'].includes(category))return '副手'
  if(category.endsWith('药剂'))return '药剂'
  if(['珠宝','咒符'].includes(category))return category
  return '武器'
}
export const uniques=snapshot.uniques.map(u=>{
  const slug=u.slug??u.id
  const variant=slug==='Voices'?u.explicit[0]:undefined
  return {...u,slug,en:english(slug),group:equipmentGroup(u.category),variant}
})
export type UniqueItem=typeof uniques[number]
