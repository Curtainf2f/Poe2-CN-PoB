import {assessPlan,baseline,gearRequirements,otherModes} from './assessment.ts'
import type {Conditions} from './battleRules.ts'
import {passiveLabels,passiveValue} from './passiveConditions.ts'
import {round} from './character.ts'
import {socketJewel} from './jewelStats.ts'
import {secondaryMetrics} from './passiveMechanics.ts'
import {evaluateTrials} from './passiveTrials.ts'
import type {Combo} from './comboSteps.ts'
import {skills,type Link} from './gems.ts'
import {partsOf} from './mechanics.ts'
import {active,appendPath,attributes,counts,node,nodeText,passiveAdjustment,paths,price,profession,prune,readRoute,refund,
  resolve,sharedOnly,sharedRule,tree,type Mode,type Route} from './passives.ts'
import {checkWeaponTrees,combinedTree,editShared,editTree,exclusiveRule,occupied,passiveBudget,pointWarnings,projectTree,sharedAsc,splitTrees,treeFor,weaponProblem} from './weaponTrees.ts'
import {copyPlan,normalizeSets,unique,type Library,type Plan} from './plans.ts'
import {measures,preferences,rate,type Preferences} from './rating.ts'
import {searchRefunds} from './treeRefund.ts'
import {branchPaths,compareRanks,type SingleValue,type BranchValue,type CrossingValue,type RankMetric} from './treeRanks.ts'

export const treeGoals={weighted:'综合收益',damage:'输出收益',defence:'生存',travel:'跑图',requirements:'装备属性需求'}
type Scoring={goal:keyof typeof treeGoals,weights:Preferences,combo?:Combo,shared?:boolean}
export const routeLimit=20, maxRouteLimit=80
export type TreeRequest={
  core?:number,preferCore?:boolean,
  action?:'add'|'refund'|'rank',keep?:number[],
  points:number,targets?:number[],goal?:keyof typeof treeGoals,
  weights?:Partial<Preferences>,sort?:'total'|RankMetric,combo?:Combo,
  mode?:Mode,ascendancy?:boolean,shared?:boolean,attr?:0|1|2,choices?:Record<number,number>,limit?:number
}

function inactiveRage(route:Route,id:number,c:Conditions,combo?:Combo){
  if(c.rageEnabled&&c.dynamicRage&&combo?.enabled)return []
  const n=resolve(route,id)
  return nodeText(n,route.choices[id]).filter((_,i)=>/gain Rage on Hit|Gain 1 Rage (when your Hit Ignites a target|on Melee Hit)$/.test(nodeText(n,route.choices[id],true)[i]??''))
}

