import {buffed,clamp,equipped,factor,flagStats,ids,mod,row,supplies,warcry,type Conditions,type Profile} from './battleRules.ts'
import {comboHits} from './comboHits.ts'
import {channel,resolveStep,utility,type Combo} from './comboSteps.ts'
import {previewHit} from './damage.ts'
import {skillRotation,type Stream} from './skillRotation.ts'

type Prepared=NonNullable<ReturnType<typeof skillRotation>>
type Event={start:number,end:number,round:number,index:number,label:string,mana:number,glory:number}
type Pending={time:number,index:number,streams:Stream[],profile:Profile}
const epsilon=1e-8

// Replay one clock per loadout. No skill gets its own mana pool or independent
// sustained DPS budget. Only hits completed inside the window enter the score.
export function simulateCombo(p:Profile,conditions:Conditions,combo:Combo){
  const fixed=conditions.simple
  const c={...conditions,intimidate:fixed&&conditions.intimidate,charged:0,skipCooldown:false}
  const seconds=c.seconds,groups=p.loadout.groups
  // Preserve the saved sequence and its indices, including stale utility
  // references. Fixed effects never consume an action, mana or ready stance.
  const steps=combo.steps.map(step=>({...resolveStep(groups,step),
    step:fixed&&utility(step.skill?.id)?{...step,enabled:false}:step}))
  const rows=steps.map(({name,group,step})=>({name,group:group?groups.indexOf(group)+1:null,
    enabled:step.enabled,casts:0,spins:0,empowered:0,damage:0,elapsed:0,uptime:0,skipped:0}))
  const notes=new Set<string>(),timeline:Event[]=[]
  const banner=fixed?(c.banner===2?equipped(p,ids.banner):undefined):steps.find(s=>s.step.enabled&&s.group?.id===ids.banner)?.group
  const flag=banner?flagStats(banner,p,c,1):undefined
  const manaMax=row(p,'魔力上限'),supply=supplies(p,c),regen=supply.regen+supply.mana
  let mana=manaMax,glory=!fixed&&flag?clamp(c.glory,0,flag.cost):0,now=0,wait=0,round=0,actions=0,unfinished=''
  let area=0,casts=0
  let ready=c.stance!==0,charges=0,shout=-1,cryUntil=0,error=''
  const pending:Pending[]=[]
  const hits=comboHits(p,c,(index,value)=>{rows[index].damage+=value})
  if(c.intimidate&&equipped(p,ids.cry))hits.apply(-1,'威吓',10,seconds)
  const cooldown=new Map<string,number>()
  const cache=new Map<string,{profile:Profile,action:Prepared}>()
  function finish(reason=''){
    const damage=rows.reduce((n,r)=>n+r.damage,0)
    return {error:reason,notes:[...notes],rows,timeline,actions,wait,mana,glory,damage,unfinished,
      dps:reason?null:damage/seconds,area:!reason&&casts?area/casts:null,seconds}
  }
  let position=0
  for(const {step,error,name} of steps){
    if(fixed&&utility(step.skill?.id))continue
    position++
    if(step.enabled&&error)return finish('第 '+position+' 步「'+name+'」'+error)
  }
  if(!steps.some(({step,group})=>step.enabled&&group&&!utility(group.id)&&step.every===1))
    return finish('请至少设置一个每轮使用的输出技能。')
  if(conditions.charged)notes.add('连招暂未计入埋藏之刃的持续电击。')
  if(flag&&p.spirit.left<0)notes.add('精魂不足，战旗未生效。')
  function strike(index:number,streams:Stream[],profile:Profile){
    const result=hits.strike(index,streams,profile)
    if(!fixed&&flag)glory=Math.min(flag.cost,glory+flag.gain*result.hits)
    return result.connected
  }
  function advance(end:number){
    while(pending.length&&pending[0].time<=end){
      const tick=pending.shift()!
      hits.advance(tick.time)
      strike(tick.index,tick.streams,tick.profile)
    }
    hits.advance(end)
    mana=clamp(mana+regen*(end-now),0,manaMax)
    now=end
  }
  function prepare(index:number){
    const {step,group:g}=steps[index]
    if(!g)return
    const aura=fixed?!!flag&&p.spirit.left>=0:hits.has('战旗'),more=hits.strongest('伤害总增'),speed=hits.strongest('攻击速度提高')
    const key=[index,ready,aura,more,speed].join('/')
    const cached=cache.get(key)
    if(cached)return cached
    const profile=buffed(p,c,aura?flag:undefined)
    if(speed)profile.skillStats.set('攻击速度%',mod(profile,'攻击速度%')+speed)
    if(more)profile.skillStats.set('伤害总增%',(factor(mod(profile,'伤害总增%'))*factor(more)-1)*100)
    const settings={...c,stance:ready?1:0,hold:step.hold,frenzy:step.frenzy}
    const action=skillRotation(g,profile,settings,0,true)
    if(!action||(!action.cry&&!action.hit.panelRate)){
      error=rows[index].name+' · '+(previewHit(g,profile)?.reason||'无法计算施放时间或伤害，请调整此步骤。')
      return
    }
    if(action.hit.ignored.length)notes.add(rows[index].name+' · 辅助未完整计入 '+action.hit.ignored.join('、'))
    if(step.frenzy)notes.add('假设每次勾选消耗狂怒球的动作均有球可用。')
    const result={profile,action}
    cache.set(key,result)
    return result
  }

  loop:while(now<seconds-epsilon){
    round++
    for(const [i,{step,group:g,name}] of steps.entries()){
      if(!step.enabled||(round-1)%step.every)continue
      const r=rows[i],id=g?.id,cry=id===ids.cry,plant=id===ids.banner
      const times=g&&!utility(id)?step.repeat:1
      for(let n=0;n<times;n++){
        if(now>=seconds-epsilon)break loop
        if(actions>=10000)return finish('连招动作过多，请缩短观察时间。')
        const cd=id?(cooldown.get(id)??0)-now:0
        if((plant&&(!flag||p.spirit.left<0||glory+epsilon<flag.cost||hits.has('战旗')))||
          (cry&&cd>epsilon)||(step.effect&&hits.has(step.effect))){
          r.skipped++
          continue
        }
        if(cd>epsilon){
          const delay=Math.min(seconds-now,cd)
          wait+=delay
          advance(now+delay)
          if(now>=seconds-epsilon)break loop
        }
        let move=g&&!plant?prepare(i):undefined
        if(error)return finish(error)
        const war=cry&&g?warcry(g,p,c):undefined
        // WarBannerPlayer uses the placed skill's 0.5s cast, not its reservation.
        const cast=()=>plant?0.5/Math.max(0.01,factor(mod(p,'技能速度%')+mod(p,'施法速度%'))):
          war?war.time:move?1/move.action.hit.panelRate:step.cast
        const expense=()=>move?move.action.use.cost+move.action.use.upkeep*cast():0
        while(c.manaLimited&&mana+epsilon<expense()){
          if(cry)break
          if(expense()>manaMax+epsilon)return finish(name+' 的单次魔力消耗超过魔力上限。')
          const delay=regen>0?Math.min(seconds-now,(expense()-mana)/regen):seconds-now
          wait+=delay
          advance(now+delay)
          if(now>=seconds-epsilon)break loop
          move=prepare(i)
          if(error)return finish(error)
        }
        if(c.manaLimited&&cry&&mana+epsilon<expense()){r.skipped++;continue}
        const start=now,end=start+cast()
        if(!Number.isFinite(end))return finish(name+' 无法计算动作时间。')
        mana=Math.max(0,mana-expense())
        if(id&&move)cooldown.set(id,start+move.action.use.cooldown)
        advance(Math.min(end,seconds))
        if(end>seconds+epsilon){unfinished=name;break loop}
        r.elapsed+=now-start
        actions++
        r.casts++
        let label=name
        const uptime=(duration:number)=>{r.uptime+=Math.min(duration,seconds-now)}
        if(step.effect){
          hits.apply(i,step.effect,step.amount,step.seconds)
          uptime(step.seconds)
          if(step.cast>0)ready=false
        }else if(plant&&flag){
          glory=Math.max(0,glory-flag.cost)
          hits.apply(i,'战旗',1,flag.seconds)
          uptime(flag.seconds)
          ready=false
        }else if(war){
          // Warcries preserve ready stance. Waves belong to a subsequent melee action.
          shout=i
          charges=war.empowered
          hits.apply(i,'威吓',10,war.seconds)
          const until=Math.min(seconds,now+war.seconds)
          r.uptime+=Math.max(0,until-Math.max(now,cryUntil))
          cryUntil=Math.max(until,cryUntil)
        }else if(move){
          const {action,profile}=move
          if(action.range){area+=action.range.scale;casts++}
          if(id===ids.charged){
            if(ready)r.spins++
            label+=ready?' · 就绪回旋':' · 基本'
          }
          const disks=action.streams.filter(s=>action.sand&&s.index===1)
          const connected=strike(i,action.streams.filter(s=>!disks.includes(s)),profile)
          if(disks.length&&action.diskTicks){
            const streams=disks.map(s=>({...s,attempts:s.attempts/action.diskTicks,pack:s.pack/action.diskTicks}))
            for(let k=1;k<=action.diskTicks;k++){
              const time=now+k*action.diskGap
              if(time<=seconds)pending.push({time,index:i,streams,profile})
            }
            pending.sort((a,b)=>a.time-b.time)
          }
          if(charges>0&&action.hit.melee&&action.hit.attack){
            const wave=prepare(shout)
            if(!wave)return finish(error||'无法计算威吓震波。')
            const waves=wave.action.streams.map(s=>({...s,attempts:s.attempts*connected,pack:s.pack*connected}))
            strike(shout,waves,wave.profile)
            charges--
            rows[shout].empowered++
            label+=' + 震波'
          }
          if(id!==ids.dash)ready=channel(id)&&step.hold
          if(ready&&channel(id))label+=' · 长按'
        }
        if(timeline.length<100)timeline.push({start,end:now,index:i,label,round,mana,glory})
      }
    }
  }
  advance(seconds)
  if(!fixed&&flag&&!hits.has('战旗')&&rows.every((r,i)=>steps[i].group!==banner||!r.casts)&&glory<flag.cost)
    notes.add('观察期内荣耀未满 '+flag.cost+'，战旗未放置。可调整初始荣耀或延长观察时间。')
  if(!rows.some((r,i)=>r.casts&&steps[i].group&&!utility(steps[i].group?.id)))
    return finish('观察期内未完成输出动作，请延长观察时间或检查魔力。')
  return finish()
}
