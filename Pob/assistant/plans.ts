import {z} from 'zod'
import {closeSync,mkdirSync,openSync,readFileSync,unlinkSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {decode,encode,newPlanId,normalizeSets,readWeights,sceneConditions,type Plan} from '../src/plans.ts'
import {readConditions,withPassives} from '../src/battleRules.ts'
import {passiveLabels,passiveValue} from '../src/passiveConditions.ts'
import {resolveMonster} from '../src/monster.ts'
import {outputChange} from '../src/assessment.ts'
import {captureFocus,restoreFocus} from '../src/encounter.ts'
import {defaultCombo,readCombo,utility} from '../src/comboSteps.ts'
import {character,round} from '../src/character.ts'
import {emptyLoadout,isMulti,link,readLoadout,skills,supports,socketed} from '../src/gems.ts'
import {giantsBlood,restore,weaponSets,type WeaponPair} from '../src/equipment.ts'
import {setWeaponLinks,weaponSkills} from '../src/weaponSkills.ts'
import {checkTrees,editTree,pointWarnings,projectTree,splitTrees,treeFor} from '../src/weaponTrees.ts'
import {counts,readRoute} from '../src/passives.ts'
import {validateJewels} from '../src/jewels.ts'
import {treeBudget} from '../src/treePlanning.ts'
import {measures,movementKey,movementSkills,preferences,scenePreferences,rate} from '../src/rating.ts'
import {name,numberOrName,tool} from './common.ts'
import {buildInput,setNumber,describeBuild,openSave,projectRoot,saveFiles,selectPlan,stats} from './saves.ts'
import {chosenScene,conditions,context,rotationScenario} from './combat.ts'
import {weightInput} from './weights.ts'
import {hash,latest,maxBytes,replaceFile,snapshotPath} from './snapshot.ts'

const input={...buildInput,scene:rotationScenario.scene,file:name.optional().describe('省略读取最后同步的页面草稿，无同步时按唯一磁盘存档。指定 file 强制读取磁盘。')}
const attack=z.strictObject({skill:numberOrName.optional(),part:numberOrName.optional(),combo:rotationScenario.combo})
const integer=z.int().nonnegative()
const group=z.strictObject({
  skill:name.describe('主动或精魂技能名称、英文名或 ID'),level:z.int().min(1).max(20).optional(),
  quality:integer.max(20).optional(),count:z.int().positive().optional(),enabled:z.boolean().optional(),
  autoCount:z.boolean().optional().describe('多重保留召唤物按剩余精魂计算，指定 count 时默认手动'),
  weaponSet:setNumber.optional().describe('限定技能使用的武器组，施放时自动切换。省略则各组均可'),
  supports:z.array(name).max(5).optional(),override:integer.optional().describe('手动精魂保留')
})
const routeInput=z.strictObject({ids:z.array(integer),choices:z.record(z.string(),integer).optional(),
  weapons:z.record(z.string(),z.union([z.literal(1),z.literal(2)])).optional(),
  jewels:z.record(z.string(),z.union([z.string(),z.strictObject({item:integer,note:z.string().optional()})])).optional()
    .describe('珠宝孔编号对应备注或 {item, note?}，item 为 route 原始装备库下标（装备编号减一）。省略则保留仍点亮的孔。'),
  asc:z.string().optional(),role:name.optional()})
const simulation={...input,target:rotationScenario.target,conditions:rotationScenario.conditions,weights:weightInput,
  before:attack.optional().describe('原方案输出选择，省略沿用同步设置'),after:attack.optional().describe('新方案输出选择，重排或换主技能时指定'),
  treeSet:setNumber.optional().describe('单独替换一棵普通天赋树，其余组保留。职业、升华、预算、珠宝插槽和基石共享，必须保留共享路径'),
  route:routeInput.optional()
    .describe('完整替换路线。属性节点 choices 为 0 力量、1 敏捷、2 智慧，其他选项用效果 ID'),
  route2:routeInput.optional().describe('同时替换双树时，route 为Ⅰ组、route2 为Ⅱ组，勿传 treeSet。两树共用职业、升华、预算'),
  route3:routeInput.optional().describe('与 route、route2 一同替换武器组 Ⅲ 天赋，须已点多面大师'),
  weapon3:z.strictObject({主手:z.int().positive().optional(),副手:z.int().positive().optional()}).optional()
    .describe('完整替换第 Ⅲ 组主副手，传入装备库编号（从 1 开始），空对象表示卸空'),
  grantLinks:z.record(z.string(),z.array(name).max(5)).optional().describe('按 grantedSkills.key 替换天赋授予技能的辅助，空数组移除'),
  weaponLinks:z.record(z.string(),z.array(name).max(5)).optional().describe('按 context 或 build 返回的 weaponSkills.key 替换武器自带技能的辅助，空数组移除'),
  budget:z.int().min(1).max(999).optional().describe('可选的规划上限，实际点数始终按等级与已领剧情计算'),level:z.int().min(1).max(100).optional(),spirit:integer.max(99999).optional(),
  groups:z.array(group).max(100).optional().describe('完整替换技能组，含精魂。省略等级取最低阶，省略辅助视为空'),
  links:z.record(z.string(),z.array(name).max(5)).optional().describe('按从 1 开始的组号替换辅助，可与 groups 合用'),
  limits:z.strictObject({sockets:integer.max(5).optional(),maxTier:integer.optional(),tier2:integer.optional()}).optional()
    .describe('每组辅助上限、最高阶、全方案二阶辅助总数上限')}
type Args=z.output<z.ZodObject<typeof simulation>>
type Opened=ReturnType<typeof openSave>

export function load(args:Args,root:string,path:string){
  const snap=latest(path)
  const useDraft=snap&&!args.file
  const matches=snap?.file?saveFiles(root).all.filter(f=>basename(f)===snap.file):[]
  const bound=matches.length===1?matches[0]:undefined
  const draft=useDraft?decode(snap.library):undefined
  const opened=draft?selectPlan(args,draft,{file:bound??'本机草稿',modified:snap!.time},hash(snap!.library)):openSave(args,root)
  const {plan,library}=opened
  const synced=snap&&(useDraft||bound===opened.source.file)?snap:undefined
  const current=draft??(synced&&decode(synced.library))
  const active=current?.plans[current.active]
  const matchesActive=(p:Plan)=>!!active&&(active.uid?active.uid===p.uid:active.wegame?active.wegame.id===p.wegame?.id:active.name===p.name)
  const same=matchesActive(plan)
  const source=current??library
  const scene=chosenScene(args,source)
  const liveScene=source.scene??'boss'
  const live=synced&&readConditions(synced.conditions,synced.conditions,liveScene)
  const raw=synced?preferences({...source.weights,...synced.weights,...(source.scene==='mapping'?{area:source.weights?.area}:{})}):library.weights
  const syncedLibrary=synced?{...library,weights:raw,conditions:liveScene==='boss'?live:source.conditions,
    mappingConditions:liveScene==='mapping'?live:source.mappingConditions}:library
  const settings=conditions(args,sceneConditions(syncedLibrary,scene))
  const weights=scenePreferences(raw,scene,args.weights)
  const selectedPlan=same?active!:plan
  if(!same&&args.weights?.attackSkill===undefined)weights.attackSkill=plan.attackSkill??''
  if(selectedPlan.skills)weights.attackSkill=movementKey(selectedPlan.skills,weights.attackSkill)
  function combatFor(p:Plan){
    if(!synced||!active||!matchesActive(p))return p.combat
    const groups=active.skills?.groups??[]
    const selected=synced.skill?groups[synced.skill-1]:undefined
    // An unresolved UI selection is transmitted as null (or form 1 for
    // an invalid form). Keep the saved warning instead of auto-picking.
    const saved=active.combat?.[liveScene]?.focus
    const unresolved=restoreFocus(groups,saved)
    const focus=unresolved.notice&&unresolved.group===selected?saved:
      selected?captureFocus(groups,selected,synced.part-1):undefined
    return {...active.combat,[liveScene]:{focus,
      combo:readCombo(synced.combo,groups)}}
  }
  const choice=combatFor(plan)?.[scene]
  const groups=selectedPlan.skills?.groups??[]
  const savedFocus=choice?.focus
  const focus=settings.simple&&utility(savedFocus?.id)?undefined:savedFocus
  const combo=choice?.combo??
    (args.scene||source.scene||source.mappingConditions||selectedPlan.combat?defaultCombo(groups):undefined)
  const info={origin:useDraft?'snapshot':'disk',syncedAt:synced?.time??null,
    settings:synced?'同步配置':library.conditions||library.weights?'存档配置':'默认配置',boundFile:useDraft?bound:opened.source.file,
    originalFile:useDraft?snap.file:undefined,scene,conditions:settings,weights,
    focus,combo,plans:library.plans.map(p=>p.name)}
  return {opened:{...opened,library:syncedLibrary},info,combatFor,diskWeights:args.file?readWeights(library.weights):undefined,
    original:useDraft?snap.original:opened.revision}
}

function gem<T extends {id:string,name:string,en:string,support?:boolean}>(map:Map<string,T>,value:string){
  const direct=map.get(value)
  if(direct)return direct
  const query=value.toLowerCase(),list=[...map.values()]
  const keys=(g:T)=>[g.name,g.en,g.id].map(s=>s.toLowerCase())
  const exact=list.filter(g=>keys(g).includes(query))
  if(exact.length===1)return exact[0]
  // Trial inputs take IDs or names, never the ordinal in the gem catalogue.
  const choices=exact.length?exact:list.filter(g=>keys(g).some(k=>k.includes(query)))
  const hint=choices.slice(0,6).map(g=>g.name+' ('+g.id+')').join('、')
  const category=list[0]?.support?'support':'skill'
  throw Error((exact.length?'宝石同名':'找不到宝石')+'「'+value+'」，请用完整名称或 ID。'+
    (hint?'相关宝石有 '+hint+'。':'')+'可用 pob_search 查询 '+category+'。')
}
function candidate(opened:Opened,args:Args){
  const plan={...opened.plan}
  delete plan.wegame
  delete plan.previousFor
  const mode=args.treeSet??plan.skills?.mode??1
  if(args.route2&&(!args.route||args.treeSet))throw Error('同时替换双树需提供 route 和 route2，不能指定 treeSet')
  if(args.route3&&!args.route2)throw Error('同时替换三组需提供 route、route2 和 route3')
  if(args.treeSet===3&&!weaponSets(plan).includes(3))throw Error('武器组 Ⅲ 需要多面大师')
  if(args.treeSet&&!args.route)throw Error('单独替换武器组天赋时请提供 route')
  if(args.treeSet)Object.assign(plan,splitTrees(plan))
  const r=treeFor(plan,mode)
  const retained=(original:typeof r,route:NonNullable<Args['route']>)=>
    route.jewels??Object.fromEntries(Object.entries(original.jewels).filter(([id])=>route.ids.includes(+id)))
  if(args.route2&&args.route){
    const base=splitTrees(plan)
    const read=(original:typeof r,route:NonNullable<Args['route']>)=>readRoute({
      ...original,choices:{},weapons:{},...route,jewels:retained(original,route),budget:args.budget??original.budget})
    plan.route=read(base.route,args.route)
    plan.route2=read(base.route2,args.route2)
    if(args.route3){
      if(!weaponSets(plan).includes(3))throw Error('武器组 Ⅲ 需要多面大师')
      plan.route3=read(base.route3??plan.route,args.route3)
    }else if(base.route3){
      plan.route3=projectTree(base,1,plan.route).route3
    }
    checkTrees(plan.route,plan.route2,plan.route3)
  }else if(args.route||args.budget){
    const next=readRoute({...r,...(args.route?{choices:{},weapons:{},...args.route,jewels:retained(r,args.route)}:{}),budget:args.budget??r.budget})
    Object.assign(plan,editTree(plan,mode,next))
  }
  validateJewels(plan,opened.library.items)
  const s=normalizeSets(plan).skills??emptyLoadout()
  const groups=args.groups?.map(({skill,supports:ids,...values})=>{
    const main=gem(skills,skill)
    return {...link(main),...values,...(isMulti(main)&&values.count!==undefined&&values.autoCount===undefined?{autoCount:false}:{}),
      supports:(ids??[]).map(v=>gem(supports,v).id)}
  })??structuredClone(s.groups)
  for(const [key,values] of Object.entries(args.links??{})){
    if(!/^[1-9]\d*$/.test(key)||!groups[+key-1])throw Error('无效技能组 '+key)
    groups[+key-1].supports=values.map(v=>gem(supports,v).id)
  }
  const third=weaponSets(plan).includes(3)
  if(args.weapon3){
    if(!third)throw Error('武器组 Ⅲ 需要多面大师')
    const pair:WeaponPair={}
    for(const slot of ['主手','副手'] as const)if(args.weapon3[slot])pair[slot]=args.weapon3[slot]-1
    const valid=restore(opened.library.items,pair,giantsBlood(plan,3))
    if(valid.主手!==pair.主手||valid.副手!==pair.副手)throw Error('武器组 Ⅲ 装备编号或搭配无效')
    plan.weapon3=valid
  }
  if(plan.skills||args.groups||args.level||args.spirit!=null||args.weaponLinks||args.grantLinks)
    plan.skills=readLoadout({...s,level:args.level??s.level,spirit:args.spirit??s.spirit,groups},third)
  const library={...opened.library,plans:[...opened.library.plans]}
  library.plans[library.active]=plan
  if((args.weaponLinks||args.grantLinks)&&plan.skills){
    const p=character(library)
    const rows=weaponSkills(plan,library.items,n=>p.alternate(n).activeGear)
    for(const [key,names] of Object.entries({...args.weaponLinks,...args.grantLinks})){
      const grant=Object.hasOwn(args.grantLinks??{},key)
      const row=(grant?p.grantedSkills:rows).find(w=>w.key===key)
      if(!row)throw Error((grant?'找不到天赋授予技能 ':'找不到武器自带技能 ')+key)
      if(names.length>row.limit)throw Error(row.skill.name+' 辅助插槽不足')
      plan.skills=setWeaponLinks(plan.skills,row,names.map(v=>gem(supports,v).id))
    }
    plan.skills=readLoadout(plan.skills,third)
  }
  return {...opened,plan,library,source:{...opened.source,level:plan.skills?.level??null,mode:plan.skills?.mode??1}}
}

function planEncounter(current:Opened,which:Args['before'],info:ReturnType<typeof load>['info'],trade=false){
  const combo=!which&&info.combo?.enabled?info.combo:undefined
  const groups=current.plan.skills?.groups??[]
  const focused=restoreFocus(groups,info.focus)
  if(!which&&!combo&&focused.notice)throw Error(focused.notice+' 请明确指定技能组或连招。')
  const action=which??(!combo&&focused.group?{skill:groups.indexOf(focused.group)+1,part:focused.choice+1}:{})
  return context({...action,scene:info.scene},trade?'trade':'simulate',current,info.conditions,combo)
}

export function tradeContext(args:Args){
  const {opened,info}=load(args,projectRoot,snapshotPath)
  return {...planEncounter(opened,args.before,info,true),info}
}

function evaluate(current:Opened,which:Args['before'],info:ReturnType<typeof load>['info']){
  const {summary,start}=planEncounter(current,which,info)
  const {before,target,rotation,active,dps}=start
  if(info.weights.attackSkill&&!movementSkills(before.loadout).some(s=>s.key===movementKey(before.loadout,info.weights.attackSkill)))
    summary.notes.push('所选位移技能已失效，按通用攻速计算。')
  const metrics=measures(before,before.gear,current.library.items,start,info.weights)
  const {mean,weakest,hit,delayedLifePercent}=metrics.survival
  const survival={mode:before.loadout.mode,mean,hit,delayedLifePercent,weakest}
  const combat=start.combo?.enabled?{combo:start.combo}:active?{
    focus:captureFocus(before.loadout.groups,active.g,active.selected),
    combo:{...(info.combo??defaultCombo(before.loadout.groups)),enabled:false}
  }:undefined
  return {other:start.other,combat,summary:{...summary,dps,survival,mana:rotation?{left:rotation.mana,wait:rotation.wait}:active?.sim.base?.use},metrics}
}

function simulate(args:Args,root:string,path:string){
  const {opened,info,original}=load(args,root,path)
  const next=candidate(opened,args)
  const a=evaluate(opened,args.before,info)
  // Changing the player's level must not also change the other scene's enemy.
  if(a.other){
    const key=info.scene==='mapping'?'conditions':'mappingConditions'
    next.library[key]={...a.other.c,level:a.other.target.level}
  }
  const b=evaluate(next,args.after??args.before,{...info,conditions:{...info.conditions,level:a.summary.target.level}})
  // The appended plan should open with the action that was actually evaluated.
  // Keep shared conditions and the other scene's selection untouched.
  if(b.combat&&(args.after||args.before||args.scene||info.combo||info.focus)){
    next.plan.combat={...next.plan.combat,[info.scene]:b.combat}
  }
  const issues=b.summary.issues
  const mode=args.treeSet??next.plan.skills?.mode??1
  const budget=treeBudget(next.plan,mode,false)
  const sets=weaponSets(next.plan)
  const treeBudgets=next.plan.route2?budget.sets.map(s=>({
    ...s,ordinary:budget.ordinary,weapon:budget.weapon,used:counts(treeFor(next.plan,s.mode)),
    over:!!s.over||s.total>budget.ordinary})):undefined
  const pointNotes=pointWarnings(budget)
  if(budget.conflicts.length)issues.push(...pointNotes.filter(note=>!issues.includes(note)))
  if(budget.total>(args.budget==null?budget.ordinary:args.budget+budget.granted)||budget.asc>8)issues.push('天赋点数超出预算')
  if((args.route2||args.weapon3||args.weaponLinks||args.grantLinks||args.treeSet===3)&&next.plan.skills){
    const library={...next.library,plans:[...next.library.plans]}
    library.plans[library.active]={...next.plan}
    for(const set of sets){
      const check=describeBuild(selectPlan({plan:next.source.plan,mode:set},library,next.source,next.revision))
      for(const problem of check.gearIssues)if(!issues.includes(problem))issues.push('武器组 '+set+' · '+problem)
    }
  }
  const groups=next.plan.skills?.groups??[]
  const profile=character(next.library)
  const native=[...profile.grantedSkills,...weaponSkills(next.plan,next.library.items,n=>profile.alternate(n).activeGear)]
  const all=[...groups.flatMap(socketed),...native.filter(w=>w.enabled).flatMap(w=>socketed(w).slice(0,w.limit))]
  const {sockets=5,maxTier=Infinity,tier2=Infinity}=args.limits??{}
  if(groups.some(g=>g.supports.length>sockets)||native.some(w=>w.enabled&&w.supports.length>Math.min(w.limit,sockets)))issues.push('辅助插槽不足')
  if(all.some(g=>g.tier>maxTier)||all.filter(g=>g.tier===2).length>tier2)issues.push('辅助宝石阶级或数量超限')
  const from=a.summary.dps,to=b.summary.dps
  const rating=rate(a.metrics,b.metrics,{issues,damage:outputChange(a.summary,b.summary),
    dual:{mapping:info.scene==='mapping',bossArea:opened.library.weights?.area,alternate:outputChange(a.other,b.other)}},info.weights)
  const file=info.boundFile
  const disk=file&&!file.startsWith('Pob/')?openSave({file},root):undefined
  const blocked=!disk?'没有可写的关联存档':original!==disk.revision?'磁盘版本已变化，请指定 file 重新试算':
    inventory(disk)!==inventory(next)?'草稿装备库与磁盘不一致':issues.join('；')
  const validation=blocked?null:hash(JSON.stringify([file,original,opened.revision,opened.source.plan,next.plan,
    info.scene,info.conditions,info.weights,info.focus,info.combo,args.before,args.after,args.limits,from,to,rating]))
  const result={...info,before:a.summary,after:b.summary,budget,treeBudgets,pointNotes,rating,validation,blocked:blocked||undefined}
  return {result,disk,plan:next.plan}
}

function inventory({library}:Opened){
  return JSON.stringify(library.items.map(({raw,simulation,locked})=>[raw,simulation,locked]))
}

export function planTools(root=projectRoot,path=snapshotPath){
  const current=tool('读取同步草稿或指定 file 的磁盘方案。sections:[] 只查来源与方案，省略返回完整角色。',{
    ...input,sections:z.array(z.enum(['stats','gear','skills','tree','combat','weights','issues'])).optional()
      .describe('按需读取属性、装备、技能、天赋、战斗、权重、问题。指定 file 时始终返回 diskRevision。')
  },args=>{
    const {opened,info,diskWeights}=load(args,root,path)
    const {conditions:c,weights,focus,combo,...source}=info
    const header={...source,source:opened.source,...(args.file?{diskRevision:opened.revision}:{})}
    const include=(part:NonNullable<typeof args.sections>[number])=>!args.sections||args.sections.includes(part)
    const score=include('weights')?{weights,diskWeights}:{}
    if(args.sections?.every(part=>part==='weights'))return {...header,...score}
    const p=withPassives(character(opened.library),info.conditions)
    const {role,ascendancy,gear,jewels,weaponSets,skills,weaponSkills,grantedSkills,independentTrees,points,passives,gearIssues,attributeGaps,omitted,notes}=
      describeBuild(opened,include('tree'))
    return {...header,...score,
      ...(include('stats')&&{role,ascendancy,...stats(p),lifeRegen:round(p.regen),campaign:opened.plan.campaign}),
      ...(include('gear')&&{gear,jewels,weaponSets}),
      ...(include('skills')&&{skills,weaponSkills,grantedSkills,loadout:p.loadout}),
      ...(include('tree')&&{independentTrees,points,passives,route:p.route,trees:opened.plan.route2?splitTrees(opened.plan):undefined}),
      ...(include('combat')&&{conditions:c,focus,combo,target:resolveMonster(p.loadout.level,c),
        passiveConditions:p.conditional.map(e=>({...e,label:passiveLabels[e.key],applied:passiveValue(e,c)}))}),
      ...(include('issues')&&{gearIssues,attributeGaps,omitted,notes})}
  })
  const trial=tool('只读试算整套 BD，支持三组天赋、武器自带技能和天赋授予技能的辅助。保存需保留参数和 validation。',simulation,
    args=>simulate(args,root,path).result)
  const save=tool('重新验证并追加到现有个人存档，保留原方案和选中项。trial 原样传入试算参数。',{
    trial:z.strictObject(simulation),validation:name,name,destination:name.describe('试算返回的 boundFile')
  },args=>{
    const {disk,plan,result}=simulate(args.trial,root,path)
    if(!disk||!result.validation||result.validation!==args.validation||disk.source.file!==args.destination)
      throw Error(result.blocked||'目标或试算结果已变，请重新试算')
    const {library}=disk
    if(library.plans.some(p=>p.name===args.name))throw Error('已有同名方案')
    const file=resolve(root,disk.source.file)
    const raw=readFileSync(file,'utf8')
    if(hash(raw)!==disk.revision)throw Error('存档已变化，请重新试算')
    // Preserve existing plans, item metadata and active index verbatim as JSON values.
    const data=JSON.parse(raw.replace(/^\uFEFF/,''))
    const added={...plan,uid:newPlanId(),name:args.name}
    const version=JSON.parse(encode({items:library.items,plans:[added],active:0})).version
    if(data.version===1&&version>1){
      data.entries=data.raw.map((raw:string)=>({raw}))
      delete data.raw
    }
    data.version=Math.max(version,data.version)
    // Reading a legacy socket can append a jewel to the in-memory library.
    if(version>=10)for(const {raw} of library.items.slice(data.entries.length))data.entries.push({raw})
    data.plans.push(added)
    writeChecked(file,JSON.stringify(data),disk.revision)
    return {file:args.destination,plan:library.plans.length+1,name:args.name,active:library.active+1}
  })
  const saveWeights=tool('修改指定个人存档的共享评分权重。先用 context 指定 file 读取 diskRevision。仅写入指定字段，不同步网页草稿。',{
    file:name,diskRevision:z.string().regex(/^[a-f0-9]{64}$/),
    weights:weightInput.unwrap().omit({attackSkill:true})
  },args=>{
    if(args.file.startsWith('Pob/'))throw Error('仅能修改个人存档')
    const disk=openSave({file:args.file},root)
    if(args.diskRevision!==disk.revision)throw Error('存档已变化，请重新读取')
    const file=resolve(root,disk.source.file)
    const raw=readFileSync(file,'utf8')
    if(hash(raw)!==disk.revision)throw Error('存档已变化，请重新读取')
    const data=JSON.parse(raw.replace(/^\uFEFF/,''))
    const patch=args.weights
    if(!Object.keys(patch).length)throw Error('请指定要修改的权重')
    data.weights={...data.weights,...patch}
    if(patch.affixWeights)data.weights.affixWeights={...disk.library.weights?.affixWeights,...patch.affixWeights}
    const w=readWeights(data.weights)
    if(!(w.dps+w.travel+w.defence)||w.travel&&!(w.walk+w.dash+w.blink))throw Error('评分权重合计不能为零')
    const text=JSON.stringify(data)
    writeChecked(file,text,disk.revision)
    return {file:args.file,diskRevision:hash(text),diskWeights:w}
  })
  function writeChecked(file:string,text:string,revision:string){
    if(Buffer.byteLength(text)>maxBytes)throw Error('存档超过 32 MiB')
    decode(text)
    const directory=resolve(root,'.tmp','pob-plans')
    mkdirSync(directory,{recursive:true})
    const lock=resolve(directory,hash(file)+'.lock')
    const fd=openSync(lock,'wx')
    try{
      replaceFile(file,text,()=>{
        if(hash(readFileSync(file,'utf8'))!==revision)throw Error('存档已变化，请重新试算')
      },directory)
    }finally{closeSync(fd);unlinkSync(lock)}
  }
  return {context:current,simulate:trial,save_plan:save,save_weights:saveWeights}
}
