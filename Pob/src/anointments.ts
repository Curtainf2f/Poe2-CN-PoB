import data from '../data/anointments.json' with {type:'json'}
import type {Passive} from './passives.ts'

// Keep stand-alone descriptions available to the effect engine and diagnostics,
// without giving them positions, paths or spendable nodes on the skill tree.
export const anointmentOnly=new Map<number,Passive>(data.extra.map(n=>[n.id,
  {...n,kind:'notable',cn:true,x:0,y:0,links:[]}]))
export const recipes=new Map(data.recipes.map(r=>[r.id,{...r,passive:r.passive??r.id}]))
export const recipeForPassive=new Map([...recipes.values()].filter(r=>!r.conflict).map(r=>[r.passive,r]))
export const ingredients=(id:number)=>recipes.get(id)!.oils.map(i=>data.materials[i]).join(' → ')

const names=new Map<string,number[]>()
const normalize=(text:string)=>text.normalize('NFKC').replace(/\s/g,'')
for(const r of recipes.values()){
  for(const key of new Set([r.name,r.alias].filter(Boolean).map(s=>normalize(s!)))){
    names.set(key,[...names.get(key)??[],r.id])
  }
}

// The CN clipboard has no hash. Only accept a manual #id if the name also
// matches, so an ambiguous translation cannot silently pick the wrong bonus.
export function matchAnointment(text:string){
  const m=normalize(text).match(/^配置:?(.+?)(?:#(\d+))?(?:\(enchant\))?$/i)
  if(!m)return
  const matches=names.get(m[1])
  if(!matches)return
  if(!m[2])return matches
  if(matches.includes(+m[2]))return [+m[2]]
}
