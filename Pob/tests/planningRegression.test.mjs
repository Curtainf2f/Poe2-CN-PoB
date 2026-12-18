import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {baseline} from '../src/assessment.ts'
import {captureFocus} from '../src/encounter.ts'
import {link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {copyPlan,decode,encode,merge,planStorageKey,readWeights,sceneConditions} from '../src/plans.ts'
import {movementKey,scenePreferences} from '../src/rating.ts'
import {withSettings,rememberHome,renamePlan} from '../src/saveFiles.ts'
import {tradeTrials,rankTrials} from '../src/tradeWeapons.ts'
import {copyTreePlan} from '../src/treePlanning.ts'
import {node,nodeText} from '../src/passives.ts'
import {supportMilestones,supportResistance,weaponMasterNode} from '../src/passiveRules.ts'

const sample=()=>decode(readFileSync('examples/双持测试.json','utf8'))
const item=(slot,...mods)=>parseItem(['物品类别: '+slot,'稀有度: 稀有','测试'+slot,'--------','{ 显式词缀 }',...mods].join('\n'))

test('换装判定与市集资格检查两套输出，忽略占比为零的场景',()=>{
  const lib=sample(),plan=lib.plans[0]
  plan.gear.鞋子=lib.items.push(item('鞋子','+30 智慧'))-1
  const groups=plan.skills.groups=[plan.skills.groups[5],link(skills.get('ArcPlayer'))]
  const focus=i=>({combo:{enabled:false,steps:[]},focus:captureFocus(groups,groups[i],0)})
  plan.combat={mapping:focus(0),boss:focus(1)}
  function trial(scene,slot,gear,mappingShare=60){
    const c=sceneConditions(lib,scene)
    const start=baseline(lib.items,plan,c,groups[scene==='mapping'?0:1],0,undefined,plan.combat[scene].combo,'cycles',lib)
    return rankTrials(tradeTrials(start,slot,[{item:gear}],scenePreferences(readWeights({mappingShare}),scene)),'score')[0]
  }
  const ring=item('戒指','冰霜抗性 +20%','+40 生命上限')
  const wand=item('法杖','所有法术技能等级 +2','法术伤害提高 50%')
  const scores=[]
  for(const scene of ['boss','mapping']){
    const result=trial(scene,'左戒',ring)
    assert.equal(result.rating.verdict,'有取舍')
    assert.deepEqual(result.rating.losses,['刷图'])
    assert.ok(result.gain>0)
    scores.push(result.gain)
    const blocked=trial(scene,'主手',wand)
    assert.deepEqual(blocked.rating.unavailable,['刷图'])
    assert.equal(blocked.gain,null)
    assert.deepEqual(trial(scene,'主手',wand,0).rating.unavailable,[])
    assert.deepEqual(trial(scene,'左戒',ring,0).rating.losses,[])
  }
  assert.equal(scores[0],scores[1])
})

test('复制及另存保留位移、技能与战斗设置，副本可独立修改',()=>{
  const lib=sample(),p=lib.plans[0]
  const move=link(skills.get('SkewerPlayer'))
  p.attackSkill=p.skills.groups.length+'-'+move.id
  p.skills.groups.push(move)
  p.combat={boss:{combo:{enabled:false,steps:[]}}}
  const copy=copyPlan(p,'副本'),tree=copyTreePlan(lib,p.route,1,'退点')
  assert.notEqual(copy.uid,tree.plans[tree.active].uid)
  for(const candidate of [copy,tree.plans[tree.active]]){
    assert.ok(candidate.uid)
    assert.equal(candidate.attackSkill,p.attackSkill)
    assert.deepEqual(candidate.combat,p.combat)
    candidate.combat.boss.combo.enabled=true
    candidate.skills.groups.shift()
    assert.equal(movementKey(candidate.skills,candidate.attackSkill),candidate.skills.groups.indexOf(candidate.skills.groups.at(-1))+'-'+move.id)
    assert.equal(p.combat.boss.combo.enabled,false)
  }
  const roundtrip=decode(encode(tree))
  assert.equal(roundtrip.plans[tree.active].uid,tree.plans[tree.active].uid)
})

test('同名重新导入不会继承旧连招，旧存档重命名保留筛选偏好',t=>{
  const storage={
    getItem(k){return this[k]??null},
    setItem(k,v){this[k]=v}
  }
  globalThis.localStorage=storage
  t.after(()=>delete globalThis.localStorage)
  const lib=sample(),p=lib.plans[0],key=planStorageKey('local',p)
  storage['pob.cn.combos.1']=JSON.stringify({[key]:{enabled:false,steps:[]}})
  storage['pob.cn.filter.1.'+key]='filter'
  storage['pob.cn.trade.zero.1.'+JSON.stringify([key,'左戒',''])]='rule'
  const original=withSettings(lib).plans[0]
  assert.equal(original.combat.boss.combo.enabled,false)
  const renamed=renamePlan(original,'保留的旧方案')
  const next=planStorageKey('local',renamed)
  assert.equal(storage['pob.cn.filter.1.'+next],'filter')
  assert.equal(storage['pob.cn.trade.zero.1.'+JSON.stringify([next,'左戒',''])],'rule')
  assert.equal(planStorageKey('local',renamePlan(renamed,'新名字')),next)
  const added=merge({...lib,plans:[renamed]},sample())
  rememberHome(added,encode(added))
  const restored=withSettings(decode(storage['pob.cn.plans.1']))
  assert.equal(restored.plans[0].combat.boss.combo.enabled,false)
  assert.equal(restored.plans[1].name,p.name)
  assert.notEqual(planStorageKey('local',restored.plans[1]),key)
  assert.equal(restored.plans[1].combat,undefined)
})

test('宝石和武器组规则与当前天赋数据一致',()=>{
  assert.ok(nodeText(node(weaponMasterNode),undefined,true).includes('Gain an additional Weapon Set'))
  const {entries,threshold,bonus}=supportMilestones
  for(const [color,,stat] of entries){
    const line=node(supportMilestones.node).stats.find(s=>s.includes(color+'色'))
    assert.ok(line.includes(stat)&&line.includes('至少 '+threshold+' 个')&&line.includes(bonus+'%'))
  }
  for(const [id,color] of [[4547,'red'],[52257,'green'],[4579,'blue']]){
    const [ordinary,conditional]=nodeText(node(id),undefined,true)
    assert.equal(supportResistance(ordinary),undefined)
    assert.equal(supportResistance(conditional).color,color)
  }
})
