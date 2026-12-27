import {z} from 'zod'
import {craftBatch,craftKeyword} from '../src/crafting.ts'
import {craftDate,implicitOf,materialLookup,sourceOf,startingBases,whiteCraftRaw} from '../src/craftingData.ts'
import {name,page,paging,tool} from './common.ts'
import {openSave,save} from './saves.ts'

const amount=z.number().min(0).max(1e12)
export const craft=tool('装备打造 · 按国服高级描述或装备库编号查底材、空位、下一条、精华、预兆、渎灵、合金与风险。只读离线推演，价格均为崇高石，行情另用 pob_trade。',{
  ...paging,...save,item:z.int().positive().optional(),raw:z.string().trim().min(1).max(100000).optional().describe('1 至 20 件带物等的客户端高级描述'),
  action:z.enum(['plan','routes','pool','sockets','materials','bases']).optional().describe('默认 plan。routes 查询路线，pool 是常规池，sockets 查增幅器，materials 与 bases 可单独检索材料和白底'),
  base:name.optional().describe('从白底开始时提供中文基底名和物等 level'),level:z.int().min(1).max(100).optional(),
  query:name.optional().describe('筛选材料、路线类别、词缀或排除原因'),goal:name.optional().describe('按优先级逗号分隔，如 移速,生命,混抗'),
  keep:name.optional().describe('不能损失的现有词缀名或效果关键词，逗号分隔，例如 暴击,冰抗'),
  mode:z.enum(['出售','自用']).optional(),budget:amount.optional(),sale:amount.optional().describe('原件可售 E'),alternative:amount.optional().describe('目标成品替代价 E'),
  prices:z.record(name,amount.positive()).optional().describe('材料全名到每颗 E 成本，缺价留空'),
  path:z.array(z.strictObject({material:name,id:z.int().nonnegative()})).max(6).optional().describe('只限 preview 为真的路线，用同快照返回的目标 id 假设命中，再次规划')
},args=>{
  const {action='plan',query='',item}=args
  if(action==='materials')return {date:craftDate,...page(materialLookup(query),args)}
  if(action==='bases')return page(startingBases.filter(b=>[b.category,b.name,b.en,b.kind??''].some(s=>s.toLowerCase().includes(query.toLowerCase())))
    .map(b=>({...b,implicit:implicitOf(b.name)})),args)
  if([args.raw,item,args.base].filter(Boolean).length!==1||!!args.base!==!!args.level)throw Error('请提供 raw、装备库 item 或白底 base 与 level，三选一。')
  const raw=args.raw??(args.base?whiteCraftRaw(args.base,args.level!):openSave({file:args.file,plan:args.plan}).library.items[item!-1]?.raw)
  if(!raw)throw Error('请核对装备编号。')
  const plans=craftBatch(raw,args)
  if(plans.length>1&&action!=='plan')throw Error('详情请逐件查询。')
  const contains=(...s:string[])=>s.some(t=>t.includes(query)||t.includes(craftKeyword(query)))
  const first=plans[0]
  if(action==='pool'||action==='sockets'){
    const rows=action==='pool'?first.normalRows:first.sockets
    return {source:first.source,errors:first.errors,...page(rows.filter(r=>contains(r.name,r.side,r.text,r.kind,...r.groups,...r.tags)),args)}
  }
  return {scope:'外部资料候选，非国服实测概率。成本含本步材料，试做历史成本另列。',items:plans.map(p=>{
    const {routes,excluded,sockets,normalRows,...summary}=p
    const matches=routes.filter(r=>contains(r.category,r.effect,...r.tools)||r.targets.some(t=>t.text.includes(query)))
    const list=page(matches,{offset:args.offset,limit:args.limit??(action==='routes'?8:plans.length>1?1:5)})
    const details=list.rows.map(({targets,rank,...r})=>({...r,urls:r.tools.map(sourceOf),
      targets:targets.filter(t=>!query||contains(r.category,r.effect,...r.tools,t.text)).slice(0,action==='routes'?8:2)}))
    return {...summary,routes:{...list,rows:details},excluded:excluded.filter(e=>contains(e.tool,e.reason)).slice(0,action==='routes'?30:5),
      socketOptions:sockets.length,regularTiers:normalRows.length}
  })}
})
