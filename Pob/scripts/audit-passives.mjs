// Run with Node 24. This is a coverage and consistency check, not a game oracle.
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve as path} from 'node:path'
import snapshot from '../data/passives.json' with {type:'json'}
import {bonuses,emptyRoute,tree,nodeText,resolve,replacements,roles,treeVersion,paths,readRoute,counts} from '../src/passives.ts'
import {weapons,weaponTypes} from '../src/equipment.ts'
import {character} from '../src/character.ts'
import {emptyLoadout} from '../src/gems.ts'
import {defaults,withPassives} from '../src/battleRules.ts'
import {passiveLabels,passiveValue} from '../src/passiveConditions.ts'
import {evaluateTrials} from '../src/passiveTrials.ts'
import {secondaryMetrics} from '../src/passiveMechanics.ts'
import {decode} from '../src/plans.ts'
import {combinedTree} from '../src/weaponTrees.ts'
import {nodeScorer} from '../src/treePlanning.ts'
import {scenePreferences} from '../src/rating.ts'

// Exercise the production resolver for each distinct definition, including
// alternate ascendancies that share a start but replace several nodes.
function* definitions(){
  const variants=roles.flatMap(r=>[undefined,...r.asc].map(a=>({...emptyRoute(r.id),asc:a?.id??'',branch:a?.branch})))
  for(const n of tree.values()){
    const seen=new Set()
    for(const r of variants){
      if(n.branch&&n.branch!==r.branch)continue
      const variant=replacements[r.asc]?.[n.id]?r.asc:replacements[r.role]?.[n.id]?r.role:'base'
      if(seen.has(variant))continue
      seen.add(variant)
      const desc=resolve(r,n.id)
      const choices=n.kind==='attribute'?[0,1,2]:desc.options?.map(o=>o.id)??[undefined]
      for(const choice of choices)yield {desc,variant,choice,r:{...r,ids:[n.id],choices:choice==null?{}:{[n.id]:choice}}}
    }
  }
}

function checkGraph(errors){
  const check=(ok,message)=>{if(!ok)errors.push(message)}
  check(snapshot.nodes.length===tree.size,'节点编号重复')
  for(const n of tree.values()){
    for(const id of n.links)check(tree.get(id)?.links.includes(n.id),'连接不对称 '+n.id+' → '+id)
    for(const id of n.requires??[])check(tree.has(id),'缺少前置 '+n.id+' → '+id)
    if(n.parent)check(n.links.includes(n.parent),'子选项未连接父节点 '+n.id)
    if(n.variant)check(tree.get(n.variant[0])?.options?.some(o=>o.id===n.variant[1]),'前置选项无效 '+n.id)
  }
  for(const [key,entries] of Object.entries(replacements)){
    check(roles.some(r=>r.id===key||r.asc.some(a=>a.id===key)),'未知职业 '+key)
    for(const id of Object.keys(entries))check(tree.has(+id),'替换目标无效 '+key+' '+id)
  }
  let routes=0
  for(const role of roles)for(const asc of [null,...role.asc]){
    const r={...emptyRoute(role.id),asc:asc?.id??''},map=paths(r,0,!!asc)
    for(const [id,cost] of map.distance){
      if(!cost)continue
      try{
        const restored=readRoute(map.extend(id)),used=counts(restored)
        check((asc?used.asc:used.total)===cost,'路线费用不符 '+role.id+' '+id)
        routes++
      }catch(e){errors.push([role.id,r.asc,id,e.message].join(' '))}
    }
  }
  return routes
}

function auditSave(file){
  const lib=decode(readFileSync(file,'utf8')),plan=lib.plans[lib.active],map=combinedTree(plan)
  const c=lib.mappingConditions??lib.conditions??defaults
  const w=scenePreferences({...lib.weights,attackSkill:plan.attackSkill},c.scene)
  const steps=plan.combat?.[c.scene]?.combo
  const rows=[],groups=[]
  for(const mode of map.sets){
    const source={...plan,skills:{...(plan.skills??emptyLoadout()),mode}}
    const current={...lib,plans:[source],active:0}
    const single=nodeScorer(current,c,w,undefined,0,steps)
    const shared=nodeScorer(current,c,w,undefined,0,steps,true)
    const p=character(current)
    groups.push({mode,inactive:p.inactive,extra:p.extra,trials:evaluateTrials(p.trials,100,p),
      metrics:secondaryMetrics(withPassives(p,c)),count:p.route.ids.length})
    for(const id of p.route.ids){
      const n=resolve(p.route,id),common=map.shared.ids.includes(id)
      if(common&&mode!==1)continue
      const out=(common?shared:single)(id).single
      const effects=nodeText(n,p.route.choices[id])
      const cascade=out.omitted.filter(t=>!effects.includes(t))
      rows.push({mode:common?0:mode,id,name:n.name,score:out.score,missing:out.missing,omitted:out.omitted.filter(t=>effects.includes(t)),
        inactive:out.inactive,cascade,issues:out.issues,changes:out.rows,effects,
        conditions:p.conditional.filter(e=>e.id===id).map(e=>[passiveLabels[e.key],passiveValue(e,c)])})
    }
  }
  return {name:plan.name,groups,rows}
}

