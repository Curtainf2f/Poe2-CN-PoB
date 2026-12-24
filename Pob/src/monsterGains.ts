import {battle} from './battle.ts'
import type {Conditions,Profile} from './battleRules.ts'
import {character,round} from './character.ts'
import {groupReservation,minionAttack} from './mechanics.ts'
import {spiritBudget,skills,type Link} from './gems.ts'
import {slots,weaponLabel,type Item} from './equipment.ts'
import {elements,type Stat} from './affixes.ts'
import type {Library} from './plans.ts'
import {affectsDamage,bondedStat} from './totals.ts'
import {modStatus} from './parser.ts'
import {simulateCombo} from './combo.ts'
import {resolveStep,utility,type Combo} from './comboSteps.ts'
import {encounter} from './encounter.ts'
import {areaChange,outputGain,percent} from './output.ts'
import {ratingDefaults} from './rating.ts'

type Simulation=ReturnType<typeof battle>
type Metrics={dps:number,area:number|null}
type Options={areaWeight?:number,combo?:Combo}
export function gain(label:string,before:Metrics,after:Metrics,weight:number,local=false){
  const delta=after.dps-before.dps,dps=percent(before.dps,after.dps)
  const area=areaChange(before.area,after.area).percent
  return {label,delta,percent:dps,area,output:outputGain(dps,area,weight),local}
}
export type Gain=ReturnType<typeof gain>
const byOutput=(a:Gain,b:Gain)=>a.output===b.output?0:(b.output??-Infinity)-(a.output??-Infinity)
// The lead damage skill determines which trial affixes to offer. Every row
// still replays the whole combo with the same base profile and conditions.
export function gainSource(report:ReturnType<typeof encounter>,rotation?:ReturnType<typeof simulateCombo>,p?:Profile,c?:Conditions){
  if(!rotation)return report.active
  for(const row of rotation.rows){
    if(!row.enabled||!row.group)continue
    const sourceReport=p&&c&&row.mode&&row.mode!==p.loadout.mode?encounter(p.alternate(row.mode),c):report
    const source=sourceReport.results.find(r=>r.index+1===row.group&&!utility(r.g.id))
    if(source)return source
  }
}
function measure(g:Link,p:Profile,c:Conditions,choice:number,combo?:Combo,sim?:Simulation):Metrics|undefined{
  if(combo?.enabled){
    const {dps,area}=simulateCombo(p,c,combo)
    return dps==null?undefined:{dps,area}
  }
  const r=sim??battle(g,p,c,choice)
  if(r.base)return {dps:r.total,area:r.area}
}

// Every candidate starts from the same profile, including resource limits,
// per-hand rounding, banner coverage and ailment uptime.
export function trialGains(g:Link,p:Profile,c:Conditions,choice:number,sim:Simulation,amount:number,
  {areaWeight=ratingDefaults.area,combo}:Options={}){
  // Apply trial stats before the combo re-evaluates passives on each action.
  if(combo?.enabled&&p.passiveState)p=p.passiveState.base
  const current=measure(g,p,c,choice,combo,sim)
  if(!sim.base||!current)return []
  const attack=sim.base.hit.attack,kind=attack?'攻击':'法术'
  const result:Gain[]=[]
  function test(label:string,apply:(base:Profile)=>Profile){
    // Generic affix trials affect both sets, unlike a local weapon affix.
    const profile=apply(p)
    profile.alternate=mode=>apply(p.alternate(mode))
    const next=measure(g,profile,c,choice,combo)
    if(next)result.push(gain(label,current!,next,areaWeight))
  }
  const inc=(name:string,n=amount,unit='%')=>{
    test(name+' +'+n+unit,base=>{
      const skillStats=new Map(base.skillStats),key=name+unit
      skillStats.set(key,(skillStats.get(key)??0)+n)
      return {...base,skillStats}
    })
  }
  const addLevel=(tag:string)=>test('所有'+tag+'技能等级 +1',base=>{
    const skillStats=new Map(base.skillStats),key='技能等级:'+tag
    skillStats.set(key,(skillStats.get(key)??0)+1)
    const budget=spiritBudget({...base.loadout,spirit:base.spiritTotal},g=>groupReservation(g,skillStats),base.grantGroups)
    return {...base,skillStats,...budget}
  })
  if(sim.minions.length){
    for(const key of ['召唤生物伤害','召唤生物攻击速度','召唤生物暴击率','召唤生物暴击伤害加成'])inc(key)
    if(minionAttack(g.id)?.radius)inc('召唤生物效果区域')
    if(sim.minions.every(s=>s.level<40))addLevel('召唤生物')
    if(minionAttack(g.id)&&!combo?.enabled)return result.sort(byOutput)
  }
  inc('伤害')
  if(current.area!=null)inc('效果区域')
  const gem=skills.get(g.id)!
  if(sim.base.hit.level<40){
    const tag=gem.tags.includes('近战')?'近战':gem.tags.includes(kind)?kind:''
    addLevel(tag)
  }
  inc(kind+'速度')
  if(sim.base.hit.ammo)inc('战弩装填速度')
  if(sim.base.hit.canIgnite&&sim.base.hit.hands.some(h=>h.ignite)){
    inc('点燃强度')
    inc('易燃强度')
    inc('点燃加速')
    inc('点燃持续时间')
  }
  inc('暴击率')
  inc('暴击伤害加成')
  if(attack){
    inc('命中值')
    inc('命中值',amount*10,'')
  }
  const types=combo?.enabled?elements:sim.byType.map(d=>d.element)
  if(types.some(e=>e!=='物理'&&e!=='混沌')){
    inc('元素伤害')
    inc('元素穿透')
  }
  if(types.includes('闪电'))inc('感电几率')
  if(c.grade>=2)inc('对稀有或传奇击中伤害')
  if(c.grade===3)inc('对传奇暴击伤害加成')
  for(const el of types){
    inc(el+'伤害')
    if(el!=='物理'&&el!=='混沌')inc(el+'穿透')
  }
  inc('冷却回复速度')
  for(const element of elements){
    const roll={value:amount,min:null,max:null}
    const stat:Stat={statId:'trial',raw:'',element,scope:attack?'attack':'spell',low:roll,high:roll,unit:'range'}
    test(kind+'附加 '+amount+' '+element+'伤害',base=>({...base,equipment:{...base.equipment,added:[...base.equipment.added,stat]}}))
  }
  return result.sort(byOutput)
}

