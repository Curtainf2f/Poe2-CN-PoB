import {readFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {example,panelExample,uniqueExample,sandExample,setup} from './accuracyFixtures.mjs'
import {character} from '../src/character.ts'
import {previewHit} from '../src/damage.ts'
import {battle} from '../src/battle.ts'
import {defaults,mappingDefaults} from '../src/battleRules.ts'
import {decode} from '../src/plans.ts'
import {allocate,changeAsc,emptyRoute} from '../src/passives.ts'
import {passiveBudget} from '../src/weaponTrees.ts'
import {baseline,assessSwap} from '../src/assessment.ts'
import {modelVersion} from '../src/comparisonSnapshot.ts'

export function direction(before,after,tolerance=0.005){
  if(!Number.isFinite(before)||!Number.isFinite(after))return '不可比'
  return Math.abs(after-before)<=tolerance?'不变':after>before?'上升':'下降'
}
export function assertDirection(label,before,after,expected,tolerance){
  const observed=direction(before,after,tolerance)
  if(observed!==expected||observed==='不可比')throw Error(label+' · 预期'+expected+'，实际'+observed)
}
export function measurements(){
  const rows=[]
  function add(id,scope,local,client=null,places=2){
    rows.push({id,scope,local,client,places})
  }
  const dual=character(example()),hit=previewHit(dual.loadout.groups[0],dual)
  add('dual.main.min','16 级双持 · 充能挥砍 · 主手下限',hit.hands[0].min,37,0)
  add('dual.main.max','16 级双持 · 充能挥砍 · 主手上限',hit.hands[0].max,115,0)
  add('dual.off.min','16 级双持 · 充能挥砍 · 副手下限',hit.hands[1].min,44,0)
  add('dual.off.max','16 级双持 · 充能挥砍 · 副手上限',hit.hands[1].max,106,0)
  add('dual.hit','16 级双持 · 充能挥砍 · 单次平均击中',hit.average,80.88)
  const {p,sand}=sandExample(),strike=previewHit(sand,p)
  add('sand.strike.time','沙暴斩 Lv.9 · 打击 · 攻击时间（秒）',strike.time,0.67)
  add('sand.strike.hit','沙暴斩 Lv.9 · 打击 · 单次平均击中',strike.average,192.25)
  add('sand.strike.crit','沙暴斩 · 恩吉尔的和谐 · 主手暴击伤害加成',strike.hands[0].criticalBonus,0)
  add('sand.disks.time','沙暴斩 · 飞盘 · 独立攻击时间',previewHit(sand,p,1).time)
  const {fire,shot,grenade,combo}=setup()
  const window=fire(),cycle=combo([[grenade],[shot]],{},'cycles')
  add('bow.reload','燃烧射击 · 15 秒装填次数',window.base.ammo.reloads,null,0)
  add('bow.ignite','黏油榴弹 → 燃烧射击 · 12 轮点燃秒伤',cycle.ignite)
  add('bow.cycle','黏油榴弹 → 燃烧射击 · 12 轮完整循环秒伤',cycle.dps)
  const l=decode(readFileSync(new URL('../examples/双持测试.json',import.meta.url),'utf8'))
  const plan=l.plans[l.active]
  plan.route={...emptyRoute('Shadow'),ids:[63064,13724,25226,27955,535]}
  const shadow=character(l)
  for(const ambush of [false,true]){
    const result=battle(plan.skills.groups[5],shadow,{...defaults,ambush})
    add('ambush.'+ambush,'沙暴斩 · 伏击'+(ambush?'开启':'关闭')+' · 单次击中',result.base.hit.average)
  }
  const master=allocate(changeAsc(emptyRoute(),'Duelist1'),50042)
  for(const enabled of [false,true]){
    const route=enabled?allocate(master,49122):master
    add('mastery.'+enabled,'武器大师 · '+(enabled?'选取':'未选')+'免费专精 · 升华消耗',passiveBudget({route}).asc,null,0)
  }
  // Equivalent anonymous setup, not a claim about the unavailable original save.
  const build=panelExample(),base=build.plans[0],slot=build.items.push(uniqueExample().items[0])-1
  for(const c of [{...mappingDefaults,targets:1},{...defaults,model:'PerennialKing'}]){
    const start=baseline(build.items,base,c,base.skills.groups[0],0,1,undefined,'cycles')
    const change=assessSwap(start,{...base.gear,主手:slot}).damage
    const scope='16 级双持 · 充能挥砍持续秒伤 · '+start.target.name+' Lv.'+start.target.level
    for(const k of ['from','to'])add('blade.'+c.scene+'.'+k,scope+(k==='from'?' · 原件':' · 换赤红短刃'),change?.[k]??null)
  }
  return rows
}

export function compare(rows,community={}){
  return rows.map(r=>{
    const {scope,client,local,places}=r
    function diff(ref){
      if(!Number.isFinite(ref)||!Number.isFinite(local))return '不可比'
      const scale=10**places
      return Math.round(local*scale)===Math.round(ref*scale)?'一致':scope+' · 超出舍入容差，需核对输入或公式'
    }
    const pob=community[r.id]??null
    return {...r,community:pob,vsClient:diff(client),vsCommunity:diff(pob)}
  })
}

// Explicit opt-in only. Each case must identify the same stage/metric and a
// matching build. A missing measurement is never silently replaced with zero.
export function communityBatch(rows,manifest){
  const file=resolve(manifest),root=dirname(file)
  const spec=JSON.parse(readFileSync(file,'utf8'))
  if(spec.modelVersion!==modelVersion||!spec.commit||!Array.isArray(spec.cases)||!spec.cases.length)
    throw Error('请核对本地版本、社区提交和对照清单')
  const args=[fileURLToPath(new URL('./accuracy.lua',import.meta.url))]
  const seen=new Set()
  for(const c of spec.cases){
    const row=rows.find(r=>r.id===c.id)
    if(!row||row.scope!==c.scope||seen.has(c.id)||c.aligned!==true||!/^\w+(?:\.\w+)*$/.test(c.field))
      throw Error('请核对角色、装备、技能形态、目标与输出字段 · '+c.id)
    seen.add(c.id)
    args.push(c.id,resolve(root,c.xml),c.field)
  }
  const output=spawnSync(resolve(root,spec.lua),args,{cwd:resolve(root,spec.src),encoding:'utf8',timeout:120000,windowsHide:true})
  if(output.error||output.status!==0)throw Error(output.error?.message||output.stderr||'社区 PoB2 启动失败')
  const result={}
  for(const line of output.stdout.split(/\r?\n/)){
    const [prefix,id,value]=line.split('\t')
    if(prefix!=='POB2'||!seen.delete(id))continue
    result[id]=Number.isFinite(Number(value))?Number(value):null
  }
  if(seen.size)throw Error('社区 PoB2 没有完成全部对照')
  return {commit:spec.commit,values:result}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const rows=measurements()
  const batch=process.argv[2]?communityBatch(rows,process.argv[2]):undefined
  const report=compare(rows,batch?.values)
  console.log(JSON.stringify({modelVersion,communityCommit:batch?.commit??null,rows:report},null,2))
  if(report.some(r=>r.vsClient.includes('超出')||r.vsCommunity.includes('超出')))process.exitCode=1
}
