import data from '../data/filterBases.json' with {type:'json'}
import {gearRequirements} from './assessment.ts'
import {baseAttributeCost,fitAttributes} from './attributePoints.ts'
import {row} from './battleRules.ts'
import {character,resistanceCap} from './character.ts'
import {defaultCombo,resolveStep,utility,type Combo} from './comboSteps.ts'
import {equippedIds,gearFor,slots,weaponLabel,weaponSets,weaponTypes,withGear,type Item,type Slot,type WeaponSet} from './equipment.ts'
import {skills,supports,type Link,type Skill} from './gems.ts'
import {filterTiers,type TierSetup} from './filterTiers.ts'
import type {Library} from './plans.ts'

export const filterBases=data.bases
export type FilterBase=typeof filterBases[number]
export const byEnglish=new Map(filterBases.map(b=>[b.en,b]))
const byCategory=new Map<string,FilterBase[]>()
for(const b of filterBases){
  if(!byCategory.has(b.category))byCategory.set(b.category,[])
  byCategory.get(b.category)!.push(b)
}
const category=(name?:string)=>name==='胸甲'?'护甲':name==='弓'?'弓类':name??''
export function identifyBase(item?:Item){
  if(!item)return
  const bases=byCategory.get(category(item.category))??[]
  const matches=bases.filter(b=>b.name===item.base||(!item.base&&item.name===b.name)||
    item.rarity==='魔法'&&item.name.endsWith(' '+b.name))
  if(matches.length===1)return matches[0]
}
export function requirement(b:FilterBase){
  return [b.level+' 级',b.str&&'力 '+b.str,b.dex&&'敏 '+b.dex,b.int&&'智 '+b.int].filter(Boolean).join(' · ')
}

const fields={ar:'护甲',ev:'闪避',es:'能量护盾',block:'格挡',spirit:'精魂'}
type Field=keyof typeof fields
const panels=new Map<FilterBase,{score:number,summary:string}>()
for(const list of byCategory.values()){
  // Compare like bases only. Scale mixed defences and block to their own
  // category maxima so raw armour points don't drown out ES or percentages.
  const limits=(Object.keys(fields) as Field[]).map(key=>({
    key,max:Math.max(...list.map(b=>b.panel?.[key]??0))
  }))
  for(const b of list){
    const w=b.weapon
    if(w){
      const hits=Object.entries(w.damage)
      const dps=hits.reduce((sum,[,{min,max}])=>sum+(min+max)/2,0)*w.attacksPerSecond
      const ranges=hits.map(([type,d])=>type+' '+d.min+'–'+d.max).join('、')
      panels.set(b,{score:dps,summary:'基础秒伤 '+Number(dps.toFixed(2))+' · '+ranges+
        ' · 攻速 '+w.attacksPerSecond+' · 暴击 '+w.criticalChance+'%'+(w.reload?' · 装填 '+w.reload+' 秒':'')})
    }else if(b.panel){
      let score=0
      const lines:string[]=[]
      for(const {key,max} of limits){
        const n=b.panel[key]
        if(!n)continue
        score+=n/max
        lines.push(fields[key]+' '+n+(key==='block'?'%':''))
      }
      panels.set(b,{score,summary:'基础'+lines.join(' · ')})
    }
  }
}
export function baseSummary(b:FilterBase){
  return panels.get(b)?.summary??''
}
function comparePanels(a:FilterBase,b:FilterBase){
  return (panels.get(b)?.score??0)-(panels.get(a)?.score??0)||
    (b.weapon?.criticalChance??0)-(a.weapon?.criticalChance??0)
}

const shields=['塔盾','圆盾','纹章盾','轻盾']
function weaponChoices(skill:Skill,current:string){
  const limit=skill.weapon
  if(limit==='Armoured Shield')return shields.slice(0,3)
  if(limit==='Any Shield')return shields
  if(limit.includes('Dual Daggers'))return ['匕首']
  if(limit.includes('Any ')){
    const melee=limit.includes('Melee')
    return Object.keys(weaponTypes).filter(k=>byCategory.has(k)&&(!melee||!['战弩','弓类'].includes(k)))
  }
  if(!limit){
    if(skill.types.includes('Spell'))return ['法杖','长杖','权杖'].filter(k=>k!=='权杖'||k===current)
    return []
  }
  const allowed=limit.replace('Dual Swords','One Hand Sword').split(', ')
  return Object.keys(weaponTypes).filter(k=>byCategory.has(k)&&allowed.includes(weaponTypes[k]))
}

