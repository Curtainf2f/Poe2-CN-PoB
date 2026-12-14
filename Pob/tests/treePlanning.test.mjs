import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {battle} from '../src/battle.ts'
import {defaults} from '../src/battleRules.ts'
import {character} from '../src/character.ts'
import {emptyLoadout} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {allocate,bonuses,changeAsc,counts,emptyRoute,readRoute} from '../src/passives.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {planTree,previewStep,copyTreePlan} from '../src/treePlanning.ts'

const sample=file=>decode(readFileSync('examples/'+file+'.json','utf8'))
const library=(route=emptyRoute())=>({items:[],plans:[{name:'原方案',gear:{},route}],active:0})
const compare=(l,points,targets,opts={})=>planTree(l,defaults,{points,targets,...opts})
const firstPoint=r=>({...r,ids:r.ids.slice(0,1)})

test('从决斗者第一点规划两条路线，三点停在前一格，四点还原示例，条件加成分列',()=>{
  for(const {route} of sample('天赋对比示例').plans){
    const base=library(firstPoint(route)),original=structuredClone(base)
    const id=route.ids.at(-1)
    const result=compare(base,3,[56910,44605])
    assert.equal(result.skill,null)
    assert.equal(result.routes.length,2)
    const path=result.routes.find(r=>r.id===id)
    assert.deepEqual(path.steps.map(s=>s.id),route.ids.slice(1))
    assert.deepEqual(path.steps.map(s=>s.spent),[1,2,3,4])
    assert.equal(path.shortfall,1)
    assert.equal(path.availableSteps,3)
    assert.deepEqual(path.stage.route.ids,route.ids.slice(0,-1))
    assert.deepEqual(path.full.route,route)
    const complete=compare(base,4,[id]).routes[0]
    assert.deepEqual(complete.stage,path.full)
    assert.equal(complete.shortfall,0)
    const total=bonuses(complete.stage.route,0).totals
    if(id===44605){
      assert.equal(total.get('攻击伤害%'),35)
      assert.equal(path.full.bonuses['攻击伤害%'],25)
      assert.match(path.full.omitted.join(),/近期击杀/)
      const recent=planTree(base,{...defaults,recent:true},{points:4,targets:[id]}).routes[0]
      assert.equal(recent.stage.bonuses['近期击杀伤害%'],10)
      assert.deepEqual(recent.stage.omitted,[])
    }else{
      assert.equal(total.get('护甲%'),27)
      assert.equal(total.get('格挡率%'),10)
      assert.equal(path.full.rows.find(r=>r.name==='护甲').to,12)
    }
    for(let step=0;step<=4;step++){
      const v=previewStep(base,defaults,path,step,0)
      assert.deepEqual(readRoute(v.route).ids,route.ids.slice(0,step+1))
    }
    assert.deepEqual(base,original)
  }
})

test('普通预算含额外点，武器组补齐不重复扣共享点，不能沿另一组继续加点',()=>{
  const start=allocate(emptyRoute(),59779)
  const both={...allocate(start,61438,2,2),budget:3}
  assert.equal(counts(both).total,3)
  const shared=compare(library(both),5,[97])
  assert.equal(shared.available,0)
  assert.equal(shared.routes[0].shortfall,1)
  const first=compare(library(both),3,[14254,42350],{mode:1})
  assert.equal(first.routes.length,1)
  assert.equal(first.available,2)
  const {stage}=first.routes[0]
  assert.equal(stage.counts.total,3)
  assert.deepEqual(stage.route.weapons,{97:1,14254:1,42350:2,61438:2})
  assert.equal(stage.bonuses['攻击速度%'],6)
  assert.equal(stage.bonuses['智慧'],undefined)
  assert.deepEqual(readRoute(stage.route),stage.route)
  const second=compare(library(start),2,[61438],{mode:2,attr:1,choices:{42350:2}})
  assert.equal(second.mode,2)
  assert.deepEqual(second.routes[0].stage.bonuses,{智慧:5,敏捷:5})
  const grant=allocate(allocate(changeAsc(emptyRoute(),'Duelist1'),37),34463)
  assert.equal(compare(library({...grant,budget:2}),9,[61438]).available,3)
})

test('升华独立预算、免费子选项、互斥与选项限制',()=>{
  const base=changeAsc(emptyRoute(),'Duelist1')
  const opts={ascendancy:true}
  const full=compare(library({...base,budget:1}),15,[37,635],{...opts,choices:{635:19993}})
  assert.equal(full.available,8)
  assert.equal(full.routes[0].cost,4)
  assert.equal(full.routes[0].steps.length,5)
  assert.equal(full.routes[0].stage.cost,4)
  assert.equal(full.routes[0].perPoint,full.routes[0].score/4)
  assert.equal(full.routes[0].stage.counts.total,0)
  assert.deepEqual(full.routes[1].full.route.choices,{635:19993})
  const free=compare(library(allocate(base,34566)),0,[37],opts).routes[0]
  assert.equal(free.steps[0].cost,0)
  assert.equal(free.stage.cost,0)
  assert.equal(free.perPoint,null)
  assert.equal(free.availableSteps,1)
  assert.equal(free.stage.counts.asc,4)
  assert.equal(compare(library(free.stage.route),1,[1718],opts).routes.length,0)
  assert.throws(()=>compare(library(),1,[37],opts),/选择升华/)
  assert.throws(()=>compare(library(base),3,[635],{...opts,mode:2}),/共享/)
  assert.throws(()=>compare(library(base),2,[635],{...opts,choices:{635:1}}),/选项/)
  assert.throws(()=>compare(library(),1.5,[97]),/整数/)
})

