import {combat,effectiveLevel,mechanics,minionAttack,partsOf,skillValue} from './mechanics.ts'
import {areaRadius,skillArea} from './output.ts'
import {hitChance,previewHit,rollMean} from './damage.ts'
import {createShades,repeatFinal,nonFinalSpeed} from './shades.ts'
import {round} from './character.ts'
import type {Link} from './gems.ts'
import {clamp,duration,enemy,equipped,factor,ids,mod,row,usage,warcry,type Conditions,type Profile} from './battleRules.ts'
import {fragments,oil,shotWindow} from './crossbow.ts'

type Hit=Extract<ReturnType<typeof previewHit>,{reason:null}>
type Hand=Hit['hands'][number]
export type Stream={
  g:Link,index:number,name:string,hit:Hit,hand:Hand,
  // Direct attempts per second against the focus target and the whole pack.
  attempts:number,pack:number,parried:boolean,pellets?:number,heated?:boolean
  oil?:{seconds:number,bonus:number,exposure:number}
}
const valid=(hit:ReturnType<typeof previewHit>):hit is Hit=>hit?.reason===null

// Model one continuous skill rotation. The original panel remains a single-hit
// reference. Only effects that actually connect are passed to the encounter.
export function skillRotation(g:Link,p:Profile,c:Conditions,selection:number,perAction=false,continuous=false){
  const blood=g.id===ids.blood,sand=g.id===ids.sand,charged=g.id===ids.charged,earth=g.id===ids.earth
  const cry=g.id===ids.cry,ready=c.stance!==0||(charged&&selection>0)
  const bespoke=blood||sand||charged||earth||cry
  const index=charged&&ready?1:bespoke?0:selection
  const mode=perAction&&partsOf(g.id)[index]?.set.flags.includes('impales_are_spectral')?'impale':
    c.ambush?'ambush':'normal'
  const hit=previewHit(g,p,index,ready,mode)
  if(!valid(hit)||!bespoke&&!hit.panelRate)return
  const target=enemy(p,c)
  const dual=hit.hands.length===2
  const stats=(k:Link,i:number,key:string)=>skillValue(k,partsOf(k.id)[i].set,effectiveLevel(k,p.skillStats),key)
  const val=(i:number,key:string)=>stats(g,i,key)
  const assault=!perAction&&g.id==='ShadowAssaultPlayer'&&index===0
  const normals=assault&&!c.ambush?2:0
  const finals=assault&&repeatFinal(g)?2:1
  const bonus=normals?nonFinalSpeed(g):0
  const normalRate=bonus?round(hit.panelRate*factor(hit.speed+bonus)/factor(hit.speed)):hit.panelRate
  const cycle=normals+finals
  const frequency=normals?cycle/(normals/normalRate+finals/hit.panelRate):hit.panelRate
  const summon=minionAttack(g.id)
  const use=cry?warcry(g,p,c).use:usage(g,p,c,summon?0:hit.ammo?.rate??frequency)
  // Keep equipment comparisons continuous so one extra shot at a window
  // boundary cannot dominate a small change in attack or reload speed.
  const shots=hit.ammo&&!perAction&&!continuous?shotWindow(hit.ammo,c.seconds,row(p,'魔力上限'),use.cost,use.regen,c.manaLimited):undefined
  if(shots){
    use.rate=shots.times.length/c.seconds
    use.manaLeft=shots.mana
  }
  // A combo pays the cost and advances its own clock once per action.
  const rate=perAction?1:use.rate
  let diskTicks=0,diskGap=0
  const streams:Stream[]=[]
  const details:{label:string,value:string}[]=[]
  const detail=(label:string,v:number|string,unit='')=>details.push({label,value:(typeof v==='number'?round(v):v)+unit})
  function emit(skill:Link,i:number,perSecond:number,all:number,parried=false,side?:number,pellets?:number){
    if(all<=0)return
    const h=skill===g&&i===index?hit:previewHit(skill,p,i,ready&&skill===g)
    if(!valid(h))return
    const name=skill.id==='BladeOfNightPlayer'&&i===0&&c.ambush?'伏击':partsOf(skill.id)[i].name
    const hands=side==null?h.hands:[h.hands[side]]
    // With no secondary targets, excess eruptions cannot hit anything.
    const pack=c.targets===1?perSecond:Math.max(perSecond,all)
    for(const hand of hands)streams.push({g:skill,index:i,name,hit:h,hand,attempts:perSecond/hands.length,
      pack:pack/hands.length,parried,pellets})
  }
  const parried=c.parry&&hit.attack&&!cry
  if(hit.ammo){
    detail('箭匣容量 / 装填时间',hit.ammo.capacity+' 发 / '+round(hit.ammo.reload)+' 秒')
    detail('含装填的持续射速',hit.ammo.rate,' 发/秒')
    if(hit.ammo.estimated)detail('缺少装填面板和基底','暂按基础 0.8 秒')
    if(shots)detail('观察期射击 / 装填',shots.times.length+' 发 / '+shots.reloads+' 次')
  }
  const initialHitChance=hit.hands.reduce((s,h)=>s+(h.accuracy?hitChance(h.accuracy.rating,c.distance,target.evasion,h.accuracy)/100:1),0)/hit.hands.length
  const range=skillArea(g,p,index,hit.level,ready)
  // Summon attacks run in parallel with player actions, including when
  // inspecting only the summons. Do not spend mana or generate player hits.
  if(summon)return {hit,target,use:{...use,cost:0,lifeCost:0},rate,streams,details,detail,intimidation:0,sand,cry,diskTicks,diskGap,range}
  const area=range?.hitScale??1
  const radius=(n:number)=>areaRadius(n,area)
  const stars=['普通','就绪','血','沙']
  if(bespoke&&!cry)detail('起始姿态',stars[ready?c.stance||1:0])
  if(blood){
    const extra=dual?val(0,'display_hits_X_additional_times_while_dual_wielding'):0
    // Two normal slashes, then the explicitly listed additional main-hand hit.
    emit(g,0,rate,rate*c.targets,parried,0)
    emit(g,0,rate,rate*c.targets,false,dual?1:0)
    if(extra)emit(g,0,rate*extra,rate*extra*c.targets,false,0)
    const landed=1-(1-initialHitChance)**(2+extra)
    const sources=c.frenzy?(parried?1+(c.targets-1)*landed:c.targets*landed):parried?1:0
    const overlaps=Math.min(sources,c.overlap)
    emit(g,1,rate*overlaps,rate*sources*Math.min(c.targets,c.overlap))
    detail('每次打击段数',2+extra)
    detail('其中主手额外击中',extra)
    detail('每次引发爆炸',sources,' 次')
    detail('主目标每次承受爆炸',overlaps,' 次')
    detail('爆炸半径',radius(val(1,'active_skill_base_area_of_effect_radius')),' 米')
    detail('结束姿态',!c.hold?'普通':c.frenzy||parried?'血':'就绪')
  }else if(charged&&ready){
    const strikes=1+(dual?val(1,'display_hits_X_additional_times_while_dual_wielding'):0)
    emit(g,1,rate*strikes,rate*strikes*c.targets,parried)
    const arrows=val(2,'base_number_of_projectiles'),chains=val(2,'number_of_chains')
    const focus=Math.min(arrows,c.projectiles)
    const first=Math.min(arrows,focus+c.targets-1)
    let bounces=0
    for(let n=1;n<=Math.min(chains,c.targets-1);n++)bounces+=first*initialHitChance**n
    emit(g,2,rate*focus,rate*(first+bounces),parried)
    detail('每次回旋击中段数',strikes)
    detail('投射物 / 每枚连锁上限',arrows+' / '+chains)
    detail('每次主目标投射物重叠',focus)
    detail('每次额外连锁尝试',bounces)
  }else if(!cry){
    const extra=dual?val(index,'display_hits_X_additional_times_while_dual_wielding'):0
    const count=fragments(g,partsOf(g.id)[index].set,hit.level)
    const pellets=count?clamp(c[`hits:${g.id}`]??count,1,count):undefined
    let hits=pellets?1:c[`hits:${g.id}`]??1
    if(pellets)detail('主目标融合碎片 / 每发碎片',pellets+' / '+count)
    if(g.id==='EtherealKnivesPlayer'){
      const count=Math.floor(val(index,'base_number_of_projectiles')*
        (dual?factor(val(index,'active_skill_projectile_count_+%_final_while_dual_wielding')):1))
      if(count>0)hits=Math.min(count,hits)
      detail('投射物数量 / 主目标覆盖',count+' / '+hits)
    }
    const strikes=((hit.withBoth?2:1)+extra)*hits
    emit(g,index,rate*strikes,rate*strikes*c.targets,parried,undefined,pellets)
    if(g.id===oil&&streams.length){
      const ground=previewHit(g,p,0,false,'oilGround')
      const set=mechanics[g.id].sets[1]
      const get=(key:string)=>skillValue(g,set,hit.level,key)
      const fire=valid(ground)&&ground.hands[0].ranges.find(r=>r.element==='火焰')
      const bonus=fire?rollMean(fire)*get('skill_main_hand_total_attack_fire_damage_permyriad_to_add_as_unscalable_damage_to_oil_ground_ignite')/10000:0
      const seconds=get('base_secondary_skill_effect_duration')/1000*duration(p)
      const exposure=(get('skill_base_oil_exposure_-_to_total_elemental_resistance')+mod(p,'额外曝露%'))*
        factor(mod(p,'曝露效果%'))*factor(target.exposureMore)
      streams[0].oil={seconds,bonus,exposure}
      detail('榴弹爆炸半径',radius(val(0,'active_skill_base_area_of_effect_radius')),' 米')
      if(range?.radius!=null)detail('初始油面半径',range.radius,' 米')
      detail('黏油持续时间',seconds,' 秒')
      detail('油面引燃后附加基础秒伤',bonus)
      if(!perAction)detail('外部点火','单技能不假定其他技能已点燃目标')
    }
    if(dual)detail('每次动作打击段数',strikes)
    if(assault&&rate>0){
      // Weight the last cycle like continuous primary DPS to avoid speed breakpoints.
      // Spread resource throttling evenly over the attack sequence.
      const shades=createShades()
      let dashes=0,finishers=0
      const slowdown=frequency/rate
      for(let i=0;i<rate*c.seconds;i+=cycle){
        const start=i/rate+normals*slowdown/normalRate
        for(let j=1;j<=finals;j++){
          const end=start+j*slowdown/hit.panelRate
          const weight=Math.min(1,(rate*c.seconds-i)/cycle)
          finishers+=weight
          dashes+=shades.add(g,end,p)*weight
        }
      }
      const dash=previewHit(g,p,1)
      if(valid(dash)){
        const count=dashes*(dash.withBoth?2:1)
        emit(g,1,count/c.seconds,count/c.seconds*c.targets)
        detail('普通打击 / 末击（每轮）',normals+' / '+finals)
        detail('折算末击 / 幽影冲刺',round(finishers)+' / '+round(dashes))
        detail('幽影冲刺尝试击中',count,' 次')
      }
    }
    if(earth){
      const count=Math.min(ready?c.blades:1,val(1,'base_maximum_number_of_blade_pillars_allowed'))
      const overlap=Math.min(count,c.overlap)
      const all=Math.min(count*Math.min(c.targets,c.overlap),overlap*c.targets)
      emit(g,1,rate*overlap,rate*all,parried)
      detail('每次创造刀刃 / 主目标喷发',count+' / '+Math.min(count,c.overlap))
      detail('喷发半径',radius(val(1,'active_skill_base_area_of_effect_radius')),' 米')
    }
    if(sand){
      const disks=c.frenzy?val(1,'sand_disk_base_number_of_disks_to_create'):0
      const seconds=val(1,'base_skill_effect_duration')/1000*duration(p)
      const gap=val(1,'sand_disk_hit_frequency_ms')/1000
      const ticks=gap?Math.floor(seconds*c.contact/100/gap+1e-8):0
      diskTicks=ticks
      diskGap=gap
      const overlap=Math.min(disks,c.disks)
      emit(g,1,rate*overlap*ticks,rate*overlap*ticks*c.targets,parried)
      detail('释放沙盘 / 主目标重叠',disks+' / '+overlap)
      detail('每盘接触期间击中',ticks,' 次')
      detail('沙盘合计对主目标击中',ticks*overlap,' 次/用')
      const diskScale=skillArea(g,p,1,hit.level,ready)?.scale??area
      const diskRadius=val(1,'active_skill_base_area_of_effect_radius')
      detail('沙盘初始半径',areaRadius(diskRadius,diskScale),' 米')
      detail('沙盘最大半径',areaRadius(diskRadius,diskScale*factor(val(1,'sand_disk_final_area_of_effect_+%_final'))),' 米')
    }
  }
  if((blood||sand)&&c.frenzy)detail('维持此循环需狂怒球',rate,' 个/秒')
  if(earth||charged){
    const blade=earth?g:equipped(p,ids.earth)
    if(blade){
      const get=(key:string)=>stats(blade,2,key)
      const life=get('base_skill_effect_duration')/1000*duration(p)
      const charge=Math.min(life,get('base_secondary_skill_effect_duration')/1000*duration(p))
      const gap=get('blade_pillar_beam_frequency_ms')/1000
      const cap=get('base_maximum_number_of_blade_pillars_allowed')
      const perUse=earth?(ready?c.blades:1):0
      const created=earth?Math.min(cap,perUse*rate*life):cap
      const reached=Math.min(c.charged,created)
      const uptime=earth?Math.min(1,charge/life):clamp(rate*initialHitChance*charge)
      const active=rate>0?reached*uptime:0
      const zaps=gap?active/gap:0
      const count=Math.min(c.targets,get('blade_pillar_number_of_beams_to_create'))
      emit(blade,2,zaps,zaps*count)
      detail('刀刃寿命 / 单次充能',life+' / '+charge+' 秒')
      detail('充能覆盖率',reached?uptime*100:0,'%')
      detail('平均已充能刀刃',active,' 把')
      detail('持续电击频率',zaps,' 次/秒')
      detail('电击目标数',reached?count:0)
    }else detail('埋藏之刃联动','需启用裂地斩')
  }
  const shout=cry?g:c.intimidate?equipped(p,ids.cry):undefined
  const war=shout?warcry(shout,p,c):undefined
  let intimidation=0
  if(shout&&war){
    const fixed=c.simple&&!cry
    const frequency=cry?(perAction?1:war.attacks):hit.melee&&hit.attack?
      (fixed?rate*c.empowered/100:Math.min(rate,war.attacks)):0
    // In a combo the driving melee attack supplies the actual trigger chance.
    const trigger=perAction&&!fixed?1:initialHitChance
    const waves=frequency*war.maxHits*trigger
    emit(shout,0,frequency*Math.min(c.overlap,war.maxHits)*trigger,waves*Math.min(c.overlap,c.targets))
    intimidation=fixed?c.intimidateEffect/100:war.coverage
    if(!fixed){
      detail('威力合计 / 强化次数',war.power+' / '+war.empowered)
      detail('战吼次数',war.use.rate,' 次/秒')
      detail('消耗耐力球',war.charges,' 个/秒')
    }
    detail('触发震波',waves,' 次/秒')
    detail('威吓覆盖率',intimidation*100,'%')
    detail('敌人平均造成伤害降低',intimidation*10,'%')
  }
  if(parried)detail('被招架窗口',(combat.parryMs/1000+mod(p,'被招架减益额外持续（秒）'))*factor(mod(p,'被招架持续时间%')),' 秒')
  if(p.recentKillDamage)detail('近期击杀伤害提高',c.recent?p.recentKillDamage:0,'%')
  if(area!==1)detail('效果范围提高',(area-1)*100,'%')

  return {hit,target,use,rate,streams,details,detail,intimidation,sand,cry,diskTicks,diskGap,range,shots}
}
