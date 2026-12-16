import {elements} from './affixes.ts'
import {modifiers} from './totals.ts'
import catalog from '../data/trade.json' with {type:'json'}
import {effectOf,speedId} from './tradeScoring.ts'

export const affixLabels=new Map<string,string>([
  [speedId,'攻速词条'],['maximum_life','+# 生命上限'],['movement_speed_increased','移动速度提高 #%'],
  ['critical_chance_increased','暴击率提高 #%'],['critical_chance_flat','暴击率 +#%']
])
const extra=[
  ...Object.keys(modifiers).filter(id=>id.startsWith('mod:')).map(id=>id.slice(4)),
  ...['攻击','陷阱',...elements,...elements.map(el=>el+'法术')].map(name=>'所有'+name+'技能等级 +#'),
  ...elements.flatMap(el=>['攻击','法术'].map(kind=>kind+'附加 # - # '+el+'伤害')),
  '移动速度降低 #%','冷却回复速度降低 #%','无视护甲所带来的移动速度降低效果'
]
for(const text of [...catalog.stats.map(s=>s.text),...extra]){
  const id=effectOf(text)
  if(id&&!affixLabels.has(id))affixLabels.set(id,text)
}

type Settings={attackSpeedAffix:number,affixWeights?:Record<string,number>}
export const affixWeight=(o:Settings,id:string)=>id===speedId?o.attackSpeedAffix??100:o.affixWeights?.[id]??100
export function corrections(o:Settings){
  const entries=Object.entries(o.affixWeights??{}).filter(([id,n])=>id!==speedId&&n!==100)
  if(affixWeight(o,speedId)!==100)entries.push([speedId,o.attackSpeedAffix])
  return entries
}
export function readAffixWeights(raw:unknown){
  const result:Record<string,number>={}
  if(raw&&typeof raw==='object')for(const [id,n] of Object.entries(raw)){
    if(id!==speedId&&affixLabels.has(id)&&typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=200&&n!==100)result[id]=n
  }
  return result
}
