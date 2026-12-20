import type {Conditions} from './battleRules.ts'

// Match the complete suffix of a stat, never a word in the node's name or flavour text.
// A condition is offered only when we also know how to evaluate its effect.
const flags={
  lowShield:['自身处于低护盾'],

  shieldSacrifice:['本次施法完整献祭了 5% 最大护盾'],
  activeBlock:['正使用格挡技能'],
  readyForMove:['处于就绪状态'],
  onTerrain:['投射物可从地形连锁到目标'],
  enteredPresence:['首次进入在场范围后 8 秒内'],
  embankmentAura:['在选定图腾的堤防光环内'],
  markConsumed:['消耗印记后的暴击弱点有效期内'],
  nightguardReady:['夜卫未保留，可抵挡整次伤害'],
  bloodChampion:['切入血姿态后的 8 秒内'],
  sandChampion:['切入沙姿态后的 8 秒内'],
  arenaMaster:['双冠军转化后的 20 秒内'],
  intimidateShift:['变形重晕后 6 秒内'],
  intimidateLock:['定身后 4 秒内'],
  secondShock:['目标已受第二层同等感电'],
  totemFed:['图腾击中后的贪食生效（8 秒）'],
  overgrownTotem:['近战图腾已过度生长'],
  shadeHaunt:['敌人在幽影 2 米内'],
  defilerBone:['骨骸法术本次消耗亵渎者'],
  shieldRecharging:['护盾重新开始充能并获得执政官'],
  incomingCrit:['承受暴击（按输入的暴击前伤害）'],
  incomingProjectile:['承受投射物攻击'],
  archonActive:['元素执政官增益生效'],
  warcryActive:['战吼已使目标衰弱'],
  notLowShield:['自身不处于低护盾'],
  flaskStrike:['使用生命药剂后的下一次打击'],
  manaAboveLife:['当前魔力高于当前生命'],
  unbrokenStrike:['本次击中造成重晕'],
  meleeEmpowered:['满足先祖加持触发条件'],
  hitByFire:['近期受到火焰击中'],
  hitByCold:['近期受到冰霜击中'],
  hitByLightning:['近期受到闪点击中'],
  boostedKill:['过去 8 秒用加持技能击杀'],
  lifeFlask10s:['过去 10 秒使用生命药剂'],
  glory20s:['过去 20 秒使用消耗荣耀的技能'],
  noRecentFragment:['近期未触发碎片'],
  reloadedRecently:['近期已装填'],
  flaskOnslaught:['药剂触发的猛攻生效中'],
  bannerPresent:['处于已放置的旗帜内'],
  playerDefiler:['自身有亵渎者可消耗'],

  enemyOnShockGround:['敌人站在感电地面'],

  maxSatiated:['自身饱足已达上限'],
  totemMature:['图腾在场至少 4 秒且自身在范围内'],
  markedBeast:['伙伴在场且目标是野兽'],
  wardActive:['巫术屏障已充满且本次受击可用'],
  inStealthEntry:['刚进入潜行'],
  bleedOld:['流血已超过 4 秒且攻击命中'],
  axeOnslaught:['斧击杀触发的猛攻生效中'],
  ancestralBoost:['当前技能已受先祖加持'],
  rollingNow:['正在闪避翻滚'],
  spentFrenzyRecently:['近期消耗过狂怒球'],
  enemyBloodGround:['敌人在鲜血地面上'],
  stealth:['处于潜行','while in Stealth'],
  notDeflected:['近期没有偏转'],
  ambush:['从潜行发动伏击','with Ambushing Skills'],
  attackEmpowered:['攻击受到强化','with Empowered Attacks'],
  skillBoosted:['技能受到强化','with Boosted Skills'],
  openingBlow:['攻击视为起手打击','with Opening Blows'],
  stealthBroken:['近期脱离潜行','if Stealth has broken Recently'],
  highAlert:['敌人高度戒备','against High Alert Enemies','on kill from High Alert Enemies'],
  enemyLowLife:['敌人低血','against Enemies that are on Low Life','against targets that are on Low Life'],
  fullLife:['自身满血','while on Full Life','when on Full Life'],
  notFullLife:['自身未满血','when not on Full Life'],
  lowLife:['自身低血','while on Low Life','when on Low Life'],
  lowLife20s:['过去 20 秒内曾达到低血'],
  bleedEntered:['敌人流血期间进入在场范围'],
  fullMana:['满魔力','while on Full Mana'],
  lowMana:['低魔力','if on Low Mana','while on Low Mana'],
  notLowMana:['魔力不处于低位','while not on Low Mana'],
  fullShield:['能量护盾全满','while on Full Energy Shield'],
  hasShield:['还有能量护盾','while you have Energy Shield'],
  playerMoving:['自身正在移动','while moving'],
  stationary:['自身静止','while stationary'],
  sprinting:['正在疾跑','while Sprinting'],
  parrying:['正在招架','while Parrying'],
  channeling:['正在引导','while Channelling'],
  surrounded:['被包围','while Surrounded'],
  noEnemies3m:['3 米内没有敌人','while there are no Enemies within 3m'],
  leeching:['正在偷取','while Leeching'],
  lifeLeeching:['正在偷取生命','while Leeching Life'],
  shapeshifted:['处于变形状态','while Shapeshifted'],
  charmActive:['咒符生效中','while you have an active Charm'],
  lifeFlaskEmpty:['生命药剂已用尽','while you have no Life Flask uses left'],
  arcaneSurge:['处于秘术增强','while you have Arcane Surge'],
  totem:['拥有图腾','while you have a Totem'],
  allyNear:['有友军在场','while you have an Ally in your Presence'],
  companionNear:['伙伴在场','while your Companion is in your Presence'],
  eliteNear:['有稀有或传奇敌人在场','while a Rare or Unique Enemy is in your Presence'],
  singleElite:['仅一名稀有或传奇敌人在场','while a single Rare or Unique enemy is in your Presence'],
  weaknessNear:['有破绽的敌人在场','while an enemy with an Open Weakness is in your Presence'],
  herald:['受到捷技能影响','while affected by a Herald'],
  ashHerald:['受到灰烬之捷影响','while affected by Herald of Ash'],
  iceHerald:['受到寒冰之捷影响','while affected by Herald of Ice'],
  thunderHerald:['受到闪电之捷影响','while affected by Herald of Thunder'],
  bloodHerald:['受到赤血之捷影响','while affected by Herald of Blood'],
  plagueHerald:['受到瘟疫之捷影响','while affected by Herald of Plague'],
  playerBleeding:['自身流血','while Bleeding'],
  playerIgnited:['自身被点燃','while Ignited'],
  playerShocked:['自身感电','while Shocked'],
  playerChilled:['自身冰缓','while Chilled'],
  playerFrozen:['自身冻结','while Frozen'],
  damagingAilment:['自身有伤害型异常状态','while affected by any Damaging Ailment'],
  remnantRecently:['近期收集残片','if you have collected a Remnant Recently'],
  fireGround:['站在燃烧地面上','while on Ignited Ground'],
  iceGround:['站在冰缓地面上','while on Chilled Ground'],
  shockGround:['站在感电地面上','while on Shocked Ground'],
  enemyBleeding:['敌人流血','against Bleeding Enemies'],
  enemyBlinded:['敌人被致盲','against Blinded Enemies'],
  enemyBurning:['敌人燃烧','against Burning Enemies'],
  enemyIgnited:['敌人被点燃','against Ignited Enemies'],
  enemyChilled:['敌人冰缓','against Chilled Enemies'],
  enemyFrozen:['敌人冻结','against Frozen Enemies','against Frozen targets'],
  enemyShocked:['敌人感电','against Shocked Enemies'],
  enemyPoisoned:['敌人中毒','against Poisoned enemies'],
  enemyMarked:['敌人被标记','against Marked Enemies'],
  enemyCursed:['敌人被诅咒','against Cursed enemies'],
  enemyStunned:['敌人晕眩','against Stunned Enemies'],
  enemyHeavyStunned:['敌人重度晕眩','against Heavy Stunned Enemies'],
  enemyDazed:['敌人目眩','against Dazed Enemies'],
  enemyMaimed:['敌人瘫痪','against Maimed Enemies'],
  enemyHindered:['敌人受到阻碍','against Hindered Enemies'],
  enemyPinned:['敌人被禁锢','against Pinned Enemies'],
  enemyImmobilised:['敌人无法移动','against Immobilised Enemies'],
  enemyAilment:['敌人有异常状态','against Enemies affected by Ailments'],
  enemyElementalAilment:['敌人有元素异常状态','against Enemies affected by Elemental Ailments'],
  enemyWeakness:['敌人有破绽','against enemies with an Open Weakness'],
  enemyBloodBoils:['敌人受血疱影响','against Enemies affected by Blood Boils'],
  enemyDemon:['敌人是恶魔','against Demons'],
  enemyUndead:['敌人是亡灵','against Undead enemies'],
  recent:['近期有击杀',"if you've Killed Recently"],
  killedBleeding:['近期击败流血敌人',"if you've killed a Bleeding Enemy Recently"],
  hitRecently:['近期击中敌人','if you have Hit an Enemy Recently'],
  hitMeleeRecently:['近期以近战攻击击中敌人',"if you've Hit an Enemy with a Melee Attack Recently"],
  beenHit:['近期受到击中','if you have been Hit Recently',"if you've been Hit Recently"],
  notHit:['近期未受到击中',"if you haven't been Hit Recently"],
  beenStunned:['近期被晕眩',"if you've been Stunned Recently"],
  notStunned:['近期未被晕眩',"if you haven't been Stunned Recently"],
  beenHeavyStunned:['近期被重度晕眩','if you have been Heavy Stunned Recently'],
  critRecently:['近期造成暴击',"if you've dealt a Critical Hit Recently"],
  noCritRecently:['近期未造成暴击',"if you haven't dealt a Critical Hit Recently"],
  attackRecently:['近期使用攻击',"if you've Attacked Recently"],
  castRecently:['近期施放法术',"if you've Cast a Spell Recently"],
  parryRecently:['近期成功招架',"if you've successfully Parried Recently"],
  blockRecently:['近期用格挡技能格挡击中',"if you've Blocked a Hit with a Blocking Skill Recently"],
  rolledRecently:['近期翻滚',"if you've Dodge Rolled Recently"],
  readyRecently:['近期从就绪姿态使用技能','if you have used a skill from Ready Stance Recently'],
  markRecently:['近期使用印记',"if you've used a Mark Recently"],
  triggerRecently:['近期触发技能',"if you've Triggered a Skill Recently"],
  stunRecently:['近期使敌人晕眩','if you have Stunned an Enemy Recently'],
  stunTwoHand:['近期用双手近战武器晕眩敌人',"if you've Stunned an Enemy with a Two Handed Melee Weapon Recently"],
  chillRecently:['近期使敌人冰缓',"if you've Chilled an Enemy Recently"],
  igniteRecently:['近期点燃敌人',"if you've Ignited an Enemy Recently"],
  shockRecently:['近期使敌人感电',"if you've Shocked an Enemy Recently",'if you have Shocked an Enemy Recently'],
  pinRecently:['近期禁锢敌人',"if you've Pinned an Enemy Recently"],
  corpseRecently:['近期消耗灵柩','if you have Consumed a Corpse Recently'],
  spentBleedRecently:['近期消耗流血','if you have consumed Bleeding Recently'],
  totemRecently:['近期召唤图腾',"if you've summoned a Totem Recently"],
  minionDied:['近期有召唤生物死亡','if a Minion has been killed Recently'],
  enemyLeft:['敌人近期离开在场范围','against Enemies that have exited your Presence Recently'],
  humanRecently:['近期变回人形','if you have Shapeshifted to Human form Recently'],
  animalRecently:['近期变为动物形态','if you have Shapeshifted to an Animal form Recently'],
  infusionRecently:['近期消耗元素灌注','if you have consumed an Elemental Infusion Recently'],
  powerRecently:['近期获得暴击球',"if you've gained a Power Charge Recently"],
  spendPowerRecently:['近期消耗暴击球',"if you've consumed a Power Charge Recently"],
  recharge2s:['过去 2 秒开始充能护盾','if Energy Shield Recharge has started in the past 2 seconds'],
  flask8s:['过去 8 秒使用药剂',"if you've used a Flask in the past 8 seconds"],
  lifeFlask8s:['过去 8 秒使用生命药剂',"if you've used a Life Flask in the past 8 seconds",'if you have used a Life Flask in the past 8 seconds'],
  manaFlask8s:['过去 8 秒使用魔力药剂',"if you've used a Mana Flask in the past 8 seconds"],
  melee8s:['过去 8 秒造成近战击中',"if you've dealt a Melee Hit in the past eight seconds"],
  projectile8s:['过去 8 秒造成投射物攻击击中',"if you've dealt a Projectile Attack Hit in the past eight seconds"],
  crit8s:['过去 8 秒造成暴击',"if you've dealt a Critical Hit in the past 8 seconds"],
  impale8s:['过去 8 秒击中抽取过穿刺','if your Hits have Extracted Impale in the past 8 seconds'],
  ailment8s:['过去 8 秒施加过伤害型异常状态',"if you've inflicted a Damaging Ailment in the past 8 seconds"],
  frenzy8s:['过去 8 秒消耗狂怒球',"if you've consumed a Frenzy Charge in the past 8 seconds"],
  endurance8s:['过去 8 秒消耗耐力球',"if you've consumed an Endurance Charge in the past 8 seconds"],
  power8s:['过去 8 秒消耗暴击球',"if you've consumed a Power Charge in the past 8 seconds"],
  lowHit8s:['过去 8 秒低血时被敌人击中','for 8 seconds when you are Hit by an Enemy when on Low Life'],
}
const counters={
  totemBaseLife:['图腾基础生命，未计天赋'],
  minionBaseLife:['召唤生物基础生命，未计天赋'],
  companionBaseLife:['伙伴基础生命，未计天赋'],
  shadeBaseLife:['幽影基础生命，未计天赋'],
  offeringBaseLife:['奉献基础生命，未计天赋'],
  flamePractice:['守焰者授予的火焰训练层数（最多 5）'],
  witheredStacks:['敌人死亡凋零层数（最多 10）'],
  idolsEquipped:['当前装备中的偶像数量'],
  otherAugments:['非偶像强化物数量'],
  sandsPhase:['时之沙周期当前秒数（0–20）'],
  manaSpentPct:['本轮已消耗魔力占上限的百分比'],
  blockedAmount:['过去 4 秒格挡的伤害量'],
  activeImpales:['目标当前穿刺层数'],
  necroticPoisons:['目标坏死中毒层数'],
  recentPoisons:['近期施加的中毒次数'],
  enemyIgniteTime:['目标累计被点燃的秒数'],
  grenadeTypes8s:['过去 8 秒发射的不同榴弹种类'],
  lifeMissingPct:['未保留生命损失百分比'],
  manaMissingPct:['已损失魔力百分比'],
  concentrationMissing:['敌人已损失专注百分比'],
  tailwindStacks:['使用技能获得的顺风层数'],
  armedSeconds:['危害已部署秒数'],
  rareNear:['在场稀有和传奇敌人数'],
  trapOrder:['脱离潜行触发陷阱的次序（1–3）'],
  rageSpent:['近期消耗怒火总数'],
  recentMinionKinds:['在场永久召唤物种类'],
  boostedUses:['观察期内加持技能使用次数'],
  killsCrit:['观察期内暴击击杀数'],
  fireAdapt:['火焰适应层数'],
  coldAdapt:['冰霜适应层数'],
  lightningAdapt:['闪电适应层数'],
  corpseLife:['附近单具灵柩生命，未填则不计战吼爆炸'],
  nearbyCorpses:['每次战吼爆炸的灵柩数'],
  impalesRemoved:['过去 8 秒拔除穿刺数'],

  percentTotemLife:['最近图腾可用生命占单次击中的百分比'],
  percentShadeLife:['最近幽影可用生命占单次击中的百分比'],
  percentCompanionLife:['伙伴可用生命占单次击中的百分比'],
  pierces:['投射物已穿透次数','for each time they have Pierced'],
  glory6s:['过去 6 秒消耗的荣耀','per Glory consumed for 6 seconds'],
  animalSeconds:['过去 8 秒变回人形前的变形秒数','per second you were Shapeshifted'],
  darkness8s:['过去 8 秒消耗的黑暗','per Darkness spent in the last 8 seconds'],
  bladesNear:['在场埋藏之刃数量','per Buried Blade in your Presence'],
  totemsNear:['在场召唤图腾数','per Summoned Totem in your Presence'],
  minionsNear:['在场召唤生物数','for each Minion in your Presence'],
  blindedNear:['在场被致盲敌人数','per Blinded Enemy in your Presence'],
  enemies2m:['2 米内敌人数','per Enemy within 2 metres'],
  cursesOnYou:['自身诅咒数','per Curse on you'],
  ailmentsOnEnemy:['敌人元素异常种类数','for each type of Elemental Ailment on Enemy'],
  criesRecently:['近期战吼次数',"for each time you've Warcried Recently"],
  cryTypes:['近期不同战吼数',"for each different Warcry you've used Recently"],
  timesHit:['近期被敌人击中次数',"for each time you've been Hit by an Enemy Recently"],
  hitsRecently:['近期击中敌人次数','for each time you have Hit an Enemy Recently'],
  timesStunned:['近期被晕眩次数',"for each time you've been Stunned Recently"],
  blocks10s:['过去 10 秒格挡次数',"for each time you've Blocked in the past 10 seconds"],
  hazards8s:['过去 8 秒触发的危险数','for each Hazard triggered in the last 8 seconds','per Hazard Triggered in the past 8 seconds'],
  frozen8s:['过去 8 秒冻结敌人数',"per Enemy you've Frozen in the past 8 seconds"],
  ignited8s:['过去 8 秒点燃敌人数',"per Enemy you've Ignited in the past 8 seconds"],
  pinned8s:['过去 8 秒禁锢敌人数',"for each Enemy you've Pinned in the past 8 seconds"],
  spells8s:['过去 8 秒不同法术数',"for each different Spell you've Cast in the last eight seconds"],
  nonInstantSpells8s:['过去 8 秒不同非瞬发法术数',"for each different Non-Instant Spell you've used in the past 8 seconds"],
  nonInstantAttacks8s:['过去 8 秒不同非瞬发攻击数',"for each different Non-Instant Attack you've used in the past 8 seconds"],
  glorySkills6s:['过去 6 秒使用荣耀技能次数',"for each time you've used a Skill that Requires Glory in the past 6 seconds"],
  comboConsumed:['技能消耗的连击点数','per Combo consumed'],
  killsRecently:['近期击败敌人数','per Enemy killed Recently'],
  ammoTypes10s:['过去 10 秒发射的弹药种类数','for each type of Ammunition fired in the past 10 seconds'],
}
const automatic={
  broken:['护甲完全粉碎','against Enemies with Fully Broken Armour'],
  electrocuted:['敌人被触电','against Electrocuted Enemies'],
  exposureActive:['手动曝露','against Enemies with Exposure'],
  near2m:['距离不超过 2 米','against enemies within 2 metres','on targets within 2 metres','against Enemies within 2m'],
  far6m:['距离超过 6 米','against Enemies further than 6m']
}
const definitions={...flags,...counters,...automatic}
export type PassiveKey=keyof typeof definitions
type Flag=keyof typeof flags
type Counter=keyof typeof counters
export const passiveDefaults={
  ...Object.fromEntries(Object.keys(flags).map(k=>[k,false])) as Record<Flag,boolean>,
  ...Object.fromEntries(Object.keys(counters).map(k=>[k,0])) as Record<Counter,number>
}
export const passiveLabels=Object.fromEntries(Object.entries(definitions).map(([k,[label]])=>[k,label])) as Record<PassiveKey,string>
export const passiveCounters=Object.keys(counters) as Counter[]
export const automaticKey=(key:PassiveKey):key is keyof typeof automatic=>Object.hasOwn(automatic,key)
export const incompatible:Flag[][]=[['lowShield','notLowShield'],['lowShield','fullShield'],['fullLife','lowLife'],['fullLife','notFullLife'],['fullMana','lowMana'],['notLowMana','lowMana'],
  ['playerMoving','stationary'],['sprinting','stationary'],['beenHit','notHit'],['beenStunned','notStunned'],
  ['critRecently','noCritRecently'],['enemyDemon','enemyUndead']]