// Single-node attribution deliberately keeps disconnected descendants active.
// A real refund uses the same connectivity and weapon-set rules as the editor.
export function nodeScorer(library:Library,c:Conditions,weights:Preferences,group?:Link,choice=0,combo?:Combo,shared?:boolean){
  const {items}=library,source=library.plans[library.active],trees=splitTrees(source)
  // A single, unmarked tree needs no split or intersection. In particular
  // isolated node trials must retain their deliberately disconnected ids.
  const singleTree=shared==null&&!source.route2&&!Object.keys(source.route?.weapons??{}).length
  const plan=singleTree?source:{...source,...trees},mode=plan.skills?.mode??1
  const combined=singleTree?undefined:combinedTree(plan)
  const map=shared?combined:undefined,r=map?.shared??treeFor(plan,mode)
  const start=baseline(items,plan,c,group,choice,mode,combo,'rounds',library)
  const base=measures(start.before,start.before.gear,items,start,weights)
  function metrics(profile:typeof start.before,{survival:s}:typeof base){
    return secondaryMetrics(profile,{hit:s.hit,taken:s.lines.find(x=>x.type==='物理')!.taken})
  }
  const beforeMetrics=new Map(metrics(start.before,base).map(m=>[m.name,m.value]))
  function evaluate(candidate:Plan){
    const result=assessPlan(start,normalizeSets(candidate))
    const next=measures(result.after,result.after.gear,items,start,weights)
    const {score,missing}=rate(base,next,result,weights)
    const [source,other]=result.after.route.ids.length<start.before.route.ids.length?[start.before,result.after]:[result.after,start.before]
    const unchanged=other.effectRoute.ids
    const omitted=source.extra.filter(e=>!unchanged.includes(e.id)).flatMap(e=>e.lines)
    for(const id of source.route.ids)if(!unchanged.includes(id))omitted.push(...inactiveRage(source.route,id,c,combo))
    const inactive=source.inactive.filter(e=>!unchanged.includes(e.id)).map(e=>e.line)
    const nextMetrics=metrics(result.after,next)
    const changes=nextMetrics.flatMap(({name,value:to,unit})=>{
      const from=beforeMetrics.get(name)??0
      return from===to?[]:[{name,from,to,unit,delta:to-from}]
    })
    const trials=evaluateTrials(source.trials.filter(e=>!unchanged.includes(e.id)),100,source).map(t=>t.entries[0].line+' · '+t.summary)
    for(const [name,from] of beforeMetrics)
      if(!nextMetrics.some(x=>x.name===name))changes.push({name,from,to:0,unit:'',delta:-from})
    return {score,missing,omitted,inactive,trials,issues:result.issues,rows:[...result.rows,...changes]}
  }
  const maps=new Map<boolean,ReturnType<typeof paths>>()
  function preview(id:number,attr:number,option?:number){
    const removing=r.ids.includes(id),branch=!!node(id).branch
    if(!removing&&!maps.has(branch))maps.set(branch,paths(r,0,branch,
      combined&&!shared?n=>!occupied(combined,mode,n.id):undefined,!shared&&!singleTree))
    const trail=removing?[]:maps.get(branch)!.to(id)
    const after=removing?refund(r,id):trail.length?appendPath(r,trail,0,attr,option):null
    const count=after?Math.abs(r.ids.length-after.ids.length):0
    const projected=after&&(map?editShared(map,after):singleTree?{route:after}:projectTree(plan,mode,after))
    const total=projected&&!weaponProblem(projected,combined,shared?undefined:mode)?evaluate({...plan,...projected}):null
    if(count===1&&total)return {single:total,total,count,removing}
    // Don't prune or validate this hypothetical tree. Shared ascendancy
    // effects must still follow the player across weapon swaps.
    function isolated(route:Route,set:number){
      if(set!==mode&&!sharedAsc(id))return route
      return removing?{...route,ids:route.ids.filter(k=>k!==id)}:appendPath(route,[id],0,attr,option)
    }
    const single=singleTree?evaluate({...plan,route:isolated(r,mode)}):
      map?evaluate({...plan,...editShared(map,isolated(r,mode),true)}):
      evaluate({...plan,route:isolated(trees.route,1),route2:isolated(trees.route2,2),
        route3:trees.route3&&isolated(trees.route3,3)})
    return {single,total,count,removing}
  }
  const cache=new Map<string,ReturnType<typeof preview>>()
  return (id:number,attr=0,option?:number)=>{
    const key=[id,attr,option].join('/')
    if(!cache.has(key))cache.set(key,preview(id,attr,option))
    return cache.get(key)!
  }
}

export function treeBudget(plan:Plan,mode:Mode,ascendancy:boolean){
  const map=combinedTree(plan),points=passiveBudget(plan,map)
  const [first,second,third]=points.sets
  const used={...counts(treeFor(map.trees,mode||plan.skills?.mode||1)),shared:points.shared,
    first:first.used,second:second.used,third:third?.used??0,total:points.total}
  const left=ascendancy?8-used.asc:mode?points.sets[mode-1]?.left??0:points.left
  return {...points,used,left:Math.max(0,left),over:ascendancy?used.asc>8:points.over}
}

