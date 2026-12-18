import {clamp,mod,rageCap,type Profile} from './battleRules.ts'

// Branch on gain and full-rage rolls. Keep the time of the last successful
// gain per branch so misses neither refresh decay nor consume the hit lockout.
export function comboRage(initial:number,p:Profile){
  let cap=rageCap(p),sum=0,samples=0,gains=0
  type State={amount:number,last:number,prob:number}
  let states:State[]=[{amount:clamp(initial,0,cap),last:-Infinity,prob:1}]
  const loss=(time:number,last:number)=>Math.max(0,Math.floor((time-Math.max(0,last)-4+1e-8)*5))
  const stacks=(s:State,time:number)=>Math.max(0,s.amount-loss(time,s.last))
  const value=(time:number)=>states.reduce((v,s)=>v+s.prob*stacks(s,time),0)
  function swap(time:number,profile:Profile){
    cap=rageCap(profile)
    for(const s of states)s.amount=Math.min(s.amount,cap+loss(time,s.last))
  }
  function hit(time:number,profile:Profile,connected:number,ignited:number){
    const melee=mod(profile,'近战击中获得怒火'),fire=mod(profile,'击中点燃获得怒火')
    const a=melee?clamp(connected):0,b=fire?clamp(ignited):0
    if(!cap||!(a||b))return
    // A melee ignite also landed. Sources on the same hit share one roll.
    const both=Math.min(a,b),chance=Math.max(a,b)
    const full=clamp(mod(profile,'击中回怒时满怒几率%')/100)
    const next:State[]=[],fresh=new Map<number,number>()
    for(const s of states){
      if(time-s.last<0.5-1e-8){next.push(s);continue}
      const current=stacks(s,time)
      const add=(amount:number,prob:number)=>{
        if(prob>0)fresh.set(amount,(fresh.get(amount)??0)+prob*s.prob)
      }
      gains+=s.prob*chance
      if(chance<1&&s.prob*(1-chance)>1e-12)next.push({...s,prob:s.prob*(1-chance)})
      add(cap,chance*full)
      add(Math.min(cap,current+melee+fire),both*(1-full))
      add(Math.min(cap,current+melee),(a-both)*(1-full))
      add(Math.min(cap,current+fire),(b-both)*(1-full))
    }
    for(const [amount,prob] of fresh)if(prob>1e-12)next.push({amount,prob,last:time})
    states=next
  }
  return {value,swap,hit,sample(time:number){sum+=value(time);samples++},
    resetSamples(){sum=samples=gains=0},
    summary(time:number){return {average:samples?sum/samples:0,end:value(time),gains}}}
}
