import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {battle} from '../src/battle.ts'
import {defaults} from '../src/battleRules.ts'
import {character} from '../src/character.ts'
import {emptyLoadout} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {allocate,appendPath,bonuses,changeAsc,counts,emptyRoute,node,paths,prune,readRoute,refund,resolve} from '../src/passives.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {preferences} from '../src/rating.ts'
import {planTree,previewStep,copyTreePlan,nodeScorer} from '../src/treePlanning.ts'
import {rankMarks} from '../src/treeRanks.ts'

const sample=file=>decode(readFileSync('examples/'+file+'.json','utf8'))
const library=(route=emptyRoute())=>({items:[],plans:[{name:'原方案',gear:{},route}],active:0})
const compare=(l,points,targets,opts={})=>planTree(l,defaults,{points,targets,...opts})
test('一点自动推荐按触电覆盖率评估电击曝露，无来源时过滤零收益',()=>{
  const l=sample('双持测试'),plan=l.plans[l.active]
  const g=plan.skills.groups.find(g=>g.id==='ChargedSlashPlayer')
  plan.route=appendPath(plan.route,paths(plan.route,0).to(8875),0,0)
  const score=(electrocuted=false)=>planTree(l,{...defaults,poise:50,electrocuted},
    {points:1,goal:'damage',limit:20},g).routes.find(r=>r.id===7275)?.score
  assert.equal(score(),undefined)
  g.supports.push('SupportElectrocutePlayer')
  assert.ok(score()>0&&score()<score(true))
})

const firstPoint=r=>({...r,ids:r.ids.slice(0,1)})
const refunds=(l,points,options={})=>planTree(l,defaults,{action:'refund',points,...options})

test('退点穷举独立组合，按整套结果排序，零变化和负收益均保留，逐步预览可复现',()=>{
  const l=sample('双持测试'),original=structuredClone(l)
  const plan=l.plans[l.active],r=plan.route
  const g=plan.skills.groups.find(g=>g.id==='ChargedSlashPlayer')
  const c={...defaults,seconds:7,level:18,grade:3}
  const result=planTree(l,c,{action:'refund',points:2,goal:'damage',weights:{area:0,mappingShare:0}},g,2)
  assert.equal(result.skill.part,'投射物')
  assert.equal(result.sort,'total')
  // Independent exhaustive check: drop every unordered pair, reject disconnects,
  // then run the full battle again on each resulting character.
  const expected=[]
  for(const [i,a] of r.ids.entries())for(const b of r.ids.slice(i+1)){
    const route=prune({...r,ids:r.ids.filter(id=>id!==a&&id!==b)})
    if(route.ids.length!==r.ids.length-2)continue
    const trial={...l,plans:[{...plan,route}],active:0}
    expected.push({route,dps:battle(g,character(trial),c,2).total})
  }
  assert.equal(expected.length,3)
  assert.deepEqual(result.search,{bounded:false,compared:expected.length})
  assert.deepEqual(result.routes.map(v=>v.stage.damage.to),expected.map(x=>x.dps).sort((a,b)=>b-a))
  assert.equal(result.routes[0].score,0)
  assert.ok(result.routes.at(-1).score<0)
  for(const candidate of result.routes){
    assert.equal(candidate.perPoint,candidate.score/2)
    assert.equal(candidate.score,candidate.stage.damage.percent)
    assert.equal(candidate.cost,2)
    let route=r
    for(let step=0;step<=2;step++){
      if(step)route=refund(route,candidate.steps[step-1].id)
      const preview=previewStep(l,c,candidate,step,0,g,2)
      assert.equal(preview.cost,step)
      assert.equal(preview.route.ids.length,r.ids.length-step)
      assert.deepEqual(readRoute(preview.route),route)
    }
  }
  const best=refunds(l,2,{keep:[28370]})
  assert.equal(best.routes.length,1)
  assert.deepEqual(best.routes[0].steps.map(s=>s.id),[50273,47893])
  assert.equal(refunds(l,2,{limit:1}).routes.length,1)
  assert.deepEqual(l,original)
})

