import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {campaignPoints,pointQuests,readCampaign} from '../src/campaign.ts'
import {emptyLoadout} from '../src/gems.ts'
import {allocate,changeAsc,chooseEffect,emptyRoute,refund} from '../src/passives.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {combinedTree,editShared,editTree,passiveBudget,pointWarnings} from '../src/weaponTrees.ts'
import {copyTreePlan,planTree,treeBudget} from '../src/treePlanning.ts'
import {defaults} from '../src/battleRules.ts'

const quests=Object.fromEntries(pointQuests.map(r=>[r.id,1]))
const master=allocate(changeAsc(emptyRoute(),'Duelist1'),50042)
const build=(route,level=20)=>({name:'分组天赋',gear:{},skills:{...emptyLoadout(),level},route})
const library=plan=>({items:[],plans:[plan],active:0})

test('升级、已领取奖励和升华赠点计入总量，转换只增加武器组额度',()=>{
  const plan=build({...emptyRoute(),budget:999},1)
  assert.equal(passiveBudget(plan).ordinary,0)
  plan.skills.level=36
  plan.campaign={stage:7,beira:1}
  assert.equal(passiveBudget(plan).ordinary,35)
  plan.campaign={...quests,olroth:1,martyr:1}
  assert.deepEqual(campaignPoints(plan.campaign),{quests:24,weapon:25,ordinary:1,total:26})
  assert.throws(()=>readCampaign({lute:2}))
  const points=passiveBudget({...plan,route:master})
  assert.equal(points.ordinary,62)
  assert.equal(points.weapon,31)
  assert.equal(points.asc,2)
  const hunter=allocate(changeAsc(emptyRoute('Mercenary'),'Mercenary2'),8272)
  const converted=passiveBudget({...plan,route:hunter})
  assert.equal(converted.weapon,61)
  assert.equal(converted.ordinary,61)
  const over=passiveBudget({...plan,campaign:{},route:allocate(emptyRoute(),97),route2:emptyRoute()})
  assert.equal(over.excess,0)
  assert.equal(over.weaponExcess,2)
  assert.match(pointWarnings(over)[0],/Ⅰ 专属超出 2 点/)
})

function threeSets(){
  const shared=allocate(allocate(master,59779),6789)
  return {...build(allocate(allocate(shared,33393),49122)),campaign:quests,
    route2:allocate(allocate(shared,28975),32805),route3:allocate(shared,8478)}
}

test('三组共用 16 点，Ⅰ 和 Ⅱ 各用 28 点，余量为 2、2、30，免费专精独立',()=>{
  const plan=decode(encode(library(threeSets()))).plans[0]
  const b=passiveBudget(plan)
  assert.deepEqual([b.ordinary,b.total,b.shared,b.left,b.weapon,b.asc],[44,44,16,0,30,2])
  assert.deepEqual(b.sets.map(s=>s.remaining),[2,2,30])
  assert.deepEqual(b.sets.map(s=>s.left),[0,0,28])
  assert.deepEqual(b.sets.map(s=>s.mastery),[1,1,1])
  assert.equal(treeBudget(plan,3,false).left,28)
  assert.equal(treeBudget(plan,0,false).left,0)
  const reduced={...plan,route:refund(plan.route,49122)}
  assert.deepEqual(passiveBudget(reduced).sets.map(s=>s.mastery),[0,1,1])
  const parked=editTree(plan,1,refund(plan.route,50042))
  assert.equal(passiveBudget({...plan,...parked}).sets.length,2)
})

test('空的第三组重新解锁时继承停用期间增加的共享点，不复制第一组专属点',()=>{
  const parked=editTree({route:master,route2:master,route3:master},1,refund(master,50042))
  const map=combinedTree(parked)
  const next=editShared(map,allocate(map.shared,59779))
  const first=editTree(next,1,allocate(next.route,97))
  const restored=editTree(first,1,allocate(first.route,50042))
  assert.deepEqual(combinedTree(restored).owners.get(59779),[0])
  assert.deepEqual(combinedTree(restored).owners.get(97),[1])
})