test('补装备属性扣除装备自身的固定加成，逐步减少缺口，未配置等级时不假定已满足',()=>{
  const l=library()
  l.items.push(parseItem('物品类别: 手套\n稀有度: 普通\n测试手套\n--------\n需求: 智慧 14\n+50 智慧'))
  const plan=l.plans[0]
  plan.gear={手套:0}
  const options={points:3,goal:'requirements'}
  assert.equal(planTree(l,defaults,options).checkGear,false)
  assert.deepEqual(planTree(l,defaults,{...options,mode:2}).routes,[])
  plan.skills={...emptyLoadout(),level:16}
  const result=planTree(l,defaults,options)
  assert.equal(result.gaps.智慧,7)
  const best=result.routes[0]
  assert.equal(best.stage.filled,7)
  assert.equal(best.stage.gaps.智慧,0)
  assert.equal(best.stage.bonuses.智慧,10)
  assert.deepEqual(best.stage.issues,[])
  const mid=previewStep(l,defaults,best,2,0)
  assert.equal(mid.gaps.智慧,2)
  assert.match(mid.issues.join(),/手套需要智慧 14/)
  assert.equal(planTree(l,defaults,{...options,attr:0}).routes.length,0)
})

test('推荐和逐步试算沿用形态、武器组与战斗条件，另存独立副本不继承角色关联',()=>{
  const l=sample('双持测试')
  const source=l.plans[l.active]
  source.wegame={id:'example',label:'角色'}
  source.campaign={beira:1}
  const original=structuredClone(l)
  const c={...defaults,parry:true,grade:3,level:18,seconds:7}
  const g=source.skills.groups.find(g=>g.id==='ChargedSlashPlayer')
  assert.ok(g)
  const result=planTree(l,c,{points:5,mode:2},g,2)
  assert.equal(result.skill.index,source.skills.groups.indexOf(g))
  assert.equal(result.skill.part,'投射物')
  assert.equal(result.seconds,7)
  assert.equal(result.target.level,18)
  assert.ok(result.routes.length)
  const best=result.routes[0]
  assert.ok(best.score>0&&best.cost<=5)
  const saved=copyTreePlan(l,best.stage.route,2,best.name)
  const copy=saved.plans[saved.active]
  assert.equal(copy.wegame,undefined)
  assert.equal(copy.skills.mode,2)
  assert.notEqual(copy.skills.groups,source.skills.groups)
  assert.notEqual(copy.gear,source.gear)
  assert.deepEqual(copy.campaign,source.campaign)
  assert.equal(battle(g,character(saved),c,2).total,best.stage.damage.to)
  assert.deepEqual(decode(encode(saved)),saved)
  assert.deepEqual(l,original)
  const defence=planTree(l,c,{goal:'defence',points:5})
  const signatures=defence.routes.map(r=>JSON.stringify([r.stage.bonuses,r.stage.omitted]))
  assert.equal(signatures.length,new Set(signatures).size)
  assert.equal(planTree(library(),defaults,{points:5,goal:'damage'}).routes.length,0)
})

test('综合收益按三项配比归一，路线和逐步预览按各自投入计费，未到达的终点不参与本阶段评分',()=>{
  const l=sample('双持测试'),original=structuredClone(l)
  const weights={dps:1,defence:2,travel:3,walk:30,dash:70,oneShot:75}
  const targets=[41512,2394,45488]
  const result=compare(l,2,targets,{weights})
  assert.equal(result.goal,'weighted')
  assert.equal(result.sort,'perPoint')
  const [long,dash,walk]=result.routes
  assert.ok(dash.full.travel.dash>0&&walk.full.travel.walk>0&&long.full.defence.gain>0)
  assert.equal(long.shortfall,2)
  assert.equal(long.stage.cost,2)
  assert.equal(long.full.cost,4)
  assert.equal(long.score,long.stage.score)
  assert.equal(long.perPoint,long.stage.perPoint)
  const first=previewStep(l,defaults,long,1,0)
  assert.equal(first.cost,1)
  assert.equal(first.score,first.perPoint)
  for(const view of [first,long.stage,long.full,dash.full,walk.full]){
    const {damage,defence,travel,score,cost,perPoint}=view
    assert.ok(Math.abs(defence.gain-(defence.mean*.25+defence.limit*.75))<1e-9)
    assert.ok(Math.abs(travel.gain-(travel.walk*.3+travel.dash*.7))<1e-9)
    assert.ok(Math.abs(score-(damage.percent+2*defence.gain+3*travel.gain)/6)<1e-9)
    assert.equal(perPoint,score/cost)
  }
  const zero=compare(l,0,[41512],{weights}).routes[0]
  assert.equal(zero.stage.cost,0)
  assert.equal(zero.stage.perPoint,null)
  assert.deepEqual(zero.full,long.full)
  assert.deepEqual(l,original)
})

