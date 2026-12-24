import {z} from 'zod'
import {assessSwap,baseline} from '../src/assessment.ts'
import {conditionRanges as ranges,normalizeNumber,defaults,sceneDefaults,isSkillOption,rageStats,skillProfile,type Conditions} from '../src/battleRules.ts'
import {incompatible,normalizePassiveOptions,passiveLabels,passiveValue} from '../src/passiveConditions.ts'
import {passiveAdjustment,validAdjustment} from '../src/passives.ts'
import {defaultCombo,effects,makeStep,maxSteps,shroudConditions,usesShroud,utility,type Combo} from '../src/comboSteps.ts'
import {previewHit} from '../src/damage.ts'
import {skills} from '../src/gems.ts'
import {partsOf} from '../src/mechanics.ts'
import {bosses,bossName,levelBoss,models,monsterDefaults,monsterSettings,preset} from '../src/monster.ts'
import {equipmentGains,gainSource,trialGains} from '../src/monsterGains.ts'
import {sceneConditions} from '../src/plans.ts'
import {encounter,restoreFocus} from '../src/encounter.ts'
import {ratingDefaults,scenePreferences} from '../src/rating.ts'
import {weightInput} from './weights.ts'
import {name,numberOrName,page,paging,select,tool} from './common.ts'
import {snapshots} from './reference.ts'
import {buildInput,groupInfo,listSaves,omissions,openSave,stats} from './saves.ts'

const named=bosses.map(b=>({key:b.key,name:b.stage+' · '+bossName(b),level:b.level}))
export const list=tool('按需列出磁盘存档和方案编号、怪物、资料版本、战斗条件和评分权重。只找存档用 sections:["saves"]。',{
  sections:z.array(z.enum(['saves','targets','conditions','weights','snapshots'])).min(1).optional()
    .describe('只返回指定栏目，默认全部。不读取浏览器草稿。'),
  query:name.optional().describe('空格分词匹配文件或方案名、怪物名称或编号、条件键或中文标签。权重和版本不筛选。')
},({sections,query})=>{
  const {model,grade,scene,...conditions}=defaults
  const include=(part:NonNullable<typeof sections>[number])=>!sections||sections.includes(part)
  const tokens=query?.toLowerCase().split(/\s+/)??[]
  const matches=(value:string)=>tokens.every(t=>value.toLowerCase().includes(t))
  const filter=(values:object)=>Object.fromEntries(Object.entries(values).filter(([key])=>
    matches(key+' '+(passiveLabels[key as keyof typeof passiveLabels]??''))))
  return {
    ...(include('saves')&&{saves:listSaves().filter(s=>matches('plans' in s?[s.file,...s.plans.map(p=>p.name)].join(' '):s.file))}),
    ...(include('snapshots')&&{snapshots}),
    ...(include('targets')&&{targets:[levelBoss,...models,...named].filter(t=>matches(typeof t==='string'?t:t.key+' '+t.name))}),
    ...(include('conditions')&&{conditions:filter(conditions),ranges:filter(ranges),passiveLabels:filter(passiveLabels),
      note:'scene 可选 boss 或 mapping，刷图默认命中 5 个目标。首领默认单轮，刷图默认 10 轮，收招后自动结算余伤。默认同级首领。简化模式 banner 0/2 关闭/常驻，intimidate 开启威吓，empowered 为震波强化占比。rageEnabled 开启怒火，dynamicRage 开启连招动态回怒，rage 为初始值。simple=false 恢复按连招步骤施放，单技能 banner=1 满荣耀放置。'}),
    ...(include('weights')&&{ratingDefaults})
  }
})

function targetPreset(value= models[0]){
  if(value===levelBoss)return preset('',3)
  const i=models.indexOf(value)
  if(i>=0)return preset(i===4?'map':i===5?'pinnacle':'',i)
  const match=named.find(b=>b.key===value||b.name===value)
  if(match)return preset(match.key)
  const tokens=value.split(/\s+/)
  const matches=named.filter(b=>tokens.every(t=>b.name.includes(t)))
  if(matches.length===1)return preset(matches[0].key)
  if(matches.length)throw Error('目标不唯一，请指定 '+matches.map(b=>b.name+' ('+b.key+')').join('、'))
  throw Error('找不到怪物「'+value+'」，请先用 pob_list 查预设')
}

