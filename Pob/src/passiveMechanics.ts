// Non-DPS calculations share the same active-set stats as combat. These
// numbers describe one event, not a permanent multiplier to the score.
import type {Profile} from './battleRules.ts'
import {expandedMetrics} from './passiveExpansion.ts'

type Add=(key:string,n:number)=>unknown
const pools:Record<string,string>={Life:'生命',Mana:'魔力','Energy Shield':'护盾'}
const defences:Record<string,string>={Stun:'晕眩',Ailment:'异常',Freeze:'冻结'}
const chargeNames:Record<string,string>={Endurance:'耐力',Power:'暴击',Frenzy:'狂怒'}
const stats:Record<string,string>={
  'Projectile Speed':'投射物速度',
  'Trap Damage':'陷阱伤害','Warcry Duration':'战吼持续时间','Ballista damage':'弩炮伤害',
  'Ballista Critical Damage Bonus':'弩炮暴击伤害加成','Ballista Immobilisation buildup':'弩炮定身积累',
  'Area of Effect for Skills used by Totems':'图腾范围效果','Magnitude of Non-Damaging Ailments you inflict':'非伤害型异常强度',
  'chance to inflict Ailments with Projectiles':'投射物异常几率',
  'Life Recovery from Flasks used when on Low Life':'低血药剂生命回复',
  'Stun Threshold':'晕眩阈值','Elemental Ailment Threshold':'元素异常阈值','Freeze Threshold':'冻结阈值',
  'Ailment Threshold':'异常阈值','Energy Shield Recharge Rate':'护盾充能速度',
  'speed of Recoup Effects':'吸纳速度','Presence Area of Effect':'存在范围','Parry Hit Area of Effect':'招架击中范围',
  'Movement Speed Penalty from using Skills while moving':'移动施放惩罚',
  'Slowing Potency of Debuffs on You':'受到减速强度','Effect of Chill on you':'受到冰缓效果',
  'Reservation Efficiency of Herald Skills':'捷技能保留效能','Cooldown Recovery Rate for throwing Traps':'陷阱冷却回复速度',
  'effect of Fully Broken Armour':'护甲完全破损效果','Curse Duration':'诅咒持续时间',
  'Mana Cost Efficiency of Command Skills':'指令消耗效能','Mana Cost Efficiency of Skills used by Totems':'图腾魔力消耗效能',
  'Cost Efficiency of Skills used by Totems':'图腾消耗效能','Flask Charges used from Mana Flasks':'使用的魔力药剂充能',
  'Immobilisation Buildup':'定身积累','Projectile Stun Buildup':'投射物眩晕积累',
  'Hazard Damage':'危害伤害','Magnitude of Non-Damaging Ailments you inflict with Critical Hits':'暴击非伤害型异常强度',
  'Magnitude of Bleeding you inflict with Critical Hits':'暴击流血强度'
}
const flags:Record<string,string>={
  'Life Recharges instead of Energy Shield':'护盾改为生命充能',
  'Cannot be Blinded':'自身免疫致盲%',
  'Immune to Poison':'免疫中毒',
  'You cannot be Electrocuted':'免疫触电',
  'Energy Shield does not Recharge':'护盾不充能',
  'You can apply an additional Curse':'诅咒额外上限',
  'Double Activation Delay of Curses':'诅咒延迟翻倍',
  'Curses you inflict have infinite Duration':'诅咒永久',
  'Skills can store up to double their maximum Glory':'双倍荣耀上限',
  'Maximum Life is 1':'生命固定为一',
  'Immune to Chaos Damage and Bleeding':'免疫混沌与流血',
  'No inherent Mana Regeneration':'无固有魔力再生',
  'Gain Accuracy Rating equal to your Intelligence':'智慧提供命中',
  'Gain Accuracy Rating equal to your Strength':'力量提供命中',
  'Skills gain a Base Life Cost equal to Base Mana Cost':'额外基础生命消耗',
  'Double the number of your Poisons that targets can be affected by at the same time':'中毒上限翻倍',
  'Elemental Damage also Contributes to Bleeding Magnitude':'元素流血',
  'Immune to Hinder':'免疫缓速','Immune to Maim':'免疫瘫痪',
  'Strikes deal Splash Damage':'打击溅射',
  'Blind you inflict with Hits against Enemies is also applied to You':'击中致盲反射',
  'Intimidate enemies in your Presence on kill':'击败威吓',
  'Modifiers which add a percentage of maximum Energy Shield to your Stun or Ailment Threshold add a percentage of maximum Mana to your Stun or Ailment Threshold instead':'魔力替代护盾阈值',
  'Gain Stun Threshold equal to the lowest of Evasion and Armour on your Helmet':'头盔最低防御提供晕眩阈值',
  'Gain Ailment Threshold equal to the lowest of Evasion and Armour on your Boots':'鞋子最低防御提供异常阈值'
}
const modifiers:[RegExp,string][]=[
  [/^Every 10 Rage also grants (\d+)% increased Physical Damage$/,'每10怒火物理伤害%'],
  [/^Every 2 Rage also grants (\d+)% more Spell damage$/,'每2怒火法术伤害总增%'],
  [/^Every Rage also grants (\d+)% increased Armour$/,'每点怒火护甲%'],
  [/^Every Rage also grants (\d+)% increased Evasion Rating$/,'每点怒火闪避值%'],
  [/^Every Rage also grants (\d+)% increased Stun Threshold$/,'每点怒火晕眩阈值%'],
  [/^Every Rage also grants (\d+)% increased Spell Damage$/,'每点怒火法术伤害%'],
  [/^Every Rage also grants you (\d+)% increased Minion Damage$/,'每点怒火召唤生物伤害%'],
  [/^Every five Rage also grants you (\d+)% increased Minion Attack Speed$/,'每5怒火召唤生物攻击速度%'],
  [/^Every Rage also grants (\d+)% increased Totem Damage$/,'每点怒火图腾伤害%'],
  [/^Every Rage also grants (\d+)% increased Totem Stun Buildup$/,'每点怒火图腾眩晕积累%'],
  [/^Banners gain (\d+) Glory per second$/,'旗帜每秒荣耀'],
  [/^\+([\d.]+) metres to Melee Strike Range$/,'近战打击额外距离'],
  [/^Spells Gain (\d+)% of Damage as extra Chaos Damage$/,'法术全部额外混沌%'],
  [/^Attacks Gain (\d+)% of Damage as extra Chaos Damage$/,'攻击全部额外混沌%'],
  [/^(\d+) Mana gained when you Block$/,'格挡获得魔力'],
  [/^(\d+)% of Mana Recovery from Flasks also applies to Life$/,'药剂魔力同时回复生命%'],
  [/^(\d+)% of Life Recovery from Flasks also applies to Mana$/,'药剂生命同时回复魔力%'],
  [/^Warcries have a minimum of (\d+) Power$/,'战吼最低威力'],
  [/^Warcry Skills have (\d+)% increased Area of Effect$/,'战吼范围效果%'],
  [/^(\d+)% faster start of inherent Rage loss$/,'怒火流失提前%'],
  [/^Allies in your Presence Regenerate (\d+)% of your Maximum Life per second$/,'在场友军再生生命%'],
  [/^Gain Physical Thorns damage equal to (\d+)% of Item Armour on Equipped Body Armour$/,'胸甲护甲提供荆棘%'],
  [/^\+(\d+)% to Thorns Critical Hit Chance$/,'荆棘附加暴击率%'],
  [/^(\d+)% of Thorns Damage Leeched as Life$/,'荆棘生命偷取%'],
  [/^Lose (\d+)% of maximum Life and Energy Shield when you use a Chaos Skill$/,'混沌技能损失生命护盾%'],
  [/^Your Curses have (\d+)% increased Effect if 50% of Curse Duration expired$/,'后半段诅咒强度%'],
  [/^(\d+)% less Life Recovery from Flasks$/,'药剂生命回复总降%'],
  [/^You Recoup (\d+)% of damage taken by your Shades as Life$/,'幽影承伤吸纳生命%'],
  [/^(\d+)% reduced effect of Shock on you$/i,'承受感电减效%'],
  [/^Gain (\d+) Rage when you summon a Totem$/,'召唤图腾获得怒火'],
  [/^Remove Corrupted Blood equal to (\d+)% of your maximum Life per second$/,'每秒移除腐化之血%'],
  [/^Leech Mana (\d+)% faster$/,'魔力偷取速度%'],
  [/^(\d+)% faster Curse Activation$/,'诅咒激活速度%'],
  [/^(\d+)% increased Curse Magnitudes$/,'诅咒强度%'],
  [/^(\d+)% reduced effect of Curses on you$/,'承受诅咒减效%'],
  [/^\+(\d+) Charm Slot$/,'额外咒符槽'],
  [/^Gain (\d+) Rage when you use a Life Flask$/,'使用生命药剂获得怒火'],
  [/^Gain (\d+) Rage when you kill a Bleeding Enemy$/,'击败流血敌人获得怒火'],
  [/^Recover (\d+)% of maximum Life on Killing a Bleeding Enemy$/,'击败流血敌人回复生命%'],
  [/^Regenerate (\d+)% of maximum Life over 1 second when Stunned$/,'被晕眩时再生生命%'],
  [/^Your Heavy Stun buildup empties (\d+)% faster$/,'重晕清空速度%'],
  [/^Regenerate Mana equal to (\d+)% of maximum Life per second$/,'生命提供魔力再生%'],
  [/^Lose (\d+)% of maximum Mana per Second$/,'每秒损失魔力%'],
  [/^Gain (\d+)% of Evasion Rating as extra Armour$/,'闪避提供护甲%'],
  [/^(\d+)% of Damage taken bypasses Energy Shield$/,'穿透自身护盾%'],
  [/^(\d+)% of Maximum Life Converted to Energy Shield$/,'生命转护盾%'],
  [/^\+(\d+) Life per 4 Dexterity$/,'每4敏捷生命'],
  [/^\+(\d+) to Buried Blade Limit$/,'埋藏之刃上限'],
  [/^You can apply \+(\d+) Maximum Impales on targets$/,'穿刺上限'],
  [/^Targets can be affected by \+(\d+) of your Poisons at the same time$/,'中毒上限'],
  [/^(\d+)% less Poison Duration$/,'中毒持续时间总降%'],
  [/^Charms gain ([\d.]+) charges per Second$/,'咒符每秒充能'],
  [/^(\d+)% of Spell Damage Leeched as Life$/,'法术生命偷取%'],
  [/^\+(\d+)% to Block chance$/,'格挡率%'],
  [/^\+(\d+) to Accuracy Rating$/,'命中值'],
  [/^\+(\d+)% to Critical Hit Chance of Herald Skills$/,'捷技能基础暴击率%'],
  [/^(\d+)% of Blood Loss on enemies Leeched as Life on Killing Blow$/,'击杀失血偷取%'],
  [/^Leech Life (\d+)% faster$/,'生命偷取速度%'],
  [/^(\d+)% increased Duration of Ignite, Shock and Chill on Enemies$/,'元素异常持续时间%'],
  [/^Gain (\d+) Rage when Hit by an Enemy$/,'被击中获得怒火'],
  [/^Recover (\d+) Life when you Block$/,'格挡获得生命'],
  [/^(\d+) Life gained when you Block$/,'格挡获得生命'],
  [/^Gain (\d+) Energy Shield when you Block$/,'格挡获得护盾'],
  [/^Recover (\d+)% of maximum Life for each Endurance Charge consumed$/,'每消耗耐力球回复生命%'],
  [/^Recover (\d+)% of maximum Mana when you consume a Power Charge$/,'消耗暴击球回复魔力%'],
  [/^Inherent loss of Rage is (\d+)% slower$/,'怒火流失减速%'],
  [/^Inherent Rage loss starts ([\d.]+) seconds? later$/,'怒火流失延后（秒）'],
  [/^Fragment Skills deal (\d+)% increased Damage$/,'碎片技能伤害%'],
  [/^Skills which create Fissures deal (\d+)% increased Damage$/,'裂隙技能伤害%'],
  [/^Attacks used by Ballistas have (\d+)% increased Attack Speed$/,'弩炮攻击速度%'],
  [/^Detonator skills have (\d+)% increased Area of Effect$/,'引爆技能范围效果%'],
  [/^Mark Skills have (\d+)% increased Use Speed$/,'印记施法速度%'],
  [/^(\d+)% more Stun Buildup with Critical Hits$/,'暴击眩晕积累总增%'],
  [/^Aura Skills have (\d+)% increased Magnitudes$/,'光环强度%'],
  [/^Banner Skills have (\d+)% increased Aura Magnitudes$/,'旗帜光环强度%'],
  [/^Minions cause (\d+)% increased Stun Buildup$/,'召唤生物眩晕积累%'],
  [/^(\d+)% Surpassing chance to extract an additional Impale$/i,'额外拔除穿刺%'],
  [/^Gain (\d+)% of Physical Damage as extra Chaos Damage$/,'物理额外混沌%'],
  [/^Gain (\d+)% of Cold damage as Extra Lightning damage$/,'冰霜额外闪电%'],
  [/^Gain (\d+)% of Lightning damage as Extra Cold damage$/,'闪电额外冰霜%'],
  [/^Gain (\d+)% of Damage as Extra Damage of a random Element$/,'全部额外随机元素%'],
  [/^\+(\d+)% to maximum Block chance$/,'格挡率上限%'],
  [/^Reserves (\d+)% of Life$/,'保留生命%'],
  [/^\+(\d+) to Maximum Spirit per 25 Maximum Life$/,'每25生命提供精魂'],
  [/^\+(\d+) to Maximum Mana per 6 Maximum Life$/,'每6生命提供魔力'],
  [/^\+(\d+) to Maximum Energy Shield per 8 Maximum Life$/,'每8生命提供护盾'],
  [/^Generate (\d+) Glory when you kill an enemy$/,'击败荣耀'],
  [/^Your Strikes are Vampirically Boosted once every (\d+) seconds$/,'吸血强化间隔（秒）'],
  [/^(\d+)% less Movement Speed Penalty from using Skills while moving$/i,'移动施放惩罚总降%'],
  [/^Gain (\d+)% of Evasion Rating as extra Ailment Threshold$/,'闪避提供异常阈值%'],
  [/^Gain additional Stun Threshold equal to (\d+)% of Item Armour on Equipped Armour Items$/,'防具护甲提供晕眩阈值%'],
  [/^Stun Threshold is based on (\d+)% of your Energy Shield instead of Life$/,'护盾替代生命晕眩阈值%'],
  [/^(-\d+) second to base Energy Shield Recharge delay$/,'护盾充能基础延迟（秒）'],
  [/^Bleeding you inflict deals damage (\d+)% faster$/i,'流血加速%'],
  [/^Poisons you inflict deal Damage (\d+)% faster$/i,'中毒加速%'],
  [/^Triggered Spells deal (\d+)% increased Spell Damage$/,'触发法术伤害%'],
  [/^Herald Skills deal (\d+)% increased Damage$/,'捷技能伤害%'],
  [/^Banner Skills have (\d+)% increased Duration$/,'旗帜持续时间%'],
  [/^Buffs on you expire (\d+)% slower$/,'自身增益消减减慢%'],
  [/^Banner Skills have (\d+)% increased Area of Effect$/,'旗帜范围效果%'],
  [/^Fragment Skills have (\d+)% increased Freeze Buildup$/,'碎片冻结积累%'],
  [/^Spells Cast by Totems have (\d+)% increased Cast Speed$/,'图腾施法速度%'],
  [/^Attacks used by Totems have (\d+)% increased Attack Speed$/,'图腾攻击速度%'],
  [/^Leech Life (\d+)% slower$/,'生命偷取减速%'],
  [/^Minions have (\d+)% increased Cooldown Recovery Rate for Command Skills$/,'指令冷却回复速度%'],
  [/^(\d+)% of Damage is taken from Mana before Life$/,'魔力先于生命%'],
  [/^(\d+)% of Elemental Damage is taken from Mana before Life$/,'元素魔力先于生命%']
]
export function secondaryModifier(line:string,add:Add){
  if(Object.hasOwn(flags,line)){add(flags[line],1);return true}
  const glory=line.match(/^Skills which require Glory generate (\d+) Glory every (\d+) seconds$/)
  if(glory){add('每秒荣耀',+glory[1]/+glory[2]);return true}
  const attack=line.match(/^Adds (\d+) to (\d+) Lightning damage to Attacks$/)
  if(attack){add('攻击附加闪电下限',+attack[1]);add('攻击附加闪电上限',+attack[2]);return true}
  const taken=line.match(/^(\d+)% of (Physical|Lightning|Cold) Damage taken as (Fire|Cold|Lightning|Chaos) Damage$/)
  if(taken){
    const names:Record<string,string>={Physical:'物理',Fire:'火焰',Cold:'冰霜',Lightning:'闪电',Chaos:'混沌'}
    add('承受'+names[taken[2]]+'转'+names[taken[3]]+'%',+taken[1])
    add('承伤转移',1)
    return true
  }
  const inc=line.match(/^(\d+)% (increased|reduced) (.+)$/)
  if(inc&&inc[3]==='maximum Life, Mana and Energy Shield'){
    for(const name of ['生命上限','魔力上限','能量护盾上限'])add(name+'%',+inc[1]*(inc[2]==='reduced'?-1:1))
    return true
  }
  if(line==='All Damage is taken from Mana before Life'){add('魔力先于生命%',100);return true}
  if(inc&&Object.hasOwn(stats,inc[3])){add(stats[inc[3]]+'%',+inc[1]*(inc[2]==='reduced'?-1:1));return true}
  const duration=line.match(/^(\d+)% increased (Endurance|Power|Frenzy|Endurance, Frenzy and Power) Charge Duration$/)
  const limit=line.match(/^\+(\d+) to Maximum (Endurance|Power|Frenzy) Charges$/)
  const full=line.match(/^(\d+)% chance that if you would gain (Power|Frenzy|Endurance) Charges, you instead gain up to (?:your )?maximum (?:number of )?\2 Charges$/)
  if(full){add(chargeNames[full[2]]+'球获得上限几率%',+full[1]);return true}
  const extra=line.match(/^(\d+)% chance when you gain an? (Power|Frenzy|Endurance) Charge to gain an additional \2 Charge$/)
  if(extra){add(chargeNames[extra[2]]+'球额外获得几率%',+extra[1]);return true}
  const double=line.match(/^Benefits from consuming Frenzy Charges for your Skills have (\d+)% chance to be doubled$/)
  if(double){add('狂怒球消耗效果翻倍几率%',+double[1]);return true}
  if(limit){add(chargeNames[limit[2]]+'球上限',+limit[1]);return true}
  if(duration){
    for(const [en,cn] of Object.entries(chargeNames))if(duration[2].includes(en))add(cn+'球持续时间%',+duration[1])
    return true
  }
  const recharge=line.match(/^(\d+)% (faster|slower) start of Energy Shield Recharge$/)
  if(recharge){add('护盾充能提前%',+recharge[1]*(recharge[2]==='slower'?-1:1));return true}
  const armour=line.match(/^\+?(\d+)% of Armour also applies to (Fire|Cold|Lightning|Elemental|Chaos) Damage$/)
  if(armour){
    const elements:Record<string,string>={Fire:'火焰',Cold:'冰霜',Lightning:'闪电',Elemental:'元素',Chaos:'混沌'}
    add('护甲作用于'+elements[armour[2]]+'%',+armour[1]);return true
  }
  const threshold=line.match(/^Add (\d+)% of maximum Energy Shield to your (Stun|Ailment|Freeze) Threshold$/)
  if(threshold){add('护盾提供'+defences[threshold[2]]+'阈值%',+threshold[1]);return true}
  const attr=line.match(/^\+(\d+) to (Stun|Ailment) Threshold per (Strength|Dexterity)$/)
  if(attr){add((attr[3]==='Strength'?'每力量':'每敏捷')+defences[attr[2]]+'阈值',+attr[1]);return true}
  const recoup=line.match(/^(\d+)% of (Damage taken|Damage Taken|Physical Damage taken|Elemental Damage taken|Physical Damage prevented|Damage taken from Deflected Hits) Recouped as (Life|Mana|Energy Shield|Life, Mana and Energy Shield)$/)
  if(recoup){
    const source:Record<string,string>={'Physical Damage taken':'物理','Elemental Damage taken':'元素','Physical Damage prevented':'阻挡物理','Damage taken from Deflected Hits':'偏转'}
    for(const [en,cn] of Object.entries(pools))if(recoup[3].includes(en))add((source[recoup[2]]??'')+'吸纳为'+cn+'%',+recoup[1])
    return true
  }
  const kill=line.match(/^Gain (\d+) (Life|Mana) per enemy killed$/)
  if(kill){add('击败回复'+pools[kill[2]],+kill[1]);return true}
  const flask=line.match(/^(Life|Mana) Flasks gain ([\d.]+) charges? per Second$/)
  if(flask){add(pools[flask[1]]+'药剂每秒充能',+flask[2]);return true}
  for(const [regex,key] of modifiers){
    const m=line.match(regex)
    if(m){add(key,+m[1]);return true}
  }
  return false
}