test('环路可拆但退点不能断开保留节点，也不能连带移除另一武器组',()=>{
  const start=allocate(emptyRoute(),59779)
  const ring=allocate(allocate(start,59915),97)
  const result=refunds(library(ring),1,{keep:[97]})
  assert.deepEqual(result.routes.map(s=>s.id).sort(),[59779,59915])
  assert.deepEqual(refunds(library(ring),2,{keep:[97]}).routes,[])
  const both=allocate(allocate(start,97,1),61438,2,2)
  const l=library({...both,budget:1})
  assert.deepEqual(refunds(l,1).routes,[])
  const one=refunds(l,1,{mode:1}),two=refunds(l,2,{mode:2})
  assert.equal(one.mode,1)
  assert.equal(one.routes[0].stage.counts.total,3)
  assert.equal(two.routes[0].stage.counts.total,2)
  assert.deepEqual(two.routes[0].stage.route.weapons,{97:1})
  assert.deepEqual(two.routes[0].stage.route.choices,{})
  assert.deepEqual(two.routes[0].stage.bonuses,{智慧:-10})
  assert.throws(()=>refunds(l,0),/退回点数/)
  assert.throws(()=>refunds(l,1,{keep:[97]}),/保留节点/)
  assert.deepEqual(refunds(l,1,{mode:2,goal:'damage'}).routes,[])
  assert.deepEqual(refunds(l,1,{mode:2,weights:{dps:0,defence:0,travel:0}}).routes,[])
})

test('升华退点先退免费选项，不牺牲普通天赋预算或其他树的依赖',()=>{
  const asc=allocate(changeAsc(emptyRoute(),'Duelist1'),37)
  const opts={ascendancy:true}
  const l=library(asc)
  const best=refunds(l,1,opts).routes[0]
  assert.deepEqual(best.steps.map(s=>[s.id,s.spent]),[[37,0],[34566,1]])
  const free=previewStep(l,defaults,best,1,0)
  assert.equal(free.perPoint,null)
  assert.deepEqual(free.route,refund(asc,37))
  assert.equal(best.stage.counts.asc,3)
  assert.deepEqual(refunds(l,1,{...opts,keep:[37]}).routes,[])
  const grant=allocate(allocate(asc,34463),97)
  const tight=refunds(library({...grant,budget:1}),1,opts)
  assert.ok(tight.routes.length&&tight.routes.every(v=>v.stage.counts.granted===1))
  const oracle=allocate(changeAsc(emptyRoute('Druid'),'Druid1'),5571)
  const dependent=[...paths(oracle,0).distance.keys()].find(id=>!paths(emptyRoute('Druid'),0).distance.has(id)&&id!==5571)
  const tree=allocate(oracle,dependent)
  assert.ok(!refund(tree,5571).ids.includes(dependent))
  assert.ok(refunds(library(tree),1,opts).routes.every(v=>v.stage.route.ids.includes(dependent)))
})

test('退点显示消失的加成、未触发效果、珠宝备注和新增装备需求缺口',()=>{
  const l=library(allocate(allocate(emptyRoute(),59915),44605))
  const one=refunds(l,1).routes[0]
  assert.equal(one.steps[0].name,'勇气和荣耀')
  assert.deepEqual(one.stage.bonuses,{'攻击伤害%':-15,力量:-5,敏捷:-5})
  assert.match(one.stage.omitted.join(),/近期击杀伤害 -10%/)
  const recent=planTree(l,{...defaults,recent:true},{points:1,action:'refund'}).routes[0]
  assert.equal(recent.stage.bonuses['近期击杀伤害%'],-10)
  const socket=allocate(emptyRoute(),11753)
  socket.jewels[11753]='测试珠宝'
  const result=refunds(library(socket),1).routes[0]
  assert.match(result.stage.omitted.join(),/测试珠宝/)
  assert.deepEqual(result.stage.route.jewels,{})
  const gear=library(allocate(emptyRoute(),61438,0,2))
  gear.items.push(parseItem('物品类别: 手套\n稀有度: 普通\n测试手套\n--------\n需求: 智慧 14\n+50 智慧'))
  gear.plans[0].gear={手套:0}
  gear.plans[0].skills={...emptyLoadout(),level:16}
  const loss=refunds(gear,1,{goal:'requirements'})
  assert.equal(loss.gaps.智慧,0)
  assert.equal(loss.routes[0].score,-2)
  assert.match(loss.routes[0].stage.issues.join(),/手套需要智慧 14/)
})