function comparison(library:Library,c:Conditions,mode:Mode,{goal,weights,combo,shared}:Scoring,group?:Link,choice=0){
  const plan=library.plans[library.active],{items}=library
  const map=shared?combinedTree(plan):undefined
  const start=baseline(items,plan,c,group,choice,mode||undefined,combo,'rounds',library)
  const {before,target,active}=start
  const skill=active?{name:skills.get(active.g.id)!.name,index:active.index,
    part:partsOf(active.g.id)[active.selected]?.name,dps:active.sim.total,area:start.area}:
    start.rotation?.dps!=null?{name:'技能连招',index:-1,part:start.rotation.rows.filter(r=>r.enabled).map(r=>r.name).join(' → '),
      dps:start.rotation.dps,area:start.area}:null
  const effective=before.loadout.mode
  const gaps=gearRequirements(items,plan,before).gaps
  for(const set of otherModes(start)){
    const other=gearRequirements(items,plan,before.alternate(set)).gaps
    for(const key of attributes)gaps[key]=Math.max(gaps[key],other[key])
  }
  const base=measures(before,before.gear,items,start,weights)
  const originalCounts=counts(before.route)
  function evaluate(route:Route,cost:number,isolated=false){
    const trees=map?editShared(map,route,isolated):isolated?projectTree(plan,effective,route):editTree(plan,effective,route)
    const result=assessPlan(start,normalizeSets({...plan,...trees}))
    const {after,damage,issues,rows,notes}=result
    const next=measures(after,after.gear,items,start,weights)
    const rating=rate(base,next,result,weights)
    const {mean,limit,defence,walk,dash,blink,travel}=rating
    const missing=result.gaps
    const filled=attributes.reduce((n,key)=>n+gaps[key]-missing[key],0)
    const score={weighted:rating.score,damage:rating.output,defence,travel,requirements:filled}[goal]
    const perPoint=cost>0&&score!=null?score/cost:null
    if(goal==='weighted'&&rating.missing)notes.push('部分指标不可计算，仅按可计算项的有效权重评分。')
    const bonuses:Record<string,number>={}
    for(const key of new Set([...after.totals.keys(),...before.totals.keys()])){
      const diff=(after.totals.get(key)??0)-(before.totals.get(key)??0)
      if(diff)bonuses[key]=diff
    }
    const removing=route.ids.length<(map?.shared??before.route).ids.length
    const allocation=plan.route2&&!isolated?treeBudget({...plan,...trees},effective,false).used:counts(route)
    const [source,other]=removing?[before,after]:[after,before]
    const unchanged=new Set(other.effectRoute.ids)
    const omitted=source.extra.filter(e=>!unchanged.has(e.id))
      .flatMap(e=>e.lines.map(line=>resolve(route,e.id).name+' · '+line))
    for(const trial of source.trials)if(!unchanged.has(trial.id))
      omitted.push(resolve(source.route,trial.id).name+' · '+trial.line+'（独立试算，未直接计分）')
    for(const id of source.route.ids)if(!unchanged.has(id))
      for(const line of inactiveRage(source.route,id,c,combo))omitted.push(resolve(source.route,id).name+' · '+line+'（当前场景未启用动态回怒）')
    for(const {id} of source.extra){
      const more=c[passiveAdjustment(source.route,id)]
      if(!unchanged.has(id)&&more)bonuses['手填 #'+id+' 伤害总增%']=removing?-more:more
    }
    if(removing){
      for(const id of before.route.ids){
        if(unchanged.has(id))continue
        const n=resolve(before.route,id)
        if(n.kind==='socket'){
          const jewel=socketJewel(before.route.jewels[id],items)
          if(jewel)notes.push('已扣除珠宝「'+jewel.name+'」的已识别词条。')
          else omitted.push('珠宝插槽 #'+id+' · '+(before.route.jewels[id]||'珠宝效果未计算'))
        }
        if(n.kind==='key')notes.push('退回基石「'+n.name+'」，请核对特殊机制。')
      }
      const grants=originalCounts.granted-allocation.granted
      if(grants)notes.push('额外普通天赋点减少 '+grants+' 点。')
    }
    for(const e of source.conditional){
      if(unchanged.has(e.id))continue
      const name=(e.key==='recent'?'近期击杀':passiveLabels[e.key]+' · ')+e.stat
      const value=passiveValue(e,c),unit=e.stat==='固定护甲'?'':'%'
      if(value)bonuses[name+unit]=(bonuses[name+unit]??0)+(removing?-value:value)
      else omitted.push(name+' '+(removing?'':'+')+(removing?-e.value:e.value)+unit+'（当前条件未满足）')
    }
    if(route.ids.slice((map?.shared??before.route).ids.length).some(k=>node(k).specialCost))
      notes.push('特殊点数规则待核对，暂按每个节点 1 点。')
    return {route,counts:allocation,cost,score,perPoint,rows,damage,output:rating.output,scenes:rating.scenes,bonuses,gaps:missing,filled,
      defence:{gain:defence,mean,limit,weakest:next.survival.weakest.type},
      travel:{gain:travel,walk,dash,blink},omitted,issues,notes}
  }
  return {start,effective,skill,gaps,evaluate,travel:base.travel}
}

