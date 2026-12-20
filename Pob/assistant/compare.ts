import {z} from 'zod'
import {baseline,currentRequirements,outputChange} from '../src/assessment.ts'
import type {Conditions} from '../src/battleRules.ts'
import {defaultCombo,utility} from '../src/comboSteps.ts'
import {diagnostics} from '../src/diagnostics.ts'
import {restoreFocus} from '../src/encounter.ts'
import {resolveMonster} from '../src/monster.ts'
import {sceneConditions,type Plan} from '../src/plans.ts'
import {measures,preferences,rate} from '../src/rating.ts'
import {passiveBudget,pointWarnings} from '../src/weaponTrees.ts'
import {conditions,scenario} from './combat.ts'
import {numberOrName,tool} from './common.ts'
import {load} from './plans.ts'
import {buildInput,openSave,projectRoot,selectPlan} from './saves.ts'
import {snapshotPath} from './snapshot.ts'
import {weightInput} from './weights.ts'

const sceneInput=z.strictObject({target:scenario.target,conditions:scenario.conditions}).optional()
const selection=z.strictObject(buildInput).refine(s=>s.file||s.plan||s.mode,'请指定方案、武器组或文件')
const input={
  ...buildInput,file:buildInput.file.describe('基准存档。省略优先使用最后同步的网页草稿。'),
  candidates:z.array(z.union([numberOrName,selection])).min(1).max(10).optional()
    .describe('按输入顺序独立对照。传方案编号、名称或 {file,plan,mode}。省略整个数组只核对基准。'),
  boss:sceneInput.describe('统一覆盖首领目标和战斗条件'),
  mapping:sceneInput.describe('统一覆盖刷图目标和战斗条件'),
  weights:weightInput.unwrap().omit({affixWeights:true,attackSpeedAffix:true,attackSkill:true}).optional()
    .describe('临时覆盖共同评分权重。area 为首领战范围占比，mappingArea 为刷图范围占比。'),
  details:z.boolean().optional().describe('展开两场景全部核对提示，默认只列类别统计和输出失败原因')
}

// A missing or stale rotation is not a measured zero. Preserve defensive
// metrics without rewarding a fallback attack or charging a fictitious loss.
function sceneOutput(view:NonNullable<ReturnType<typeof baseline>['other']>){
  return view.notice?{dps:null,area:null}:{dps:view.dps,area:view.area}
}

