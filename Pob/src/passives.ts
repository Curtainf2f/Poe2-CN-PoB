import snapshot from '../data/passives.json' with {type:'json'}

export const kinds={start:'起点',small:'小型',notable:'核心',key:'基石',attribute:'属性',socket:'珠宝'}
export type Mode=0|1|2
export type Effect={id:number,stats:string[],englishStats:string[]}
type Description={name:string,en:string,stats:string[],englishStats?:string[],cn?:boolean,fallback?:boolean,options?:Effect[]}
export type Passive=Description & {
  id:number,x:number,y:number,kind:keyof typeof kinds,links:number[],branch?:string,
  requires?:number[],variant?:[number,number],parent?:number,specialCost?:boolean,grants?:number
}
export type Role={id:string,name:string,start:number,attributes:number[],asc:{id:string,branch:string,name:string,start:number,en:string}[]}
export type Route={
  version:string,role:string,asc:string,ids:number[],choices:Record<number,number>,
  weapons:Record<number,Mode>,jewels:Record<number,string>,budget:number
}
const data=snapshot as unknown as {version:string,nodes:Passive[],classes:Role[],overrides:Record<string,Record<number,Description>>}
export const roles=data.classes
export const treeVersion=data.version
export const replacements=data.overrides
export const tree=new Map(data.nodes.map(n=>[n.id,n]))
export const node=(id:number)=>tree.get(id)!
export const attributes=['力量','敏捷','智慧']
export function emptyRoute(role='Duelist'):Route{
  return {version:treeVersion,role,asc:'',ids:[],choices:{},weapons:{},jewels:{},budget:123}
}
export function profession(r:Route){
  const role=roles.find(c=>c.id===r.role)!
  return {role,asc:role.asc.find(a=>a.id===r.asc)}
}
export function active(r:Route,id:number,mode:Mode){return !r.weapons[id]||r.weapons[id]===mode}
export function resolve(r:Route,id:number):Passive{
  const n=node(id)
  const override=data.overrides[r.asc]?.[id]??data.overrides[r.role]?.[id]
  if(override) return {...n,cn:false,fallback:false,options:undefined,englishStats:[],...override}
  if(n.kind==='start'){
    const {role,asc}=profession(r)
    if(id===role.start) return {...n,name:role.name,en:role.id}
    if(id===asc?.start) return {...n,name:asc.name,en:asc.en}
  }
  return n
}
export function inBranch(r:Route,n:Passive){
  return !n.branch||n.branch===profession(r).asc?.branch
}
export function unlocked(r:Route,n:Passive,ids:Set<number>){
  return (!n.requires||n.requires.every(i=>ids.has(i)))&&
    (!n.variant||(ids.has(n.variant[0])&&r.choices[n.variant[0]]===n.variant[1]))
}
export function nodeText(n:Passive,choice?:number,english=false){
  if(n.kind==='attribute' && choice!=null) return ['+5 '+(english?['Strength','Dexterity','Intelligence'][choice]:attributes[choice])]
  const variant=n.options?.find(o=>o.id===choice)
  return [...(english?n.englishStats??[]:n.stats),...(variant?(english?variant.englishStats:variant.stats):[])]
}
export function price(n:Passive){
  return n.kind==='start'||n.parent?0:1
}
export function counts(r:Route){
  let shared=0,first=0,second=0,asc=0,sockets=0,granted=0
  for(const id of r.ids){
    const n=node(id)
    if(n.branch) asc+=price(n)
    else if(r.weapons[id]===1) first++
    else if(r.weapons[id]===2) second++
    else shared++
    if(n.kind==='socket') sockets++
    granted+=n.grants??0
  }
  return {shared,first,second,asc,sockets,granted,total:shared+Math.max(first,second)}
}

// Each search has a single domain. Paid nodes already connected to its start are free sources.
export function paths(r:Route,mode:Mode,ascendancy=false,allow?:(n:Passive)=>boolean){
  const {role,asc}=profession(r)
  const start=ascendancy?asc?.start:role.start
  const selected=new Set(r.ids)
  const legal=new Set(r.ids.filter(i=>active(r,i,ascendancy?0:mode)))
  const previous=new Map<number,number>()
  const distance=new Map<number,number>()
  if(start!==undefined){
    const queue=[start,...[...legal].filter(i=>node(i).branch===node(start).branch)]
    for(const id of queue) distance.set(id,0)
    for(let i=0;i<queue.length;i++){
      const id=queue[i]
      for(const other of node(id).links){
        if(distance.has(other)||selected.has(other)) continue
        const next=node(other)
        if(next.kind==='start'||allow&&!allow(next)||!unlocked(r,next,legal)) continue
        if(next.parent&&r.ids.some(k=>node(k).parent===next.parent)) continue
        previous.set(other,id)
        distance.set(other,distance.get(id)!+price(next))
        queue.push(other)
      }
    }
  }
  function to(id:number){
    const path:number[]=[]
    while(previous.has(id)){
      path.push(id)
      id=previous.get(id)!
    }
    return path.reverse()
  }
  // The planner evaluates many destinations from one fixed starting tree.
  function extend(id:number,attr=0,option?:number){
    const path=to(id)
    if(!path.length) throw Error('路线未解锁')
    return appendPath(r,path,ascendancy?0:mode,attr,option)
  }
  return {distance,to,extend}
}

