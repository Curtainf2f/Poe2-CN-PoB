import {z} from 'zod'
import {giantsBlood,equippedIds,slots,targets} from '../src/equipment.ts'
import {combat} from '../src/mechanics.ts'
import {diagnostics} from '../src/diagnostics.ts'
import {resistanceCap} from '../src/character.ts'
import type {Assessment} from '../src/assessment.ts'
import {jewelTarget,rateJewel} from '../src/jewelRating.ts'
import {jewelIndex} from '../src/jewelStats.ts'
import {measures,rateSwap,scenePreferences,readCandidate,trials,unidentified} from '../src/rating.ts'
import {context,rotationScenario} from './combat.ts'
import {page,paging,tool} from './common.ts'
import {itemInfo,omissions} from './saves.ts'
import {checkedWeights,weightInput} from './weights.ts'

const options={
  ...rotationScenario,slot:z.enum([...slots,'珠宝']).optional(),
  weights:weightInput,
  resistGoal:z.int().min(0).max(100).optional().describe('显示四抗距此目标的缺口，默认按面板上限，仅作参考，不改变评分')
}
type Options=z.infer<z.ZodObject<typeof options>>
function prepare(args:Options){
  const {start,summary,library}=context(args,'gear')
  const {items,plan,target,before}=start
  const weights=checkedWeights(scenePreferences({...library.weights,attackSkill:plan.attackSkill},summary.scene,args.weights),before.loadout)
  const current=measures(before,before.gear,items,start,weights)
  const goal=args.resistGoal??combat.playerResistanceCap
  const savedCount=items.length
  const ordinal=(id?:number)=>id==null?null:id<savedCount?id+1:'候选'
  function gaps(p:typeof before){
    return Object.fromEntries(p.rows.filter(r=>r.name.endsWith('抗性'))
      .map(r=>[r.name,Math.max(0,(args.resistGoal??resistanceCap(p,r.name.slice(0,2)))-r.value)]))
  }
  function report(r:Assessment,after:typeof current,value:ReturnType<typeof rateSwap>,verbose:boolean,uncertain:boolean){
    const {score,speedAdjustment,affixAdjustment,verdict,output,scenes,dps,area,defence,travel,missing,lost,lethal,unavailable,losses}=value
    const rating={score,verdict:uncertain&&verdict==='推荐换上'?'需复核':verdict,
      output,scenes,dps,area,defence,travel,unavailable,losses,speedAdjustment,affixAdjustment,missing,lost:lost.map(x=>x.type),lethal:lethal.map(x=>x.type)}
    const damage=r.damage&&{from:r.damage.from,to:r.damage.to,minions:r.damage.minions,percent:r.damage.percent,area:r.damage.area,cycle:r.rotation?.cycle}
    return {rating,damage,changes:r.rows,issues:r.issues,notes:r.notes,gaps:gaps(r.after),attributeGaps:plan.skills?r.gaps:null,
      attributeShift:r.attributeShift,diagnostics:verbose?diagnostics(start,r):undefined,
      combo:verbose?r.rotation?.rows:undefined,omitted:verbose?omissions(r.after):undefined,measures:verbose?after:undefined}
  }
  function evaluate(id:number,verbose:boolean){
    if(items[id].category==='珠宝'){
      if(args.slot&&args.slot!=='珠宝')return []
      const {current,sockets,item}=jewelTarget(before.route,id)
      const holes=current!=null?[current]:sockets.length||!verbose?sockets:[undefined]
      return holes.map(hole=>{
        const {result,after,summary:{action,rating,unknown}}=rateJewel(start,weights,hole,item)
        const from=hole==null?undefined:jewelIndex(before.route.jewels[hole])
        const affected=[{slot:'珠宝',hole,from:ordinal(from),to:ordinal(item)}]
        const data=report(result,after,rating,verbose,!plan.skills||!!unknown.length||hole==null)
        if(item==null&&data.rating.verdict==='推荐换上')data.rating.verdict='推荐拆卸'
        return {slot:'珠宝',hole,action,affected,unknown,...data}
      })
    }
    return trials(start,id).filter(t=>!args.slot||args.slot===t.slot).map(t=>{
      const {slot,result:r,next,blocked}=t
      const affected=t.affected.map(s=>({slot:s,from:ordinal(before.gear[s]),to:ordinal(next[s])}))
      const base={slot,affected,blocked}
      if(!r)return {...base,rating:null}
      const after=measures(r.after,next,items,start,weights)
      const uncertain=!plan.skills||!!items[id].unmatched.length||!!items[id].unknownElements.length
      return {...base,...report(r,after,rateSwap(start,next,current,after,r,weights),verbose,uncertain)}
    })
  }
  return {items,plan,evaluate,header:{...summary,weights,resistGoal:goal,gaps:gaps(before),
    incomingHit:current.survival.hit,note:'评分为本地模型的百分比加权结果。请核对条件词缀、穿戴要求和抗性，不代表市价。'},current}
}