// Local weapon affixes are already baked into the imported panel. Invert
// only simple cases, and mark those estimates separately from global stats.
function undoLocal(item:Item,s:Stat){
  const id=s.statId,stats=item.mods.flatMap(m=>m.stats)
  if(s.scope==='weapon'&&s.element&&s.low&&s.high){
    const d=item.damage[s.element]
    if(!d||item.unknownElements.length||item.quality||stats.some(a=>a.statId==='mod:'+s.element+'伤害提高#%'))return false
    const min=d.min-s.low.value,max=d.max-s.high.value
    if(min<0||min>max)return false
    item.damage[s.element]={...d,min,max}
    if(s.element==='物理')item.physicalDamage=item.damage.物理!
    if(!max)delete item.damage[s.element]
    return true
  }
  if(!s.value)return false
  const same=stats.filter(a=>a.statId===id)
  if(same.length>1&&id!=='attack_speed_increased'&&id!=='critical_chance_increased')return false
  // Corruption and ordinary local increases share a single additive pool.
  const others=same.reduce((sum,a)=>sum+(a===s?0:a.value??0),0)
  const mult=(100+others+s.value)/(100+others)
  if(mult<=0)return false
  if(id==='attack_speed_increased'&&item.attacksPerSecond){
    item.attacksPerSecond=round(item.attacksPerSecond/mult)
    const reload=parseFloat(item.panel.装填时间)
    if(reload>0)item.panel={...item.panel,装填时间:String(reload*mult)}
  }
  else if(id==='critical_chance_increased'&&item.criticalChance)item.criticalChance=round(item.criticalChance/mult)
  else if(id==='mod:物理伤害提高#%'&&item.damage.物理&&!item.quality){
    const d=item.damage.物理
    item.damage.物理=item.physicalDamage={...d,min:Math.round(d.min/mult),max:Math.round(d.max/mult)}
  }else return false
  return true
}

export function equipmentGains(library:Library,g:Link,p:Profile,c:Conditions,choice:number,sim:Simulation,
  {areaWeight=ratingDefaults.area,combo}:Options={}){
  const rows:Gain[]=[],skipped:string[]=[]
  const current=measure(g,p,c,choice,combo,sim)
  if(!current)return {rows,skipped}
  const modes=new Set(combo?.enabled?[p.loadout.mode,...combo.steps.filter(s=>s.enabled)
    .map(s=>resolveStep(p.loadout.groups,s).mode??p.loadout.mode)]:[g.weaponSet??p.loadout.mode])
  const mixed=modes.size>1
  const seen=new Set<number>()
  for(const mode of modes){
    if(!p.sets.includes(mode))continue
    const base=mode===p.loadout.mode?p:p.alternate(mode)
    const excluded=new Map(base.excluded.map(e=>[e.stat,e.code]))
    for(const slot of slots){
      const index=base.activeGear[slot],item=index==null?undefined:library.items[index]
      if(index==null||!item||item.flask||seen.has(index))continue
      seen.add(index)
      const hand=slot==='主手'||slot==='副手'
      const prefix=mixed&&hand?'武器组 '+weaponLabel(base.loadout.mode)+' · ':''
      for(const m of item.mods)for(let i=0;i<m.stats.length;i++){
        const s=m.stats[i]
        const paired=s.statId==='mod:伏击使用此武器击中会在击中时'&&m.stats[i+1]?.statId==='mod:施加等同于所造成伤害#%的腐化之血'?m.stats[++i]:undefined
        const label=prefix+slot+' · '+s.raw.trim()+(paired?' '+paired.raw.trim():'')
        const reason=excluded.get(s)
        const local=reason==='damage'||reason==='weapon'
        // Leave non-offensive stats out, but show supported zero gains (e.g. capped accuracy).
        if(reason==='bonded')continue
        const effective=base.equipment.bonded&&modStatus(m,s.raw)==='bonded'?bondedStat(s):s
        if(!affectsDamage(effective)){
          if(reason==='unknown')skipped.push(label)
          continue
        }
        const copy={...item,damage:{...item.damage}}
        if(local?!undoLocal(copy,s):!!reason||!effective.statId){
          skipped.push(label)
          continue
        }
        copy.mods=item.mods.map(mod=>mod===m?{...mod,stats:mod.stats.filter(a=>a!==s&&a!==paired)}:mod)
        const items=library.items.slice()
        items[index]=copy
        const next=measure(g,character({...library,items},library.active,p.loadout.mode),c,choice,combo)
        if(next)rows.push(gain(label,next,current,areaWeight,local))
        else skipped.push(label)
      }
    }
  }
  return {rows:rows.sort(byOutput),skipped}
}