function subset(r:Route,keep:Set<number>):Route{
  function select<T>(obj:Record<number,T>){
    return Object.fromEntries(Object.entries(obj).filter(([id])=>keep.has(+id))) as Record<number,T>
  }
  return {...r,ids:r.ids.filter(id=>keep.has(id)),choices:select(r.choices),weapons:select(r.weapons),jewels:select(r.jewels)}
}

// Start with roots only. Each pass attaches reachable nodes whose dependencies already
// hold. A disconnected cycle can never validate itself, even after a refund.
export function prune(r:Route){
  const {role,asc}=profession(r)
  const wanted=new Set(r.ids)
  const keep=new Set<number>()
  for(const mode of [0,1,2] as const){
    const reached=new Set([role.start,...(asc?[asc.start]:[]),...keep].filter(i=>active(r,i,mode)))
    let changed=true
    while(changed){
      changed=false
      for(const id of reached){
        for(const k of node(id).links){
          if(!wanted.has(k)||reached.has(k)||(r.weapons[k]??0)!==mode) continue
          const n=node(k)
          if(n.kind==='start'||(n.branch&&mode!==0)||!unlocked(r,n,reached)) continue
          reached.add(k);keep.add(k);changed=true
        }
      }
    }
  }
  return subset(r,keep)
}
export function refund(r:Route,id:number){
  return prune({...r,ids:r.ids.filter(i=>i!==id)})
}
export function changeAsc(r:Route,asc:string){
  if(asc===r.asc) return r
  if(asc&&!profession(r).role.asc.some(a=>a.id===asc)) throw Error('升华不属于当前职业')
  return prune({...r,asc,ids:r.ids.filter(i=>!node(i).branch)})
}
export function changeRole(r:Route,role:string){
  return {...emptyRoute(role),budget:r.budget}
}
export function chooseEffect(r:Route,id:number,value:number){
  const n=resolve(r,id)
  if(!r.ids.includes(id)||!(n.kind==='attribute'?Object.hasOwn(attributes,value):n.options?.some(o=>o.id===value)))
    throw Error('选项无效')
  return prune({...r,choices:{...r.choices,[id]:value}})
}
export function allocate(r:Route,id:number,mode:Mode=0,attr=0,option?:number):Route{
  const n=tree.get(id)
  if(!n||n.kind==='start'||r.ids.includes(id)||!inBranch(r,n)) throw Error('无法分配该节点')
  return paths(r,mode,!!n.branch).extend(id,attr,option)
}
export function appendPath(r:Route,path:number[],mode:Mode,attr:number,option?:number):Route{
  const choices={...r.choices}, weapons={...r.weapons}
  for(const k of path){
    const step=resolve(r,k)
    if(mode) weapons[k]=mode
    if(step.kind==='attribute'){
      if(!Object.hasOwn(attributes,attr)) throw Error('属性选项无效')
      choices[k]=attr
    }
    if(step.options){
      const value=(k===path.at(-1)?option:undefined)??step.options[0].id
      if(!step.options.some(o=>o.id===value)) throw Error('天赋选项无效')
      choices[k]=value
    }
  }
  return {...r,ids:[...r.ids,...path],choices,weapons}
}

export function readRoute(r:Route):Route{
  function invalid():never{throw Error('天赋路线或数据版本不兼容')}
  if(!r||r.version!==treeVersion||!roles.some(c=>c.id===r.role)||
    (r.asc!==''&&!profession(r).asc)||!Number.isInteger(r.budget)||r.budget<1||r.budget>999||
    !Array.isArray(r.ids)||r.ids.length>tree.size||r.ids.length!==new Set(r.ids).size) invalid()
  const ids=new Set(r.ids)
  for(const map of [r.weapons,r.choices,r.jewels]){
    if(!map||typeof map!=='object'||Array.isArray(map)||
      Object.keys(map).some(key=>!ids.has(+key)||String(+key)!==key)) invalid()
  }
  const parents=new Set<number>()
  for(const id of ids){
    if(!tree.has(id)) invalid()
    const n=resolve(r,id)
    if(n.kind==='start'||!inBranch(r,n)) invalid()
    if(n.parent){
      if(parents.has(n.parent)) invalid()
      parents.add(n.parent)
    }
    if(id in r.weapons&&(n.branch||![1,2].includes(r.weapons[id]))) invalid()
    if(id in r.jewels&&(n.kind!=='socket'||typeof r.jewels[id]!=='string'||r.jewels[id].length>120)) invalid()
    const choice=r.choices[id]
    if(n.kind==='attribute' ? !Number.isInteger(choice)||choice<0||choice>2 :
      n.options ? !n.options.some(o=>o.id===choice) : choice!==undefined) invalid()
  }
  const clean=prune(r)
  if(clean.ids.length!==r.ids.length) invalid()
  return clean
}

