import {z} from 'zod'
import {assessSwap,baseline} from '../src/assessment.ts'
import {defaults,type Conditions} from '../src/battleRules.ts'
import {defaultCombo,effects,makeStep,maxSteps,type Combo} from '../src/comboSteps.ts'
import {previewHit} from '../src/damage.ts'
import {skills} from '../src/gems.ts'
import {partsOf} from '../src/mechanics.ts'
import {bosses,bossName,models,monsterDefaults,monsterSettings,preset} from '../src/monster.ts'
import {equipmentGains,trialGains} from '../src/monsterGains.ts'
import {ratingDefaults} from '../src/rating.ts'
import {name,numberOrName,page,paging,select,tool} from './common.ts'
import {snapshots} from './reference.ts'
import {buildInput,groupInfo,listSaves,omissions,openSave,stats} from './saves.ts'

const named=bosses.map(b=>({key:b.key,name:b.stage+' · '+bossName(b),level:b.level}))
const ranges:Record<string,number[]>={
  seconds:[1,300],kills:[0,10000],stance:[0,3],blades:[1,10],charged:[0,10],overlap:[1,100],
  projectiles:[0,100],disks:[0,3],contact:[0,100],driver:[0,1000],banner:[0,2],glory:[0,100],
  fireInterval:[0,300],extraMana:[0,10000]
}
export const list=tool('列出磁盘 JSON 存档和方案编号、怪物预设、快照及可覆盖的战斗条件。不读取浏览器草稿。',{},()=>{
  const {model,grade,...conditions}=defaults
  return {saves:listSaves(),snapshots,targets:[...models,...named],conditions,ranges,ratingDefaults,
    note:'所有编号从 1 开始。目标用预设名或 key。stance 0–3 普通/就绪/血/沙，banner 0–2 不放/满荣耀/已在光环内。'}
})

function targetPreset(value= models[0]){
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
  ...buildInput,skill:numberOrName.optional().describe('技能组编号、名称或 ID。若省略会标明默认选中的输出技能'),
  part:numberOrName.optional().describe('形态名称或编号，从 1 开始，须指定 skill'),
  target:name.optional().describe('默认普通怪物。命名首领用 key 或唯一名称，如「剧情 亚曼拉」'),
  conditions:z.record(z.string(),z.union([z.boolean(),z.number()])).optional().describe('只传要覆盖的项，如 seconds、distance、moving、parry，完整列表见 pob_list')
}
type Options=z.infer<z.ZodObject<typeof scenario>>
const every=z.int().min(1).max(20).optional()
const comboStep=z.union([numberOrName,
  z.strictObject({skill:numberOrName,repeat:every,every,hold:z.boolean().optional(),frenzy:z.boolean().optional()}),
  z.strictObject({effect:z.enum(effects),amount:z.number().min(-99).max(1000).optional(),
    seconds:z.number().min(0.1).max(300),cast:z.number().min(0).max(10).optional(),every})])
export const rotationScenario={...scenario,
  combo:z.union([z.literal(true),z.array(comboStep).min(1).max(maxSteps)]).optional()
    .describe('true 使用沙暴斩连招预设，也可按顺序传技能组编号、名称或步骤对象。与 skill、part 互斥。例 [6,4,3,2]')}
type RotationOptions=z.infer<z.ZodObject<typeof rotationScenario>>
function conditions(args:Options):Conditions{
  const changes=args.conditions??{}
  const c={...defaults,...targetPreset(args.target),...changes}
  const checked=monsterSettings(c)
  for(const [k,v] of Object.entries(changes)){
    if(!Object.hasOwn(defaults,k)||k==='grade'||k==='model')throw Error('未知战斗条件 '+k+'，选怪请用 target')
    if(Object.hasOwn(monsterDefaults,k)){
      if(checked[k as keyof typeof checked]===v)continue
    }else if(typeof defaults[k as keyof Conditions]==='boolean'){
      if(typeof v==='boolean')continue
    }else if(ranges[k]){
      const [min,max]=ranges[k]
      if(typeof v==='number'&&v>=min&&v<=max&&(Number.isInteger(v)||['driver','fireInterval','extraMana'].includes(k)))continue
    }
    throw Error('战斗条件 '+k+' 类型或范围不正确')
  }
  return c
}

export function selection(args:Options){
  const {source,library,plan}=openSave(args)
  const groups=plan.skills?.groups??[]
  const g=args.skill==null?undefined:groups[select(groups,args.skill,'技能组',g=>{
    const s=skills.get(g.id)!
    return [s.name,s.en,s.id]
  })]
  if(g&&!g.enabled)throw Error('该技能组未启用')
  if(!g&&args.part!=null)throw Error('选择形态时必须指定 skill')
  const choice=g&&args.part!=null?select(partsOf(g.id),args.part,'技能形态',p=>[p.name,p.set.label]):0
  const c=conditions(args)
  const settings={seconds:c.seconds,distance:c.distance,targets:c.targets,moving:c.moving,banner:c.banner,parry:c.parry,frenzy:c.frenzy,...args.conditions}
  return {library,plan,source,g,choice,c,settings}
}

