import {gearFor,weaponSets,weaponSlots,type Item,type Gear,type WeaponSet} from './equipment.ts'
import {grants,nativeSkills,socketed,weaponKey,type Link,type Loadout,type NativeId} from './gems.ts'
import type {Plan} from './plans.ts'
import {active,inBranch,nodeText,resolve,replacements,tree,type Route,type SupportCounts} from './passives.ts'
import {grantParams} from './passiveExpansion.ts'
import {supportLevels} from './mechanics.ts'

const levels=[1,3,6,10,14,18,22,26,31,36,41,46,52,58,64,66,72,78,84,90]
const skillLevel=(level:number)=>levels.filter(n=>n<=level).length
const sockets=(level:number)=>level>=20?5:level>=15?4:level>=10?3:2
const defaults:Record<string,NativeId>={
  '战弩':'MeleeCrossbow','弓':'MeleeBow','弓类':'MeleeBow','单手剑':'Melee1HSword','双手剑':'Melee1HSword',
  '单手锤':'Melee1HMace','双手锤':'Melee1HMace','节杖':'MeleeQuarterstaff','战矛':'MeleeSpear',
  '匕首':'MeleeDagger','魔符':'MeleeUnarmed'
}
const granted=new Map((Object.keys(nativeSkills) as NativeId[]).map(id=>[nativeSkills[id].name,id]))

// Attach sockets to the set and skill, not the inventory index. A trial weapon
// must not delete links, nor inherit supports from a different kind of attack.
export function weaponSkills(plan:Plan,items:Item[],active:(mode:WeaponSet)=>Gear){
  const links=plan.skills?.weaponLinks??[]
  const baseLevel=skillLevel(plan.skills?.level??1)
  return weaponSets(plan).flatMap(mode=>{
    const gear=gearFor(plan,mode),worn=active(mode)
    const main=items[worn.主手!],off=items[worn.副手!]
    return weaponSlots.flatMap(slot=>{
      const item=items[gear[slot]!]
      if(!item)return []
      const entries=new Map<NativeId,number>()
      if(slot==='主手'){
        const same=main&&off&&main.category===off.category
        const id=same&&main.category==='匕首'?'MeleeDaggerDagger':
          same&&main.category==='单手锤'?'MeleeMaceMace':defaults[item.category]
        if(id)entries.set(id,baseLevel)
        if(item.category==='战矛')entries.set('SpearThrow',baseLevel)
      }else if(item.category==='单手剑'&&main?.category==='单手剑')entries.set('ParrySword',baseLevel)
      else if(['圆盾','轻盾'].includes(item.category))entries.set('Parry',baseLevel)
      else if(['盾牌','塔盾','纹章盾'].includes(item.category))entries.set('ShieldBlock',baseLevel)
      for(const text of item.skills){
        const match=text.trim().match(/^(?:等级\s*(\d+)\s*)?(.+?)(?:\s*\(固有\))?$/)
        // Sword and buckler parries share a display name. Prefer the slot's own skill.
        if(!match)continue
        const existing=[...entries.keys()].find(key=>nativeSkills[key].name===match[2])
        if(existing){
          if(Number(match[1])>0)entries.set(existing,Number(match[1]))
          continue
        }
        const id=granted.get(match[2])
        if(!id||entries.has(id))continue
        entries.set(id,Number(match[1])||skillLevel(item.itemLevel??1))
      }
      return [...entries].map(([id,level])=>{
        const key=weaponKey({mode,slot,id}),limit=sockets(level)
        const supports=links.find(w=>weaponKey(w)===key)?.supports??[]
        const enabled=worn[slot]===gear[slot]
        return {key,id,slot,mode,level,limit,enabled,supports,skill:nativeSkills[id],item}
      })
    })
  })
}
export type WeaponSkill=ReturnType<typeof weaponSkills>[number]

// Preselect possible sources once. Character and gear trials repeatedly visit
// the same routes, most of which have no grants.
const sources=new Set<number>()
for(const [id,n] of tree){
  const definitions=[n,...Object.values(replacements).map(r=>r[id]).filter(Boolean)]
  if(definitions.some(d=>[d,...d.options??[]].some(v=>v.englishStats?.some(s=>s.startsWith('Grants Skill: ')))))sources.add(id)
}
// Derive the available skills from the selected branch and option. Keep links
// keyed by the granted skill when switching options or comparing different sets.
export function grantedSkills(route:Route,loadout:Loadout){
  const {mode,level}=loadout,seen=new Set<string>()
  return route.ids.filter(id=>sources.has(id)&&active(route,id,mode)).flatMap(id=>{
    const node=resolve(route,id)
    if(!inBranch(route,node))return []
    return nodeText(node,route.choices[id],true).flatMap(line=>{
      if(!line.startsWith('Grants Skill: '))return []
      const params=grantParams(line.slice(14),level)
      if(!params||seen.has(params.id))return []
      const skill=grants.get(params.id)!
      seen.add(skill.id)
      const limit=sockets(skillLevel(level))
      const supports=loadout.grantLinks?.find(g=>g.id===skill.id)?.supports??[]
      const group:Link={id:skill.id,level:params.level,enabled:true,count:1,quality:0,supports:supports.slice(0,limit)}
      return [{key:'grant/'+skill.id,id:skill.id,node:id,source:node.name,mode,level:params.level,
        effectiveLevel:params.level+supportLevels(group),limit,enabled:true,supports,skill,group}]
    })
  })
}
export type GrantedSkill=ReturnType<typeof grantedSkills>[number]
export type NativeSkill=WeaponSkill|GrantedSkill
export function setWeaponLinks(loadout:Loadout,row:NativeSkill,supports:string[]){
  if('node' in row){
    const grantLinks=(loadout.grantLinks??[]).filter(w=>w.id!==row.id)
    if(supports.length)grantLinks.push({id:row.id,supports})
    const next:Loadout={...loadout,grantLinks}
    if(!grantLinks.length)delete next.grantLinks
    return next
  }
  const weaponLinks=(loadout.weaponLinks??[]).filter(w=>weaponKey(w)!==row.key)
  const {mode,slot,id}=row
  if(supports.length)weaponLinks.push({mode,slot,id,supports})
  const next:Loadout={...loadout,weaponLinks}
  if(!weaponLinks.length)delete next.weaponLinks
  return next
}

export function supportCounts(loadout:Loadout,rows:NativeSkill[]):SupportCounts{
  const counts=[0,0,0,0]
  // Weapon bindings restrict skill use, but ordinary gems stay socketed.
  for(const group of loadout.groups){
    for(const s of socketed(group))counts[s.color]++
  }
  for(const row of rows){
    if(!row.enabled||row.mode!==loadout.mode)continue
    for(const s of socketed(row).slice(0,row.limit))counts[s.color]++
  }
  return {red:counts[1],green:counts[2],blue:counts[3]}
}
