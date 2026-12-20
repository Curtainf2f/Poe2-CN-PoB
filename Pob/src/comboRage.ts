import {clamp,mod,rageCap,type Profile} from './battleRules.ts'

// Branch on gain and full-rage rolls. Keep the time of the last successful
// gain per branch so misses neither refresh decay nor consume the hit lockout.
export function rageRegen(p:Profile){
  return Math.floor(mod(p,'近期消耗怒火%')/4)+rageCap(p)*mod(p,'怒火上限再生%')/100*
    (1+(mod(p,'魔力再生效果作用于怒火')?mod(p,'魔力再生率%')/100:0))
}
export function comboRage(initial:number,p:Profile){
  let regen=rageRegen(p)
  let cap=rageCap(p),sum=0,samples=0,gains=0
  type State={amount:number,last:number,lastHit:number,prob:number}
  let states:State[]=[{amount:clamp(initial,0,cap),last:-Infinity,lastHit:-Infinity,prob:1}]
  const start=(p:Profile)=>mod(p,'怒火不流失')?Infinity:(4+mod(p,'怒火流失延后（秒）'))/(1+mod(p,'怒火流失提前%')/100)
  let delay=start(p),interval=0.2*(1+mod(p,'怒火流失减速%')/100)
  const loss=(time:number,last:number)=>Math.max(0,Math.floor((time-Math.max(0,last)-delay+1e-8)/interval))
  const stacks=(s:State,time:number)=>Math.min(cap,Math.max(0,s.amount-loss(time,s.last)+regen*Math.max(0,time-Math.max(0,s.last))))
  const value=(time:number)=>states.reduce((v,s)=>v+s.prob*stacks(s,time),0)
  function swap(time:number,profile:Profile){
    cap=rageCap(profile)
    const held=states.map(s=>Math.min(cap,stacks(s,time)))
    regen=rageRegen(profile)
    delay=start(profile)
    interval=0.2*(1+mod(profile,'怒火流失减速%')/100)
    // A weapon swap changes future decay, never the losses already paid.
    states.forEach((s,i)=>{s.amount=held[i]+loss(time,s.last)-regen*Math.max(0,time-Math.max(0,s.last))})
  }
  function hit(time:number,profile:Profile,connected:number,ignited:number,linkedRage=0){
    const melee=mod(profile,'近战击中获得怒火')+mod(profile,'条件近战击中怒火%')+linkedRage,fire=mod(profile,'击中点燃获得怒火')
    const a=melee?clamp(connected):0,b=fire?clamp(ignited):0
    if(!cap||!(a||b))return
    // A melee ignite also landed. Sources on the same hit share one roll.
    const both=Math.min(a,b),chance=Math.max(a,b)
    const full=clamp(mod(profile,'击中回怒时满怒几率%')/100)
    const next:State[]=[],fresh=new Map<number,number>()
    for(const s of states){
      if(time-s.lastHit<0.5-1e-8){next.push(s);continue}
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
    for(const [amount,prob] of fresh)if(prob>1e-12)next.push({amount,prob,last:time,lastHit:time})
    states=next
  }
  // A warcry refreshes decay independently of the on-hit lockout.
  function gain(time:number,amount:number){
    if(!cap||amount<=0)return
    for(const s of states){
      s.amount=Math.min(cap,stacks(s,time)+amount)
      s.last=time
    }
    gains++
  }
  function spend(time:number,cost:number){
    for(const s of states){
      s.amount=Math.max(0,stacks(s,time)-cost)
      s.last=time
    }
  }
  return {value,swap,hit,gain,spend,sample(time:number){sum+=value(time);samples++},
    resetSamples(){sum=samples=gains=0},
    summary(time:number){return {average:samples?sum/samples:0,end:value(time),gains}}}
}
