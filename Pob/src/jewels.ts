import {weaponSets,type Item} from './equipment.ts'
import {jewelIndex,legacyJewel,writeSlot} from './jewelStats.ts'
import {parseItem} from './parser.ts'
import {node,type Route} from './passives.ts'
import {combinedTree,type Trees} from './weaponTrees.ts'

const routes=['route','route2','route3'] as const

export function jewelPositions(route?:Route){
  const positions=new Map<number,number>()
  for(const [id,slot] of Object.entries(route?.jewels??{})){
    if(typeof slot==='object')positions.set(slot.item,+id)
  }
  return positions
}

// Apply only the socket change. Keep unsplit legacy routes, individual
// weapon paths, socket notes and the rest of the library intact.
export function changeJewel(plan:Trees,items:Item[],id:number,item?:number):Trees{
  if(node(id)?.kind!=='socket'||!combinedTree(plan).shared.ids.includes(id))
    throw Error('请先在共享天赋中点亮珠宝孔。')
  if(item!=null&&(!Number.isSafeInteger(item)||items[item]?.category!=='珠宝'))throw Error('请选择装备库中的珠宝。')
  const next:Trees={}
  for(const field of routes){
    const route=plan[field]
    if(!route?.ids.includes(id))continue
    const used=item==null?undefined:jewelPositions(route).get(item)
    const jewels={...route.jewels}
    if(used!=null&&used!==id){
      if(field!=='route3'||weaponSets(plan).includes(3))throw Error('此珠宝已镶嵌在 #'+used+'，请先拆卸。')
      writeSlot(jewels,used)
    }
    writeSlot(jewels,id,item)
    next[field]={...route,jewels}
  }
  return next
}

// Old versions copied the same explicit roll list to every weapon tree.
// Match the nth identical copy per route, sharing entries across plans.
export function restoreLegacyJewels(plans:Trees[],items:Item[]){
  const pool=new Map<string,number[]>()
  items.forEach((item,i)=>{
    if(item.category!=='珠宝'||!legacyJewel(item.raw))return
    const copies=pool.get(item.raw)??[]
    copies.push(i)
    pool.set(item.raw,copies)
  })
  for(const plan of plans){
    const shared=new Map<number,number>()
    const used=new Set<number>()
    for(const field of routes)for(const [item] of jewelPositions(plan[field]))used.add(item)
    for(const field of routes){
      const route=plan[field]
      if(!route)continue
      for(const [id,note] of Object.entries(route.jewels)){
        if(typeof note!=='string'||!legacyJewel(note))continue
        const copies=pool.get(note)??[]
        const existing=shared.get(+id)
        let item=existing!=null&&items[existing].raw===note?existing:copies.find(i=>!used.has(i))
        if(item==null){
          item=items.push(parseItem(note))-1
          copies.push(item)
          pool.set(note,copies)
        }
        // Conflicting historical rolls are kept in the library. The first
        // recorded jewel occupies this shared socket across all active sets.
        if(!shared.has(+id))shared.set(+id,item)
        used.add(item)
        delete route.jewels[+id]
      }
    }
    for(const [id,item] of shared)for(const field of routes){
      const route=plan[field]
      if(route?.ids.includes(id))writeSlot(route.jewels,id,item)
    }
  }
}

export function validateJewels(plan:Trees,items:Item[],version=10){
  let occupied=false
  const active=weaponSets(plan).map(m=>plan[routes[m-1]]).filter(r=>r!=null)
  for(const field of routes){
    const route=plan[field]
    if(!route)continue
    const used=new Set<number>()
    for(const [id,slot] of Object.entries(route.jewels)){
      const item=jewelIndex(slot)
      if(item==null)continue
      if(version<10||!route.ids.includes(+id)||node(+id)?.kind!=='socket'||items[item]?.category!=='珠宝'||used.has(item))
        throw Error('珠宝孔 #'+id+' 的装备库编号无效或重复。')
      if(active.includes(route)&&active.some(r=>jewelIndex(r.jewels[+id])!==item))
        throw Error('珠宝孔 #'+id+' 需要各武器组共享同一颗珠宝。')
      used.add(item)
      occupied=true
    }
  }
  return occupied
}

export function remapJewels(plan:Trees,lookup:(id:number)=>number|undefined):Trees{
  const changes:Trees={}
  for(const field of routes){
    const route=plan[field]
    if(!route)continue
    let jewels:Route['jewels']|undefined
    for(const [key,slot] of Object.entries(route.jewels)){
      if(typeof slot==='string')continue
      const item=lookup(slot.item)
      if(item===slot.item)continue
      jewels??={...route.jewels}
      writeSlot(jewels,+key,item)
    }
    if(jewels)changes[field]={...route,jewels}
  }
  return changes
}
