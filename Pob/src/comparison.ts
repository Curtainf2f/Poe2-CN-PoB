import {tryEquip,slots,targets,type Gear,type Item} from './equipment.ts'
import {groups,summarize} from './totals.ts'

// Compare local weapon damage on the finished panel only. Keep non-character metrics
// separate from the totals so they can't be mistaken for main skill damage.
function itemMetrics(item?:Item){
  const metrics=new Map<string,{value:number,unit:string}>()
  const add=(label:string,value:number,unit='')=>{
    metrics.set(label,{value:(metrics.get(label)?.value??0)+value,unit})
  }
  for(const [el,d] of Object.entries(item?.damage??{})){
    add('武器'+el+'下限',d.min)
    add('武器'+el+'上限',d.max)
  }
  if(item?.criticalChance!=null)add('武器暴击率',item.criticalChance,'%')
  if(item?.attacksPerSecond!=null)add('每秒攻击次数',item.attacksPerSecond)
  for(const m of item?.mods??[]){
    if(m.type==='other') continue
    for(const s of m.stats){
      if(s.scope!=='weapon'&&s.low&&s.high){
        add(s.label+'下限',s.low.value)
        add(s.label+'上限',s.high.value)
      }
      if(s.label&&s.value!==undefined&&s.unit!=='text'&&s.unit!=='range'&&
         !['strength','intelligence','dexterity','maximum_mana','maximum_life','energy_shield','evasion','armour',
         'life_regeneration_per_second','attack_speed_increased','movement_speed_increased','life_on_kill','mana_on_kill',
         'all_attributes','all_elemental_resistances'].includes(s.statId??'')&&!s.statId?.endsWith('_resistance'))
        add(s.label,s.value,s.unit==='percent'?'%':'')
    }
  }
  return metrics
}

export function comparisons(items:Item[],gear:Gear,id:number,bonded=false,giant=false){
  const current=slots.find(slot=>gear[slot]===id)
  const before=summarize(items,gear,bonded)
  return targets(items[id],giant).map(slot=>{
    const old=gear[slot]
    const {next,blocked}=tryEquip(gear,items,slot,current===slot?undefined:id,giant)
    const after=blocked?before:summarize(items,next,bonded)
    const changes=groups.flatMap(([,keys])=>keys.flatMap(key=>{
      const from=before.totals[key], to=after.totals[key]
      const delta=Number((to-from).toFixed(6))
      return delta ? [{key,from,to,delta}] : []
    }))
    const affected=slots.filter(s=>gear[s]!==next[s])
    const panel=affected.flatMap(s=>{
      const a=itemMetrics(items[gear[s]!]),b=itemMetrics(items[next[s]!])
      return [...new Set([...a.keys(),...b.keys()])].flatMap(label=>{
        const from=a.get(label)?.value??0,to=b.get(label)?.value??0
        const unit=(a.get(label)??b.get(label))!.unit
        return from===to?[]:[{label:(affected.length>1?s+' · ':'')+label,from,to,unit,delta:Number((to-from).toFixed(6))}]
      })
    })
    const excluded=[...before.excluded,...after.excluded].filter(e=>affected.includes(e.slot))
    const action=current===slot?'卸下':old!=null?'替换':current?'移至':'装备'
    return {slot,action,next,blocked,changes,excluded,affected,panel}
  })
}