export function normalizePassiveOptions(c:Conditions,changes:Record<string,unknown>={}){
  for(const k of passiveCounters)c[k]=Math.max(0,Math.min(k.endsWith('BaseLife')||k==='blockedAmount'||k==='corpseLife'?1e9:1000,Math.round(c[k])))
  let left=3
  for(const key of ['fireAdapt','coldAdapt','lightningAdapt'] as const){
    c[key]=Math.min(left,c[key]);left-=c[key]
  }
  for(const pair of incompatible){
    if(pair.every(k=>c[k])){
      const keep=pair.find(k=>changes[k]===true)??pair[0]
      for(const k of pair)if(k!==keep)c[k]=false
    }
  }
  return c
}

const suffixes=new Map<string,PassiveKey>()
for(const key of Object.keys(definitions) as PassiveKey[]){
  for(const text of definitions[key].slice(1))suffixes.set(text.toLowerCase(),key)
}
export type PassiveEffect={id:number,name:string,key:PassiveKey,stat:string,value:number,cap?:number,min?:number,also?:Flag,slot?:string,afterLowLife?:boolean}
const stats:Record<string,string>={
  'Damage':'伤害','Damage with Hits':'击中伤害','Melee Damage with Hits':'近战伤害','Melee Damage':'近战伤害',
  'Spell Damage':'法术伤害','Attack Damage':'攻击伤害','Projectile Damage':'投射物伤害',
  'Cold Damage':'冰霜伤害','Lightning Damage':'闪电伤害','Fire Damage':'火焰伤害','Physical Damage':'物理伤害',
  'Chaos Damage':'混沌伤害','Elemental Damage':'元素伤害','Elemental Damage with Attack Skills':'攻击元素伤害',
  'Skill Speed':'技能速度','Attack Speed':'攻击速度','Cast Speed':'施法速度','Attack and Cast Speed':'攻击速度/施法速度',
  'Critical Hit Chance':'暴击率','Critical Damage Bonus':'暴击伤害加成','Accuracy Rating':'命中值',
  'Stun Buildup':'眩晕积累','Stun Threshold':'晕眩阈值','Electrocute Buildup':'触电积蓄','Shock Chance':'感电几率',
  'Slowing Potency of Debuffs on You':'受到减速强度',
  'Energy Shield Recharge Rate':'护盾充能速度','amount of Life Leeched':'生命偷取量',
  'Ailment and Stun Threshold':'异常阈值/晕眩阈值',
  'Area of Effect':'范围效果','Area of Effect for Attacks':'攻击范围效果','Skill Effect Duration':'技能效果持续时间',
  'chance to inflict Ailments':'异常几率','Movement Speed':'移动速度','Armour':'护甲','Evasion Rating':'闪避值',
  'Deflection Rating':'偏转值',
  'Armour and Evasion Rating':'护甲/闪避值','Armour, Evasion and Energy Shield':'护甲/闪避值/能量护盾上限',
  'maximum Energy Shield':'能量护盾上限','Block chance':'格挡率','Chance to Block':'格挡率',
  'Mana Regeneration Rate':'魔力再生率','Life Regeneration Rate':'生命再生率','Life and Mana Regeneration Rate':'生命再生率/魔力再生率',
  'Flask Charges gained':'击杀药剂充能','Life and Mana Recovery from Flasks':'药剂生命回复/药剂魔力回复',
  'Magnitude of Ignite':'点燃强度','Rage effect':'怒火效果','Freeze Buildup':'攻击冻结积累',
  'Magnitude of Bleeding':'流血强度','Magnitude of Bleeding you inflict':'流血强度',
  'Magnitude of Shock you inflict':'感电强度','Magnitude of Ailments you inflict':'异常状态强度',
  'duration of Ailments':'异常状态持续时间','duration of Ailments you inflict':'异常状态持续时间'
}
const modifiers=new Map(Object.entries(stats).map(([k,v])=>[k.toLowerCase(),v]))
const elements:Record<string,string>={Physical:'物理',Cold:'冰霜',Fire:'火焰',Lightning:'闪电',Elemental:'元素'}

