import data from '../data/filterBases.json' with {type:'json'}
import {skills,socketed,type Link} from './gems.ts'
import {at,mechanics,skillValue,type StatSet} from './mechanics.ts'
import {clamp,factor,mod,type Profile} from './battleRules.ts'

export const incendiary='IncendiaryShotAmmoPlayer',rapid='RapidShotAmmoPlayer',oil='OilGrenadePlayer'
const bases=new Map(data.bases.filter(b=>b.category==='战弩'&&b.weapon?.reload).map(b=>[b.name,b.weapon!]))
export function fragments(g:Link,set:StatSet,level:number,mods?:Profile['skillStats']){
  if(!skills.get(g.id)?.tags.includes('融合')||!set.flags.includes('projectiles_can_shotgun'))return 0
  const extra=socketed(g).reduce((n,s)=>n+at(mechanics[s.id].sets[0].stats.number_of_additional_projectiles,1),0)
  return Math.max(1,Math.floor(skillValue(g,set,level,'base_number_of_projectiles',mods)+extra))
}

// The granted attack's speed multiplier (notably Rapid Shot's 550% of base)
// affects firing only. Attack speed modifiers also apply to reload speed.
export function magazine(g:Link,p:Profile,level:number,shot:number,speed:number,more:number){
  const weapon=p.hands.main!,base=bases.get(weapon.base||weapon.name)
  const panel=parseFloat(weapon.panel.装填时间)
  const local=base&&weapon.attacksPerSecond?weapon.attacksPerSecond/base.attacksPerSecond:1
  const seconds=panel>0?panel:(base?.reload??0.8)/local
  const stat=(key:string)=>skillValue(g,mechanics[g.id].sets[0],level,key,p.skillStats)
  let count=stat('base_number_of_crossbow_bolts')+mod(p,'额外装填弩箭')
  let inc=speed+mod(p,'战弩装填速度%')
  more*=factor(stat('active_skill_reload_speed_+%_final'))
  for(const s of socketed(g)){
    const value=(k:string)=>at(mechanics[s.id].sets[0].stats[k],1)
    count+=value('support_double_barrel_number_of_crossbow_bolts_+')
    inc+=value('reload_speed_+%')
    more*=factor(-value('support_double_barrel_crossbow_reload_speed_-%_final'))*
      factor(value('support_auto_shotgun_reload_speed_+%_final'))*factor(value('support_ammo_conservation_crossbow_reload_speed_+%_final'))
  }
  const capacity=Math.max(1,Math.floor(count))
  const reload=seconds*clamp(1-mod(p,'立即装填几率%')/100)/Math.max(0.01,factor(inc)*more)
  const spend=1-clamp(mod(p,'弹药免耗%')/100)
  return {capacity,reload:reload*spend,shot,rate:capacity/(capacity*shot+reload*spend),estimated:!(panel>0)&&!base}
}
type Magazine=ReturnType<typeof magazine>

// Ammunition is selected separately from firing. Grenades don't select a
// different clip. Only *deactivated* ammunition can refill in the background.
export function clips(){
  type Clip={left:number,inactive:number}
  const states=new Map<string,Clip>()
  let current:Clip|undefined
  function select(key:string,ammo:Magazine,now:number){
    let state=states.get(key)
    if(!state){
      state={left:ammo.capacity,inactive:Infinity}
      states.set(key,state)
    }
    if(current!==state){
      if(current)current.inactive=now
      if(now-state.inactive>=ammo.reload-1e-8)state.left=ammo.capacity
      current=state
    }
    return state
  }
  return {select}
}

export function heatPool(){
  let heat=0,last=-Infinity
  return (g:Link,set:StatSet,level:number,now:number,mods?:Profile['skillStats'])=>{
    const value=(key:string)=>skillValue(g,set,level,key,mods)
    if(g.id===rapid){
      const remaining=Math.max(0,heat-Math.floor(Math.max(0,now-last-4)*10))
      heat=Math.min(Math.floor(value('maximum_number_of_crossbow_heat_stacks')),remaining+1)
      last=now
    }
    const cost=value('consume_X_heat_on_skill_use')
    if(!cost)return false
    const remaining=heat-Math.floor(Math.max(0,now-last-4)*10)
    if(remaining<cost)return false
    heat=remaining-cost
    last=now
    return true
  }
}

// The initial magazine is full. Spend mana when a shot starts, credit it
// only at completion, and let regeneration continue during reloads.
export function shotWindow(ammo:Magazine,seconds:number,maxMana:number,cost:number,regen:number,limited:boolean){
  let now=0,left=ammo.capacity,mana=maxMana,reloads=0
  const times:number[]=[]
  function advance(dt:number){
    now+=dt
    mana=clamp(mana+regen*dt,0,maxMana)
  }
  while(now+ammo.shot<=seconds+1e-8){
    if(!left){
      if(now+ammo.reload>seconds+1e-8)break
      advance(ammo.reload)
      left=ammo.capacity
      reloads++
    }
    if(limited&&mana<cost){
      if(cost>maxMana||regen<=0)break
      const wait=(cost-mana)/regen
      if(now+wait>seconds)break
      advance(wait)
    }
    if(now+ammo.shot>seconds+1e-8)break
    mana=Math.max(0,mana-cost)
    advance(ammo.shot)
    times.push(now)
    left--
  }
  advance(Math.max(0,seconds-now))
  return {times,reloads,mana}
}