test('大量分支退点标明有限搜索，结果去重且每步只能移除一个普通节点',()=>{
  let r=emptyRoute()
  while(r.ids.length<40){
    const [id]=[...paths(r,0).distance].find(([,cost])=>cost===1)
    r=allocate(r,id)
  }
  const result=refunds(library(r),6)
  assert.equal(result.search.bounded,true)
  assert.match(result.notes.join(),/全局最优/)
  assert.equal(result.routes.length,20)
  assert.equal(new Set(result.routes.map(v=>v.stage.route.ids.join(','))).size,20)
  for(const [i,path] of result.routes.entries()){
    assert.ok(!i||result.routes[i-1].score>=path.score)
    let current=r
    for(const {id,spent} of path.steps){
      current=refund(current,id)
      assert.equal(current.ids.length,r.ids.length-spent)
    }
    assert.equal(current.ids.length,34)
    assert.deepEqual(current,path.stage.route)
  }
})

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
  const both=allocate(start,61438,2,2)
  const build=library(both)
  build.plans[0].skills={...emptyLoadout(),level:2}
  build.plans[0].campaign={lute:1}
  assert.equal(counts(both).total,3)
  const shared=compare(build,5,[97])
  assert.equal(shared.budget.left,0)
  assert.equal(shared.available,5)
  assert.equal(shared.routes[0].shortfall,0)
  const first=compare(build,3,[14254,42350],{mode:1})
  assert.equal(first.routes.length,1)
  assert.equal(first.budget.left,2)
  assert.equal(first.available,3)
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
  const gifted=library(grant)
  gifted.plans[0].skills={...emptyLoadout(),level:3}
  const extra=compare(gifted,9,[61438])
  assert.equal(extra.budget.left,3)
  assert.equal(extra.available,9)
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
  const weights={dps:1,defence:2,travel:3,walk:30,dash:70,oneShot:75,area:50,mappingShare:0}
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
    const output=(damage.percent+damage.area.percent)/2
    assert.ok(Math.abs(view.output-output)<1e-9)
    assert.ok(Math.abs(score-(output+2*defence.gain+3*travel.gain)/6)<1e-9)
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

test('核心可保留零分大点，必选受预算限制，优先允许回退',()=>{
  const l=sample('双持测试'),r=l.plans[l.active].route
  const core=5710
  assert.deepEqual(compare(l,5,undefined,{core}).routes,[])
  assert.ok(compare(l,5,undefined,{core,preferCore:true}).routes.length)
  const routes=compare(l,12,undefined,{core}).routes
  assert.ok(routes.length&&routes.every(t=>t.stage.route.ids.includes(core)))
})

test('单点价值包括已点核心和基石，保留断开的后续天赋，未解锁的目标不能形成路线',()=>{
  const l=sample('双持测试'),plan=l.plans[l.active]
  plan.route=allocate(plan.route,44017)
  const original=structuredClone(l),weights=preferences({})
  const {routes,sort}=compare(l,999,undefined,{action:'rank',sort:'single',weights})
  assert.equal(sort,'single')
  const entry=id=>routes.find(v=>v.id===id)
  const score=nodeScorer(l,defaults,weights)
  for(const id of [41210,44605,44017]){
    const c=entry(id)
    assert.equal(c.single.state,'allocated')
    assert.equal(c.single.score,-score(id).single.score)
    assert.equal(c.cost,0)
    assert.deepEqual(c.steps,[])
    assert.deepEqual(c.full.route,plan.route)
  }
  assert.ok(score(44605).count>1)
  assert.notEqual(entry(44605).single.score,-score(44605).total.score)
  assert.ok(entry(44017).single.score<0)
  assert.equal(entry(64326).single.state,'available')
  assert.equal(entry(64326).single.score,score(64326).single.score)
  assert.equal(entry(64326).full.score,score(64326).total.score)
  assert.equal(entry(17894).single.state,'locked')
  assert.deepEqual(entry(17894).steps,[])
  assert.deepEqual(entry(17894).full.route,plan.route)
  const marks=rankMarks(routes,'single')
  assert.ok([...marks.values()].some(m=>m.heat>0))
  assert.equal(marks.get(17894).heat,0)
  assert.equal(marks.get(44017).heat,0)
  for(const [i,c] of routes.entries()){
    const mark=marks.get(c.id)
    assert.equal(mark.position,i+1)
    if(!i)continue
    const prev=marks.get(routes[i-1].id)
    assert.ok((prev.value??-Infinity)>=(mark.value??-Infinity))
    if(mark.value===prev.value){
      assert.equal(mark.rank,prev.rank)
      assert.equal(mark.color,prev.color)
    }
  }
  assert.deepEqual(l,original)
})