export function planTree(library:Library,c:Conditions,options:TreeRequest,group?:Link,choice=0){
  const {action='add',points,targets,goal='weighted',mode:requested=0,ascendancy=false,attr,choices={},limit=routeLimit}=options
  const removing=action==='refund',ranking=action==='rank'
  if(options.core!=null&&(removing||targets||ascendancy||!tree.has(options.core)||node(options.core).kind!=='notable'||node(options.core).branch))
    throw Error('核心需求仅支持自动推荐的普通天赋大点')
  const sort=removing?'total':options.sort??(ranking?'branch':goal==='requirements'?'total':'perPoint')
  const weights=preferences(options.weights)
  const shared=options.shared&&!ascendancy
  const scoring={goal,weights,combo:options.combo,shared}
  if(!Number.isInteger(points)||points<(removing?1:0)||points>999)
    throw Error(removing?'退回点数应为 1 到 999 的整数':'新增点数应为 0 到 999 的整数')
  if(removing&&(targets||attr!=null||options.choices||options.sort))throw Error('退点不支持指定加点目标、属性、选项或排序')
  if(!removing&&options.keep)throw Error('仅退点规划可指定保留节点')
  if(!ranking&&sort!=='total'&&sort!=='perPoint')throw Error('支路、两侧连通与单点排名仅适用于核心点规划')
  if(ranking&&(ascendancy||targets||options.core!=null||options.preferCore))
    throw Error('核心点规划仅比较普通树的核心和基石，不支持总收益排序')
  let source=library.plans[library.active]
  if((shared||(requested||source.skills?.mode)===3)&&!source.route2){
    source={...source,...splitTrees(source)}
    library={...library,plans:library.plans.map((p,i)=>i===library.active?source:p)}
  }
  const mode=source.route2?0:requested
  const weapon=!shared&&!ascendancy&&!!(requested||source.route2)
  if(![0,1,2,3].includes(requested)||ascendancy&&requested)throw Error('升华天赋只能共享，普通天赋请选择共享或武器组')
  if(attr!=null&&![0,1,2].includes(attr))throw Error('属性选项无效')
  const combined=combinedTree(source)
  const sharedMap=shared?combined:undefined
  const r=sharedMap?.shared??treeFor(source,requested||source.skills?.mode||1)
  if(ascendancy&&!profession(r).asc)throw Error('请先选择升华')
  const budget=treeBudget(source,shared?0:requested||(source.route2?source.skills?.mode??1:0),ascendancy)
  const {start,effective,skill,gaps,evaluate,travel}=comparison(library,c,requested,scoring,group,choice)
  const blocked=(id:number)=>weapon&&occupied(combined,effective,id)
  const {target}=start
  const notes:string[]=[]
  if(budget.conflicts.length)notes.push(...pointWarnings(budget))
  if(start.notice)notes.push(start.notice)
  const noDamage=!skill&&start.other?.dps==null
  if(noDamage)notes.push('没有可计算的输出技能，输出不参与评分。')
  else if(skill&&skill.area==null&&weights.area>0)notes.push(weights.area===100?'技能没有范围数据，无法按范围评分。':'技能没有范围数据，输出只看秒伤。')
  const noWeights=goal==='weighted'&&!weights.dps&&!weights.defence&&!weights.travel
  if(noWeights)notes.push('请至少设置一项大于 0 的评分权重。')
  if(goal==='travel'||goal==='weighted'&&weights.travel){
    if(!weights.walk&&!weights.dash&&!weights.blink)notes.push('跑图方式的权重均为 0，请在评分权重中设置。')
    if(weights.attackSkill&&!travel.chosen)notes.push('原位移组已变更，暂按通用攻速估算。')
  }
  if(!library.plans[library.active].skills)notes.push('未设置角色等级，沿用默认基础属性，暂不判断穿戴需求。')
  const common={action,goal,weights,sort,mode:effective,target:{name:target.name,level:target.level},seconds:start.rotation?.seconds??c.seconds,
    skill,gaps,checkGear:!!start.plan.skills,budget,notes}
  if(removing){
    if(budget.over)notes.push('原路线已超预算，退点后请核对剩余占用。')
    if(goal==='requirements'&&!start.plan.skills)notes.push('未设置角色等级，无法按装备属性需求规划退点。')
    const skip=noWeights||goal==='damage'&&noDamage||goal==='requirements'&&!start.plan.skills
    function protect(next:Route){
      if(!sharedMap)return !weaponProblem(projectTree(source,effective,next),combined,effective)
      if(!budget.spent)return true
      const edited=editShared(sharedMap,next)
      return sharedMap.sets.every(n=>treeFor(sharedMap.trees,n).ids.length-treeFor(edited,n).ids.length===r.ids.length-next.ids.length)
    }
    const {best,available,bounded,compared}=skip?{best:[],available:0,bounded:false,compared:0}:
      searchRefunds(r,points,mode,ascendancy,options.keep??[],evaluate,limit,notes,
        Math.min(budget.granted,Math.max(0,budget.total-budget.ordinary+budget.granted)),protect)
    const routes=best.map(({removed,view:stage},i)=>{
      let spent=0
      const steps=removed.map(id=>{
        const n=resolve(r,id),cost=price(n),choice=r.choices[id]
        spent+=cost
        return {id,name:n.name,cost,spent,choice,effects:nodeText(n,choice)}
      })
      const {cost,score,perPoint}=stage
      const id=removed.at(-1)!
      const name='退回 '+cost+' 点 · 方案 '+(i+1)
      const change=goal==='requirements'?(stage.filled?'属性缺口'+(stage.filled<0?'增加 ':'减少 ')+Math.abs(stage.filled)+' 点':'属性缺口不变'):
        treeGoals[goal]+' '+(score!>0?'+':'')+round(score!)+'%'
      const reason=(i?'':bounded?'已比较方案中损失最少 · ':'损失最少 · ')+change
      return {action,id,name,steps,cost,shortfall:0,availableSteps:steps.length,stage,full:stage,reason,score,perPoint,scoring,
        single:undefined,branch:undefined,crossing:undefined}
    })
    return {...common,action,available,routes,search:{bounded,compared}}
  }
  const available=ascendancy?Math.min(points,budget.left):points
  const map=paths(r,mode,ascendancy,n=>!blocked(n.id)&&(!ranking&&options.core==null||
    (ranking||n.kind!=='key')&&!n.specialCost&&!n.branch&&!n.parent),weapon)
  if(points>available)notes.push('升华预算仅余 '+available+' 点。')
  const manual=targets!=null
  const core=options.core!=null&&map.distance.get(options.core)!==0?options.core:undefined
  const required=core!=null&&!options.preferCore
  const unreachable=core!=null&&(map.distance.get(core)??Infinity)>available
  if(unreachable){
    notes.push('核心大点「'+resolve(r,core).name+'」超出点数预算或不可达。')
  }
  function extend(path:number[]){
    const route=appendPath(r,path,mode,attr??0)
    const remaining=attributes.map(key=>gaps[key])
    for(const k of path){
      const n=resolve(r,k)
      if(n.kind==='attribute'){
        const auto=goal==='requirements'?remaining.indexOf(Math.max(...remaining)):0
        const value=choices[k]??attr??auto
        if(![0,1,2].includes(value))throw Error('#'+k+' 属性选项无效')
        remaining[value]=Math.max(0,remaining[value]-5)
        route.choices[k]=value
      }else if(choices[k]!=null){
        if(!n.options?.some(o=>o.id===choices[k]))throw Error('#'+k+' 天赋选项无效')
        route.choices[k]=choices[k]
      }
    }
    return route
  }
  let unchanged:ReturnType<typeof evaluate>|undefined
  const local=ranking&&(sort==='branch'||sort==='crossing')?branchPaths(r,mode,weapon,blocked):undefined
  const allocatedIds=new Set(r.ids)
  const cache=new Map<string,BranchValue>()
  // Compare the two endpoints of the same change against the original build.
  // Adding missing nodes and removing owned ones separately keeps all other
  // effects active, even on a partially allocated or disconnected branch.
  function segment(entry:number,ids:number[]):BranchValue{
    const key=ids.join(',')
    const saved=cache.get(key)
    if(saved)return {...saved,entry}
    const add=ids.filter(k=>!allocatedIds.has(k)),remove=ids.filter(k=>allocatedIds.has(k))
    const plus=add.length?evaluate(extend(add),add.length,true):undefined
    const minus=remove.length?evaluate({...r,ids:r.ids.filter(k=>!remove.includes(k))},remove.length,true):undefined
    const diff=(a:number|null=0,b:number|null=0)=>a==null||b==null?null:a-b
    const score=diff(plus?.score,minus?.score)
    const result={entry,ids,score,perPoint:score==null?null:score/ids.length,
      output:diff(plus?.output,minus?.output),defence:diff(plus?.defence.gain,minus?.defence.gain),
      travel:diff(plus?.travel.gain,minus?.travel.gain),
      omitted:[...plus?.omitted??[],...minus?.omitted??[]],issues:[...plus?.issues??[],...minus?.issues??[]]}
    cache.set(key,result)
    return result
  }
  function build(id:number,path=map.to(id)){
    if(blocked(id)){
      notes.push('#'+id+' '+exclusiveRule)
      return
    }
    if(weapon&&tree.has(id)&&sharedOnly(node(id))){
      notes.push('#'+id+' '+sharedRule)
      return
    }
    if(!path.length&&!ranking){
      notes.push('#'+id+(r.ids.includes(id)?' 已点亮':!tree.has(id)?' 节点不存在':' 无法到达，请检查树、武器组和前置天赋。'))
      return
    }
    const route=extend(path)
    let spent=0
    const steps=path.map(k=>{
      const n=resolve(r,k),cost=price(n)
      spent+=cost
      const choice=route.choices[k]
      return {id:k,name:n.name,cost,spent,choice,effects:nodeText(n,choice)}
    })
    const availableSteps=steps.filter(s=>s.spent<=available).length
    const cost=spent,shortfall=Math.max(0,cost-available)
    // Already allocated and locked targets have no route to add. Their
    // isolated trials must never become a savable tree.
    const full=path.length?evaluate(route,cost):(unchanged??=evaluate(r,0))
    const stage=availableSteps===steps.length?full:
      evaluate(prefix(route,r.ids.length+availableSteps),steps[availableSteps-1]?.spent??0)
    const {score,perPoint}=stage
    const unit=goal==='requirements'?' 属性':'%'
    const reason=ranking?(cost?'完整路线需要 '+cost+' 点':r.ids.includes(id)?'已点亮':'未解锁，仅试算单点效果'):
      manual?(shortfall?'本阶段可走 '+availableSteps+' 步，还差 '+shortfall+' 点':'可在本阶段到达'):
      (goal==='requirements'?'装备缺口减少 '+stage.filled+' 点':treeGoals[goal]+' '+((score??0)>0?'+':'')+round(score??0)+'%')+
      (perPoint==null?' · 无需新增点数':' · 每点 '+(perPoint>0?'+':'')+round(perPoint)+unit)
    let single:SingleValue|undefined,branch:BranchValue|undefined,crossing:CrossingValue|undefined
    if(ranking&&sort!=='perPoint'){
      const allocated=r.ids.includes(id)
      const {score,output,defence,travel,omitted,issues}=segment(id,[id])
      const choice=allocated?r.choices[id]:choices[id]??resolve(r,id).options?.[0].id
      single={state:allocated?'allocated':cost?'available':'locked',score,output,defence,travel,omitted,issues,
        effects:nodeText(resolve(r,id),choice)}
      for(const [entry,...ids] of local?.paths.get(id)??[]){
        const trial=segment(entry,ids)
        if(!branch||(trial.score??-Infinity)>(branch.score??-Infinity))branch=trial
      }
      const link=local?.crossings.get(id)
      if(link){
        const {path,spur,bypass}=link
        const through=segment(path[0],path.slice(1,-1))
        const trial=spur.length===1?through:segment(path[0],[...through.ids,...spur.slice(1)])
        const bypassScore=!bypass?null:bypass.length===2?0:segment(path[0],bypass.slice(1,-1)).score
        const vsBypass=trial.score==null||bypassScore==null?null:trial.score-bypassScore
        const pickupScore=spur.length===1||trial.score==null||through.score==null?null:trial.score-through.score
        crossing={...trial,...link,bypassScore,vsBypass,pickupScore}
      }
    }
    return {action,id,name:resolve(r,id).name,steps,cost,shortfall,availableSteps,stage,full,reason,score,perPoint,scoring,single,branch,crossing}
  }
  type Candidate=NonNullable<ReturnType<typeof build>>
  let routes:Candidate[]=[]
  if(ranking){
    if(sort==='total')throw Error('核心点规划不支持总收益排序')
    for(const {id,kind,branch,variant} of tree.values()){
      if(branch||(kind!=='notable'&&kind!=='key')||weapon&&kind==='key'||variant&&r.choices[variant[0]]!==variant[1])continue
      if(sort==='perPoint'&&!map.distance.get(id))continue
      if(sort==='crossing'&&!local?.crossings.has(id))continue
      if(!active(r,id,mode)||blocked(id))continue
      routes.push(build(id)!)
    }
    routes.sort((a,b)=>compareRanks(a,b,sort))
    return {...common,action,available,routes,search:undefined}
  }
  if(required&&unreachable)return {...common,action,available,routes,search:undefined}
  if(manual){
    for(const id of new Set(targets)){
      const route=build(id)
      if(route)routes.push(route)
    }
  }else if(goal==='requirements'&&!Object.values(gaps).some(Boolean)){
    notes.push('当前没有已识别的装备属性缺口。')
  }else if(!noWeights&&(skill||goal!=='damage')){
    // A bounded nearby search leaves the UI responsive even with endgame budgets.
    const lead=required?map.to(core!):[]
    const from=required?paths(extend(lead),mode,ascendancy,n=>!blocked(n.id),weapon):map
    const budgetLeft=available-(required?map.distance.get(core!)!:0)
    const candidates=[...from.distance].filter(([id,cost])=>!lead.includes(id)&&cost<=budgetLeft&&node(id).kind!=='start'&&
      !r.ids.includes(id)&&!from.to(id).some(k=>node(k).kind==='key'||node(k).specialCost))
      .sort((a,b)=>a[1]-b[1]||a[0]-b[0])
    if(core!=null){
      if(required)candidates.unshift([core,0])
      else candidates.sort(([a],[b])=>Number(b===core)-Number(a===core))
    }
    const cap=256
    if(candidates.length>cap)notes.push('仅比较最近的 '+cap+' 个可达节点，远处目标可手动指定。')
    const scores=new Map<number,number>()
    for(const [id] of candidates.slice(0,cap)){
      const route=build(id,[...lead,...from.to(id)])!
      const {score}=route
      if(score==null||score<=0&&id!==core)continue
      scores.set(id,score)
      if(id!==core&&route.steps.slice(0,-1).some(s=>(scores.get(s.id)??0)>=score))continue
      routes.push(route)
    }
    // Positive free choices come first in efficiency mode, without exposing an infinite ratio.
    routes.sort((a,b)=>{
      if(core!=null&&!required){
        const priority=Number(b.full.route.ids.includes(core))-Number(a.full.route.ids.includes(core))
        if(priority)return priority
      }
      if(sort==='perPoint'&&a.perPoint!==b.perPoint){
        if(a.perPoint==null)return -1
        if(b.perPoint==null)return 1
        return b.perPoint-a.perPoint
      }
      return (b.score??0)-(a.score??0)||a.cost-b.cost||a.full.omitted.length-b.full.omitted.length||a.id-b.id
    })
    // Different travel corridors can produce identical effects. Leave room
    // for alternatives instead of filling every row with the same +5 nodes.
    const seen=new Set<string>()
    routes=routes.filter(({full})=>{
      const key=JSON.stringify([Object.entries(full.bonuses).sort(),full.omitted,full.rows,full.damage?.to])
      if(seen.has(key))return false
      seen.add(key)
      return true
    }).slice(0,limit)
    if(!routes.length)notes.push('本阶段没有找到可量化的提升，可增加点数或手动指定目标。')
  }
  return {...common,action,available,routes,search:undefined}
}
export type TreeResult=ReturnType<typeof planTree>
export type TreeCandidate=TreeResult['routes'][number]

