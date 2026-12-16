// Rebuild the normal attacks of the two supported summons from the pinned PoB revision.
import {readFile,writeFile} from 'node:fs/promises'
import manifest from '../data/manifest.json' with {type:'json'}

async function source(path){
  if(process.argv[2])return readFile(process.argv[2]+'/'+path.split('/').pop(),'utf8')
  const response=await fetch('https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/'+manifest.commit+'/src/Data/'+path)
  if(!response.ok)throw Error(path+' '+response.status)
  return response.text()
}
const [misc,minions,attacks,skills]=await Promise.all(['Misc.lua','Minions.lua','Skills/minion.lua','Skills/act_int.lua'].map(source))
const block=(text,key)=>text.split('["'+key+'"] = {')[1].split('\n}')[0]
const table=key=>JSON.parse('['+misc.split('data.'+key+' = {')[1].split('}')[0].replace(/,\s*$/,'')+']')
const levels=table('minionLevelTable'),ally=table('monsterAllyDamageTable')
const critBonus=['monsterConstants','playerMinionIntrinsicStats'].reduce((sum,key)=>
  sum+Number(misc.split('data.'+key+' = {')[1].match(/"base_critical_hit_damage_bonus"\] = (\d+)/)[1]),0)
function attack(id,action){
  const body=block(minions,id),skill=block(attacks,action)
  if(!body.includes('baseDamageIgnoresAttackSpeed = true')||!body.includes('"'+action+'"'))throw Error(id)
  const stat=key=>Number(body.split('\t'+key+' = ')[1].split(',')[0])
  const constant=key=>parseFloat(skill.split('{ "'+key+'", ')[1]??'0')
  return {damage:stat('damage'),spread:stat('damageSpread'),time:stat('attackTime'),crit:stat('critChance'),
    fire:constant('active_skill_base_physical_damage_%_to_convert_to_fire'),radius:constant('active_skill_base_area_of_effect_radius')}
}
const spirit={}
for(const match of skills.matchAll(/^skills\["(\w+)"\] = \{([\s\S]*?)^\}/gm)){
  if(!match[2].includes('[SkillType.MultipleReservation]'))continue
  const rows=[...match[2].matchAll(/spiritReservationFlat = (\d+)/g)].map(m=>Number(m[1]))
  if(rows.length===40)spirit[match[1]]=rows.slice(20)
}
const data={commit:manifest.commit,base:levels.map(level=>Math.floor(ally[level-1])),critBonus,
  attacks:{RaiseZombiePlayer:attack('RaisedZombie','MinionMeleeStep'),
    SummonSkeletalArsonistsPlayer:attack('RaisedSkeletonArsonist','FireBombSkeletonMinion')},spirit}
if(!data.spirit.SummonSkeletalArsonistsPlayer||!data.attacks.SummonSkeletalArsonistsPlayer.fire)throw Error('Missing arsonist data')
await writeFile(new URL('../data/minions.json',import.meta.url),JSON.stringify(data)+'\n')