export function context(args:RotationOptions,preferCombo=false){
  const {library,plan,source,g,choice,c,settings}=selection(args)
  const groups=plan.skills?.groups??[]
  let combo:Combo|undefined
  if(preferCombo&&!g&&!args.combo){
    const preset=defaultCombo(groups)
    if(preset.enabled)combo=preset
  }else if(args.combo){
    if(g||args.part!=null)throw Error('combo 与 skill、part 不能同时指定')
    if(args.combo===true){
      combo=defaultCombo(groups)
      if(!combo.enabled)throw Error('预设需要唯一启用的沙暴斩和充能挥砍，请指定连招步骤')
    }else{
      combo={enabled:true,steps:args.combo.map(value=>{
        const item=typeof value==='object'?value:{skill:value}
        if('effect' in item)return {...makeStep(groups,item.effect),...item}
        const {skill,...options}=item
        const index=select(groups,skill,'连招技能组',s=>[skills.get(s.id)!.name,skills.get(s.id)!.en,s.id])
        return {...makeStep(groups,groups[index]),...options}
      })}
    }
  }
  const start=baseline(library.items,plan,c,g,choice,undefined,combo)
  if(start.rotation?.error)throw Error(start.rotation.error)
  const {target:t,before,active}=start
  if(g&&(active?.g!==g||active.selected!==choice))
    throw Error(previewHit(g,before,choice)?.reason||'该技能或形态没有可计算的输出循环，请查看 pob_build')
  const {issues,notes,gaps}=assessSwap(start,plan.gear)
  if(!g&&!combo)notes.push(active?'未指定 skill，采用第一个可计算的技能组。':'无可计算输出，仅比较角色属性。')
  if(combo&&!args.combo)notes.push('未指定 skill 或 combo，按装备评估页的沙暴斩连招预设计算。')
  const summary={source,...stats(before),skill:active?{...groupInfo(active.g,active.index),
    part:partsOf(active.g.id)[active.selected].name,effectiveLevel:active.sim.base!.hit.level,
    ignored:active.sim.base!.hit.ignored,dps:active.sim.total}:null,
    target:{name:t.name,key:t.boss?.key,stage:t.stage,level:t.level,armour:t.armour,evasion:t.evasion,
      resist:t.resist,life:t.life,shield:t.shield},
    conditions:combo?{...settings,glory:c.glory,projectiles:c.projectiles,stance:c.stance,
      banner:undefined,intimidate:undefined,skipCooldown:undefined,frenzy:undefined,hold:undefined}:settings,
    combo:start.rotation&&{dps:start.rotation.dps,steps:start.rotation.rows.map((row,i)=>{
      const {skill,enabled,...options}=combo!.steps[i]
      return {...row,...options}
    })},
    issues,notes,attributeGaps:plan.skills?gaps:null,omitted:omissions(before)}
  return {library,start,summary}
}

export const battle=tool('估算单个技能或 combo 连招的主目标秒伤、魔力和伤害构成。',rotationScenario,args=>{
  const {summary,start}=context(args)
  if(start.rotation)return {...summary,rotation:start.rotation,
    note:'根据步骤和共享魔力逐次模拟。增减益按完成时间生效，战旗和威吓只按连招步骤施放，时间线最多展示前 100 步。'}
  if(!start.active)throw Error('没有可计算的输出技能，请用 pob_build 检查')
  const {g,selected,sim}=start.active
  const hit=previewHit(g,start.before,selected)
  const phase=sim.active===1&&sim.boosted?sim.boosted:sim.base!
  const {use}=phase
  return {...summary,panel:hit?.reason===null?{averageHit:hit.average,panelDps:hit.dps,rate:hit.rate,hands:hit.hands}:null,
    rotation:{dps:sim.total,hitChancePercent:sim.accuracy*100,bleed:sim.bleed,ignite:sim.ignite,
      byType:sim.byType,exposures:sim.exposures,timeToKill:sim.ttk,bannerPercent:sim.active*100},
    phase:{inAura:phase===sim.boosted,breakdown:Object.fromEntries(phase.breakdown),details:phase.details,
      mana:{cost:use.cost,demand:use.demand,regen:use.regen,depletionSeconds:use.depletion,left:use.manaLeft}},
    note:'panel 是选定形态的面板，rotation 是整套循环的主目标估算。战旗部分覆盖时 phase 展示光环外。'}
})

export const gains=tool('按主目标秒伤增量排序，试加单条属性或反推已装备词条的边际贡献。',{
  ...scenario,...paging,kind:z.enum(['trial','equipped']).optional(),amount:z.int().min(1).max(1000).optional()
},args=>{
  const {library,start,summary}=context(args)
  if(!start.active)throw Error('没有可计算的输出技能')
  const {g,selected,sim}=start.active
  if(args.kind==='equipped'){
    if(args.amount)throw Error('仅试加词条可以指定 amount')
    const {rows,skipped}=equipmentGains(library,g,start.before,start.c,selected,sim)
    return {...summary,...page(rows,args),skipped,note:'相对移除该行后的秒伤。local 为局部属性反推，有取整误差。各行不可相加。'}
  }
  const rows=trialGains(g,start.before,start.c,selected,sim,args.amount??10)
  return {...summary,...page(rows,args),note:'各项单独试加，按标签所列数值比较，未校验部位与可获得性。不可相加。'}
})