function prefix(route:Route,length:number){
  return prune({...route,ids:route.ids.slice(0,length)})
}

export function previewStep(library:Library,c:Conditions,candidate:TreeCandidate,step:number,
  mode:Mode,group?:Link,choice=0){
  if(step===candidate.availableSteps)return candidate.stage
  if(step===candidate.steps.length)return candidate.full
  const route=candidate.full.route
  const cost=candidate.steps[step-1]?.spent??0
  const source=library.plans[library.active]
  const original=candidate.scoring.shared?combinedTree(source).shared:treeFor(source,mode||source.skills?.mode||1)
  const removed=new Set(candidate.steps.slice(0,step).map(s=>s.id))
  const partial=candidate.action==='refund'?prune({...original,ids:original.ids.filter(id=>!removed.has(id))}):
    prefix(route,route.ids.length-candidate.steps.length+step)
  return comparison(library,c,mode,candidate.scoring,group,choice)
    .evaluate(partial,cost)
}

export function copyTreePlan(library:Library,route:Route,mode:Mode,label:string,shared=false):Library{
  const source=library.plans[library.active]
  const name=unique(library.plans,source.name+' · '+label)
  const selected=mode||source.skills?.mode||1
  const next=readRoute(route)
  const copy=copyPlan(source,name)
  Object.assign(copy,shared?editShared(combinedTree(copy),next):editTree(copy,selected,next))
  checkWeaponTrees(copy)
  if(copy.skills)copy.skills.mode=selected
  return {...library,active:library.plans.length,plans:[...library.plans,normalizeSets(copy)]}
}
