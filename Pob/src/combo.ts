import {buffed,clamp,enemy,equipped,factor,flagStats,ids,mod,row,supplies,warcry,withPassives,type Conditions,type Profile} from './battleRules.ts'
import {comboRage} from './comboRage.ts'
import {comboHits} from './comboHits.ts'
import {minionOutput} from './battle.ts'
import {channel,cooldownTargets,dagger,resolveStep,usesShroud,utility,type Combo} from './comboSteps.ts'
import {comboCooldowns} from './comboCooldowns.ts'
import {clips,heatPool,oil,rapid,incendiary} from './crossbow.ts'
import {partsOf,skillValue} from './mechanics.ts'
import {daggerCombo} from './daggerCombo.ts'
import {skills} from './gems.ts'
import {weaponLabel,type WeaponSet} from './equipment.ts'
import {previewHit} from './damage.ts'
import {skillRotation,type Stream} from './skillRotation.ts'

type Prepared=NonNullable<ReturnType<typeof skillRotation>>
type DaggerPhase=ReturnType<ReturnType<typeof daggerCombo>['phase']>
type Event={start:number,end:number,round:number,index:number,label:string,mode:WeaponSet,mana:number,glory:number}
type Pending={time:number,index:number,streams:Stream[],profile:Profile}
const epsilon=1e-8
export type ComboTiming='window'|'rounds'|'cycles'
// Keep the full attack cadence (including warmup) off the public, truncated timeline.
type Cadence=Map<string,number>
const cadences=new WeakMap<object,Cadence>()

// Replay one clock per loadout. No skill gets its own mana pool or independent
// sustained DPS budget. Only hits completed inside the window enter the score.
export function simulateCombo(p:Profile,conditions:Conditions,combo:Combo,timing:ComboTiming='rounds',pace?:Cadence){
  if(timing==='window'||(!conditions.flasks&&!conditions.kills))return replay(p,conditions,combo,timing,pace)
  // Average flask and kill recovery over actual duration, including mana waits.
  let result=replay(p,{...conditions,manaLimited:false},combo,timing,pace)
  for(let i=0;i<12&&!result.error;i++){
    const seconds=result.duration
    result=replay(p,{...conditions,seconds},combo,timing,pace)
    if(Math.abs(result.duration-seconds)<0.0001)return result
  }
  if(!result.error)result.notes.push('药剂与击杀回蓝按近似循环耗时估算。')
  return result
}

type Rotation=ReturnType<typeof simulateCombo>
export function tryCadence(p:Profile,c:Conditions,combo:Combo,full:Rotation,other:Rotation){
  const pace=cadences.get(other),own=cadences.get(full)
  if(!pace||!own||full.dps==null||other.dps==null||full.dps>=other.dps)return full
  for(const [key,time] of own){
    if((pace.get(key)??0)<=time+epsilon)continue
    const paced=simulateCombo(p,c,combo,'cycles',pace)
    if(paced.dps!=null&&paced.dps>full.dps+epsilon){
      paced.notes.push('按另一套装备的攻击间隔试算，计入主动等待。全速秒伤 '+full.dps.toFixed(2)+'，调整节奏后 '+paced.dps.toFixed(2)+'。')
      return paced
    }
    break
  }
  return full
}

