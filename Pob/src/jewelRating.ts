import {assessPlan,type baseline} from './assessment.ts'
import {trialJewel} from './character.ts'
import {itemJewel,jewelIndex,socketJewel} from './jewelStats.ts'
import {changeJewel,jewelPositions} from './jewels.ts'
import {node,type Route} from './passives.ts'
import {measures,rateItemChange,type Preferences} from './rating.ts'

type Start=ReturnType<typeof baseline>

export function socketIds(route:Route){
  return route.ids.filter(id=>node(id).kind==='socket')
}

export function jewelTarget(route:Route,index:number,chosen?:number){
  const current=jewelPositions(route).get(index)
  const sockets=socketIds(route)
  const id=current??(chosen!=null&&sockets.includes(chosen)?chosen:sockets.find(k=>jewelIndex(route.jewels[k])==null)??sockets[0])
  return {current,sockets,id,item:current==null?index:undefined}
}

// Use the real edit on a copy, preserving every other socket and the exact
// weapon trees. Only an unallocated preview uses a hypothetical empty socket.
export function rateJewel(start:Start,opts:Preferences,hole:number|undefined,item?:number){
  const {items,before,plan}=start
  const slot=hole==null?undefined:before.route.jewels[hole]
  const old=jewelIndex(slot)
  const removed=socketJewel(slot,items)
  if(item!=null?items[item]?.category!=='珠宝':!removed)throw Error('没有可试算的珠宝。')
  const incoming=item==null?undefined:itemJewel(items[item])
  const action=hole==null?'空孔试算':item==null?'拆卸':removed?'替换':'镶嵌'
  const next=hole==null?undefined:{...plan,...changeJewel(plan,items,hole,item)}
  function compare(base:Start){
    const candidate=next??{...base.plan,[trialJewel]:itemJewel(base.items[item!]).values}
    return assessPlan(base,candidate)
  }
  const result=compare(start)
  const original=measures(before,before.gear,items,start,opts)
  const after=measures(result.after,result.after.gear,items,start,opts)
  const ids=[old,item].filter((i):i is number=>i!=null)
  const rating=rateItemChange(start,original,after,result,opts,ids,compare)
  const unknown=[...new Set([...(removed?.unknown??[]),...(incoming?.unknown??[])])]
  const outputNotice=opts.dps>0&&rating.output==null?
    '输出未计分 · '+(start.notice||start.other?.notice||'当前没有可比较的输出基准，请核对武器和技能。'):undefined
  // Workers must never post the profile's alternate() function to the UI.
  const summary={action,hole,rating,unknown,issues:result.issues,outputNotice,removed:removed?.name,incoming:incoming?.name}
  return {summary,after,result}
}
export type JewelScore=ReturnType<typeof rateJewel>['summary']