test('同预算能切换每点和总收益优先，跑图权重改变推荐，缺少技能时仅按有效项归一',()=>{
  const l=sample('双持测试')
  const efficient=compare(l,5).routes
  const total=compare(l,5,undefined,{sort:'total'}).routes
  assert.ok(efficient.length>1&&total.length>1)
  assert.ok(efficient.every((v,i)=>v.cost<=5&&(!i||efficient[i-1].perPoint>=v.perPoint)))
  assert.ok(total.every((v,i)=>!i||total[i-1].score>=v.score))
  assert.ok(efficient.some((v,i)=>i&&v.score>efficient[i-1].score&&v.cost>efficient[i-1].cost))
  const travel=compare(l,5,undefined,{weights:{dps:0,defence:0,travel:100}}).routes
  assert.ok(travel.length&&travel.every(r=>r.score>0&&r.score===r.stage.travel.walk))
  assert.notEqual(travel[0].id,efficient[0].id)
  const empty=compare(library(),2,[59779])
  const view=empty.routes[0].stage
  assert.ok(!view.damage&&view.defence.gain>0)
  assert.equal(view.score,(view.defence.gain*35+view.travel.gain*15)/50)
  assert.match(view.notes.join(),/有效权重/)
  const weights={dps:0,defence:0,travel:0}
  const none=compare(l,2,undefined,{weights})
  assert.equal(none.routes.length,0)
  assert.match(none.notes.join(),/权重/)
  assert.equal(compare(l,2,[2394],{weights}).routes[0].score,null)
})

test('离线页面按原名搜索，预算外只能预览，多个目标可切换，另存后原方案不变',async t=>{
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  const w=dom.window,d=w.document
  t.after(()=>w.close())
  const l=library(firstPoint(sample('天赋对比示例').plans[0].route))
  w.localStorage.setItem(storageKey,encode(l))
  const read=()=>decode(w.localStorage.getItem(storageKey))
  const wait=()=>new Promise(resolve=>setTimeout(resolve,65))
  const button=s=>s.startsWith('[')?d.querySelector(s):[...d.querySelectorAll('button')].find(b=>b.textContent===s)
  async function click(s){
    const b=button(s)
    assert.ok(b&&!b.disabled,s)
    b.click()
    await wait()
  }
  async function fill(label,value){
    const el=d.querySelector('input[aria-label="'+label+'"]')
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(el,value)
    el.dispatchEvent(new w.Event('input',{bubbles:true}))
    await wait()
  }
  w.eval(d.querySelector('script').textContent)
  await new Promise(resolve=>setTimeout(resolve,220))
  await click('天赋树')
  await click('路线规划')
  assert.equal(d.querySelector('[aria-label="推荐排序"]').value,'perPoint')
  assert.match(d.querySelector('.pathTable').textContent,/总收益.*每点收益.*跑图/)
  assert.equal(d.querySelector('.routeScoring input'),null)
  const previous=d.querySelector('.pathTable').textContent
  await click('评分权重')
  await fill('生存权重','80')
  await click('应用设置')
  assert.notEqual(d.querySelector('.pathTable').textContent,previous)
  await click('装备评估')
  assert.match(d.querySelector('.ratingSummary').textContent,/生存 80/)
  await click('天赋树')
  await click('路线规划')
  await click('调整权重')
  assert.equal(d.querySelector('[aria-label="生存权重"]').value,'80')
  await click('恢复默认')
  assert.equal(d.querySelector('[aria-label="生存权重"]').value,'35')
  await click('应用设置')
  assert.equal(d.querySelector('.pathTable').textContent,previous)
  await fill('新增点数','3')
  await fill('搜索天赋','固守战场')
  await click('[data-node="56910"]')
  assert.match(d.querySelector('.routeHeading').textContent,/还差 1 点/)
  assert.match(d.querySelector('[data-route="56910"]').textContent,/3\/4/)
  assert.match(d.querySelector('.stepGains').textContent,/已投入 3 点/)
  await fill('搜索天赋','残酷无情')
  await click('[data-node="44605"]')
  assert.equal(d.querySelectorAll('[data-route]').length,2)
  await click('完整路线')
  await click('[data-route="56910"]')
  assert.equal(button('另存为新方案').disabled,true)
  assert.match(d.querySelector('.stepGains').textContent,/已投入 4 点/)
  assert.match(d.querySelector('.stepGains').textContent,/格挡率 \+10%/)
  await click('回到本阶段')
  assert.deepEqual(read(),l)
  await click('另存为新方案')
  const saved=read()
  assert.deepEqual(saved.plans[0],l.plans[0])
  assert.equal(saved.active,1)
  assert.deepEqual(saved.plans[1].route.ids,[59779,97,52442,34061])
})
