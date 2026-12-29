// Read the pinned data as text only. Run from the project root after downloading
// src/Data/Skills/{act_str,act_dex,act_int,other,minion}.lua to .tmp/passive3.
import {readFileSync,writeFileSync} from 'node:fs'
import {audit} from './audit-passives.mjs'
import manifest from '../data/manifest.json' with {type:'json'}
const bodies=['other','act_str','act_int','act_dex','minion'].flatMap(file=>
  readFileSync('.tmp/passive3/'+file+'.lua','utf8').replaceAll('\r','').split(/^skills\["/m).slice(1).map(s=>
    ({id:s.split('"')[0],name:s.match(/\n\s*name = "([^"]+)"/)?.[1],s})))
const aliases={'Fire Spell on Hit':'MetaCastFireSpellOnHitPlayer','Demon Magus':'DemonMagusPlayer','Honourbound Blade':'HonourboundBladeEmpowermentPlayer'}
const table={}
const thresholds=[0,3,6,10,14,18,22,26,31,36,41,46,52,58,64,66,72,78,84,90]
// The Lua rows for these names describe the minion, not the player's command.
// Command IDs and types from the corresponding PoE2DB skill pages.
const commands={
  ChilledGroundBurstWaterDjinn:'CommandWaterDjinnGroundBurst',ESRechargeForceRestartWaterDjinn:'CommandWaterDjinnESRecharge',
  ChilledGroundOasisConvertWaterDjinn:'CommandWaterDjinnOasis',ExplosiveTeleportSandDjinn:'CommandSandExplodeTeleport',
  HandSlamSandDjinn:'CommandSandDaggerSlam',FireRuneFireDjinn:'CommandFireDjinnFlameRunes',
  MeteorFireDjinn:'CommandFireDjinnMeteor',MassFusilladeFireDjinn:'CommandFireDjinnMassFusillade'
}
const value=(s,key)=>Number(s?.match(new RegExp('\\b'+key+' = ([-.\\d]+)'))?.[1])||0
const attrs={cooldown:'基础冷却（秒）',storedUses:'储存次数',baseMultiplier:'基础攻击倍率',Mana:'基础魔力消耗',Life:'基础生命消耗',Spirit:'基础精魂保留',critChance:'基础暴击率 %'}
const keys={
  base_skill_effect_duration:['基础持续时间（秒）',1000],base_secondary_skill_effect_duration:['附属持续时间（秒）',1000],
  active_skill_base_area_of_effect_radius:['基础半径（米）',10],base_number_of_projectiles:['投射物数量',1],
  redblade_forge_maximum_durability:['锻炉耐久上限',1],redblade_forge_stack_interval_ms:['锻造间隔（秒）',1000],
  number_of_chains:['连锁次数',1],base_maximum_number_of_summoned_minions:['召唤上限',1],
  base_skill_effect_duration_ms:['持续时间（秒）',1000],base_skill_effect_area_of_effect_radius:['半径（米）',10],
  'aegis_unique_shield_max_value_from_%_armour_evasion':['护甲闪避转屏障 %',1],aegis_unique_shield_max_value_unscalable_cap:['屏障上限',1]
}
const rows=audit().rows
const types=(s,key)=>[...(s.match(new RegExp('\\b'+key+' = \\{([^}]*)\\}'))?.[1]??'').matchAll(/SkillType\.(\w+)/g)].map(m=>m[1])
for(const row of rows){
  for(const line of row.english){
    if(!line.startsWith('Grants Skill: '))continue
    const name=line.slice(14)
    if(name in table)continue
    const match=bodies.filter(x=>aliases[name]?x.id===aliases[name]:x.name?.toLowerCase()===name.toLowerCase())
    const skill=match.find(x=>x.id.startsWith('Ascendancy'))??match[0]
    if(!skill)continue
    const main=skill.s.split('\n\tstatSets = {')[0],raw=skill.s.split('\n\tstatSets = {')[1]??''
    const first=raw.split('\n\t\t[2] = {')[0]
    const levels=[...main.split('\n\tlevels = {').at(-1).matchAll(/^\s*\[(\d+)\] = \{ (.*)/gm)].slice(0,20).map(m=>m[2])
    if(!levels.length)continue
    const req=levels.map(x=>value(x,'levelRequirement'))
    const stats={}
    for(const [key,label] of Object.entries(attrs)){
      const arr=levels.map(x=>value(x,key))
      if(arr.some(Boolean))stats[label]=arr
    }
    for(const [,key,num] of first.matchAll(/\{ "([^"]+)", ([-.\d]+) \}/g)){
      if(!keys[key])continue
      const [label,div]=keys[key]
      stats[label]=[+num/div]
    }
    const cols=[...(first.match(/\n\t\t\tstats = \{(.*?)\n\t\t\t\},/s)?.[1]??'').matchAll(/"([^"]+)"/g)].map(x=>x[1])
    const data=[...first.matchAll(/^\s*\[\d+\] = \{ ((?:[-\d.]+,\s*)+)statInterpolation = \{ (.*?)\}/gm)].slice(0,20)
    for(const [i,key] of cols.entries()){
      if(!keys[key]||data.length!==levels.length||!data.every(x=>x[2].match(/\d+/g)?.[i]==='1'))continue
      const [label,div]=keys[key]
      stats[label]=data.map(x=>Number(x[1].split(',')[i])/div)
    }
    const time=value(main,'castTime')
    if(time)stats['基础施放时间（秒）']=[time]
    const label=row.effects.find(x=>/^(?:获得|赋予)技能[:：]/.test(x))?.replace(/^[^:：]+[:：]\s*/,'')
    if(!label)throw Error('Missing skill name: '+name)
    if(commands[skill.id]){
      const action=commands[skill.id]==='CommandSandDaggerSlam'?['Channel','GamepadDeflectable']:['UsableWhileShapeshifted']
      table[name]={id:commands[skill.id]+'Player',name:label,req:thresholds,stats:{},
        types:['CommandsMinions','UsableWhileMoving',...action],minions:types(main,'skillTypes')}
      continue
    }
    const skillTypes=types(main,'skillTypes')
    // The pinned Lua predates 1.0.0c. https://poe2db.tw/us/Sand_of_the_Dunes
    if(name==='Sand of the Dunes'&&!skillTypes.includes('CreatesSandDisk'))skillTypes.push('CreatesSandDisk')
    table[name]={id:skill.id,name:label,
      types:skillTypes,minions:types(main,'minionSkillTypes'),req,stats}
  }
}
// Missing from the pinned Lua release. https://poe2db.tw/us/Queens_Procession
table["Queen's Procession"]??={id:'QueensProcessionReservationPlayer',name:'女王冲锋',
  types:['OngoingSkill','HasReservation','Buff','Persistent','DodgeReplacement','AttackInPlace','Attack','Hit','Area','Physical','NoAttackOrCastTime','AffectedByCooldownRate'],
  minions:[],req:thresholds,stats:{'基础半径（米）':[3.5]}}
const missing=[...new Set(rows.flatMap(x=>x.english.filter(l=>l.startsWith('Grants Skill: ')&&!table[l.slice(14)])))]
if(missing.length)throw Error('Missing granted skills: '+missing.join(', '))
console.log(Object.keys(table).length+' granted skills')
writeFileSync(new URL('../data/passiveGrants.json',import.meta.url),JSON.stringify({commit:manifest.commit,table})+'\n')

const quality={}
for(const {id,s} of bodies){
  const alt=s.match(/\n\taltQualityStats = \{([\s\S]+?)\n\t\},/)?.[1]
  if(!alt)continue
  const values=Object.fromEntries([...alt.matchAll(/\{ "([^"]+)", ([-.\d]+),/g)].map(([,k,n])=>[k,Number(n)]))
  if(Object.keys(values).length)quality[id]=values
}
writeFileSync(new URL('../data/passiveQuality.json',import.meta.url),JSON.stringify({commit:manifest.commit,quality})+'\n')
