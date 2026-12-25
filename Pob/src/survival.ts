import {elements} from './affixes.ts'
import {mitigatedPhysical} from './battle.ts'
import {resistanceCap} from './character.ts'
import {clamp,factor,lifeDelaySeconds,mod,row,type Profile} from './battleRules.ts'
import {combat} from './mechanics.ts'
import type {Item} from './equipment.ts'
import type {Preferences} from './rating.ts'

// Solve x * (1 - min(cap, A / (A + 10x))) = pool. A fixed reduction
// derived from the average test hit would overstate survival against heavy hits.
export function physicalThreshold(pool:number,armour:number,extra=0,cap=combat.playerPhysicalCap/100){
  const remaining=1-extra/100
  if(remaining<=0)return pool/(1-cap)
  const b=pool+armour*extra/1000
  return Math.min(pool/(1-cap),(b+Math.sqrt(b*b+0.4*armour*pool*remaining))/(2*remaining))
}
export function deflectChance(rating:number,accuracy:number,panel=false){
  if(rating<1)return 0
  const chance=150*rating*12/(100*accuracy+12*rating)
  return clamp(panel?Math.floor(chance):100-Math.round(100-chance),0,95)
}
function defences(p:Profile,level:number,shield:number,panel=false){
  const armour=Math.max(0,row(p,'护甲')),evasion=Math.max(0,row(p,'闪避值'))
  const accuracy=combat.monsterAccuracy[level-1]*factor(mod(p,'敌方命中距离惩罚%'))
  const rawEvade=evasion?95*evasion/(evasion+4*accuracy):0
  const chance=mod(p,'无法闪避')?0:Math.min(p.skillStats.get('固定闪避上限%')??95,panel?Math.floor(rawEvade):100-Math.round(100-rawEvade))
  const evade=mod(p,'闪避不幸')?chance*chance/100:chance
  const deflection=row(p,'偏转值'),baseChance=deflectChance(deflection,accuracy,panel)
  const deflect=mod(p,'必定偏转%')?100:mod(p,'偏转幸运%')?baseChance*(2-baseChance/100):baseChance
  const elementalArmour=mod(p,'护甲作用于元素%')+Math.floor(baseChance/5)*mod(p,'每5%偏转元素护甲%')
  const prevented=clamp(40+mod(p,'偏转阻挡%'),0,100)
  const multiplied=armour*factor(mod(p,'护甲防御总增%'))
  const appliedTo=(type:string)=>{
    if(type==='物理')return multiplied+shield*mod(p,'护盾提供防御护甲%')/100+(mod(p,'防御护甲附加闪避')?evasion:0)
    const elemental=type!=='混沌'
    return Math.floor((multiplied*(mod(p,'护甲作用于'+type+'%')+(elemental?elementalArmour:0))+
      (elemental?evasion*mod(p,'闪避提供元素护甲%'):0))/100)
  }
  return {armour,evasion,accuracy,evade,deflection,deflect,prevented,appliedTo}
}