test('支路从最近的属性入口算起，已点与未点均计入，火力倾泻能在穿行时顺取',()=>{
  const l=sample('双持测试')
  const {routes,sort}=compare(l,999,undefined,{action:'rank'})
  assert.equal(sort,'branch')
  const entry=id=>routes.find(c=>c.id===id)
  const allocated=entry(41210)
  assert.deepEqual(allocated.branch.ids,[43578,41210])
  assert.equal(allocated.cost,0)
  const far=entry(64326)
  assert.deepEqual(far.branch.ids,[24367,4525,28876,64326])
  assert.equal(far.cost,8)
  for(const [i,c] of routes.entries()){
    const {ids,entry,score,perPoint}=c.branch
    assert.equal(node(entry).kind,'attribute')
    assert.equal(ids.at(-1),c.id)
    assert.ok(ids.every((id,j)=>node(j?ids[j-1]:entry).links.includes(id)&&node(id).kind!=='attribute'))
    assert.equal(perPoint,score==null?null:score/ids.length)
    if(i)assert.ok((routes[i-1].branch.perPoint??-Infinity)>=(perPoint??-Infinity))
    if(!c.crossing)continue
    const {path,spur,bypass,ids:joined}=c.crossing
    assert.equal(node(path[0]).kind,'attribute')
    assert.equal(node(path.at(-1)).kind,'attribute')
    assert.notEqual(path[0],path.at(-1))
    assert.ok(path.includes(spur[0]))
    assert.equal(spur.at(-1),c.id)
    assert.equal(new Set(joined).size,joined.length)
    for(const line of [path,spur,bypass].filter(Boolean))
      assert.ok(line.every((id,j)=>!j||node(id).links.includes(line[j-1])))
  }
  const {branch,crossing}=entry(20008)
  assert.equal(branch.ids.length,4)
  assert.deepEqual(crossing.path,[21755,11410,61487,63679,64345,22976,42250])
  assert.deepEqual(crossing.spur,[63679,20008])
  assert.equal(crossing.ids.length,6)
  assert.equal(crossing.bypass.length-2,6)
  assert.equal(crossing.perPoint,crossing.score/6)
  assert.equal(crossing.vsBypass,crossing.score-crossing.bypassScore)
  // The sample uses neither a two-handed melee weapon nor the heavy stun
  // condition. No part of this shortcut adds a rated bonus in that scenario.
  assert.equal(crossing.pickupScore,0)
  assert.ok(crossing.vsBypass<0)
  assert.ok(crossing.omitted.some(s=>s.includes('重度晕眩')))
})