export function audit(file){
  const errors=[],layout=[],rows=[],routes=checkGraph(errors)
  const contexts=[weapons([],{}),...Object.keys(weaponTypes).flatMap(category=>{
    const item={category},pair={主手:0,副手:1}
    const normally=weapons([item],{主手:0})
    return [normally,...(normally.oneHand?[weapons([item,{category:'盾牌'}],pair)]:[]),
      ...(weapons([item,item],pair,true).dual?[weapons([item,item],pair,true)]:[])]
  })]
  const rich={red:12,green:12,blue:12}
  const covered=new Set()
  for(const {desc:n,variant,choice,r} of definitions()){
    const {id,name,kind}=n
    covered.add(id)
    const effects=nodeText(n,choice),english=nodeText(n,choice,true)
    const label=[variant,id,choice].join('/')
    // The snapshot contains additional CN prerequisite explanations and
    // wrapped EN lines. Report separately from invalid numerical results.
    if(effects.length!==english.length)layout.push(label)
    let missing=effects.filter(t=>!t.startsWith('需要')||effects.length===english.length)
    const effectCount=missing.length
    const inactive=bonuses({...r,weapons:{[id]:2}},1,contexts[0],rich)
    if(inactive.totals.size||inactive.conditional.length||inactive.scaling.length||inactive.extra.length||
      inactive.inactive.length||inactive.trials.length||inactive.ignoreArmourPenalty)
      errors.push('未激活的武器组串入 '+label)
    const keys=new Set(),trials=new Map()
    if(n.grants)keys.add('额外天赋点 +'+n.grants)
    for(const context of contexts){
      const b=bonuses(r,1,context,rich)
      for(const t of b.trials)trials.set(t.line,t)
      const omitted=[...b.extra.flatMap(e=>e.lines),...b.inactive.map(e=>e.line)]
      missing=missing.filter(t=>omitted.includes(t))
      for(const [stat,value] of b.totals){
        keys.add(stat)
        if(!Number.isFinite(value))errors.push(label+' '+stat)
      }
      for(const e of b.conditional){
        keys.add(e.key+' → '+e.stat)
        if(!Number.isFinite(passiveValue(e,defaults)))errors.push('条件异常 '+label)
      }
      for(const e of b.scaling)keys.add(e.source+' → '+e.stat)
      if(b.ignoreArmourPenalty)keys.add('无视护甲移速惩罚')
      if(!missing.length)break
    }
    // Isolate the node to catch bad sources, NaN and option-dependent crashes.
    // This is deliberately independent of path cost or character level.
    const p=character({items:[],plans:[{name,gear:{},route:r}],active:0})
    for(const x of [p,withPassives(p,defaults)]){
      if([...x.skillStats.values(),...x.rows.map(t=>t.value),x.spiritTotal,...secondaryMetrics(x).map(t=>t.value)].some(v=>!Number.isFinite(v)))errors.push('角色属性异常 '+label)
    }
    for(const t of trials.values())if(t.kind==='event'){
      if(!t.covered?.length||t.covered.some(line=>!effects.includes(line)))errors.push('事件词条未对齐 '+label)
      for(const n of [0,1,3,100])if(!Number.isFinite(evaluateTrials([t],n,p)[0]?.result))errors.push('事件计算异常 '+label+' '+n)
    }
    const status=kind==='start'||kind==='socket'?'起点或插槽':
      !missing.length?'已识别':missing.length===effectCount?'未识别':'部分识别'
    const projections=evaluateTrials([...trials.values()].filter(t=>(t.covered??[t.line]).some(l=>missing.includes(l))),100,p)
    for(const v of projections)if(v.result!=null&&!Number.isFinite(v.result))errors.push('独立试算异常 '+label)
    rows.push({id,name,kind,variant,choice,branch:n.branch,status,effects,english,missing,keys:[...keys],
      trials:projections.flatMap(v=>v.entries.flatMap(e=>(e.covered??[e.line]).map(line=>({line,kind:e.kind,summary:v.summary}))))})
  }
  for(const id of tree.keys())if(!covered.has(id))errors.push('无适用职业 '+id)
  const relevant=rows.filter(r=>r.status!=='起点或插槽')
  const gaps=r=>r.missing.filter(t=>!r.trials.some(e=>e.line===t))
  const stats={version:treeVersion,nodes:tree.size,classes:roles.length,ascendancies:roles.reduce((s,r)=>s+r.asc.length,0),
    withEvents:relevant.filter(r=>r.trials.some(t=>t.kind==='event')).length,
    withGrantedSkills:relevant.filter(r=>r.keys.some(key=>key.startsWith('授予技能·'))).length,
    withTrials:relevant.filter(r=>r.trials.length).length,
    coveredWithTrials:relevant.filter(r=>r.trials.length&&!gaps(r).length).length,
    unresolved:relevant.filter(r=>gaps(r).length).length,unresolvedLines:relevant.reduce((sum,r)=>sum+gaps(r).length,0),
    routes,definitions:rows.length,statuses:Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.status)).map(([k,v])=>[k,v.length]))}
  return {stats,errors,layout,rows,plan:file?auditSave(file):undefined}
}
if(process.argv[1]&&path(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=audit(process.argv[2])
  console.log(JSON.stringify(result))
  if(result.errors.length)process.exitCode=1
}