export const scenario={
  ...buildInput,scene:z.enum(['boss','mapping']).optional().describe('首领战 boss 或刷图 mapping。省略沿用存档场景，刷图可在 conditions.targets 指定每次命中单位数（1–100）'),
  skill:numberOrName.optional().describe('技能组编号、名称或 ID。若省略会标明默认选中的输出技能'),
  part:numberOrName.optional().describe('形态名称或编号，从 1 开始，须指定 skill'),
  target:name.optional().describe('默认同级首领。命名首领用 key 或唯一名称，如「剧情 亚曼拉」'),
  conditions:z.record(z.string(),z.union([z.boolean(),z.number()])).optional().describe('只传要覆盖的项，默认魔力充足，manaLimited=true 计入缺蓝。首领默认 1 轮，刷图默认 10 轮，设 rounds>1 比较续航。单轮自动结算余伤，耗时见 cycle.afterSeconds。bannerEffect、intimidateEffect、berserkEffect、offeringEffect 为 0–100 的生效比例，单技能设 seconds，可设 distance、moving、parry，完整列表见 pob_list')
}
type Options=z.infer<z.ZodObject<typeof scenario>>
const every=z.int().min(1).max(20).optional()
const comboStep=z.union([numberOrName,
  z.strictObject({skill:numberOrName,mode:buildInput.mode,followCurrent:z.boolean().optional(),repeat:every,every,hold:z.boolean().optional(),frenzy:z.boolean().optional(),
    untilReady:numberOrName.optional(),resetOnKill:z.boolean().optional(),shadeHits:z.int().min(0).max(20).optional()}),
  z.strictObject({effect:z.enum(effects),amount:z.number().min(-99).max(1000).optional(),
    seconds:z.number().min(0.1).max(300),cast:z.number().min(0).max(10).optional(),every})])
export const rotationScenario={...scenario,
  combo:z.union([z.literal(true),z.array(comboStep).min(1).max(maxSteps)]).optional()
    .describe('true 使用默认连招，也可传有序技能组或步骤。技能限定组优先，其余步骤 mode 可固定武器组 1/2/3，否则沿用当前组，followCurrent=false 回到起手组。conditions.swapSeconds 为每次换组耗时，默认 0。repeat 指定固定次数，untilReady 指定前面已使用的冷却技能组编号或名称，重复当前动作直到它可用。与 skill、part 互斥。')}
type RotationOptions=z.infer<z.ZodObject<typeof rotationScenario>>
export function chosenScene(args:Options,library:{scene?:'boss'|'mapping'}){
  if(args.scene)return args.scene
  if(args.target)return targetPreset(args.target).grade<3?'mapping':'boss'
  return library.scene??'boss'
}

export function conditions(args:Options,base:Conditions=sceneDefaults(chosenScene(args,{}))):Conditions{
  const changes=args.conditions??{}
  const target=args.target?targetPreset(args.target):undefined
  const c={...base,...target,targets:target?.grade===3?1:base.targets,...changes,scene:chosenScene(args,base)}
  if(args.scene==='boss'&&c.grade!==3||args.scene==='mapping'&&c.grade===3)throw Error('目标与战斗场景不匹配')
  if(c.grade===3&&c.targets!==1)throw Error('首领战固定单目标。多目标请用 scene: mapping')
  const checked=monsterSettings(c)
  for(const [k,v] of Object.entries(changes)){
    if(isSkillOption(k,v)||validAdjustment(k,v))continue
    if(!Object.hasOwn(defaults,k)||k==='grade'||k==='model'||k==='scene')throw Error('未知战斗条件 '+k+'，选怪请用 target')
    if(Object.hasOwn(monsterDefaults,k)){
      if(checked[k as keyof typeof checked]===v)continue
    }else if(typeof defaults[k as keyof Conditions]==='boolean'){
      if(typeof v==='boolean')continue
    }else if(ranges[k]&&typeof v==='number'&&normalizeNumber(k,v)===v)continue
    throw Error('战斗条件 '+k+' 类型或范围不正确')
  }
  if(c.banner===1)c.simple=false
  for(const group of incompatible)if(group.every(k=>changes[k]===true))throw Error('战斗条件不能同时开启 '+group.map(k=>passiveLabels[k]).join('、'))
  return normalizePassiveOptions(c,changes)
}

