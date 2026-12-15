import {equipped,factor,mod,type Conditions,type Profile} from './battleRules.ts'
import {dagger} from './comboSteps.ts'
import {previewHit} from './damage.ts'
import {skills,socketed,type Link} from './gems.ts'
import {at,effectiveLevel,mechanics,partsOf,qualityStat,skillValue} from './mechanics.ts'
import type {skillRotation,Stream} from './skillRotation.ts'

type Action=NonNullable<ReturnType<typeof skillRotation>>
type Strike=(streams:Stream[])=>{connected:number,extracted:number,deposited:number}
const support=(g:Link,key:string)=>socketed(g).reduce((n,s)=>n+at(mechanics[s.id].sets[0].stats[key],1),0)
const flag=(g:Link,key:string)=>socketed(g).some(s=>mechanics[s.id].sets[0].flags.includes(key))
const {shroud,knives,blade,assault,viper}=dagger
const epsilon=1e-8

// States belong to one replay, including comparisons against another loadout.
// Sample buffs on action start, commit changes only after the action finishes.
export function daggerCombo(c:Conditions,automatic:boolean,notes:Set<string>){
  const shades:number[]=[],shards:{count:number,until:number}[]=[]
  // A prepared action already identifies the skill, weapon set and buffed
  // profile. Only the number of dashes/bursts changes on subsequent casts.
  const triggers=new WeakMap<Action,ReturnType<typeof previewHit>>()
  function edgeStat(profile:Profile,key:string){
    const edge=equipped(profile,dagger.edge)
    return edge?skillValue(edge,mechanics[edge.id].sets[0],effectiveLevel(edge,profile.skillStats),'skill_buff_grants_'+key):0
  }
  let stealth=false,darkness=0,alertUntil=0,brokenUntil=0,melee=-Infinity,impaleUntil=0,stage=0,bursts=0
  function addShade(g:Link,now:number,p:Profile){
    const limit=3+mod(p,'幽影上限')
    const time=6*factor(mod(p,'技能效果持续时间%')+mod(p,'幽影持续时间%')+qualityStat(g,'shade_duration_+%'))*
      factor(support(g,'support_more_duration_skill_effect_duration_+%_final'))
    shades.push(now+time)
    while(shades.length>limit)shades.shift()
    return limit
  }
  function phase(g:Link,now:number){
    const id=g.id
    const spectral=id===knives&&(automatic?stealth:c.stealth)
    const ambush=automatic?stealth&&id!==knives&&id!==shroud&&skills.get(id)!.types.includes('Attack'):c.ambush&&!spectral
    const final=id===assault&&(ambush||stage>=2)
    const recent=now-melee
    const settings:Conditions={...c,ambush}
    if(automatic)Object.assign(settings,{stealth,stealthBroken:now<brokenUntil,highAlert:now<alertUntil,
      melee8s:recent<8,impale8s:now<impaleUntil})
    while(shards.length&&shards[0].until<=now+epsilon)shards.shift()
    const count=shards.reduce((n,s)=>n+s.count,0)
    const key=[spectral,ambush,final,settings.stealth,settings.stealthBroken,settings.highAlert,
      settings.melee8s,settings.impale8s,recent<4,count,darkness].join('/')
    function adjust(profile:Profile){
      const stats=profile.skillStats
      if(automatic&&settings.highAlert&&c.grade===3)stats.set('免疫致盲',1)
      const more=(n:number)=>stats.set('伤害总增%',(factor(mod(profile,'伤害总增%'))*factor(n)-1)*100)
      if(ambush&&darkness)more(2*darkness*factor(mod(profile,'黑暗效果%')))
      if(count&&profile.spirit.left>=0){
        stats.set('碎片物理下限',count*edgeStat(profile,'jagged_edge_melee_attack_minimum_added_physical_damage'))
        stats.set('碎片物理上限',count*edgeStat(profile,'jagged_edge_melee_attack_maximum_added_physical_damage'))
      }
      if(id===assault&&!final)stats.set('攻击速度%',mod(profile,'攻击速度%')+
        support(g,'support_crescendo_non_final_strike_attack_speed_+%'))
      if(id===knives){
        if(settings.melee8s)more(support(g,'support_retreating_assault_projectile_damage_+%_final_if_melee_hit_in_past_8_seconds'))
        if(recent<4)more(support(g,'support_retreating_assault_projectile_damage_+%_final_if_melee_hit_in_past_4_seconds'))
        const set=partsOf(id)[Number(spectral)].set,level=effectiveLevel(g,stats)
        const projectiles=skillValue(g,set,level,'base_number_of_projectiles')*
          (profile.hands.dual?factor(skillValue(g,set,level,'active_skill_projectile_count_+%_final_while_dual_wielding')):1)
        settings['hits:EtherealKnivesPlayer']=Math.min(Math.floor(projectiles),c['hits:EtherealKnivesPlayer']??1)
      }
    }
    return {key,settings,adjust,ambush,spectral,final,count}
  }

  function complete(g:Link,action:Action,profile:Profile,state:ReturnType<typeof phase>,now:number,strike:Strike,streams:Stream[],shadeHits=0){
    const id=g.id
    const {ambush,spectral,final,count}=state
    let label='',extractions=0
    const first=strike(id===shroud&&c.distance>2.5?[]:streams)
    extractions+=first.extracted
    if(id!==assault)stage=0
    if(id===shroud){
      stealth=true
      alertUntil=now+8
      darkness=Math.min(30+mod(profile,'黑暗上限'),darkness+support(g,'support_enter_shadow_gain_darkness_on_entering_stealth'))
      addShade(g,now,profile)
      label=' · 进入潜行'+(darkness?'（黑暗 '+darkness+'）':'')
    }else if(id===knives){
      label=(spectral?' · 灵体穿刺':' · 普通穿刺')+' ×'+Number(first.deposited.toFixed(2))+(spectral?'，保留潜行':'')
    }else if(ambush){
      label=' · 伏击'
      stealth=false
      darkness=0
      brokenUntil=now+4
    }else if(id===blade)label=' · 贴身打击'

    function trigger(times:number){
      if(!triggers.has(action))triggers.set(action,previewHit(g,profile,1))
      const hit=triggers.get(action)
      if(hit?.reason!==null)return
      const attempts=times*(hit.withBoth?2:1)/hit.hands.length
      const extra=hit.hands.map(hand=>({g,index:1,name:partsOf(id)[1].name,hit,hand,attempts,pack:attempts,parried:false}))
      extractions+=strike(extra).extracted
    }
    if(id===assault){
      if(final){
        for(let i=shades.length-1;i>=0;i--)if(shades[i]<=now+epsilon)shades.splice(i,1)
        const limit=addShade(g,now,profile)
        const dashes=Math.min(shades.length,shadeHits||limit)
        trigger(dashes)
        label+=(stage===3?' · 追加末击':' · 末击')+'，幽影冲刺 ×'+dashes
        stage=stage!==3&&flag(g,'repeat_last_step_of_combo_attack')?3:0
      }else label+=' · 第 '+(++stage)+' 击'
    }
    if(id===viper){
      if(ambush||bursts>0){
        trigger(first.connected)
        label+=' + 剧毒爆发'
        if(!ambush)bursts--
      }
      if(ambush)bursts=skillValue(g,partsOf(id)[0].set,action.hit.level,
        'viper_strike_on_first_hit_from_stealth_empower_the_next_X_melee_attacks_to_trigger_poison_nova')
    }
    if(first.connected>0)melee=now
    if(extractions>0){
      impaleUntil=now+8
      label+=' · 拔除 '+Number(extractions.toFixed(2))
      const edge=equipped(profile,dagger.edge)
      if(edge&&profile.spirit.left<0)notes.add('精魂不足，锯齿锋刃未生效。')
      else if(edge){
        const maxShards=Math.floor(edgeStat(profile,'maximum_jagged_edges_+'))
        const shardTime=edgeStat(profile,'jagged_edge_base_buff_duration_ms')/1000*factor(mod(profile,'技能效果持续时间%'))*
          factor(support(edge,'support_more_duration_skill_effect_duration_+%_final'))
        shards.push({count:extractions,until:now+shardTime})
        let overflow=count+extractions-maxShards
        while(overflow>epsilon&&shards.length){
          const n=Math.min(shards[0].count,overflow)
          shards[0].count-=n
          overflow-=n
          if(shards[0].count<epsilon)shards.shift()
        }
      }
    }
    return {label,connected:first.connected,stealth}
  }
  return {phase,complete}
}
