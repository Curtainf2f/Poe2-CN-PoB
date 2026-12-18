import {z} from 'zod'
import {treeFor} from '../src/weaponTrees.ts'
import {attributes,inBranch,resolve,tree,type Route} from '../src/passives.ts'
import {partsOf} from '../src/mechanics.ts'
import {planTree,routeLimit,maxRouteLimit,type TreeCandidate} from '../src/treePlanning.ts'
import {context,rotationScenario,selection} from './combat.ts'
import {numberOrName,tool} from './common.ts'
import {scenePreferences} from '../src/rating.ts'
import {checkedWeights,weightInput} from './weights.ts'

const treeInput={
  ...rotationScenario,action:z.enum(['add','cluster','refund']).optional().describe('默认 add 近期加点，cluster 规划成片的强力大点，refund 寻找退点损失最少的组合'),
  points:z.int().min(0).max(999).describe('本阶段可追加的点数，或退点时要恰好退回的点数（至少 1 点）'),
  horizon:z.int().min(1).max(999).optional().describe('仅 cluster，完整路线的新增点数上限，含本阶段，默认 30'),
  spacing:z.int().min(1).max(10).optional().describe('仅 cluster，接入组内其他目标大点的连线步数上限，默认 7'),
  core:numberOrName.optional().describe('自动加点或大点组合必须包含的普通大点，名称或编号'),
  preferCore:z.boolean().optional().describe('核心大点仅优先考虑，允许其他路线'),
  keep:z.array(numberOrName).max(999).optional().describe('退点时必须保留的已分配节点，限所选范围，建议填节点 ID'),
  nodes:z.array(numberOrName).min(1).max(10).optional().describe('独立比较的目标节点。填 ID、passive:ID 或中英文全名，省略时自动推荐'),
  goal:z.enum(['weighted','damage','defence','travel','requirements']).optional().describe('默认按输出、生存、跑图综合评分，也可选单项或穿戴需求'),
  weights:weightInput,
  sort:z.enum(['perPoint','total','notables']).optional().describe('自动推荐按每点收益或总收益排序。默认每点收益，穿戴需求默认总收益。cluster 默认 notables 按大点贡献除以完整点数排序'),
  allocation:z.enum(['shared','weapon1','weapon2','weapon3','ascendancy']).optional().describe('加点或退点范围，默认共享。武器组专用点按该组试算'),
  attribute:z.enum(['力量','敏捷','智慧']).optional().describe('沿途新增属性节点的选择'),
  choices:z.record(z.string().regex(/^[1-9]\d*$/),z.int().nonnegative()).optional().describe('节点 ID 对应的选项 ID'),
  disjoint:z.boolean().optional().describe('仅 cluster，勾选后不同组合不能共用目标大点'),
  offset:z.int().nonnegative().optional().describe('仅 cluster 或 refund，跳过前几条结果，默认 0'),
  limit:z.int().min(1).max(maxRouteLimit).optional().describe('自动推荐条数，默认 '+routeLimit)
}