function replay(p:Profile,conditions:Conditions,combo:Combo,timing:ComboTiming,pace?:Cadence){
  const cadence=timing==='cycles'&&conditions.rounds>1?new Map<string,number>():undefined
  p=withPassives(p,conditions)
  const fixed=conditions.simple
  const c={...conditions,intimidate:fixed&&conditions.intimidate,charged:0,skipCooldown:false}
  const cycles=timing!=='window',warmup=cadence?2:0,rounds=c.rounds??1
  const rage=c.rageEnabled&&c.dynamicRage?comboRage(c.rage,p):undefined
  const single=cycles&&rounds===1
  const seconds=cycles?Infinity:c.seconds,groups=p.loadout.groups
  // Preserve the saved sequence and its indices, including stale utility
  // references. Fixed effects never consume an action, mana or ready stance.
  const profiles=new Map<WeaponSet,Profile>([[p.loadout.mode,p]])
  const steps=combo.steps.map(step=>{
    if(fixed&&utility(step.skill?.id))step={...step,enabled:false}
    const resolved=resolveStep(groups,step)
    const mode=step.enabled&&step.skill&&resolved.mode||p.loadout.mode
    if(!p.sets.includes(mode))resolved.error='武器组 Ⅲ 需要点出多面大师'
    else if(!profiles.has(mode))profiles.set(mode,withPassives(p.alternate(mode),conditions))
    const base=profiles.get(mode)??p
    return {...resolved,step,base}
  })
  const rows=steps.map(({name,group,step,base})=>({name,group:group?groups.indexOf(group)+1:null,
    mode:step.skill?base.loadout.mode:undefined,mixed:false,
    enabled:step.enabled,casts:0,spins:0,empowered:0,damage:0,mainDamage:0,elapsed:0,uptime:0,skipped:0,
    cooldown:0,cooldownWait:0,reloads:0,reloadSeconds:0,heated:0,igniteDamage:0,oilDamage:0,sourceIgniteOnOil:0}))
  const notes=new Set<string>(),timeline:Event[]=[]
  const uses=(id:string)=>steps.some(s=>s.step.enabled&&s.group?.id===id)
  const oilIgnite=uses(oil)&&uses(incendiary)
  const automatic=usesShroud(combo.steps)
  const shadow=automatic||steps.some(s=>s.step.enabled&&s.group&&[dagger.assault,dagger.viper,dagger.knives].includes(s.group.id))
    ?daggerCombo(c,automatic,notes):undefined
  const cooldown=comboCooldowns()
  const magazines=clips(),heat=heatPool()
  // Buffs, resource recovery and damage use wall time. Only cooldown pools
  // freeze while the automatic Shroud sequence keeps the character in stealth.
  let cooldownTime=0
  const paused=()=>automatic&&shadow?.stealth
  function cooldownWait(id:string){
    const left=cooldown.readyAt(id,cooldownTime)-cooldownTime
    return paused()&&left>epsilon?Infinity:left
  }
  let resetOnKill=false
  const planted=steps.find(s=>s.step.enabled&&s.group?.id===ids.banner)?.group
  function resources(profile:Profile){
    const banner=fixed?(c.banner===2?equipped(profile,ids.banner):undefined):planted
    const supply=supplies(profile,c)
    const effects=buffed(profile,c)
    const intimidate=c.intimidate&&equipped(profile,ids.cry)?c.intimidateEffect/10:0
    const minions=minionOutput(profile,c,enemy(profile,c),undefined,undefined,[],factor(mod(effects,'手填敌人承伤%')+intimidate))
    return {profile,effects,minions,elapsed:0,manaMax:row(profile,'魔力上限'),regen:supply.regen+supply.mana,
      flag:banner?flagStats(banner,profile,c,1):undefined}
  }
  const sets=[...profiles.values()].map(resources)
  const using=(base:Profile)=>sets.find(set=>set.profile===base)!
  let current=using(p),flag=current.flag
  let mana=current.manaMax,glory=!fixed&&flag?clamp(c.glory,0,flag.cost):0,now=0,wait=0,round=0,actions=0,unfinished=''
  let swaps=0,swapTime=0
  let area=0,casts=0
  let shoutBase=p
  let ready=c.stance!==0,charges=0,shout=-1,cryUntil=0,error='',weaponBlocked=false
  const pending:Pending[]=[]
  // Secondary direct hits come from each stream. For ongoing damage assume
  // identical application and uptime across the configured targets.
  const hits=comboHits(p,c,(index,primary,ignite,ground,onOil,value=primary*c.targets)=>{
    rows[index].mainDamage+=primary
    rows[index].damage+=value
    if(ignite)rows[index].igniteDamage+=value
    if(ground)rows[index].oilDamage+=value
    if(onOil&&!ground)rows[index].sourceIgniteOnOil+=value
  },value=>{mana=Math.min(current.manaMax,mana+value)})
  if(sets.some(({profile:q})=>q.conditional.some(e=>e.stat.endsWith('伏击腐化之血'))))
    notes.add('伏击腐化之血仅由后续批次的生命损失消耗。目标有护盾时暂不折算。')
  const cache=new Map<string,{profile:Profile,action:Prepared,heatedAction:()=>Prepared,phase?:DaggerPhase}>()
  let afterSeconds=0,measuredFrom=0,priorShock=0,priorBurn=0
  const coverage:{index:number,from:number,to:number}[]=[]
  function cover(index:number,from:number,to:number){
    if(cycles)coverage.push({index,from,to})
    else rows[index].uptime+=Math.max(0,Math.min(seconds,to)-from)
  }
  function startMeasurement(){
    rage?.resetSamples()
    // Keep the simulation clock, pending hits, resources, cooldowns and buffs
    // alive. Reset just the counters credited to the measured rounds.
    measuredFrom=now
    for(const set of sets)set.elapsed=0
    priorShock=hits.electrocutedSeconds
    priorBurn=hits.igniteSeconds
    hits.relay.reset()
    for(const r of rows)r.casts=r.spins=r.empowered=r.damage=r.mainDamage=r.elapsed=r.skipped=r.cooldownWait=r.reloads=r.reloadSeconds=r.heated=r.igniteDamage=r.oilDamage=r.sourceIgniteOnOil=0
    area=casts=actions=wait=swaps=swapTime=0
    timeline.length=0
  }
  function finish(reason=''){
    const elapsed=cycles?now-measuredFrom:seconds
    if(cycles){
      if(!reason&&(!(elapsed>0)||!Number.isFinite(elapsed)))reason='无法计算完整循环耗时。'
      for(const {index,from,to} of coverage)
        rows[index].uptime+=Math.max(0,Math.min(now,to)-Math.max(measuredFrom,from))
    }
    if(swaps)notes.add('切换武器组 '+swaps+' 次，'+(swapTime?'耗时 '+Number(swapTime.toFixed(2))+' 秒。':'未计切换耗时。'))
    const shock=hits.electrocutedSeconds-priorShock
    if(!reason&&(shock||sets.some(({profile:q})=>(mod(q,'对触电敌人物理额外闪电%')||mod(q,'触电承伤%')))))
      notes.add('触电覆盖率'+(c.electrocuted?'（手动）':' ')+(100*shock/elapsed).toFixed(1)+'%')
    const minions=sets.flatMap(set=>!set.elapsed?[]:set.minions.map(s=>({
      ...s,mode:set.profile.loadout.mode,damage:s.dps*set.elapsed,dps:elapsed?s.dps*set.elapsed/elapsed:0
    })))
    const minionDamage=minions.reduce((n,s)=>n+s.damage,0)
    const mainDamage=rows.reduce((n,r)=>n+r.mainDamage,minionDamage)
    const damage=rows.reduce((n,r)=>n+r.damage,minionDamage)
    const ignite=elapsed?rows.reduce((n,r)=>n+r.igniteDamage,0)/elapsed:0
    const oilDps=elapsed?rows.reduce((n,r)=>n+r.oilDamage,0)/elapsed:0
    const sourceDps=elapsed?rows.reduce((n,r)=>n+r.sourceIgniteOnOil,0)/elapsed:0
    const oilBurn={sourceDps,bonusDps:oilDps,totalDps:sourceDps+oilDps,connectedFirstIgnite:hits.relay.result(elapsed)}
    const igniteUptime=elapsed?(hits.igniteSeconds-priorBurn)/elapsed:0
    const cycle=cycles&&!reason?{warmup,rounds,averageDamage:damage/rounds,averageSeconds:elapsed/rounds,...(single?{afterSeconds}:{})}:undefined
    const result={rage:rage?.summary(now),error:reason,weaponBlocked,notes:[...notes],rows,minions,minionDamage,timeline,actions,wait,swaps,swapTime,mana,glory,damage,unfinished,
      mainDamage,mainDps:reason?null:mainDamage/elapsed,ignite,oilDps,oilBurn,igniteUptime,dps:reason?null:damage/elapsed,area:!reason&&casts?area/casts:null,duration:now,seconds:elapsed,cycle}
    if(cadence)cadences.set(result,cadence)
    return result
  }
  let position=0
  for(const [index,{step,error,name,group}] of steps.entries()){
    if(fixed&&utility(step.skill?.id))continue
    position++
    if(step.enabled&&error)return finish('第 '+position+' 步「'+name+'」'+error)
    if(!step.enabled)continue
    if(step.untilReady&&!cooldownTargets(combo.steps,index,fixed,single).has(step.untilReady))
      return finish('第 '+position+' 步请在前面启用同轮使用的「'+(skills.get(step.untilReady)?.name??'冷却技能')+'」，或更改重复方式。')
    if(step.resetOnKill&&group?.id!==dagger.shroud)return finish('击杀重置只能用于幽影。')
    if(step.shadeHits&&group?.id!==dagger.assault)return finish('幽影冲刺命中上限只能用于暗影突袭。')
  }
  if(!steps.some(({step,group})=>step.enabled&&group&&!utility(group.id)&&(single||step.every===1)))
    return finish('请至少设置一个每轮使用的输出技能。')
  if(conditions.charged)notes.add('连招暂未计入埋藏之刃的持续电击。')
  if(automatic)notes.add('幽影进入潜行，冷却暂停至破潜动作完成。假设中途未被发现。')
  if(automatic&&steps.some(s=>s.step.enabled&&s.group?.id===dagger.knives))
    notes.add('潜行虚空匕首只铺穿刺，拔除时伤害记在虚空匕首。')
  if(steps.some(s=>s.step.enabled&&s.group?.id===dagger.assault))
    notes.add('末击按在场幽影数和冲刺命中上限估算，不计幽影提前死亡和走位。')
  if(steps.some(s=>s.step.enabled&&s.step.resetOnKill))notes.add('假设每次脱离潜行后击杀敌人，幽影次数用尽时重置冷却。')
  function strike(index:number,streams:Stream[],profile:Profile,time=now){
    const result=hits.strike(index,streams,profile)
    rage?.hit(time,profile,result.connected,result.ignited)
    if(!fixed&&flag)glory=Math.min(flag.cost,glory+flag.hitGain*result.hits)
    return result
  }
  function advance(end:number){
    current.elapsed+=end-now
    while(pending.length&&pending[0].time<=end){
      const tick=pending.shift()!
      hits.advance(tick.time,current.effects)
      strike(tick.index,tick.streams,tick.profile,tick.time)
    }
    hits.advance(end,current.effects)
    if(!fixed&&flag?.killGain)glory=Math.min(flag.cost,glory+flag.killGain*(end-now))
    if(!paused())cooldownTime+=end-now
    mana=clamp(mana+current.regen*(end-now),0,current.manaMax)
    now=end
  }
  function prepare(index:number,base:Profile){
    const {step,group:g}=steps[index]
    if(!g)return
    const aura=fixed?(base.spirit.left>=0?using(base).flag:undefined):hits.has('战旗')?flag:undefined
    const more=hits.strongest('伤害总增'),speed=hits.strongest('攻击速度提高')
    const phase=shadow?.phase(g,now)
    const stacks=rage?.value(now)
    const key=[index,base.loadout.mode,stacks,ready,aura?.damage,aura?.speed,aura?.accuracy,more,speed,phase?.key].join('/')
    const cached=cache.get(key)
    if(cached)return cached
    const config=phase?.settings??c
    const profile=buffed(base,stacks==null?config:{...config,rage:stacks},aura)
    phase?.adjust(profile)
    if(speed)profile.skillStats.set('攻击速度%',mod(profile,'攻击速度%')+speed)
    if(more)profile.skillStats.set('伤害总增%',(factor(mod(profile,'伤害总增%'))*factor(more)-1)*100)
    const settings={...(phase?.settings??c),stance:ready?1:0,hold:step.hold,frenzy:step.frenzy}
    const action=skillRotation(g,profile,settings,phase?.spectral?1:0,true)
    if(!action||(!action.cry&&!action.hit.panelRate)){
      const hit=previewHit(g,profile)
      weaponBlocked=!!(hit?.reason&&hit.weaponBlocked)
      error='武器组 '+weaponLabel(base.loadout.mode)+' · '+rows[index].name+' · '+(hit?.reason||'无法计算施放时间或伤害，请调整此步骤。')
      return
    }
    const ignored=action.hit.ignored.filter(name=>!(
      g.id===dagger.shroud&&/^(助力之风 |冷却回复 |隐匿$)/.test(name)||
      g.id===dagger.assault&&name.startsWith('渐入佳境 ')||
      g.id===dagger.knives&&/^(撤退 |从容不迫)/.test(name)))
    if(ignored.length)notes.add(rows[index].name+' · 辅助未完整计入 '+ignored.join('、'))
    const ammo=action.hit.ammo
    if(oilIgnite&&(g.id===rapid||g.id===oil)&&action.hit.canIgnite)
      notes.add('地炼抢火风险：'+rows[index].name+'未禁止点燃，可能先于燃烧射击点火。用元素集中禁止点燃，快速射击仍可蓄热。')
    if(oilIgnite&&g.id===incendiary&&!action.hit.canIgnite)
      notes.add('地炼点火失败：燃烧射击已禁止点燃，请检查辅助与天赋。')
    if(ammo){
      const pellets=action.streams[0]?.pellets
      notes.add(rows[index].name+' · 每匣 '+ammo.capacity+' 发，装填 '+Number(ammo.reload.toFixed(3))+' 秒'+
        (ammo.estimated?'（缺少装填面板和基底，按基础 0.8 秒估算）':'')+(pellets?'，主目标融合 '+pellets+' 枚碎片':'')+'。')
    }
    if(g.id===oil)notes.add('主目标按单池最强点燃加一次黏油附伤，按铺油时长估算。另列只踩油假设值，按首火锁定、接火刷新、后续油面相连、榴弹伤害仅影响自身附伤估算，未计减抗等承伤修正，不加入总秒伤。')
    if(step.frenzy)notes.add('假设每次勾选消耗狂怒球的动作均有球可用。')
    // Heat is spent per use. Rebuild the base damage pool only for a paid shot,
    // before conversion, fire modifiers, mitigation and ignite are applied.
    let hot:Prepared|undefined
    const heatedAction=()=>{
      if(hot)return hot
      const gain=mod(profile,'消耗热度时全部额外火焰%')+
        skillValue(g,partsOf(g.id)[0].set,action.hit.level,'active_skill_all_damage_%_as_fire_if_heat_is_consumed')
      if(!gain)return action
      const skillStats=new Map(profile.skillStats)
      skillStats.set('全部额外火焰%',mod(profile,'全部额外火焰%')+gain)
      hot=skillRotation(g,{...profile,skillStats},settings,0,true)
      return hot??action
    }
    const result={profile,action,phase,heatedAction}
    cache.set(key,result)
    return result
  }

  loop:while(cycles?round<warmup+rounds:now<seconds-epsilon){
    if(cycles&&round===warmup)startMeasurement()
    round++
    for(const [i,{step,group:g,name,base:configured,mode}] of steps.entries()){
      if(!step.enabled||(round-1)%step.every)continue
      // Skipped actions leave the active set unchanged, including across rounds.
      const base=step.followCurrent&&!mode?current.profile:configured
      const r=rows[i],id=g?.id,cry=id===ids.cry,plant=id===ids.banner
      const times=step.untilReady?Infinity:g&&!utility(id)?step.repeat:1
      repeat:for(let n=0;n<times;n++){
        if(now>=seconds-epsilon)break loop
        // Always use the step once. Later attempts stop even if waiting
        // for their own cooldown or mana when the selected skill recovers.
        const stop=n&&step.untilReady?Math.min(seconds,now+cooldownWait(step.untilReady)):seconds
        if(now>=stop-epsilon)break
        if(actions>=10000)return finish(cycles?'完整循环动作过多，请检查连招设置。':'连招动作过多，请缩短观察时间。')
        if(n&&step.untilReady&&paused())
          return finish('潜行期间冷却暂停，此步骤没有破潜，请改用固定次数或安排破潜攻击。')
        const cd=id?cooldownWait(id):0
        if(g&&using(base).flag&&(fixed||plant)&&base.spirit.left<0)
          notes.add('武器组 '+weaponLabel(base.loadout.mode)+' 精魂不足，战旗未生效。')
        if((plant&&(!flag||base.spirit.left<0||glory+epsilon<flag.cost||hits.has('战旗')))||
          (cry&&cd>epsilon)||(step.effect&&hits.has(step.effect))){
          r.skipped++
          continue
        }
        if(cd===Infinity)return finish('潜行期间冷却暂停，请在「'+name+'」前安排破潜攻击。')
        if(cd>epsilon){
          const delay=Math.min(stop-now,cd)
          r.cooldownWait+=delay
          wait+=delay
          advance(now+delay)
          if(now>=seconds-epsilon)break loop
          if(now>=stop-epsilon)break
        }
        // Switch only for an action that will actually be attempted. Travel
        // time advances ongoing hits and recovery on the leaving set.
        if(g&&current.profile!==base){
          const delay=Math.min(seconds-now,c.swapSeconds??0)
          swaps++
          swapTime+=delay
          advance(now+delay)
          if(now>=seconds-epsilon){unfinished='切换武器组';break loop}
          current=using(base)
          rage?.swap(now,base)
          mana=Math.min(mana,current.manaMax)
        }
        const {manaMax,regen}=current
        let move=g&&!plant?prepare(i,base):undefined
        if(error)return finish(error)
        const ammo=move?.action.hit.ammo
        const clip=ammo?magazines.select(base.loadout.mode+'/'+id,ammo,now):undefined
        if(clip&&ammo&&!clip.left){
          const start=now,end=start+ammo.reload
          advance(Math.min(end,seconds))
          r.elapsed+=now-start
          r.reloadSeconds+=now-start
          if(end>seconds+epsilon){unfinished=name+' · 装填';break loop}
          clip.left=ammo.capacity
          r.reloads++
          if(timeline.length<100)timeline.push({start:start-measuredFrom,end:now-measuredFrom,index:i,label:name+' · 装填',mode:base.loadout.mode,round,mana,glory})
          if(now>=stop-epsilon)break
          // A temporary attack speed buff can expire during reload.
          move=prepare(i,base)
          if(error)return finish(error)
        }
        const war=cry&&g?warcry(g,base,c):undefined
        // WarBannerPlayer uses the placed skill's 0.5s cast, not its reservation.
        const cast=()=>plant?0.5/Math.max(0.01,factor(mod(base,'技能速度%')+mod(base,'施法速度%'))):
          war?war.time:move?1/move.action.hit.panelRate:step.cast
        const expense=()=>move?move.action.use.cost+move.action.use.upkeep*cast():0
        while(c.manaLimited&&mana+epsilon<expense()){
          if(cry)break
          if(expense()>manaMax+epsilon)return finish(name+' 的单次魔力消耗超过魔力上限。')
          const leech=mod(base,'仅魔力再生')?0:hits.strongest('魔力偷取')
          const delay=Math.min(stop-now,regen+leech>0?(expense()-mana)/(regen+leech):Infinity,
            leech?hits.manaUntil-now:Infinity,pending.length?pending[0].time-now:Infinity)
          if(!Number.isFinite(delay))return finish(name+'缺少可持续的魔力回复，无法完成循环。')
          wait+=delay
          advance(now+delay)
          if(now>=seconds-epsilon)break loop
          if(now>=stop-epsilon)break repeat
          move=prepare(i,base)
          if(error)return finish(error)
        }
        if(c.manaLimited&&cry&&mana+epsilon<expense()){r.skipped++;continue}
        const start=now,end=start+cast()
        if(!Number.isFinite(end))return finish(name+' 无法计算动作时间。')
        mana=Math.max(0,mana-expense())
        if(move?.action.hit.attack)rage?.sample(now)
        if(move)r.cooldown=move.action.use.cooldown
        if(g&&move)cooldown.spend(g,move.action.hit.level,cooldownTime,move.action.use.cooldown,move.profile.skillStats)
        if(id===dagger.shroud)resetOnKill=!!step.resetOnKill
        advance(Math.min(end,seconds))
        if(end>seconds+epsilon){unfinished=name;break loop}
        r.elapsed+=now-start
        actions++
        if(g){
          if(!r.casts){r.mode=base.loadout.mode;r.mixed=false}
          else if(r.mode!==base.loadout.mode){r.mode=undefined;r.mixed=true}
        }
        r.casts++
        let label=name
        const uptime=(duration:number)=>cover(i,now,now+duration)
        if(step.effect){
          hits.apply(i,step.effect,step.amount,step.seconds)
          uptime(step.seconds)
          if(step.cast>0)ready=false
        }else if(plant&&current.flag){
          flag=current.flag
          glory=Math.max(0,glory-flag.cost)
          hits.apply(i,'战旗',1,flag.seconds)
          uptime(flag.seconds)
          ready=false
        }else if(war){
          // Warcries preserve ready stance. Waves belong to a subsequent melee action.
          shout=i
          shoutBase=base
          charges=war.empowered
          hits.apply(i,'威吓',10,war.seconds)
          const until=Math.min(seconds,now+war.seconds)
          cover(i,Math.max(now,cryUntil),until)
          cryUntil=Math.max(until,cryUntil)
        }else if(move){
          const {action,profile}=move
          if(clip)clip.left--
          if(action.range){area+=action.range.scale;casts++}
          if(id===ids.charged){
            if(ready)r.spins++
            label+=ready?' · 就绪回旋':' · 基本'
          }
          const disks=action.streams.filter(s=>action.sand&&s.index===1)
          const heated=!!(g&&heat(g,partsOf(g.id)[0].set,action.hit.level,start))
          if(heated){r.heated++;label+=' · 消耗热度'}
          const direct=(heated?move.heatedAction():action).streams.filter(s=>!disks.includes(s))
          const streams=heated?direct.map(s=>({...s,heated:true})):direct
          const attack=(batch:Stream[])=>strike(i,batch,profile)
          let connected:number
          if(shadow&&move.phase&&g){
            const event=shadow.complete(g,action,profile,move.phase,now,attack,streams,step.shadeHits)
            connected=event.connected
            label+=event.label
            if(id===dagger.shroud&&c.distance<=(c.grade===3?8:2.5))hits.apply(i,'致盲',1,4)
            if(resetOnKill&&!event.stealth&&connected>0){
              if(cooldown.restoreIfEmpty(dagger.shroud,cooldownTime))label+=' · 击杀重置'
              resetOnKill=false
            }
          }else connected=attack(streams).connected
          if(disks.length&&action.diskTicks){
            const streams=disks.map(s=>({...s,attempts:s.attempts/action.diskTicks,pack:s.pack/action.diskTicks}))
            for(let k=1;k<=action.diskTicks;k++){
              const time=now+k*action.diskGap
              if(time<=seconds)pending.push({time,index:i,streams,profile})
            }
            pending.sort((a,b)=>a.time-b.time)
          }
          if(charges>0&&action.hit.melee&&action.hit.attack){
            const wave=prepare(shout,shoutBase)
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
        if(timeline.length<100)timeline.push({start:start-measuredFrom,end:now-measuredFrom,index:i,label,mode:current.profile.loadout.mode,round,mana,glory})
        if(cadence&&move?.action.hit.attack&&!cry){
          const key=round+'/'+i+'/'+n
          cadence.set(key,now-start)
          // Only idle after a real hit. Never borrow damage, buffs, mana or cooldowns.
          const delay=(pace?.get(key)??0)-(now-start)
          if(delay>epsilon){
            wait+=delay
            advance(now+delay)
          }
        }
      }
    }
  }
  if(!cycles)advance(seconds)
  else if(single){
    const actionEnd=now
    // Delayed hits can apply fresh ailments or ignite an existing oil pool.
    if(pending.length)advance(pending[pending.length-1].time)
    const end=hits.damageUntil
    if(!Number.isFinite(end))return finish('无法计算余伤持续时间。')
    if(end>now)advance(end)
    afterSeconds=now-actionEnd
  }
  if(!fixed&&flag&&!hits.has('战旗')&&rows.every((r,i)=>steps[i].group!==planted||!r.casts)&&glory<flag.cost)
    notes.add('循环内荣耀未满 '+flag.cost+'，战旗未放置。可调整初始荣耀或增加循环次数。')
  if(!rows.some((r,i)=>r.casts&&steps[i].group&&!utility(steps[i].group?.id)))
    return finish('未完成输出动作，请检查连招和魔力。')
  return finish()
}