test('旧分组标记、不同属性、重叠路线与共享编辑按连通性合并，不改动原方案',()=>{
  const base=allocate(emptyRoute(),59779)
  const legacy=allocate(allocate(base,97,1),61438,2,2)
  const map=combinedTree({route:legacy})
  assert.deepEqual(map.owners.get(59779),[0])
  assert.deepEqual(map.owners.get(97),[1])
  assert.deepEqual(map.owners.get(61438),[2])
  const variant=chooseEffect(map.trees.route2,42350,1)
  const split=combinedTree({route:variant,route2:map.trees.route2})
  assert.deepEqual(split.shared.ids,[59779])
  assert.deepEqual(split.owners.get(61438),[1,2])
  const unified=editShared(split,allocate(split.shared,42350,0,0))
  assert.deepEqual(combinedTree(unified).shared.ids,[59779,42350,61438])
  assert.equal(unified.route.choices[42350],0)
  assert.equal(split.trees.route.choices[42350],1)
  const removed=editShared(map,refund(map.shared,59779))
  assert.deepEqual(removed.route.ids,[])
  assert.deepEqual(removed.route2.ids,[])
  assert.deepEqual(legacy.weapons,{97:1,42350:2,61438:2})
})

test('共享路线规划与另存保留每组各自的支路和武器专精',()=>{
  const base=allocate(master,59779)
  const plan={...build(allocate(allocate(base,97),49122)),route2:allocate(base,11311),route3:base}
  const lib=library(plan)
  const result=planTree(lib,defaults,{points:1,shared:true,targets:[42350]})
  assert.equal(result.routes[0].stage.counts.total,3)
  assert.deepEqual(planTree(lib,defaults,{points:1,shared:true,action:'refund'}).routes,[])
  const saved=copyTreePlan(lib,result.routes[0].stage.route,0,'共享',true)
  const after=combinedTree(decode(encode(saved)).plans[1])
  assert.deepEqual(after.owners.get(42350),[0])
  assert.deepEqual(after.owners.get(97),[1])
  assert.deepEqual(after.owners.get(11311),[2])
  assert.deepEqual(after.owners.get(49122),[1])
  assert.equal(plan.route.ids.includes(42350),false)
})

test('离线同图显示各组连线，切组保留画布与撤销记录，剧情勾选实时重算',async t=>{
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#tree',runScripts:'outside-only'})
  const w=dom.window,d=w.document
  t.after(()=>w.close())
  const base=allocate(master,59779)
  const plan={...build(allocate(base,97)),route2:allocate(base,11311),route3:allocate(base,42350)}
  w.localStorage.setItem(storageKey,encode(library(plan)))
  const stored=()=>decode(w.localStorage.getItem(storageKey)).plans[0]
  const strokes=new Set()
  w.Path2D=class {moveTo(){} lineTo(){}}
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({
    measureText:()=>({width:50}),
    stroke(path){if(path)strokes.add(this.strokeStyle)}
  },{get:(o,k)=>o[k]??(()=>{})})
  w.requestAnimationFrame=f=>w.setTimeout(f,1)
  w.cancelAnimationFrame=i=>w.clearTimeout(i)
  w.eval(d.querySelector('script').textContent)
  const wait=async predicate=>{
    for(let i=0;i<150&&!predicate();i++)await new Promise(r=>setTimeout(r,20))
    assert.ok(predicate())
  }
  const btn=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label)
  await wait(()=>strokes.has('#56afff'))
  for(const color of ['#f6cf8b','#ff6954','#b3df41','#56afff'])assert.ok(strokes.has(color),color)
  assert.equal(d.querySelectorAll('canvas').length,1)
  const canvas=d.querySelector('canvas')
  assert.equal(d.querySelector('.treePoints strong').textContent,'18')
  assert.equal(d.querySelector('[aria-label="普通天赋预算"]'),null)
  const mode=i=>d.querySelector('[aria-label="武器组 '+i+' 天赋树"]')
  mode('Ⅱ').click()
  await wait(()=>stored().skills.mode===2)
  assert.equal(d.querySelector('canvas'),canvas)
  w.confirm=()=>true
  btn('清空专属').click()
  await wait(()=>!stored().route2.ids.includes(11311))
  assert.deepEqual(stored().route2.ids,base.ids)
  mode('Ⅲ').click()
  await wait(()=>stored().skills.mode===3)
  btn('撤销').click()
  await wait(()=>stored().route2.ids.includes(11311))
  assert.deepEqual(stored().route3.ids,plan.route3.ids)
  d.querySelector('a[href="#campaign"]').click()
  await wait(()=>d.querySelector('.questPoints input'))
  d.querySelector('.questPoints input').click()
  await wait(()=>stored().campaign?.crowbell===1)
  assert.match(d.querySelector('.campaign section:last-child').textContent,/已用 2 \/ 22/)
  btn('勾选全部剧情天赋').click()
  await wait(()=>stored().campaign?.doryani===1)
  assert.deepEqual(stored().campaign,quests)
  d.querySelector('a[href="#tree"]').click()
  await wait(()=>mode('Ⅰ'))
  assert.equal(mode('Ⅰ').querySelector('strong').textContent,'29 (30)')
  assert.equal(d.querySelector('.treePoints strong').textContent,'42')
})
