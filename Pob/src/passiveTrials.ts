// Isolated mechanics for effects with no actor or baseline in the selected
// build (e.g. companion life, an enemy debuff, or spell projectile count).
// Never promote a projected effect to a player stat or a rating input.
import {evaluateEvent} from './passiveEvents.ts'
import type {Profile} from './battleRules.ts'
export type TrialKind='event'|'quantity'|'speed'|'expiry'|'chance'|'surpassing'|'points'|'fraction'|'flat'|'intercept'|'explosion'
export type Trial={id:number,choice?:number,indices?:number[],covered?:string[],line:string,key:string,kind:TrialKind,amount:number,more?:boolean}
export const trialLabels:Record<TrialKind,string>={
  event:'条件或事件试算',quantity:'属性或伤害',speed:'基础耗时',expiry:'基础持续时间',chance:'符合条件的触发次数',
  surpassing:'可超额触发次数',points:'基础百分比',fraction:'换算来源',flat:'基础数值',
  intercept:'承伤分摊前的击中',explosion:'被击杀敌人的生命上限'
}
export function trialFor(id:number,line:string,source:string):Trial|undefined{
  if(!line||!source)return
  const make=(kind:TrialKind,key:string,amount:number,more=false):Trial=>({kind,key:kind+'/'+key.toLowerCase(),amount,more,id,line})
  const intercept=source.match(/^(\d+)% of Damage from Hits is taken from your (nearest Totem|Damageable Companion|nearest Shade)'s Life before you$/)
  if(intercept)return make('intercept',intercept[2],+intercept[1])
  const explosion=source.match(/^(.+) have a (\d+)% chance to Explode, dealing (\d+%|a tenth|a quarter) of their maximum Life as (Fire|Physical|Chaos) Damage$/i)
  if(explosion){
    const share=explosion[3]==='a tenth'?10:explosion[3]==='a quarter'?25:parseFloat(explosion[3])
    return make('explosion',source,+explosion[2]*share/100)
  }
  const added=source.match(/^(Minions|Companions) Gain (\d+)% of (Physical|Elemental) Damage as (?:Extra )?(\w+) Damage$/i)
  if(added)return make('fraction',added[1]+added[3]+added[4],+added[2])
  const passive=source.match(/^(Minions|Totems|Companions) Regenerate (\d+(?:\.\d+)?)% of maximum (Life|Mana) per second$/i)
  if(passive)return make('fraction',passive[1]+' regen '+passive[3],+passive[2])
  const limit=source.match(/^(Temporary Minion|Orb|Fissure) Skills have \+(\d+) to Limit(?: of Minions summoned)?$/)
  if(limit)return make('flat',limit[1]+' limit',+limit[2])
  const projectiles=source.match(/^((?:Grenade |Fragment )?Skills) fire (an|\d+) additional Projectiles?$/i)
  if(projectiles)return make('flat',projectiles[1]+' projectiles',projectiles[2]==='an'?1:+projectiles[2])
  const extra=source.match(/^\+(\d+) to (Trap Limit|Ballista Totem Limit)$/)
  if(extra)return make('flat',extra[2],+extra[1])
  const quality=source.match(/^\+(\d+)% to Quality of all Skills$/)
  if(quality)return make('points','Quality of all Skills',+quality[1])
  // One complete stat only. A formula cannot safely infer the context of
  // dangling fragments, nested per-stat caps, or alternative options.
  if(/^[• ]|[:;]$|,\s| per |for each | up to\b|instead of|if you've$| when$| for$| and then | while wielding | with (?:Swords|Axes|Bows|Daggers|Maces|Crossbows|One Handed|Two Handed)/i.test(source))return
  const mod=source.match(/^([A-Za-z' -]*?)(\d+(?:\.\d+)?)% (increased|reduced|more|less) ([A-Za-z' -]+)$/i)
  if(mod){
    const [,actor,value,op,stat]=mod
    const speed=/^(?:Totem Placement speed|Stun Recovery|Cooldown Recovery Rate|Cast Speed|Attack Speed|Skill Speed|Projectile Speed|Movement Speed)$/i.test(stat)
    const sign=/reduced|less/i.test(op)?-1:1
    return make(speed?'speed':'quantity',actor+stat,+value*sign,/more|less/i.test(op))
  }
  const faster=source.match(/^((?:Buffs|Debuffs) on you expire|Archon recovery period expires|Minions Revive) (\d+)% (faster|slower)$/i)
  if(faster)return make('expiry',faster[1],+faster[2]*(faster[3]==='faster'?1:-1))
  const proc=source.match(/^([A-Za-z' -]*?)\+?(\d+(?:\.\d+)?)% (surpassing )?chance (to |for |when |on |that )(.+)$/i)
  if(proc&&!/\d+%/.test(proc[5]))return make(proc[3]?'surpassing':'chance',proc[1]+proc[4]+proc[5],+proc[2])
  const points=source.match(/^((?:Totems|Minions|Companions) (?:have|gain) )\+?(\d+)% (to (?:all )?(?:Maximum )?(?:Fire|Cold|Lightning|Elemental|Chaos) Resistances?|additional Physical Damage Reduction)$/)
  if(points)return make('points',points[1]+points[3],+points[2])
  const fraction=source.match(/^(Companions gain|Minions gain|Minions Recoup|Recover|Totems Regenerate|Leech|Gain) (\d+(?:\.\d+)?)% (Damage as Extra [a-zA-Z]+ Damage|of (?:their |your )?maximum (?:Life|Mana|Energy Shield) [A-Za-z ]+|of Damage taken as Life)$/)
  if(fraction)return make('fraction',fraction[1]+' '+fraction[3],+fraction[2])
  const flat=source.match(/^([+-]\d+(?:\.\d+)?) (to (?:maximum |Maximum |Limit |Level |number |Skill |Critical |Minion |Companion )[a-zA-Z ]+|metres? to [A-Za-z ]+)$/)
  if(flat)return make('flat',flat[2],+flat[1])
  const special=source.match(/^(Break|Remnants can be collected from|Hits against you have|Leech Life|Hits Break) (\d+)% (increased Armour|further away|reduced Critical Damage Bonus|increased Armour on targets with Ailments)$/)
  if(special)return make('quantity',special[1]+special[3],+special[2]*(special[3].startsWith('reduced')?-1:1))
}

export function evaluateTrials(trials:Trial[],base:number,p?:Profile){
  const groups=new Map<string,Trial[]>()
  for(const t of trials){
    const list=groups.get(t.key)??[]
    list.push(t)
    groups.set(t.key,list)
  }
  return [...groups.values()].map(entries=>{
    const {key,kind}=entries[0]
    if(kind==='event')return {key,kind,entries,...evaluateEvent(entries[0],base,p)}
    let inc=0,mult=1
    for(const t of entries)if(t.more)mult*=Math.max(0,1+t.amount/100)
    else inc+=t.amount
    const factor=Math.max(0,1+inc/100)*mult
    const number=(v:number)=>Number(v.toFixed(4))
    const event=kind==='chance'||kind==='surpassing'
    const amount=event?Math.floor(base):base
    const proc=kind==='surpassing'?inc/100:Math.min(1,inc/100)
    const result=kind==='intercept'?amount*Math.min(100,inc)/100:kind==='explosion'?amount*inc/100:
      event?amount*proc:kind==='expiry'||kind==='speed'?factor?amount/factor:null:
      kind==='points'||kind==='flat'?amount+inc:kind==='fraction'?amount*inc/100:amount*factor
    const summary=kind==='intercept'?'代承者生命足够时分摊 '+number(result!)+'，自身承受 '+number(amount-result!):
      kind==='explosion'?'每次符合条件的击杀，爆炸期望基础伤害 '+number(result!):
      event?amount+' 次机会，期望触发 '+number(result!)+' 次':
      kind==='speed'?'速度 × '+number(factor)+'，耗时 '+amount+' → '+(result==null?'无法完成':number(result)):
      kind==='fraction'?amount+' × '+inc+'% = '+number(result!):
      amount+(kind==='points'?'%':'')+' → '+(result==null?'无期限':number(result)+(kind==='points'?'%':''))
    return {key,kind,entries,result,summary}
  })
}