// Reference values inferred from the two level-91 CN character sheets.
// Never replace the selected monster level or test hit in survival scoring.
export function panelDefences(p:Profile){
  const level=Math.min(82,p.loadout.level)
  const {evade,deflect,prevented,appliedTo}=defences(p,level,row(p,'能量护盾上限'),true)
  const {armour,evasion}=p.equipment.itemDefences
  const applied=elements.map(type=>({type,armour:appliedTo(type)}))
  return {level,itemArmour:armour,itemEvasion:evasion,evade,deflect,prevented,applied}
}
export function survival(p:Profile,offhand:Item|undefined,level:number,o:Preferences,emptyShield=false){
  const life=Math.floor(row(p,'生命上限')*Math.max(0,100-mod(p,'保留生命%'))/100)
  // 神圣仪式 scales with current shield. Leave maximum-shield stats on the profile intact.
  const shield=emptyShield?0:row(p,'能量护盾上限')
  const delayedLifePercent=mod(p,'击中生命损失延后%'),delay=delayedLifePercent/100
  const {armour,evasion,accuracy,evade,deflection,deflect,prevented,appliedTo}=defences(p,level,shield)
  const hit=o.hit||combat.monsterDamage[level-1]
  const panel=offhand?.panel.格挡率??offhand?.panel.格挡几率??''
  const blockBase=p.hands.shield&&mod(p,'持盾替代格挡率%')||parseFloat(panel)||0
  const block=mod(p,'无法格挡')?0:clamp(blockBase*factor(mod(p,'格挡率%')),0,mod(p,'固定格挡上限%')||Math.min(90,combat.playerBlockCap+mod(p,'格挡率上限%')))
  const deflectReduction=deflect*prevented/100
  const through=o.avoid?(1-evade/100)*(1-block/100*(1-mod(p,'格挡剩余承伤%')/100))*(1-deflectReduction/100):1
  const double=clamp(mod(p,'双倍防御护甲几率%')/100)
  const guard=mod(p,'巫术屏障%')?Math.min(5000,Math.floor((armour+evasion)*0.3)):0
  const helpers=['图腾','幽影','伙伴'].map(name=>({part:mod(p,name+'分摊%')/100,pool:mod(p,name+'实际生命%')||hit*mod(p,name+'可分摊%')/100})).filter(x=>x.part&&x.pool)
  const afterTransfer=(n:number)=>Math.max(0,n-helpers.reduce((s,h)=>s+Math.min(h.pool,h.part*n),0))
  const night=mod(p,'夜卫代承')&&mod(p,'夜卫可用%')?mod(p,'夜卫基础上限')+p.loadout.level*mod(p,'每级夜卫上限'):0
  const guardPoints=mod(p,'格挡提供防卫%')
  const bypass=clamp(mod(p,'穿透自身护盾%')/100)
  const manaMax=row(p,'魔力上限')
  const maxAfterTransfer=(n:number)=>{
    if(!helpers.length)return n
    let a=n,b=n+helpers.reduce((s,h)=>s+h.pool,0)
    for(let i=0;i<42;i++){
      const mid=(a+b)/2
      if(afterTransfer(mid)<n)a=mid
      else b=mid
    }
    return b
  }
  const critical=factor(mod(p,'受击额外暴击伤害%'))
  const future=factor(mod(p,'四秒后追加承伤%'))
  const mitigate=(raw:number,arm:number,extra:number,cap:number)=>mitigatedPhysical(raw,arm,extra,cap)*(1-double)+
    (double?mitigatedPhysical(raw,arm*2,extra,cap)*double:0)
  const rawLines=elements.map(type=>{
    const elemental=type!=='物理'&&type!=='混沌'
    const wardEligible=elemental||!!mod(p,'屏障防御物理混沌')
    const ward=guardPoints+(wardEligible?guard:0)
    const shieldPool=shield*(type==='混沌'?0.5:1)+ward,pool=life+shieldPool
    const maxRes=resistanceCap(p,type)
    const resist=type==='物理'?null:Math.min(maxRes,row(p,type+'抗性'))
    const adaptation=mod(p,type+'适应%')*mod(p,'适应每层减伤%')*(1+mod(p,'适应效果翻倍'))
    const fraction=(1-(resist??0)/100)*factor(mod(p,'承伤总增%'))*(elemental?factor(mod(p,'元素承伤总增%')):1)*factor(-adaptation)*factor(-mod(p,'衰弱敌人减伤%'))
    const applied=appliedTo(type)
    const extra=type==='物理'?mod(p,'额外物理减免%'):0
    const cap=(type==='物理'?p.skillStats.get('固定物理减免上限%')??combat.playerPhysicalCap:combat.playerPhysicalCap)/100
    // Only the life portion can be deferred. The full loss still enters the mean.
    // Mana can only protect life damage and is spent at the configured
    // ratio. Do not count the entire pool when one hit cannot drain it.
    const share=clamp((mod(p,'魔力先于生命%')+(elemental?mod(p,'元素魔力先于生命%'):0))/100,0,1)
    // Delaying a loss raises the instantaneous threshold, but cannot make
    // more mana available per point of life over a sustained encounter.
    const manaFor=(hp:number)=>share===1?manaMax:Math.min(manaMax,hp*share/(1-share))
    const manaPool=manaFor(life)
    const immune=type==='混沌'&&!!mod(p,'免疫混沌与流血')
    const instantPool=life/(1-delay)
    const budget=instantPool+manaFor(instantPool)
    const effective=bypass?Math.min(budget+shieldPool,budget/bypass):budget+shieldPool
    const flat=type==='物理'?mod(p,'受物理击中减伤值%'):0
    // An entered ally pool is finite, so a large hit cannot be mitigated
    // by scaling that pool up with the test hit.
    const strict=maxAfterTransfer(Math.max(effective,night)+flat)
    // Armour sees the hit before resistances. Invert in the opposite order.
    const limit=immune||!fraction||!critical?Infinity:physicalThreshold(strict/fraction,applied,extra,cap)/critical
    const suffered=mitigate(hit*critical,applied,extra,cap)*fraction
    const unguarded=Math.max(0,afterTransfer(suffered)-flat)
    const taken=immune||unguarded<=night?0:unguarded
    const remainder=Math.max(taken*bypass,taken-shieldPool),manaLoss=Math.min(manaMax,remainder*share)
    const lifeLoss=remainder-manaLoss,delayedLife=lifeLoss*delay
    return {type,limit,taken,resist,maxRes,pool:bypass?Math.min(pool+manaPool,(life+manaPool)/bypass):pool+manaPool,
      manaLoss,instantLife:lifeLoss-delayedLife,delayedLife,applied,extra,cap,fraction,immune,flat,wardEligible,manaShare:share,
      delayedPerSecond:delayedLife/lifeDelaySeconds,included:o.element==='全部'||o.element===type}
  })
  // Split the incoming hit once, then mitigate each portion against its
  // destination resistance and armour. A single shared ES pool absorbs
  // non-bypassing portions, with chaos costing two ES per damage.
  const random=mod(p,'物理受击随机转元素%')
  const split=(source:typeof rawLines[number],destination='')=>{
    const transfers=rawLines.map(other=>(mod(p,'承受'+source.type+'转'+other.type+'%')+(other.type===destination?random:0))/100)
    const total=transfers.reduce((s,n)=>s+n,0)
    if(!total)return source
    const parts=rawLines.flatMap((line,i)=>{
      const share=line===source?Math.max(0,1-total):transfers[i]/Math.max(1,total)
      return share&&!line.immune?[{line,share,damage:0}]:[]
    })
    const fullyProtected=parts.length>0&&parts.every(part=>part.line.wardEligible)
    const losses=(size:number,average=false)=>{
      const mitigatePart=average?mitigate:mitigatedPhysical
      let raw=0
      for(const part of parts){
        const {line,share}=part
        part.damage=mitigatePart(size*share*critical,line.applied,line.extra,line.cap)*line.fraction
        raw+=part.damage
      }
      // The ally pool and ward are shared across the hit. Flat physical
      // reduction applies to the physical remainder only, never to fire etc.
      const ratio=raw?afterTransfer(raw)/raw:0
      let taken=0,eligible=0,shieldCost=0,manaPart=0
      for(const {line,damage} of parts){
        const value=Math.max(0,damage*ratio-line.flat)
        taken+=value
        if(line.wardEligible)eligible+=value
        shieldCost+=value*(line.type==='混沌'?2:1)
        manaPart+=value*line.manaShare
      }
      if(taken<=night)taken=shieldCost=manaPart=eligible=0
      const ward=guardPoints+(fullyProtected?guard:Math.min(eligible,guard))
      const exposed=shieldCost?Math.max(bypass,1-shield/shieldCost-(taken?ward/taken:0)):0
      const manaLoss=Math.min(manaMax,exposed*manaPart)
      return {taken,manaLoss,lifeLoss:taken*exposed-manaLoss,shieldCost,manaPart,ward}
    }
    const {taken,manaLoss,lifeLoss,shieldCost,manaPart,ward}=losses(hit,true)
    const available=life/(1-delay)
    let low=0,high=life+shield+manaMax+1
    while(high<1e12&&losses(high).lifeLoss<available)high*=2
    for(let i=0;i<48;i++){
      const mid=(low+high)/2
      if(losses(mid).lifeLoss<available)low=mid
      else high=mid
    }
    const mana=Math.min(manaMax,manaPart?life*manaPart/Math.max(1e-9,taken-manaPart):0)
    const pool=Math.min(life+mana+ward+(shieldCost?shield*taken/shieldCost:0),bypass?(life+mana)/bypass:Infinity)
    return {...source,immune:!parts.length,limit:parts.length?high:Infinity,pool,taken,manaLoss,instantLife:lifeLoss*(1-delay),
      delayedLife:lifeLoss*delay,delayedPerSecond:lifeLoss*delay/lifeDelaySeconds}
  }
  const lines=!mod(p,'承伤转移')&&!random?rawLines:rawLines.map(source=>{
    if(!random||source.type!=='物理')return split(source)
    const outcomes=['火焰','冰霜','闪电'].map(type=>split(source,type))
    const result={...outcomes[0],limit:Math.min(...outcomes.map(o=>o.limit))}
    for(const k of ['taken','manaLoss','instantLife','delayedLife','delayedPerSecond'] as const)
      result[k]=outcomes.reduce((s,x)=>s+x[k]/3,0)
    // Average the loss fractions, since ward and mana can vary by destination.
    const loss=outcomes.reduce((sum,x)=>sum+x.taken/x.pool,0)/outcomes.length
    if(loss>0)result.pool=result.taken/loss
    return result
  })
  const used=lines.filter(r=>r.included)
  const weakest=used.reduce((a,b)=>a.limit<=b.limit?a:b)
  // Model independent equal-probability pure hits, not five fragments of one hit.
  const meanLoss=through*future*used.reduce((total,line)=>total+line.taken/line.pool,0)/used.length
  return {life,shield,armour,accuracy,hit,evade,block,deflection,deflect,prevented,deflectReduction,delayedLifePercent,lines,weakest,mean:hit/meanLoss}
}
