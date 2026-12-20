import {z} from 'zod'
import {battle} from '../src/battle.ts'
import {character} from '../src/character.ts'
import {supportChange,supports} from '../src/gems.ts'
import {scenePreferences} from '../src/rating.ts'
import {compareSupports,supportRatings} from '../src/supportRatings.ts'
import {gain} from '../src/monsterGains.ts'
import {checkedWeights,weightInput} from './weights.ts'
import {openSave} from './saves.ts'
import {context,scenario} from './combat.ts'
import {name,numberOrName,page,paging,tool} from './common.ts'

export const links=tool('试加或替换一个辅助。推荐时用 sort=score 优先按双场景综合分提升排序，默认按指定单技能的输出排序。mode 可选 1、2、3。',{
  ...scenario,weights:weightInput,skill:numberOrName,...paging,query:name.optional(),maxTier:z.int().min(1).max(5).optional(),
  sort:z.enum(['score','output']).default('output').describe('score 按全局权重推荐，output 按所选单技能的范围与秒伤排序'),
  replace:z.int().min(1).max(5).optional().describe('替换第几个辅助，从 1 开始。省略时尝试新增一个连接')
},args=>{
  const opened=openSave(args)
  const {summary,library,start}=context(args,false,opened)
  const {g,index,sim,selected}=start.active!
  const weights=checkedWeights(scenePreferences({...library.weights,attackSkill:start.plan.attackSkill},summary.scene,args.weights),start.before.loadout)
  const areaWeight=weights.area
  const id=args.replace&&g.supports[args.replace-1]
  if(args.replace&&!id)throw Error('找不到要替换的辅助')
  const replace=args.replace==null?undefined:args.replace-1
  if(!id&&g.supports.length===5)throw Error('已有 5 个辅助，请指定 replace')
  const query=args.query?.toLowerCase()
  const accepted=[],excluded=[]
  for(const s of supports.values()){
    if(s.id===id||args.maxTier&&s.tier>args.maxTier)continue
    if(query&&![s.name,s.en,s.id].some(k=>k.toLowerCase().includes(query)))continue
    const info={key:'support:'+s.id,name:s.name,tier:s.tier}
    const {next,reason}=supportChange(g,s,replace)
    if(!next){excluded.push({...info,reason});continue}
    const groups=start.before.loadout.groups.map((other,i)=>i===index?next:other)
    const plan={...start.plan,skills:{...start.before.loadout,groups}}
    const p=character({items:library.items,plans:[plan],active:0})
    const result=battle(next,p,start.c,selected)
    const {spirit}=result.mode===p.loadout.mode?p:p.alternate(result.mode)
    const phase=result.active===1&&result.boosted?result.boosted:result.base
    const incomplete=phase?.hit.ignored.some(v=>v===s.name||v===s.name+'（部分）')
    const skip=!phase?'无法计算循环':incomplete?'该辅助效果未完整计入':
      spirit.left<0?'精魂不足':spirit.unknown||next.override!=null?'精魂保留需复核':''
    if(skip||!phase){excluded.push({...info,reason:skip});continue}
    const {delta,percent,area,output}=gain(s.name,{dps:sim.total,area:sim.area},{dps:result.total,area:result.area},areaWeight)
    accepted.push({s,row:{...info,dps:result.total,delta,percent,area,output,
      manaCost:phase.use.cost,manaPerSecond:phase.use.demand,depletionSeconds:phase.use.depletion,spiritLeft:spirit.left}})
  }
  // The requested skill identifies the socket, not the plan's output rotation.
  const base=context({...args,skill:undefined,part:undefined},'gear',opened).start
  const {candidates,notices,original}=supportRatings(base,weights,{index,replace},accepted.map(v=>v.s))
  const rows=accepted.map(({s,row})=>({...row,rating:candidates.get(s.id)}))
  rows.sort((a,b)=>(args.sort==='score'?compareSupports(a.rating,b.rating):0)||(b.output??-Infinity)-(a.output??-Infinity))
  const skipped:Record<string,number>={}
  for(const {reason} of excluded)skipped[reason]=(skipped[reason]??0)+1
  return {...summary,sort:args.sort,areaWeight,weights,notices,original,replacing:id?supports.get(id)!.name:null,...page(rows,args),skipped,
    excluded:query?page(excluded,args):undefined,
    note:'rating.score 为更换一颗辅助后的综合分变化百分比，沿用方案两套输出。dps、output 和耗魔仅针对指定单技能。请核对实际孔位、需求及未完整计入效果。战旗部分覆盖时耗魔按光环外显示。'}
})
