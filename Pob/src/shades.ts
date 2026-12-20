import {factor,mod,type Profile} from './battleRules.ts'
import {socketed,type Link} from './gems.ts'
import {at,mechanics,qualityStat} from './mechanics.ts'

const support=(g:Link,key:string)=>socketed(g).reduce((n,s)=>n+at(mechanics[s.id].sets[0].stats[key],1),0)
export const repeatFinal=(g:Link)=>socketed(g).some(s=>mechanics[s.id].sets[0].flags.includes('repeat_last_step_of_combo_attack'))
export const nonFinalSpeed=(g:Link)=>support(g,'support_crescendo_non_final_strike_attack_speed_+%')

// Each simulation owns its own expiration queue, including weapon swaps.
export function createShades(){
  const expires:number[]=[]
  function add(g:Link,now:number,p:Profile){
    const limit=Math.max(0,3+mod(p,'幽影上限'))
    const time=6*factor(mod(p,'技能效果持续时间%')+mod(p,'幽影持续时间%')+qualityStat(g,'shade_duration_+%',p.skillStats))*
      factor(support(g,'support_more_duration_skill_effect_duration_+%_final'))
    for(let i=expires.length-1;i>=0;i--)if(expires[i]<=now+1e-8)expires.splice(i,1)
    expires.push(now+time)
    while(expires.length>limit)expires.shift()
    return expires.length
  }
  return {add}
}
