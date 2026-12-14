import {z} from 'zod'
import {attributes,emptyRoute,inBranch,resolve,tree,type Route} from '../src/passives.ts'
import {partsOf} from '../src/mechanics.ts'
import {planTree,type TreeCandidate} from '../src/treePlanning.ts'
import {scenario,selection} from './combat.ts'
import {numberOrName,tool} from './common.ts'
import {checkedWeights,weightInput} from './weights.ts'

const treeInput={
  ...scenario,points:z.int().min(0).max(999).describe('本阶段可追加的点数'),
  nodes:z.array(numberOrName).min(1).max(10).optional().describe('独立比较的目标节点。填 ID、passive:ID 或中英文全名，省略时自动推荐'),
  goal:z.enum(['weighted','damage','defence','travel','requirements']).optional().describe('默认按输出、生存、跑图综合评分，也可选单项或穿戴需求'),
  weights:weightInput,
  sort:z.enum(['perPoint','total']).optional().describe('自动推荐按每点收益或总收益排序。默认每点收益，穿戴需求默认总收益'),
  allocation:z.enum(['shared','weapon1','weapon2','ascendancy']).optional().describe('新点分配范围，默认共享。武器组专用点按该组试算'),
  attribute:z.enum(['力量','敏捷','智慧']).optional().describe('沿途新增属性节点的选择'),
  choices:z.record(z.string().regex(/^[1-9]\d*$/),z.int().nonnegative()).optional().describe('节点 ID 对应的选项 ID'),
  limit:z.int().min(1).max(10).optional().describe('自动推荐条数，默认 5')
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
  const {points,allocation,nodes,attribute,choices,goal,limit}=args
  const mode=allocation==='weapon1'?1:allocation==='weapon2'?2:0
  const ascendancy=allocation==='ascendancy'
  if(mode&&args.mode&&mode!==args.mode)throw Error('武器组专用点需在相同武器组下试算')
  if(ascendancy&&!route.asc)throw Error('尚未选择升华')
  const targets=nodes?.map(n=>nodeId(route,n))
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
  return {points,targets,goal,mode,ascendancy,attr,choices,limit,sort:args.sort} as const
}

export const planning=tool('按点数预算比较天赋路线或推荐加点。返回输出、生存、跑图、点数成本、每点收益和未计入效果。',treeInput,args=>{
  const {library,plan,source,g,choice,c,settings}=selection(args)
  const options=treeOptions(plan.route??emptyRoute(),args)
  const weights=checkedWeights(args.weights,plan.skills)
  const result=planTree(library,c,{...options,weights},g,choice)
  const {mode,target,skill,budget,available,notes,routes}=result
  if(g&&(!skill||skill.index!==plan.skills!.groups.indexOf(g)||skill.part!==partsOf(g.id)[choice]?.name))
    throw Error('选定技能或形态在该武器组无法计算，请检查 pob_build')
  if(!g&&skill)notes.push('采用第一个可计算的技能组，指定 skill 可切换。')
  if(!options.targets)notes.push('只比较附近可达的候选路线，跳过基石和特殊费用路线。')
  function gains({route,damage,gaps,filled,...rest}:TreeCandidate['stage']){
    return {...rest,damage:damage?{from:damage.from,to:damage.to,percent:damage.percent}:null,
      attributeGaps:plan.skills?gaps:null,filled:plan.skills?filled:null}
  }
  return {source:{...source,mode},target:{...target,key:c.model||undefined},conditions:settings,
    skill:skill?{group:skill.index+1,name:skill.name,part:skill.part,dps:skill.dps}:null,
    allocation:args.allocation??'shared',goal:result.goal,weights,sort:options.targets?'manual':result.sort,points:args.points,
    budget,available,attributeGaps:plan.skills?result.gaps:null,notes,
    routes:routes.map(({stage,full,scoring,...r})=>({...r,stage:gains(stage),full:r.shortfall?gains(full):undefined})),
    note:'各路线独立试算。cost 为完整点数，stage 为预算内结果，超出预算另列 full。每段 perPoint 为该段 score 除以实际投入点数，免费或无法评分时为空。'}
})