type Stats=ReadonlyMap<string,number>
// Roll the replacement first. A normal gain can add one extra charge,
// never another roll on that extra charge. Merge outcomes capped at the limit.
export function chargeOutcomes(s:Stats,kind:string,held:number,amount:number){
  const cap=Math.max(0,3+(s.get(kind+'球上限')??0))
  const prob=(key:string)=>Math.min(1,Math.max(0,(s.get(kind+key)??0)/100))
  const full=prob('球获得上限几率%'),extra=prob('球额外获得几率%')
  const result=new Map<number,number>()
  const add=(n:number,p:number)=>{
    const count=Math.min(cap,n)
    if(p>0)result.set(count,(result.get(count)??0)+p)
  }
  if(held+amount>=cap)add(cap,1)
  else{
    add(held+amount,(1-full)*(1-extra))
    add(held+amount+1,(1-full)*extra)
    add(cap,full)
  }
  return result
}
export const buffExpiryRate=(s:Stats)=>Math.max(0.25,1-(s.get('自身增益消减减慢%')??0)/100)
export const durationOfCharge=(s:Stats,kind='狂怒')=>15*Math.max(0,100+(s.get(kind+'球持续时间%')??0))/100
export const presenceRadius=(s:Stats)=>Math.floor(40*Math.sqrt(Math.max(0,1+(s.get('存在范围%')??0)/100)))/10
export function recoup(s:Stats,type:string,raw:number,taken:number,deflected=false){
  const value=(k:string)=>s.get(k)??0
  const seconds=8/Math.max(0.01,1+value('吸纳速度%')/100)
  function amount(pool:string){
    if(pool==='生命'&&(value('无法回复生命')||value('仅生命偷取'))||pool==='魔力'&&(value('无魔力')||value('仅魔力再生')))return 0
    const key='吸纳为'+pool+'%'
    const specific=type==='物理'?value('物理'+key):type==='混沌'?0:value('元素'+key)
    const stopped=type==='物理'?Math.max(0,raw-taken)*value('阻挡物理'+key):0
    return (taken*(value(key)+specific+(deflected?value('偏转'+key):0))+stopped)/100
  }
  return {seconds,life:amount('生命'),mana:amount('魔力'),shield:amount('护盾')}
}
export function penaltyMultiplier(s:Stats){
  return Math.max(0,100+(s.get('移动施放惩罚%')??0))*Math.max(0,100-(s.get('移动施放惩罚总降%')??0))/10000
}
// The mastery grants the skill. A grant alone does not turn on a reservation.
export function arenaPreview(level:number,physicalHit:number,consumed:number,onKill:number,bonus=0){
  const thresholds=[0,3,6,10,14,18,22,26,31,36,41,46,52,58,64,66,72,78,84,90]
  const gemLevel=thresholds.filter(x=>x<=level).length+bonus
  const usePct=10+Math.ceil(gemLevel/2),killPct=25+Math.floor(gemLevel/2)
  return {gemLevel,usePct,killPct,loss:physicalHit*0.2,leech:(consumed*usePct+onKill*killPct)/100}
}
export function thresholdStats(p:Profile){
  const s=p.skillStats,get=(k:string)=>s.get(k)??0
  const row=(name:string)=>p.rows.find(r=>r.name===name)?.value??0
  const life=get('固定前生命上限')||row('生命上限'),es=row('能量护盾上限')
  const base=(t:string)=>get(t+'阈值')+row('力量')*get('每力量'+t+'阈值')+row('敏捷')*get('每敏捷'+t+'阈值')+
    (t!=='冻结'&&get('魔力替代护盾阈值')?row('魔力上限'):es)*get('护盾提供'+t+'阈值%')/100
  const stunBase=get('护盾替代生命晕眩阈值%')?es*get('护盾替代生命晕眩阈值%')/100:life
  // CalcSetup uses 50% of life, while stun uses the full life pool.
  const ailmentBase=Math.ceil(life/2)+base('异常')+row('闪避值')*get('闪避提供异常阈值%')/100
  const stun=Math.floor((stunBase+base('晕眩'))*(100+get('晕眩阈值%'))/100)
  const inc=100+get('异常阈值%')+get('元素异常阈值%')
  return {stun,ailment:Math.floor(ailmentBase*inc/100),freeze:Math.floor((ailmentBase+base('冻结'))*(inc+get('冻结阈值%'))/100)}
}