test('核心和基石逐个按最短路线全程每点收益排序，包含零收益和预算外目标',()=>{
  const l=sample('双持测试'),r=l.plans[l.active].route
  const map=paths(r,0,false,n=>!n.specialCost&&!n.branch&&!n.parent)
  const expected=[...map.distance].filter(([id,cost])=>cost&&['notable','key'].includes(node(id).kind))
  const {routes,sort}=compare(l,1,undefined,{action:'rank',sort:'perPoint',goal:'defence'})
  assert.equal(sort,'perPoint')
  assert.equal(routes.length,expected.length)
  assert.deepEqual(new Set(routes.map(v=>v.id)),new Set(expected.map(([id])=>id)))
  assert.ok(routes.some(v=>node(v.id).kind==='key'))
  assert.ok(routes.some(v=>v.full.score===0))
  for(const [i,v] of routes.entries()){
    assert.equal(v.stage.cost,1)
    assert.equal(v.cost,map.distance.get(v.id))
    assert.equal(v.full.perPoint,v.full.score/v.cost)
    assert.ok(!i||routes[i-1].full.perPoint>=v.full.perPoint)
  }
  const key=routes.find(v=>node(v.id).kind==='key')
  assert.deepEqual(key.full,compare(l,1,[key.id],{goal:'defence'}).routes[0].full)
  assert.throws(()=>compare(l,1,undefined,{action:'rank',sort:'total'}),/核心点规划/)
})

async function openTree(t,l){
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  const w=dom.window,d=w.document
  t.after(()=>w.close())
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
  return {d,button,click,fill,read}
}