export function compareTool(root=projectRoot,path=snapshotPath){
  return tool('只读对照草稿或跨存档方案。固定两场景的目标和条件，按各方案的技能和连招比较刷图、首领、生存、跑图。',input,args=>{
    const {opened,info,combatFor}=load({file:args.file,plan:args.plan,scene:'boss'},root,path)
    const {library}=opened
    const weights=preferences({...library.weights,...args.weights})
    const {attackSpeedAffix,affixWeights,attackSkill,...shared}=weights
    if(!(weights.dps+weights.defence+weights.travel)||weights.travel&&!(weights.walk+weights.dash+weights.blink))
      throw Error('评分权重合计不能为零')
    const boss=conditions({...args.boss,scene:'boss'},sceneConditions(library,'boss'))
    const mapping=conditions({...args.mapping,scene:'mapping'},sceneConditions(library,'mapping'))
    // Resolve auto-level once per scene, including named bosses and level caps.
    const target=(c:Conditions)=>resolveMonster(opened.source.level??1,c)
    const bossTarget=target(boss),mapTarget=target(mapping)
    function evaluate(selected:typeof opened,local:boolean){
      const {source,plan,library:{items}}=selected
      const saved=local?combatFor(plan):plan.combat
      const groups=plan.skills?.groups??[]
      function choice(c:Conditions){
        const entry=saved?.[c.scene]
        const focus=c.simple&&utility(entry?.focus?.id)?undefined:entry?.focus
        return {focus,combo:entry?.combo??defaultCombo(groups)}
      }
      const combat={boss:choice(boss),mapping:choice(mapping)}
      const {group,choice:part}=restoreFocus(groups,combat.boss.focus)
      const current:Plan={...plan,combat}
      const start=baseline(items,current,{...boss,level:bossTarget.level},group,part,undefined,combat.boss.combo,'rounds',
        {mappingConditions:{...mapping,level:mapTarget.level}})
      const other=start.other!
      const movement=local&&source.plan===opened.source.plan?info.weights.attackSkill:plan.attackSkill??''
      const metrics=measures(start.before,start.before.gear,items,start,{...weights,attackSkill:movement})
      const {survival,travel}=metrics
      const budget=passiveBudget(plan)
      const issues=[...new Set([...currentRequirements(start).map(d=>d.message),...pointWarnings(budget)])]
      // Report only user-entered overrides as manual, not the fixed enemy levels.
      const checks=diagnostics({...start,c:boss,other:{...other,c:mapping}})
      function report(view:typeof other){
        const check=checks.find(s=>s.scene===view.c.scene)!
        const counts:Record<string,number>={}
        for(const f of check.findings)counts[f.kind]=(counts[f.kind]??0)+1
        return {...sceneOutput(view),skill:check.skill,modes:check.modes,reason:view.notice||
          (view.dps==null?'没有可计算的输出技能':undefined),counts,findings:args.details?check.findings:undefined}
      }
      const summary={origin:local?info.origin:'disk',source,role:start.before.role.name,ascendancy:start.before.asc?.name,
        boss:report(start),mapping:report(other),issues,
        points:{used:budget.total,budget:budget.ordinary,asc:budget.asc},
        survival:{life:survival.life,shield:survival.shield,mean:survival.mean,hit:survival.hit,
          weakest:survival.weakest.type,limit:survival.weakest.limit},
        travel:{walk:travel.walk,dash:travel.dash,attackSkill:travel.chosen?.name,blink:travel.blinkRate,
          blinkUnit:travel.teleport?'米/秒':'冷却回复百分比'},
        spirit:{left:start.before.spirit.left,unknown:start.before.spirit.unknown}}
      return {summary,metrics}
    }
    const select=(plan?:number|string,mode?:typeof args.mode)=>selectPlan({plan,mode},library,opened.source,opened.revision)
    const base=evaluate(select(undefined,args.mode),true)
    const rows=(args.candidates??[]).map((value,index)=>{
      const ref=typeof value==='object'?value:{plan:value}
      try{
        const local=!ref.file
        const next=evaluate(local?select(ref.plan,ref.mode):openSave(ref,root),local)
        const change=(scene:'boss'|'mapping')=>next.summary[scene].dps==null?undefined:
          outputChange(base.summary[scene],next.summary[scene])
        const damage=change('boss'),alternate=change('mapping')
        // With no Blink gem the model reports cooldown recovery, not metres per second.
        const comparable=!!base.metrics.travel.teleport===!!next.metrics.travel.teleport
        const metrics=comparable?next.metrics:{...next.metrics,travel:{...next.metrics.travel,blinkRate:null}}
        const r=rate(base.metrics,metrics,{issues:next.summary.issues,damage,dual:{mapping:false,alternate}},weights)
        const rating={score:r.score,output:r.output,scenes:r.scenes,defence:r.defence,travel:r.travel,
          dps:{boss:damage?.percent??null,mapping:alternate?.percent??null},
          missing:r.missing,verdict:r.verdict,losses:r.losses,lethal:r.lethal.map(l=>l.type),
          travelNote:!comparable&&weights.blink?'仅一方配置闪现，跳过闪现收益。':undefined}
        return {...next.summary,rating}
      }catch(e){throw Error('候选 '+(index+1)+' · '+(e as Error).message)}
    })
    function targetInfo(c:Conditions,t:typeof bossTarget){
      return {name:t.name,key:t.boss?.key,level:t.level,targets:c.targets,rounds:c.rounds,seconds:c.seconds,
        conditions:args.details?c:undefined}
    }
    return {origin:info.origin,boundFile:info.boundFile,syncedAt:info.syncedAt,settings:info.settings,weights:shared,
      targets:{boss:targetInfo(boss,bossTarget),mapping:targetInfo(mapping,mapTarget)},base:base.summary,rows,
      note:'各候选独立对比基准，收益为百分比。连招从首轮计算，生存用首领战，跑图用刷图。缺项不按零计算，请核对 issues、missing 和各场景提示。'}
  })
}
