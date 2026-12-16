import {skills,socketed,type Link} from './gems.ts'
import {at,mechanics} from './mechanics.ts'

// Each skill shares a cooldown across its steps. Stored uses recover one at
// a time, so spending another charge never restarts the first timer.
export function comboCooldowns(){
  const pools=new Map<string,{limit:number,timers:number[]}>()
  function readyAt(id:string,now:number){
    const pool=pools.get(id)
    if(!pool)return now
    const {timers,limit}=pool
    while(timers.length&&timers[0]<=now+1e-8)timers.shift()
    return timers.length>=limit?timers[0]:now
  }
  function spend(g:Link,level:number,start:number,cooldown:number,stats?:Map<string,number>){
    if(!cooldown)return
    let pool=pools.get(g.id)
    if(!pool){
      const double=socketed(g).some(s=>mechanics[s.id].sets[0].flags.includes('support_double_number_of_cooldown_uses'))
      const extra=skills.get(g.id)?.types.includes('Grenade')?stats?.get('榴弹冷却使用次数')??0:0
      const limit=((at(mechanics[g.id].storedUses,level)||1)+extra)*(double?2:1)
      pool={limit,timers:[]}
      pools.set(g.id,pool)
    }
    readyAt(g.id,start)
    pool.timers.push((pool.timers.at(-1)??start)+cooldown)
  }
  function restoreIfEmpty(id:string,now:number){
    const left=readyAt(id,now)-now
    if(left<=0)return false
    const {timers}=pools.get(id)!
    timers.shift()
    for(let i=0;i<timers.length;i++)timers[i]-=left
    return true
  }
  return {readyAt,spend,restoreIfEmpty}
}