export type Metric={name:string,value:number,unit:string}
export function secondaryMetrics(p:Profile,physical?:{hit:number,taken:number}){
  const s=p.skillStats,get=(k:string)=>s.get(k)??0
  const es=p.rows.find(x=>x.name==='能量护盾上限')?.value??0
  const {stun,ailment,freeze}=thresholdStats(p)
  const result:Metric[]=[]
  const add=(name:string,n:number,unit='')=>result.push({name,value:Math.round(n*10000)/10000,unit})
  add('晕眩阈值',stun);add('元素异常阈值',ailment);add('冻结阈值',freeze)
  add('护盾充能延迟',Math.max(0,Math.max(0,4+get('护盾充能基础延迟（秒）'))/Math.max(0.01,1+get('护盾充能提前%')/100)-get('潜行提前充能%')-get('连击提前充能%')),' 秒')
  const recharge=get('护盾不充能')?0:0.125*Math.max(0,1+get('护盾充能速度%')/100)*(1+get('护盾充能总增%')/100)
  add('每秒护盾充能',get('护盾改为生命充能')?0:es*recharge)
  add('护盾不充能',get('护盾不充能'))
  add('自身限时增益持续时间比例',100/buffExpiryRate(s),'%')
  for(const kind of Object.values(chargeNames)){
    add(kind+'球持续时间',durationOfCharge(s,kind),' 秒')
    const cap=3+get(kind+'球上限')
    add(kind+'球上限',cap)
    const outcomes=chargeOutcomes(s,kind,0,1)
    add('从零获得 1 个'+kind+'球时期望数量',[...outcomes].reduce((n,[count,prob])=>n+count*prob,0))
  }
  if(get('狂怒球消耗效果翻倍几率%'))add('狂怒球消耗效果翻倍几率',Math.min(100,get('狂怒球消耗效果翻倍几率%')),'%')
  add('近战打击额外距离',get('近战打击额外距离'),' 米')
  add('投射物飞行速度比例',Math.max(0,100+get('投射物速度%')),'%')
  add('额外咒符槽',get('额外咒符槽'))
  add('可施加诅咒上限',1+get('诅咒额外上限'))
  add('诅咒激活延迟比例',(get('诅咒延迟翻倍')?200:100)/(1+get('诅咒激活速度%')/100),'%')
  add('永久诅咒',get('诅咒永久'))
  if(!get('诅咒永久'))add('诅咒持续时间比例',100+get('诅咒持续时间%'),'%')
  add('诅咒强度比例',100+get('诅咒强度%'),'%')
  add('后半段诅咒强度比例',100+get('诅咒强度%')+get('后半段诅咒强度%'),'%')
  add('自身受到诅咒强度比例',Math.max(0,100-get('承受诅咒减效%')),'%')
  add('重晕积累清空耗时比例',100/(1+get('重晕清空速度%')/100),'%')
  const life=p.rows.find(r=>r.name==='生命上限')?.value??0
  const canHeal=!get('仅生命偷取')&&!get('无法回复生命')
  add('每秒生命充能',get('护盾改为生命充能')&&canHeal?life*recharge:0)
  add('每秒移除腐化之血',life*get('每秒移除腐化之血%')/100)
  for(const kind of ['生命','魔力']){
    const allowed=!get('无法偷取'+kind)&&!get('无法回复'+kind)&&!(kind==='魔力'&&(get('仅魔力再生')||get('无魔力')))
    const amount=allowed?(100+get(kind+'偷取量%'))*(1+get(kind+'偷取总增%')/100):0
    const speed=(1+get(kind+'偷取速度%')/100)*(1+get(kind+'偷取速度总增%')/100)/(1+get(kind+'偷取减速%')/100)
    add('每 100 基础'+kind+'偷取量（抗性前）',amount)
    add('单次'+kind+'偷取时长',speed?1/speed:0,' 秒')
  }
  add('攻击冻结积累倍率',Math.max(0,100+get('冻结积累%')+get('定身积累%')+get('攻击冻结积累%')),'%')
  add('普通攻击魔力消耗效能倍率',Math.max(1,100+get('魔力消耗效能%')+get('攻击消耗效能%')+get('攻击魔力消耗效能%')),'%')
  add('打击溅射',get('打击溅射'))
  add('吸血强化间隔',get('吸血强化间隔（秒）'),' 秒')
  add('每次击败产生荣耀',get('击败荣耀'))
  add('战吼额外强化次数',get('战吼额外强化'))
  add('被招架额外时长',get('被招架减益额外持续（秒）'),' 秒')
  const thorns=Math.floor(life*get('生命提供物理荆棘%')/100*(1+get('荆棘伤害%')/100))
  for(const end of ['下限','上限'])add('物理荆棘'+end,get('物理荆棘'+end)+thorns)
  add('荆棘附加暴击率',get('荆棘附加暴击率%'),'%')
  add('每 100 荆棘伤害基础偷取',get('无法偷取生命')||get('无法回复生命')?0:get('荆棘生命偷取%'))
  add('召唤图腾获得怒火',get('召唤图腾获得怒火'))
  add('每拾取一次元素灌注期望数量',1+Math.min(1,get('额外元素灌注几率%')/100))
  add('每名在场友军每秒基础再生',life*get('在场友军再生生命%')/100)
  add('使用混沌技能损失生命',life*get('混沌技能损失生命护盾%')/100)
  add('使用混沌技能损失护盾',es*get('混沌技能损失生命护盾%')/100)
  add('每 100 幽影承伤吸纳生命',canHeal?get('幽影承伤吸纳生命%'):0)
  add('受到感电强度比例',Math.max(0,100-get('承受感电减效%')),'%')
  add('使用生命药剂获得怒火',get('使用生命药剂获得怒火'))
  add('击败流血敌人获得怒火',get('击败流血敌人获得怒火'))
  add('击败流血敌人回复生命',canHeal?life*get('击败流血敌人回复生命%')/100:0)
  add('被晕眩时一秒基础再生',canHeal?life*get('被晕眩时再生生命%')/100:0)
  add('保留后可用生命',Math.floor((p.rows.find(r=>r.name==='生命上限')?.value??0)*Math.max(0,100-get('保留生命%'))/100))
  add('存在半径',presenceRadius(s),' 米')
  add('招架击中范围倍率',100+get('范围效果%')+get('攻击范围效果%')+get('招架击中范围%'),'%')
  add('移动施放惩罚保留比例',100*penaltyMultiplier(s),'%')
  add('缓速强度保留比例',get('免疫缓速')?0:Math.max(0,100+get('受到减速强度%')),'%')
  add('瘫痪强度保留比例',get('免疫瘫痪')||get('条件免疫瘫痪%')?0:Math.max(0,100+get('受到减速强度%')),'%')
  add('冰缓强度保留比例',get('免疫冰缓')||get('免疫冻结冰缓%')||get('翻滚冰缓免除%')?0:Math.max(0,100+get('受到减速强度%'))*Math.max(0,100+get('受到冰缓效果%'))/100,'%')
  add('每秒生命再生',p.regen)
  add('单次受击获得怒火（未计上限）',get('被击中获得怒火'))
  add('单次格挡获得生命',get('仅生命偷取')||get('无法回复生命')?0:get('格挡获得生命'))
  add('单次格挡获得护盾',get('格挡获得护盾'))
  add('单次格挡获得魔力',get('仅魔力再生')||get('无魔力')?0:get('格挡获得魔力'))
  add('每消耗一个耐力球回复生命',(p.rows.find(r=>r.name==='生命上限')?.value??0)*get('每消耗耐力球回复生命%')/100)
  add('消耗暴击球时回复魔力',(p.rows.find(r=>r.name==='魔力上限')?.value??0)*get('消耗暴击球回复魔力%')/100)
  add('每 100 剩余失血的击杀偷取（不含授予技能）',get('击杀失血偷取%'))
  add('免疫流血',Number(!!(get('免疫混沌与流血')||get('条件免疫流血%'))))
  add('自身免疫致盲',Number(!!get('自身免疫致盲%')))
  add('免疫中毒',get('免疫中毒'))
  add('免疫触电',get('免疫触电'))
  if(get('赋予斗场之血')){
    const grant=p.grantedSkills?.find(w=>w.id==='WeaponmasterBloodLossReservationPlayer')
    const arena=arenaPreview(p.loadout.level,100,0,0,grant?grant.effectiveLevel-grant.level:0)
    add('斗场之血可用等级（估计）',arena.gemLevel)
    add('开启后每 100 物理击中产生失血',arena.loss)
    add('消耗失血时基础生命偷取',arena.usePct,'%')
    add('击杀时按剩余失血基础生命偷取',arena.killPct,'%')
  }
  if(physical){
    const amount=recoup(s,'物理',physical.hit,physical.taken)
    add('物理受击后吸纳生命',amount.life);add('物理受击后吸纳魔力',amount.mana);add('物理受击后吸纳护盾',amount.shield)
    add('吸纳持续时间',amount.seconds,' 秒')
  }
  expandedMetrics(p,add)
  return result
}