export const swap=tool('逐槽试穿一件装备。珠宝逐孔试算镶嵌、替换，已镶嵌时试算拆卸。item 与 raw 二选一。返回连带卸下、需求、属性、秒伤、评分与取舍。',{
  ...options,item:z.int().positive().optional().describe('装备库编号，从 1 开始'),
  raw:z.string().min(1).max(32768).optional().describe('游戏复制的一件完整装备原文')
},args=>{
  if((args.item!=null)===(args.raw!=null))throw Error('请在 item 与 raw 中选择一项')
  const {items,plan,evaluate,header,current}=prepare(args)
  if(args.raw){
    const parsed=readCandidate(args.raw)
    if(!parsed)throw Error('需要一件完整的国服装备原文')
    items.push(parsed) // This invocation owns its decoded library.
  }
  const id=(args.item??items.length)-1,item=items[id]
  if(!item)throw Error('找不到装备 #'+args.item)
  if(unidentified(item))throw Error('未鉴定装备无法评分')
  const results=evaluate(id,true)
  if(!results.length)throw Error('不支持该装备或槽位，可选 '+(item.category==='珠宝'?'珠宝':targets(item,giantsBlood(plan)).join('、')))
  return {...header,current,candidate:{...itemInfo(item,args.item?id:undefined),unmatched:item.unmatched,
    unknownElements:item.unknownElements},results}
})

export const upgrades=tool('扫描当前方案未穿戴的库存，按综合分降序列出单件正收益候选。排除需求不符、缺项和新增一击风险。',{
  ...options,...paging
},args=>{
  const {items,plan,evaluate,header}=prepare(args)
  if(!plan.skills)throw Error('方案未设置角色等级，无法筛选穿戴需求，请用 pob_swap 查看假设结果')
  const worn=equippedIds(plan)
  const skipped={unavailable:0,incomplete:0,lethal:0,noGain:0}
  const rows=[]
  for(const [id,item] of items.entries()){
    const jewel=item.category==='珠宝'
    if(worn.has(id)||args.slot&&(args.slot==='珠宝'?!jewel:!targets(item,giantsBlood(plan)).includes(args.slot)))continue
    if(unidentified(item)||!jewel&&!targets(item).length){skipped.incomplete++;continue}
    for(const result of evaluate(id,false)){
      const r=result.rating
      if(!r||result.issues.length){skipped.unavailable++;continue}
      if(r.score==null||r.missing||r.unavailable.length){skipped.incomplete++;continue}
      if(r.lethal.length){skipped.lethal++;continue}
      if(r.score<=0.005){skipped.noGain++;continue}
      rows.push({candidate:itemInfo(item,id),...result})
    }
  }
  rows.sort((a,b)=>b.rating.score!-a.rating.score!)
  return {...header,skipped,...page(rows,args),scope:'每个槽位单独试算。含有取舍或待核对词条的候选，详情用 pob_swap。'}
})