// Reference entries have their base names, whereas a class can replace a
// passive's name and effect. Both names must resolve to the same numeric ID.
function nodeId(route:Route,value:number|string){
  if(typeof value==='number'||/^(?:passive:|#)?\d+$/.test(value)){
    const id=Number(String(value).replace(/^(?:passive:|#)/,''))
    if(!tree.has(id)||tree.get(id)!.kind==='start')throw Error('无效天赋编号 '+value)
    return id
  }
  const key=value.toLowerCase()
  const found=[]
  for(const original of tree.values()){
    if(original.kind==='start'||!inBranch(route,original))continue
    const n=resolve(route,original.id)
    if([n.name,n.en,original.name,original.en].some(s=>s.toLowerCase()===key))found.push(n.id)
  }
  if(found.length===1)return found[0]
  if(found.length)throw Error('天赋「'+value+'」同名，请指定节点 ID，如 '+found.slice(0,8).join('、'))
  throw Error('当前职业和升华中找不到天赋「'+value+'」，请用 pob_search 查找节点 ID')
}

function treeOptions(route:Route,args:z.infer<z.ZodObject<typeof treeInput>>){
  const {points,allocation,nodes,attribute,choices,goal,limit=routeLimit,offset=0}=args
  if(offset&&args.action!=='cluster'&&args.action!=='refund')throw Error('仅大点和退点规划可指定 offset')
  if(args.disjoint!=null&&args.action!=='cluster')throw Error('仅大点规划可指定 disjoint')
  const mode=allocation==='weapon1'?1:allocation==='weapon2'?2:allocation==='weapon3'?3:0
  const ascendancy=allocation==='ascendancy'
  if(mode&&args.mode&&mode!==args.mode)throw Error('武器组专用点需在相同武器组下试算')
  if(ascendancy&&!route.asc)throw Error('尚未选择升华')
  const targets=nodes?.map(n=>nodeId(route,n))
  const keep=args.keep?.map(n=>nodeId(route,n))
  if(targets&&new Set(targets).size!==targets.length)throw Error('目标天赋重复，请核对编号或职业替换名称')
  for(const id of targets??[]){
    const n=resolve(route,id)
    if(!!n.branch!==ascendancy||!inBranch(route,n))throw Error('天赋 #'+id+' 不属于所选分配范围，请核对 allocation 和升华')
  }
  for(const [key,option] of Object.entries(choices??{})){
    const n=resolve(route,nodeId(route,key))
    if(n.kind==='attribute'?!attributes[option]:!n.options?.some(o=>o.id===option))
      throw Error('天赋 #'+key+' 的选项无效')
  }
  const attr=attribute==='力量'?0:attribute==='敏捷'?1:attribute==='智慧'?2:undefined
  return {action:args.action,core:args.core==null?undefined:nodeId(route,args.core),preferCore:args.preferCore,keep,points,targets,goal,mode,ascendancy,attr,choices,limit:offset+limit,sort:args.sort,disjoint:args.disjoint,horizon:args.horizon,spacing:args.spacing} as const
}

export const planning=tool('比较天赋路线、推荐近期加点，用 cluster 规划长期大点组合，或寻找损失最少的退点组合。返回输出、生存、跑图、点数和未计入效果。',treeInput,args=>{
  const {library,plan,source,g,choice,c,settings,scene,saved}=selection(args)
  const selected=args.allocation==='weapon3'?3:args.allocation==='weapon2'?2:args.allocation==='weapon1'?1:plan.skills?.mode??1
  const options=treeOptions(treeFor(plan,selected),args)
  const weights=checkedWeights(scenePreferences({...library.weights,attackSkill:plan.attackSkill},scene,args.weights),plan.skills)
  const combo=args.combo?context({...args,mode:options.mode||args.mode}).start.combo:saved?.combo?.enabled?saved.combo:undefined
  const result=planTree(library,c,{...options,weights,combo},g,choice)
  const {mode,target,skill,budget,available,notes}=result
  const offset=args.offset??0,routes=result.routes.slice(offset)
  const total=result.action==='refund'?result.search.compared:result.action==='cluster'?result.search?.eligible??0:undefined
  if(g&&(!skill||skill.index!==plan.skills!.groups.indexOf(g)||skill.part!==partsOf(g.id)[choice]?.name))
    throw Error('选定技能或形态在该武器组无法计算，请检查 pob_build')
  if(!g&&!combo&&skill)notes.push('采用第一个可计算的技能组，指定 skill 可切换。')
  const removing=result.action==='refund'
  if(result.action==='add'&&!options.targets)notes.push('只比较附近可达的候选路线，跳过基石和特殊费用路线。')
  if(result.action==='cluster')notes.push('在远期上限内筛选有效核心，跳过基石和特殊费用路线。每组 2 至 5 个目标，平均每个最多 8 点，非指定核心的贡献至少达组内最高值的 10%。有限搜索，不保证全局最优。')
  function gains({route,damage,gaps,filled,...rest}:TreeCandidate['stage']){
    return {...rest,damage:damage?{from:damage.from,to:damage.to,percent:damage.percent,area:damage.area}:null,
      attributeGaps:plan.skills?gaps:null,filled:plan.skills?filled:null}
  }
  return {scene,source:{...source,mode},target:{...target,key:c.model||undefined},conditions:settings,
    skill:skill?{group:skill.index<0?null:skill.index+1,name:skill.name,part:skill.part,dps:skill.dps,area:skill.area}:null,
    action:result.action,allocation:args.allocation??'shared',goal:result.goal,weights,sort:options.targets?'manual':result.sort,points:args.points,
    core:options.core,preferCore:options.preferCore,keep:options.keep,search:result.search,
    ...(total!=null?{total,offset,hasMore:offset+routes.length<total}:{}),
    budget,available,attributeGaps:plan.skills?result.gaps:null,notes,
    routes:routes.map(({action,stage,full,scoring,...r})=>({...r,stage:gains(stage),full:r.shortfall?gains(full):undefined})),
    note:removing?'各组合独立退回指定点数，按原方案到退点后的 score 从高到低排序，负值表示损失。steps 为退点顺序，免费子选项不计点。请核对穿戴需求和未计入效果。':
      result.action==='cluster'?'每组独立试算，按完整路线排名。cluster.milestones 列出目标和到达步骤，gain 为该步相对上一步的评分增量（百分点），efficiency 为各目标增量之和除以全程点数。stage 仅计本阶段，超出时另列 full。全程收益已包含过路点，组间不可相加。':
      '各路线独立试算。普通路线按 points 规划，budget.left 仅供参考。升华共 8 点。cost 为完整点数，stage 为本阶段结果，超出本阶段另列 full。每段 perPoint 为该段 score 除以实际投入点数，免费或无法评分时为空。'}
})