export function selection(args:RotationOptions,opened=openSave(args),base?:Conditions,allowPartial=false){
  const {source,library,plan}=opened
  const groups=plan.skills?.groups??[]
  const scene=chosenScene(args,library)
  const c=conditions(args,base??sceneConditions(library,scene))
  const choiceForScene=plan.combat?.[scene]
  const saved=!base&&args.skill==null&&!args.combo&&(args.scene||library.scene||library.mappingConditions||plan.combat)
    ?{focus:choiceForScene?.focus,combo:choiceForScene?.combo??defaultCombo(groups)}:undefined
  const focused=restoreFocus(groups,!saved?.combo?.enabled?saved?.focus:undefined)
  if(focused.notice&&!allowPartial)throw Error(focused.notice)
  const selected=c.simple&&utility(focused.group?.id)?undefined:focused.group
  const g=args.skill==null?selected:groups[select(groups,args.skill,'技能组',g=>{
    const s=skills.get(g.id)!
    return [s.name,s.en,s.id]
  })]
  if(g&&!g.enabled&&!allowPartial)throw Error('该技能组未启用')
  if(!g&&args.part!=null)throw Error('选择形态时必须指定 skill')
  const choice=g&&args.part!=null?select(partsOf(g.id),args.part,'技能形态',p=>[p.name,p.set.label]):focused.choice
  const settings={seconds:c.seconds,distance:c.distance,targets:c.targets,moving:c.moving,electrocuted:c.electrocuted,banner:c.banner,parry:c.parry,
    manaLimited:c.manaLimited,simple:c.simple,intimidate:c.intimidate,empowered:c.empowered,rageEnabled:c.rageEnabled,dynamicRage:c.dynamicRage,rage:c.rage,frenzy:c.frenzy,
    bannerEffect:c.bannerEffect,intimidateEffect:c.intimidateEffect,berserk:c.berserk,berserkEffect:c.berserkEffect,
    painOffering:c.painOffering,offeringEffect:c.offeringEffect,windDancerStages:c.windDancerStages,
    ...Object.fromEntries(Object.entries(c).filter(([k,v])=>isSkillOption(k,v))),...args.conditions}
  return {library,plan,source,g,choice,c,settings,scene,saved}
}

export function context(args:RotationOptions,purpose:false|'gear'|'trade'|'simulate'=false,opened=openSave(args),base?:Conditions,savedCombo?:Combo){
  // An unusable saved rotation need not block a defence-only gear comparison.
  // Explicit skill/step requests still require a valid match.
  const partial=purpose==='gear'&&args.skill==null&&args.part==null&&!args.combo
  const {library,plan,source,g,choice,c,settings,scene,saved}=selection(args,opened,base,partial)
  const groups=plan.skills?.groups??[]
  let combo:Combo|undefined=savedCombo??(saved?.combo?.enabled?saved.combo:undefined)
  if(purpose==='gear'&&!g&&!args.combo&&!saved?.combo){
    const preset=defaultCombo(groups)
    if(preset.enabled)combo=preset
  }else if(args.combo){
    if(g||args.part!=null)throw Error('combo 与 skill、part 不能同时指定')
    if(args.combo===true){
      combo=defaultCombo(groups)
      if(!combo.enabled)throw Error('预设需要唯一启用的沙暴斩和充能挥砍，或黏油榴弹和燃烧射击，请指定连招步骤')
    }else{
      const findGroup=(key:number|string)=>groups[select(groups,key,'连招技能组',s=>[skills.get(s.id)!.name,skills.get(s.id)!.en,s.id])]
      combo={enabled:true,steps:args.combo.map(value=>{
        const item=typeof value==='object'?value:{skill:value}
        if('effect' in item)return {...makeStep(groups,item.effect),...item}
        const {skill,untilReady,...options}=item
        return {...makeStep(groups,findGroup(skill)),...options,...(untilReady?{untilReady:findGroup(untilReady).id}:{})}
      })}
    }
  }
  const start=baseline(library.items,plan,c,g,choice,undefined,combo,purpose==='gear'||purpose==='trade'?'cycles':'rounds',purpose?library:undefined)
  if(start.rotation?.error&&!partial)throw Error(start.rotation.error)
  const {target:t,before,active}=start
  if(!partial&&g&&(active?.g!==g||active.selected!==choice))
    throw Error(previewHit(g,before,choice)?.reason||'该技能或形态没有可计算的输出循环，请查看 pob_build')
  const {issues,notes,gaps}=assessSwap(start,before.gear)
  if(!g&&!combo)notes.push(active?'未指定 skill，优先采用第一个可计算的角色技能组。':'无可计算输出，仅比较角色属性。')
  if((start.rotation?.minions??active?.sim.minions)?.length)notes.push('总秒伤已含在场召唤物，按自动或手填数量持续输出估算。恶魔术士含法术持续伤害。未计补召、强化魔卫、指令引爆和召唤物异常伤害。')
  if(combo&&!args.combo&&!savedCombo&&!saved?.combo)notes.push('未指定 skill 或 combo，按装备评估页的默认连招计算。')
  const automatic=combo?.enabled&&usesShroud(combo.steps)
  const cast=active?skillProfile(active.g,before,c):before
  const rage=rageStats(cast,c)
  const summary={source,scene,...stats(cast),area:start.area,rageMore:rage.attackMore,rage,
    passiveConditions:cast.conditional.map(e=>({...e,label:passiveLabels[e.key],
      ...(automatic&&shroudConditions.includes(e.key)?{byStep:true}:{applied:passiveValue(e,c)})})),
    manualPassives:cast.extra.flatMap(({id})=>{
      const key=passiveAdjustment(cast.route,id)
      return c[key]?[{id,key,more:c[key]}]:[]
    }),
    skill:active?{...groupInfo(active.g,active.index,cast),mode:active.sim.mode,swapTime:active.sim.swapTime,
    part:partsOf(active.g.id)[active.selected].name,effectiveLevel:active.sim.base!.hit.level,
    ignored:active.sim.base!.hit.ignored,dps:active.sim.total,mainDps:active.sim.mainDps}:null,
    minions:start.rotation?.minions??active?.sim.minions,
    target:{name:t.name,key:t.boss?.key,stage:t.stage,level:t.level,armour:t.armour,evasion:t.evasion,
      resist:t.resist,life:t.life,shield:t.shield},
    conditions:combo?{...settings,seconds:start.rotation?.seconds,rounds:c.rounds,swapSeconds:c.swapSeconds,glory:c.simple?undefined:c.glory,projectiles:c.projectiles,stance:c.stance,
      banner:c.simple?c.banner:undefined,intimidate:c.simple?c.intimidate:undefined,skipCooldown:undefined,frenzy:undefined,hold:undefined}:settings,
    combo:start.rotation&&{rage:start.rotation.rage,dps:start.rotation.dps,mainDps:start.rotation.mainDps,oilBurn:start.rotation.oilBurn,cycle:start.rotation.cycle,steps:start.rotation.rows.map((row,i)=>{
      const {skill,enabled,...options}=combo!.steps[i]
      return {...options,...row}
    })},
    issues,notes,attributeGaps:plan.skills?gaps:null,omitted:omissions(cast)}
  return {library,start,summary}
}