test('离线手动加点在武器组锁定珠宝和基石，切回共享可分配，改前置属性不能破坏共享路径',async t=>{
  const l=library(emptyRoute())
  const {d,click,fill,read}=await openTree(t,l)
  await click('[aria-label="武器组 Ⅰ 天赋树"]')
  for(const id of [33420,11753]){
    await fill('搜索天赋',String(id))
    await click('[data-node="'+id+'"]')
    assert.equal(d.querySelector('.nodeApply.primary'),null)
    assert.match(d.querySelector('.nodeActions').textContent,/共享路径/)
  }
  await click('切换到共享天赋')
  await click('点亮路线 · +12 点')
  const before=read().plans[0]
  assert.ok(before.route.ids.includes(11753)&&before.route2.ids.includes(11753))
  await click('[aria-label="武器组 Ⅰ 天赋树"]')
  assert.equal(d.querySelector('.nodeApply.loss'),null)
  await fill('搜索天赋','42350')
  await click('[data-node="42350"]')
  await click('智慧')
  assert.match(d.querySelector('.allocation [role=alert]').textContent,/#11753.*共享路径/)
  assert.deepEqual(read().plans[0].route,before.route)
})

test('三组手动加点禁止重复和整组复制，切换到共享后可统一分配',async t=>{
  const base=allocate(allocate(changeAsc(emptyRoute(),'Duelist1'),50042),59779)
  const l=library(allocate(base,97))
  Object.assign(l.plans[0],{route2:base,route3:base,skills:{...emptyLoadout(),level:36}})
  const {d,click,fill,read}=await openTree(t,l)
  await click('[aria-label="武器组 Ⅱ 天赋树"]')
  await fill('搜索天赋','97')
  await click('[data-node="97"]')
  assert.match(d.querySelector('.nodeActions').textContent,/武器组 Ⅰ 已点亮.*共享天赋/)
  assert.equal(d.querySelector('.nodeApply.primary'),null)
  await click('从武器组 Ⅰ复制天赋')
  assert.match(d.querySelector('.allocation [role=alert]').textContent,/同一节点/)
  assert.deepEqual(read().plans[0].route2.ids,base.ids)
  await click('切换到共享天赋')
  await click('转为共享 · 路线共 1 点')
  const p=read().plans[0]
  for(const r of [p.route,p.route2,p.route3])assert.ok(r.ids.includes(97))
  await click('[aria-label="武器组 Ⅲ 天赋树"]')
  assert.equal(d.querySelector('.nodeApply.loss'),null)
  assert.match(d.querySelector('.nodeActions').textContent,/#97.*重复/)
})

test('共享视图的列表、悬浮和详情按实际所属组显示退点评分，查看不会切换当前组',async t=>{
  const l=sample('双持测试'),plan=l.plans[l.active]
  plan.route2=emptyRoute()
  plan.skills.mode=2
  const {d,click,fill,read}=await openTree(t,l)
  await fill('搜索天赋','2455')
  await click('[data-node="2455"]')
  const text=()=>d.querySelector('.nodeActions .nodeScore').textContent
  const shared=text()
  assert.match(shared,/武器组 Ⅰ · 退回后综合评分变化.*仅本节点 -[\d.]+%/)
  assert.match(d.querySelector('[data-node="2455"] .nodeScore').textContent,/武器组 Ⅰ · 退回单点 -/)
  const w=d.defaultView
  d.querySelector('canvas').dispatchEvent(new w.MouseEvent('pointermove',{clientX:350,clientY:325,bubbles:true}))
  for(let i=0;i<50&&!d.querySelector('.treeTip .nodeScore');i++)await new Promise(r=>setTimeout(r,20))
  assert.match(d.querySelector('.treeTip').textContent,/武器组已点亮.*武器组 Ⅰ · 退回后综合评分变化/)
  assert.deepEqual(read().plans[l.active],plan)
  await click('[aria-label="武器组 Ⅰ 天赋树"]')
  assert.equal(shared,'武器组 Ⅰ · '+text())
})

test('解锁第三组只继承共享路线，切组和撤销重做后存档仍能重读',async t=>{
  const base=allocate(changeAsc(emptyRoute(),'Duelist1'),59779)
  const l=library(allocate(base,97))
  l.plans[0].route2=allocate(base,11311)
  l.plans[0].skills={...emptyLoadout(),level:36}
  const {d,button,click,fill,read}=await openTree(t,l)
  await click('升华天赋')
  await fill('搜索天赋','多面大师')
  await click('[data-node="50042"]')
  await click('点亮路线 · +2 点')
  const third='[aria-label="武器组 Ⅲ 武器专精"]'
  assert.ok(button(third))
  assert.deepEqual(read().plans[0].route3.ids,[59779,34463,50042])
  await click(third)
  assert.equal(read().plans[0].skills.mode,3)
  await click('撤销')
  assert.equal(button(third),null)
  assert.equal(read().plans[0].route3,undefined)
  assert.equal(read().plans[0].skills.mode,1)
  await click('重做')
  assert.deepEqual(read().plans[0].route3.ids,[59779,34463,50042])
  await click('普通天赋')
  await click('展开地图')
  assert.ok(d.querySelector('.mapExpanded'))
  await fill('展开地图搜索天赋','59779')
  d.querySelector('.mapSearch').dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
  await click('收起地图')
  assert.match(d.querySelector('.nodeTitle').textContent,/#59779/)
})

test('离线核心点规划可翻页、筛选基石、预览终点并另存预算内步骤',async t=>{
  const l=sample('双持测试'),r=l.plans[l.active].route
  const {d,button,click,fill,read}=await openTree(t,l)
  assert.ok(!button('大点规划'))
  const w=d.defaultView,strokes=new Set()
  w.Path2D=class {moveTo(){} lineTo(){}}
  let draw,glows=0
  w.requestAnimationFrame=fn=>{draw=fn;return 1}
  w.cancelAnimationFrame=()=>{draw=undefined}
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({
    measureText:()=>({width:50}),
    createRadialGradient(){glows++;return {addColorStop(){}}},
    stroke(){if(this.strokeStyle.startsWith('rgb('))strokes.add(this.strokeStyle.replaceAll(' ',''))}
  },{get:(obj,key)=>obj[key]??(()=>{})})
  await click('核心点规划')
  assert.equal(button('支路每点').getAttribute('aria-pressed'),'true')
  await click('展开地图')
  await click('全图')
  draw()
  assert.ok(glows>0)
  await click('收起地图')
  await fill('搜索天赋','火力倾泻')
  await click('[data-node="20008"]')
  assert.match(d.querySelector('.crossingInfo').textContent,/穿行 5 点.*顺取本点 \+1 点.*同成本/)
  await click('看连通')
  draw()
  assert.match(d.querySelector('.segmentKey').textContent,/连通路径/)
  await click('两侧连通')
  assert.ok([...d.querySelectorAll('[data-route]')].every(b=>b.textContent.includes('↔')))
  await fill('搜索天赋','')
  await click('单点价值')
  await click('[data-node="44605"]')
  assert.match(d.querySelector('.routeHeading').textContent,/已点亮.*单点价值/)
  assert.equal(button('另存为新方案'),undefined)
  const state=d.querySelector('[aria-label="节点状态"]')
  state.value='allocated'
  state.dispatchEvent(new w.Event('change',{bubbles:true}))
  await new Promise(resolve=>setTimeout(resolve,65))
  assert.equal(d.querySelectorAll('[data-route]').length,2)
  await click('铺路效率')
  assert.equal(d.querySelectorAll('[data-route]').length,20)
  const color=()=>d.querySelector('.rankDot').style.borderColor
  const first=color()
  await click('[data-route="1"]')
  draw()
  assert.ok(strokes.has(first.replaceAll(' ','')))
  strokes.clear()
  await click('下一页')
  assert.equal(button('[data-route="21"]').getAttribute('aria-pressed'),'true')
  draw()
  assert.ok(strokes.has(color().replaceAll(' ','')))
  const green=rgb=>Number(rgb.match(/\d+/g)[1])
  assert.ok(green(first)<green(color()))
  const filter=d.querySelector('[aria-label="节点类型"]')
  filter.value='key'
  filter.dispatchEvent(new d.defaultView.Event('change',{bubbles:true}))
  await fill('新增点数','1')
  assert.equal(color(),first)
  assert.ok([...d.querySelectorAll('[data-route]')].every(b=>b.textContent.includes('基石')))
  await click('[data-route="12"]')
  assert.equal(button('另存为新方案').disabled,true)
  await click('回到本阶段')
  assert.deepEqual(read(),l)
  await click('另存为新方案')
  const saved=read()
  assert.deepEqual(saved.plans[l.active],l.plans[l.active])
  assert.equal(saved.plans[saved.active].route.ids.length,r.ids.length+1)
})

test('离线退点模式按组合切换，保护节点后重排，另存到当前步骤且不覆盖原方案',async t=>{
  const l=sample('双持测试')
  const {d,button,click,fill,read}=await openTree(t,l)
  await click('路线规划')
  await click('退点规划')
  assert.equal(d.querySelector('[aria-label="推荐排序"]'),null)
  assert.equal(d.querySelector('[aria-label="新增点数"]'),null)
  assert.match(d.querySelector('.previewLegend').textContent,/已退回.*待退回/)
  await fill('退回点数','0')
  assert.match(d.querySelector('.planningState [role=alert]').textContent,/请输入 1 到 999/)
  assert.equal(d.querySelector('.routeBody'),null)
  await fill('退回点数','2')
  assert.equal(d.querySelectorAll('[data-route]').length,3)
  assert.match(button('[data-route="1"]').textContent,/力量、智慧/)
  assert.match(d.querySelector('.routeHeading').textContent,/损失最少/)
  assert.match(d.querySelector('.stepGains').textContent,/已退回 2 点/)
  assert.match(d.querySelector('.addedStats').textContent,/智慧 -5/)
  await click('[data-route="2"]')
  assert.match(d.querySelector('.routeHeading').textContent,/方案 2/)
  await click('[data-route="3"]')
  assert.match(d.querySelector('.routeHeading').textContent,/方案 3/)
  await click('[data-node="28370"]')
  assert.equal(d.querySelectorAll('[data-route]').length,1)
  assert.equal(button('[data-node="28370"]').getAttribute('aria-pressed'),'true')
  await click('上一步')
  assert.match(d.querySelector('.stepGains').textContent,/已退回 1 点/)
  assert.deepEqual(read(),l)
  await click('另存为新方案')
  const saved=read()
  assert.deepEqual(saved.plans.slice(0,-1),l.plans)
  assert.deepEqual(saved.plans[saved.active].route,refund(l.plans[l.active].route,50273))
})

test('路线对比可查看第 20 条推荐，手动指定可超过 5 条',async t=>{
  const {d,click,fill}=await openTree(t,sample('双持测试'))
  await click('路线规划')
  const ids=[...d.querySelectorAll('[data-route]')].map(el=>el.dataset.route)
  assert.equal(ids.length,20)
  await click('[data-route="'+ids[19]+'"]')
  assert.match(d.querySelector('.routeHeading').textContent,new RegExp('#'+ids[19]+'\\b'))
  for(const id of ids.slice(0,6)){
    await fill('搜索天赋',id)
    await click('[data-node="'+id+'"]')
  }
  assert.equal(d.querySelectorAll('[data-route]').length,6)
})

test('普通点数用完仍可规划未来路线，另存不虚增角色等级、剧情和可用点数',async t=>{
  const l=library({...firstPoint(sample('天赋对比示例').plans[0].route),budget:1})
  l.plans[0].skills={...emptyLoadout(),level:2}
  const {d,click,fill,read}=await openTree(t,l)
  await click('路线规划')
  assert.equal(d.querySelector('[aria-label="新增点数"]').value,'0')
  await fill('新增点数','3')
  assert.ok(d.querySelector('[data-route]'))
  await fill('搜索天赋','固守战场')
  await click('[data-node="56910"]')
  assert.match(d.querySelector('[data-route="56910"]').textContent,/3\/4/)
  await click('上一步')
  assert.match(d.querySelector('.stepSave').textContent,/普通 3\/1.*超出 2 点/)
  await click('另存为新方案')
  const saved=read()
  assert.deepEqual(saved.plans[0],l.plans[0])
  assert.equal(saved.plans[saved.active].route.budget,1)
  assert.equal(saved.plans[saved.active].skills.level,2)
  assert.equal(saved.plans[saved.active].campaign,undefined)
  const over=compare(saved,5)
  assert.ok(over.routes.length)
  assert.equal(over.budget.excess,2)
})

test('离线页面按原名搜索，预算外只能预览，多个目标可切换，另存后原方案不变',async t=>{
  const l=library(firstPoint(sample('天赋对比示例').plans[0].route))
  const {d,button,click,fill,read}=await openTree(t,l)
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

test('退点评分区分单点和实际断开的整条分支，叶节点两项相同，查看不改存档',async t=>{
  const l=sample('双持测试'),original=structuredClone(l),r=l.plans[l.active].route
  const score=nodeScorer(l,defaults,preferences({area:50,mappingShare:0}))
  const branch=score(2455)
  assert.equal(branch.count,r.ids.length-refund(r,2455).ids.length)
  assert.equal(branch.single.score.toFixed(2),'-1.44')
  assert.equal(branch.total.score.toFixed(2),'-17.73')
  assert.equal(score(28370).count,1)
  assert.deepEqual(score(28370).single,score(28370).total)
  assert.deepEqual(l,original)
  const {d,click,read}=await openTree(t,l)
  await click('已点亮')
  await click('[data-node="2455"]')
  assert.match(d.querySelector('[data-node="2455"] .nodeScore').textContent,/单点 -[\d.]+% · 含依赖 -[\d.]+%/)
  assert.match(d.querySelector('.nodeActions .nodeScore').textContent,/仅本节点 -[\d.]+%.*本节点 \+ 13 个依赖节点 -[\d.]+%/)
  assert.deepEqual(read(),original)
})

test('点亮显示单点和未点前置的合计，退掉负收益节点显示正值',async t=>{
  const l=sample('双持测试'),plan=l.plans[l.active],opts=preferences({})
  const result=nodeScorer(l,defaults,opts)(64326)
  assert.equal(result.count,paths(plan.route,0).to(64326).length)
  assert.ok(result.single.score>0&&result.total.score>result.single.score)
  plan.route=allocate(plan.route,44017)
  assert.ok(nodeScorer(l,defaults,opts)(44017).single.score>0)
  const {d,click,fill}=await openTree(t,l)
  await fill('搜索天赋','64326')
  await click('[data-node="64326"]')
  const detail=()=>d.querySelector('.nodeActions .nodeScore').textContent
  assert.match(detail(),/点亮后综合评分变化.*仅本节点 \+.*本节点 \+ \d+ 个前置节点/)
  await fill('搜索天赋','44017')
  await click('[data-node="44017"]')
  assert.match(detail(),/退回后综合评分变化.*仅本节点 \+[\d.]+%/)
})
