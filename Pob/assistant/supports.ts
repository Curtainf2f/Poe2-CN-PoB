import {z} from 'zod'
import {battle} from '../src/battle.ts'
import {character} from '../src/character.ts'
import {conflict,detach,supports} from '../src/gems.ts'
import {scenePreferences} from '../src/rating.ts'
import {gain} from '../src/monsterGains.ts'
import {weightInput} from './weights.ts'
import {context,scenario} from './combat.ts'
import {name,numberOrName,page,paging,tool} from './common.ts'

export const links=tool('基于实际技能组试加或替换一个辅助，按范围与秒伤的加权收益排序。可按名称筛选并查看冲突及未计入原因。',{
  ...scenario,weights:weightInput,skill:numberOrName,...paging,query:name.optional(),maxTier:z.int().min(1).max(5).optional(),
  replace:z.int().min(1).max(5).optional().describe('替换第几个辅助，从 1 开始。省略时尝试新增一个连接')
},args=>{
  const {summary,library,start}=context(args)
  const {g,index,sim,selected}=start.active!
  const areaWeight=scenePreferences(library.weights,summary.scene,args.weights).area
  const id=args.replace&&g.supports[args.replace-1]
  if(args.replace&&!id)throw Error('找不到要替换的辅助')
  const base=id?detach(g,id):g
  if(id&&base.supports.length!==g.supports.length-1)throw Error('移除此辅助会使其他连接失效，不能单独替换')
  if(base.supports.length===5)throw Error('已有 5 个辅助，请指定 replace')
  const query=args.query?.toLowerCase()
  const rows=[],excluded=[]
  for(const s of supports.values()){
    if(s.id===id||args.maxTier&&s.tier>args.maxTier)continue
    if(query&&![s.name,s.en,s.id].some(k=>k.toLowerCase().includes(query)))continue
    const info={key:'support:'+s.id,name:s.name,tier:s.tier}
    const reason=conflict(base,s)
    if(reason){excluded.push({...info,reason});continue}
    const next={...base,supports:[...base.supports,s.id]}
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
    rows.push({...info,dps:result.total,delta,percent,area,output,
      manaCost:phase.use.cost,manaPerSecond:phase.use.demand,depletionSeconds:phase.use.depletion,spiritLeft:spirit.left})
  }
  rows.sort((a,b)=>(b.output??-Infinity)-(a.output??-Infinity))
  const skipped:Record<string,number>={}
  for(const {reason} of excluded)skipped[reason]=(skipped[reason]??0)+1
  return {...summary,areaWeight,replacing:id?supports.get(id)!.name:null,...page(rows,args),skipped,
    excluded:query?page(excluded,args):undefined,
    note:'每次只改变一个连接，与原组比较。请核对实际孔位、宝石获取、需求和未模拟的机制。战旗部分覆盖时耗魔按光环外显示。'}
})