// Only accept entire, known modifiers. In particular a conditional companion,
// minion, trap or triggered skill stat must not become a global player bonus.
export function passiveEffect(line:string,id:number,name:string):PassiveEffect|undefined{
  let min:number|undefined,also:Flag|undefined
  line=line.replace(/^Consuming Glory grants you /,'')
    .replace(/^(Empowered Attacks|Boosted Skills|Opening Blows) deal (\d+% increased Damage)$/,'$2 with $1')
    .replace(/^When you Shapeshift to Human form, gain (.+), for 8 seconds$/,'$1')
    .replace(/^(Regenerate [\d.]+% of maximum Life) per second /,'$1 ')
  const cap=line.match(/,? up to (?:a maximum of )?(\d+)%$/i)
  if(cap)line=line.slice(0,cap.index)
  if(line.endsWith('against Immobilised Enemies while Shapeshifted')){
    also='shapeshifted'
    line=line.replace(' while Shapeshifted','')
  }
  const blades=line.match(/ while (?:a Buried Blade is|at least (\d+) Buried Blades are) in your Presence$/)
  if(blades){
    min=Number(blades[1]??1)
    line=line.slice(0,blades.index)+' per Buried Blade in your Presence'
  }
  const split=line.match(/^(.+?) ((?:while|against|on kill from|on targets|when|if|with Ambushing|with Empowered|with Boosted|with Opening|per|for each|for 8 seconds) .+)$/i)
  if(!split)return
  const key=suffixes.get(split[2].toLowerCase())
  if(!key)return
  const base=split[1]
  const make=(stat:string,value:number):PassiveEffect=>({id,name,key,stat,value,also,min,cap:cap?+cap[1]:undefined})
  const maxRes=base.match(/^\+(\d+)% to Maximum (Cold|Fire|Lightning|Elemental) Resistances?$/)
  if(maxRes)return make(elements[maxRes[2]]+'抗性上限',+maxRes[1])
  const convert=base.match(/^(\d+)% of Skill Mana costs Converted to Life Costs$/)
  if(convert)return make('魔力消耗转生命',+convert[1])
  const bonus=base.match(/^Gain (\d+)% of Damage as Extra Damage of a random Element$/)
  if(bonus)return make('全部额外随机元素',+bonus[1])
  const faster=base.match(/^Your Heavy Stun buildup empties (\d+)% faster$/)
  if(faster)return make('重晕清空速度',+faster[1])
  const thorns=base.match(/^Gain Physical Thorns damage equal to (\d+)% of maximum Life$/)
  if(thorns)return make('生命提供物理荆棘',+thorns[1])
  if(base==='Damage with Hits is Lucky')return make('击中幸运',100)
  if(base==='Cannot be Blinded')return make('自身免疫致盲',100)
  if(base==='Immune to Maim')return make('条件免疫瘫痪',100)
  if(base==='Immune to Bleeding')return make('条件免疫流血',100)
  const share=base.match(/^(\d+)% of Damage is taken from Mana before Life$/)
  if(share)return make('魔力先于生命',+share[1])
  const attackCost=base.match(/^(\d+)% increased Mana Cost Efficiency of Attacks$/)
  if(attackCost)return make('攻击魔力消耗效能',+attackCost[1])
  const rage=base.match(/^Gain (\d+) Rage on Melee Hit$/)
  if(rage)return make('条件近战击中怒火',+rage[1])
  const flat=base.match(/^\+(\d+) to Armour$/)
  const recharge=base.match(/^(\d+)% faster start of Energy Shield Recharge$/)
  if(recharge)return make('护盾充能提前',+recharge[1])
  const recoup=base.match(/^(\d+)% of Damage taken Recouped as Life$/)
  if(recoup)return make('吸纳为生命',+recoup[1])
  const applied=base.match(/^\+?(\d+)% of Armour also applies to Elemental Damage$/)
  if(applied)return make('护甲作用于元素',+applied[1])
  if(flat)return make('固定护甲',+flat[1])
  const regen=base.match(/^Regenerate ([\d.]+)% of maximum Life$/)
  if(regen)return make('每秒再生生命上限',+regen[1])
  const inc=base.match(/^(?:(Projectiles deal|Projectiles have|Skills deal|Sword Skills have) )?(\d+)% (increased|reduced) (.+)$/i)
  if(inc){
    let stat=modifiers.get(inc[4].toLowerCase())
    if(!stat)return
    if(inc[1]?.startsWith('Projectiles'))stat=stat==='击中伤害'?'投射物伤害':'投射物'+stat
    if(inc[1]==='Sword Skills have')stat='剑类'+stat
    if(key==='ambush')stat=stat==='伤害'?'攻击伤害':'攻击'+stat
    if((key==='attackEmpowered'||key==='openingBlow')&&stat==='伤害')stat='攻击伤害'
    return make(stat,+inc[2]*(inc[3].toLowerCase()==='reduced'?-1:1))
  }
  const more=base.match(/^(?:Deal )?(\d+)% more (Attack )?damage$/i)
  if(more)return make(more[2]?'攻击伤害总增':'伤害总增',+more[1])
  const pen=base.match(/^Damage Penetrates (\d+)% (?:of Enemy )?(Elemental|Lightning) Resistances?$/)
  if(pen)return make(elements[pen[2]]+'穿透',+pen[1])
  const gain=base.match(/^Gain (\d+)% of (?:(Physical|Cold) )?Damage as Extra (Physical|Cold|Lightning|Fire) Damage$/)
  if(gain&&key!=='electrocuted')return make((elements[gain[2]]??'全部')+'额外'+elements[gain[3]],+gain[1])
  const res=base.match(/^\+(\d+)% to (Chaos|Cold|Fire|Lightning) Resistance$/)
  if(res)return make((elements[res[2]]??'混沌')+'抗性',+res[1])
}

export const blindImmune=(c:Conditions)=>c.grade===3&&c.highAlert
export function passiveValue(e:PassiveEffect,c:Conditions){
  if((e.key==='enemyBlinded'||e.also==='enemyBlinded')&&blindImmune(c))return 0
  if(e.also&&!c[e.also])return 0
  const k=e.key
  const value=e.afterLowLife&&c.lowLife20s?true:k==='notFullLife'?c.notFullLife||c.lowLife:k==='near2m'?c.distance<=2:k==='far6m'?c.distance>6:
    k==='exposureActive'?c.exposeCold||c.exposeFire||c.exposeLightning:c[k]
  const count=e.min?Number(Number(value)>=e.min):Number(value)
  return Math.min(e.cap??Infinity,e.value*count)
}