const flat:Record<string,string>={
  'Strength':'力量','Dexterity':'敏捷','Intelligence':'智慧','Armour':'护甲','Evasion Rating':'闪避值',
  'maximum Energy Shield':'能量护盾上限','maximum Life':'生命上限','maximum Mana':'魔力上限',
  'Fire Resistance':'火焰抗性','Lightning Resistance':'闪电抗性','Cold Resistance':'冰霜抗性','Chaos Resistance':'混沌抗性'
}
const increases:Record<string,string>={
  'maximum Energy Shield':'能量护盾上限','Evasion Rating':'闪避值','Armour':'护甲',
  'Attack Speed':'攻击速度','Cast Speed':'施法速度','Movement Speed':'移动速度',
  'Attack Damage':'攻击伤害','Projectile Damage':'投射物伤害','Melee Damage':'近战伤害',
  'Physical Damage':'物理伤害','Lightning Damage':'闪电伤害','Cold Damage':'冰霜伤害',
  'Fire Damage':'火焰伤害','Elemental Damage':'元素伤害','Spell Damage':'法术伤害',
  'Chaos Damage':'混沌伤害','Damage':'伤害','Critical Hit Chance':'暴击率',
  'Critical Damage Bonus':'暴击伤害加成','Mana Regeneration Rate':'魔力再生率',
  'maximum Mana':'魔力上限','maximum Life':'生命上限','Block chance':'格挡率',
  'Flask Life Recovery rate':'药剂生命回复速度','Critical Hit Chance for Spells':'法术暴击率',
  'Critical Damage Bonus for Attack Damage':'攻击暴击伤害加成','Critical Hit Chance for Attacks':'攻击暴击率',
  'Critical Damage Bonus for Spells':'法术暴击伤害加成','Area Damage':'范围伤害',
  'Accuracy Rating':'命中值','Stun Buildup':'眩晕积累','Stun Threshold':'眩晕门槛',
  'Rarity of Items found':'物品稀有度','Rarity of Items Dropped by Slain Enemies':'物品稀有度',
  'Stun Buildup with Melee Damage':'近战眩晕积累',
  'Freeze Buildup':'冻结积累','Skill Effect Duration':'技能效果持续时间','Skill Speed':'技能速度',
  'Damage with Hits against Rare and Unique Enemies':'对稀有或传奇击中伤害',
  'damage with Hits against Unique enemies':'对传奇击中伤害',
  'Attack Damage against Rare or Unique Enemies':'对稀有或传奇攻击伤害',
  'Critical Damage Bonus against Unique Enemies':'对传奇暴击伤害加成',
  'chance to inflict Ailments against Rare or Unique Enemies':'对稀有或传奇异常几率',
  'chance to inflict Ailments':'异常几率','chance to Shock':'感电几率',
  'Exposure Effect':'曝露效果','total Power counted by Warcries':'战吼计算威力',
  'Life Regeneration rate':'生命再生率','Cooldown Recovery Rate':'冷却回复速度','Area of Effect':'范围效果',
  'Area of Effect for Attacks':'攻击范围效果',
  'Strength':'力量','Dexterity':'敏捷','Intelligence':'智慧'
}
const defenceCombos:Record<string,string[]>={
  'Armour and Evasion Rating':['护甲','闪避值'],
  'Armour, Evasion and Energy Shield':['护甲','闪避值','能量护盾上限'],
  'Armour and Energy Shield':['护甲','能量护盾上限'],
  'Evasion and Energy Shield':['闪避值','能量护盾上限']
}
type WeaponContext={dual:boolean,oneHand:boolean,twoHand:boolean,main?:{category:string},off?:{category:string}}
function applicable(line:string,w?:WeaponContext){
  if(!w)return line
  const heavyMelee=w.twoHand&&!['弓','弓类','战弩','长杖'].includes(w.main?.category??'')
  const suffixes:[string,boolean][]=[
    ['while Dual Wielding',w.dual],['with One Handed Melee Weapons',w.oneHand],
    ['with Two Handed Melee Weapons',heavyMelee],['while wielding a Two Handed Melee Weapon',heavyMelee]
  ]
  const kinds:Record<string,string>={Swords:'剑',Bows:'弓',Maces:'锤',Quarterstaves:'节杖',Daggers:'匕首',Spears:'战矛',Crossbows:'战弩'}
  for(const [type,name] of Object.entries(kinds)){
    const match=(s?:string)=>!!s?.includes(name)
    suffixes.push(['with '+type,match(w.main?.category)&&(!w.dual||match(w.off?.category))])
  }
  for(const [condition,active] of suffixes)if(active&&line.endsWith(' '+condition)){
    const base=line.slice(0,-condition.length-1)
    // Weapon-specific hit modifiers must not leak into spell hits.
    return base.replace(/^(\d+% (?:increased|reduced)) (Damage|Critical Hit Chance|Critical Damage Bonus)$/,(_,prefix,what)=>
      prefix+(what==='Damage'?' Attack Damage':what==='Critical Hit Chance'?' Critical Hit Chance for Attacks':' Critical Damage Bonus for Attack Damage'))
  }
  return line
}
export function bonuses(r:Route,mode:Mode,context?:WeaponContext){
  const totals=new Map<string,number>()
  let recentKillDamage=0
  let ignoreArmourPenalty=false
  const extra:{id:number,lines:string[]}[]=[]
  const add=(key:string,amount:number)=>totals.set(key,(totals.get(key)??0)+amount)
  for(const id of r.ids){
    if(!active(r,id,mode)) continue
    const n=resolve(r,id)
    if(n.kind==='attribute'){add(attributes[r.choices[id]],5);continue}
    const omitted:string[]=[]
    const cn=nodeText(n,r.choices[id])
    for(const [idx,original] of nodeText(n,r.choices[id],true).entries()){
      const line=applicable(original,context)
      if(line==='No Rage effect'){add('无怒火效果',1);continue}
      const area=line.match(/^(Spell|Slam|Warcry) Skills have (\d+)% (increased|reduced) Area of Effect$/)
      if(area){
        const kind=area[1]==='Spell'?'法术':area[1]==='Slam'?'猛击':'战吼'
        add(kind+'范围效果%',+area[2]*(area[3]==='increased'?1:-1))
        continue
      }
      const readyArea=line.match(/^Skills used while Readied have (\d+)% increased Area of Effect$/)
      if(readyArea){add('就绪范围效果%',+readyArea[1]);continue}
      const penetration=line.match(/^(Attack )?Damage Penetrates (\d+)% (?:of Enemy )?(Fire|Cold|Lightning|Elemental) Resistances?$/)
      if(penetration){
        const element=penetration[3]==='Elemental'?'元素':flat[penetration[3]+' Resistance'].slice(0,2)
        add((penetration[1]?'攻击':'')+element+'穿透%',+penetration[2])
        continue
      }
      const elite=line.match(/^(\d+)% more Damage against Rare and Unique enemies$/)
      if(elite){add('对稀有或传奇伤害总增%',+elite[1]);continue}
      const exposure=line.match(/^Exposure you inflict lowers Resistances by an additional (\d+)%$/)
      if(exposure){add('额外曝露%',+exposure[1]);continue}
      if(line==='Ignore all Movement Penalties from Armour'){ignoreArmourPenalty=true;continue}
      const onKill=line.match(/^(\d+)% increased Damage if you've Killed Recently$/)
      if(context&&onKill){recentKillDamage+=+onKill[1];continue}
      const regen=line.match(/^Regenerate ([\d.]+)% of maximum Life per second$/)
      const fixed=line.match(/^([+-]\d+)(%?) to (.+)$/)
      const inc=line.match(/^(\d+)% (increased|reduced) (.+)$/)
      if(regen)add('每秒再生生命上限%',+regen[1])
      else if(fixed && Object.hasOwn(flat,fixed[3])) add(flat[fixed[3]]+fixed[2],+fixed[1])
      else if(fixed && fixed[3]==='all Attributes') for(const key of attributes) add(key,+fixed[1])
      else if(fixed && !fixed[2] && /^(Strength|Dexterity) and (Dexterity|Intelligence)$/.test(fixed[3]))
        for(const key of fixed[3].split(' and ')) add(flat[key],+fixed[1])
      else if(fixed && fixed[3]==='all Elemental Resistances') for(const key of ['火焰','闪电','冰霜']) add(key+'抗性%',+fixed[1])
      else if(inc && Object.hasOwn(increases,inc[3])) add(increases[inc[3]]+'%',+inc[1]*(inc[2]==='reduced'?-1:1))
      else if(inc && Object.hasOwn(defenceCombos,inc[3]))
        for(const key of defenceCombos[inc[3]]) add(key+'%',+inc[1]*(inc[2]==='reduced'?-1:1))
      else omitted.push(cn[idx]??original)
    }
    if(omitted.length) extra.push({id,lines:omitted})
  }
  return {totals,extra,recentKillDamage,ignoreArmourPenalty}
}