type Topic='goal'|'weapon'|'gap'|'armour'|'flask'
export type Suggestion={base:FilterBase,topic:Topic,reason:string}
export const upgrades=['自动','找替换','不换'] as const
export type UpgradePrefs=Partial<Record<WeaponSet,typeof upgrades[number]>>
export type FilterBuild=ReturnType<typeof filterBuild>
export function filterBuild(library:Library,focus?:Link,combo?:Combo,choice=0,upgrade:UpgradePrefs={}){
  const plan=library.plans[library.active],loadout=plan.skills
  const current=oneSet(library,upgrade,focus,combo,choice)
  const {suggestions,notes,mode,grantGroups}=current
  const alternates:NonNullable<TierSetup['alternates']>=[]
  const sets=[current.set]
  const enabled=loadout?.groups.filter(g=>g.enabled)??[]
  const gemLevels={skill:[] as number[],spirit:[] as number[]}
  for(const g of enabled){
    const skill=skills.get(g.id)
    if(skill)gemLevels[skill.spirit||skill.types.includes('HasReservation')?'spirit':'skill'].push(g.level)
  }
  const supportNames=[...new Set([...enabled,...grantGroups,...(loadout?.weaponLinks??[])].flatMap(g=>g.supports)
    .map(id=>supports.get(id)?.en).filter((s):s is string=>!!s))]
  const wornUniques=[...new Set([...equippedIds(plan)].flatMap(id=>{
    const item=library.items[id],b=identifyBase(item)
    return item?.rarity==='传奇'&&b?[b.en]:[]
  }))]
  // Include configured swaps, even when the selected rotation only uses one set.
  if(loadout)for(const next of weaponSets(plan)){
    if(next===mode)continue
    const pair=gearFor(plan,next),active=gearFor(plan,mode)
    const bound=enabled.find(g=>g.weaponSet===next&&!utility(g.id))
    if(!bound&&(pair.主手===active.主手&&pair.副手===active.副手||pair.主手==null&&pair.副手==null))continue
    const other={...plan,skills:{...loadout,mode:next}}
    const alt=oneSet({...library,plans:[other],active:0},upgrade,bound,combo)
    sets.push(alt.set)
    const bases:string[]=[]
    for(const s of alt.suggestions){
      if(s.topic==='flask')continue
      const prior=suggestions.find(t=>t.base===s.base)
      if(prior&&prior.topic==='goal')continue
      if(!prior||s.topic==='goal'){
        if(prior)suggestions.splice(suggestions.indexOf(prior),1)
        suggestions.push({...s,reason:'武器组 '+weaponLabel(next)+' · '+s.reason})
        bases.push(s.base.en)
      }
    }
    if(bases.length)alternates.push({...alt.tierSetup,mode:next,bases})
  }
  const tierSetup:TierSetup={...current.tierSetup,alternates}
  sets.sort((a,b)=>a.mode-b.mode)
  const needed=new Set(sets.flatMap(s=>s.needed))
  const lockedTypes=[...new Set(sets.flatMap(s=>s.locked))].filter(type=>!needed.has(type))
  const lockedBases=lockedTypes.flatMap(t=>byCategory.get(t)??[])
  return {...current,sets,lockedBases,gemLevels,supportNames,wornUniques,notes,tierSetup,tierFor:filterTiers(library,tierSetup)}
}
function oneSet(library:Library,upgrade:UpgradePrefs,focus?:Link,combo?:Combo,choice=0){
  const {items,plans,active}=library,plan=plans[active],p=character(library)
  const level=plan.skills?.level,stage=plan.campaign?.stage
  const endgame=stage?stage===7:(level??0)>=65
  const {groups,mode}=p.loadout
  const rotation=combo??defaultCombo(groups)
  const current=(slot:Slot)=>items[p.gear[slot]!]
  const main=category(current('主手')?.category),off=category(current('副手')?.category)
  const pastStart=stage?stage>=2:(level??0)>=20
  const hands:Slot[]=!off&&['双手剑','双手锤','战弩','节杖','长杖','魔符'].includes(main)?['主手']:['主手','副手']
  const policy=upgrade[mode]??'自动'
  const fixed=(slot:Slot)=>policy==='不换'||policy==='自动'&&current(slot)?.rarity==='传奇'&&!current(slot)?.simulation
  const locked=hands.filter(fixed).map(slot=>category(current(slot)?.category)).filter(Boolean)
  const groupsBySlot:Record<string,Slot[]>={
    武器与副手:hands,头盔:['头盔'],胸甲:['胸甲'],手套:['手套'],鞋子:['鞋子'],
    戒指:['左戒','右戒'],项链:['项链'],腰带:['腰带']
  }
  const ready=Object.keys(groupsBySlot).filter(name=>groupsBySlot[name].every(slot=>{
    const item=current(slot)
    return item&&!item.simulation&&(item.rarity==='稀有'||item.rarity==='传奇')
  }))
  const notes:string[]=[],suggestions:Suggestion[]=[]
  const hiddenFlasks:FilterBase[]=[]
  for(const slot of ['生命药剂','魔力药剂'] as const){
    const worn=current(slot)
    const base=worn&&!worn.simulation?identifyBase(worn):undefined
    if(base&&base.category===slot){
      hiddenFlasks.push(...byCategory.get(slot)!.filter(b=>b.level<=base.level))
      notes.push(base.name+'已装备。')
    }else notes.push(slot+'未装备或无法确认实物基底。')
  }
  const shifts=new Map<FilterBase,number>()
  const add=(base:FilterBase|undefined,topic:Topic,reason:string)=>{
    if(base&&baseSummary(base))reason+=' · '+baseSummary(base)
    if(base&&shifts.get(base))reason+=' · 需切换 '+shifts.get(base)+' 个过路属性点'
    if(base&&!suggestions.some(s=>s.base===base))suggestions.push({base,topic,reason})
  }
  const attacking=groups.filter(g=>g.enabled&&(!g.weaponSet||g.weaponSet===mode)&&!utility(g.id)&&skills.get(g.id)!.types.some(t=>t==='Attack'||t==='Spell'))
  const chosen=focus?.enabled&&(!focus.weaponSet||focus.weaponSet===mode)&&groups.includes(focus)?focus:attacking[0]
  const steps=rotation.enabled?rotation.steps.flatMap(step=>{
    if(!step.enabled||!step.skill||utility(step.skill.id))return []
    const {group,error,mode:bound}=resolveStep(groups,step)
    if(bound&&bound!==mode)return []
    if(error)notes.push('连招有失效步骤，请到装备评估检查。')
    return group&&!error?[group]:[]
  }):[]
  const selection=steps.length?steps:chosen?[chosen]:[]
  const selected=[...new Set(selection.map(g=>skills.get(g.id)!))]
  const names=selected.map(s=>s.name).join(' + ')
  const options=selected.map(s=>weaponChoices(s,main)).filter(v=>v.length)
  let types=options[0]?.filter(t=>options.every(list=>list.includes(t)))??[]
  if(options.length&&!types.length){
    notes.push('连招的武器类型不一致，分开列出候选，请核对切换武器的条件。')
    types=[...new Set(options.flat())]
  }else if(types.includes(main))types=[main]
  else if(types.includes(off)&&shields.includes(off))types=[off]
  else if(!types.length&&main)types=[main]
  else if(types.length>4){
    types=[]
    notes.push('武器限制较宽，请先装备主手或手动关注基底。')
  }
  if(types.includes('弓类'))types.push('箭袋')
  const dualSwords=selected.some(s=>s.weapon.includes('Dual Swords'))
  if(dualSwords&&p.giant&&main==='双手剑'&&off==='双手剑')types=['双手剑']
  const parry=selected.some(s=>s.weapon.includes('Parrying Shield'))
  if(dualSwords&&types.includes('单手剑')&&!(main==='单手剑'&&off==='单手剑'))notes.push('选用单手剑时，该技能需要双持剑。')
  if(parry&&off!=='匕首'&&off!=='轻盾')notes.push('请核对双持匕首或招架盾的要求。')
  if(off&&['法器',...shields].includes(off)&&types.includes(main)&&!types.includes(off)&&
    !dualSwords&&(!parry||off==='轻盾'))types.push(off)
  const source=names||main||'未设主技能'
  const needed:string[]=[]
  const set={mode,source,types,needed,locked,policy,
    fixed:hands.filter(fixed).map(slot=>slot+' · '+(current(slot)?.name||current(slot)?.base||'空位'))}
  if(p.hands.dual&&off&&!types.includes(off)&&types.includes(main))types.push(off)
  const attrs={str:row(p,'力量'),dex:row(p,'敏捷'),int:row(p,'智慧')}
  const resistances=['火焰','冰霜','闪电','混沌'].map((element,i)=>{
    const value=row(p,element+'抗性')
    return {element,value,gap:Math.max(0,resistanceCap(p,element)-value),ring:['Ruby','Sapphire','Topaz','Amethyst'][i]+' Ring'}
  })
  // Only equipped simulations express the current plan's crafting goals.
  for(const slot of slots){
    const item=current(slot)
    if(!item?.simulation)continue
    const base=identifyBase(item)
    if(base)add(base,'goal',slot+' · 已规划的模拟装备，留意同基底做装')
    else notes.push(slot+'的模拟装备未能唯一匹配过滤器基底。')
  }
  if(level===undefined){
    notes.push('未设角色等级，仅按已穿戴的已知基底生成。可在顶部配装方案旁设置等级。')
    for(const slot of slots){
      if((slot==='主手'||slot==='副手')&&fixed(slot))continue
      add(identifyBase(current(slot)),'goal',slot+'已穿戴，同基底留意替换')
    }
  }else{
    // Remove the item being replaced before checking attributes. A two-handed
    // weapon can also cost the offhand. These are base requirements only.
    const candidates=(type:string,slot:Slot)=>{
      const gear={...p.gear}
      delete gear[slot]
      if(['双手剑','双手锤','战弩','节杖','长杖','魔符','弓类'].includes(type)&&!(type==='弓类'&&off==='箭袋')&&
        !(p.giant&&['双手剑','双手锤'].includes(type)))delete gear.副手
      const stripped=withGear(plan,gear)
      const bare=character({items,plans:[stripped],active:0})
      const str=row(bare,'力量'),dex=row(bare,'敏捷'),int=row(bare,'智慧')
      const cost=baseAttributeCost(items,stripped,bare,Object.hasOwn(weaponTypes,type))
      return (byCategory.get(type)??[]).filter(b=>{
        if(b.level>level)return false
        const count=cost(b)
        if(count)shifts.set(b,count)
        return count!=null
      })
        .sort((a,b)=>b.level-a.level||(b.str-a.str)*str+(b.dex-a.dex)*dex+(b.int-a.int)*int)
    }
    for(const type of types){
      const slot=shields.includes(type)||['法器','箭袋'].includes(type)||type===off&&(type!==main||fixed('主手'))?'副手':'主手'
      if(fixed(slot))continue
      needed.push(type)
      const choices=candidates(type,slot).sort(comparePanels)
      if(!choices.length)notes.push(type+'暂无满足当前基础需求的候选。')
      const why=type===main?(p.hands.dual?'沿用双持':'沿用主手'):type===off?'沿用副手':
        type==='箭袋'?'配合弓类':selected.some(s=>s.types.includes('Spell'))?'施法备选':'技能适用'
      for(const b of choices.slice(0,2))add(b,'weapon',(names||'当前穿戴')+' · '+why+' · '+type)
    }
    const gaps=gearRequirements(items,plan,fitAttributes(items,plan,p).profile).gaps
    const solar=byEnglish.get('Solar Amulet')!
    if(p.spirit.left<0&&solar.level<=level)add(solar,'gap','精魂缺 '+(-p.spirit.left)+'，留意固有精魂')
    for(const [key,en] of [['力量','Amber Amulet'],['敏捷','Jade Amulet'],['智慧','Lapis Amulet']]){
      const b=byEnglish.get(en)!
      if(gaps[key]&&b.level<=level)add(b,'gap',key+'需求差 '+gaps[key]+'，留意固有属性')
    }
    const missing=resistances.filter(r=>r.gap>0).sort((a,b)=>b.gap-a.gap)
    for(const r of missing){
      const ring=byEnglish.get(r.ring)!
      if(ring.level<=level)add(ring,'gap',r.element+'抗性 '+r.value+'%，距 '+resistanceCap(p,r.element)+'% 差 '+r.gap+'%')
    }
    const prism=byEnglish.get('Prismatic Ring')!
    if(prism.level<=level&&missing.filter(r=>r.element!=='混沌').length>=2)add(prism,'gap','多项元素抗性未满，留意全元素抗性')
    for(const slot of ['鞋子','胸甲','头盔','手套'] as const){
      const worn=current(slot),old=identifyBase(worn),choices=candidates(category(slot),slot)
      const preferred=old?.kind&&choices.some(b=>b.kind===old.kind)
      const kind=preferred?old.kind:choices[0]?.kind
      const best=choices.filter(b=>b.kind===kind).sort(comparePanels)[0]
      if(!best)continue
      const reason=!worn?'空位':slot==='鞋子'&&p.equipment.totals.movement_speed_increased<=0?'留意鉴定后的移速':
        preferred?'沿用防御类型':'按当前属性筛选'
      add(best,'armour',slot+' · '+reason+' · '+best.kind)
    }
    for(const slot of ['生命药剂','魔力药剂'] as const){
      const best=candidates(slot,slot)[0],old=identifyBase(current(slot))
      if(best&&(!old||old.level<best.level))add(best,'flask',slot+' · '+(old?'高于现用基底等级':'补充当前药剂'))
    }
  }
  if(!stage)notes.push('剧情未设置，未扣章节抗性惩罚。')
  if(!types.length&&!main)notes.push('缺少明确的主手方向，可在下方手动关注。')
  const tierSetup={group:chosen,combo:rotation,choice}
  return {set,grantGroups:p.grantGroups,hiddenFlasks,level,mode,stage:p.campaign.stage,endgame,pastStart,ready,attrs,resistances,types,source,
    tierSetup,suggestions,notes:[...new Set(notes)]}
}