export const battle=tool('估算单个技能或 combo 连招的首领或群体秒伤、魔力和伤害构成。',rotationScenario,args=>{
  const {summary,start}=context(args)
  if(start.rotation)return {...summary,rotation:start.rotation,
    note:'area 为相对基础效果区域的倍率，按完成的范围技能动作平均。'+(start.c.simple?'战旗和威吓按开关固定，跳过对应步骤。':'战旗和威吓只按连招步骤施放。')}
  if(!start.active)throw Error('没有可计算的输出技能，请用 pob_build 检查')
  const {g,selected,sim}=start.active
  const hit=previewHit(g,skillProfile(g,start.before,start.c),selected)
  const phase=sim.active===1&&sim.boosted?sim.boosted:sim.base!
  const {use}=phase
  return {...summary,panel:hit?.reason===null?{averageHit:hit.average,panelDps:hit.dps,rate:hit.rate,hands:hit.hands}:null,
    rotation:{dps:sim.total,mainDps:sim.mainDps,ammo:phase.ammo,hitChancePercent:sim.accuracy*100,bleed:sim.bleed,ignite:sim.ignite,poison:sim.poison,
      byType:sim.byType,exposures:sim.exposures,timeToKill:sim.ttk,bannerPercent:sim.active*100,corruptedBlood:sim.corrupted},
    phase:{inAura:phase===sim.boosted,breakdown:Object.fromEntries(phase.breakdown),details:phase.details,supplies:use.supply.rows,
      life:{cost:use.lifeCost,recovery:phase.life,onHit:phase.lifeOnHit,onKill:phase.lifeOnKill,leech:phase.lifeLeech,periodic:phase.lifePulse},
      mana:{cost:use.cost,demand:use.demand,regen:use.regen,depletionSeconds:use.depletion,left:use.manaLeft,leech:phase.manaLeech,onHit:phase.manaOnHit}},
    note:'panel 是选定形态的面板，dps 为场景秒伤，mainDps、伤害构成和击杀时间按主目标。战旗部分覆盖时 phase 展示光环外。'}
})

export const gains=tool('按范围与秒伤加权的输出收益排序，试加单条属性或反推已装备词条的边际贡献。',{
  ...rotationScenario,...paging,weights:weightInput,kind:z.enum(['trial','equipped']).optional(),amount:z.int().min(1).max(1000).optional()
},args=>{
  const {library,start,summary}=context(args)
  const source=start.active??gainSource(encounter(start.before,start.c),start.rotation,start.before,start.c)
  if(!source)throw Error('没有可计算的输出技能')
  const {g,selected,sim}=source
  const options={areaWeight:scenePreferences(library.weights,summary.scene,args.weights).area,combo:start.combo}
  if(args.kind==='equipped'){
    if(args.amount)throw Error('仅试加词条可以指定 amount')
    const {rows,skipped}=equipmentGains(library,g,start.before,start.c,selected,sim,options)
    return {...summary,areaWeight:options.areaWeight,...page(rows,args),skipped,note:'相对移除该行后的范围与秒伤。local 为局部属性反推，有取整误差。各行不可相加。'}
  }
  const rows=trialGains(g,start.before,start.c,selected,sim,args.amount??10,options)
  return {...summary,areaWeight:options.areaWeight,...page(rows,args),note:'各项单独试加，按标签所列数值比较，未校验部位与可获得性。不可相加。'}
})
