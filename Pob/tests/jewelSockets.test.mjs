import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {parseItem} from '../src/parser.ts'
import {character} from '../src/character.ts'
import {equippedIds} from '../src/equipment.ts'
import {allocate,emptyRoute,refund} from '../src/passives.ts'
import {combinedTree,editShared,projectTree} from '../src/weaponTrees.ts'
import {copyPlan,decode,encode,merge,removeItems,sceneConditions,storageKey,trialLibrary} from '../src/plans.ts'
import {changeJewel,jewelPositions} from '../src/jewels.ts'
import {itemJewel} from '../src/jewelStats.ts'
import {jewelNotice,jewelTrial} from '../src/jewelTrade.ts'
import {tradeGains} from '../src/tradeGains.ts'
import {preferences} from '../src/rating.ts'
import {baseline} from '../src/assessment.ts'
import {calculate} from '../src/gearCalculations.ts'
import {jewelTarget,rateJewel} from '../src/jewelRating.ts'
import {captureComparison,replayComparison} from '../src/comparisonSnapshot.ts'

const ruby=parseItem(`物品类别: 珠宝
稀有度: 稀有
劲风精华
红玉
--------
物品等级: 80
--------
{ 前缀 "坚实的" (等阶: 1) }
护甲提高 17(16-20)%
{ 后缀 "近战" (等阶: 1) }
近战伤害提高 10(8-12)%
击退距离提高 10%
--------
被腐化`)
const jade=parseItem('物品类别: 珠宝\n稀有度: 魔法\n锐利翡翠\n--------\n近战伤害提高 7%')
const ring=parseItem('物品类别: 戒指\n稀有度: 普通\n铁戒指')
const one=11753,two=63132
function library(items=[ruby,jade],both=false){
  const route=allocate(emptyRoute(),one)
  const r=both?allocate(route,two):route
  return {items,plans:[{name:'测试',gear:{},route:r,route2:structuredClone(r)}],active:0}
}
function socket(lib,hole,i){
  const p=lib.plans[0]
  return {...lib,plans:[{...p,...changeJewel(p,lib.items,hole,i)},...lib.plans.slice(1)]}
}
const melee=(lib,mode=1)=>character(lib,0,mode).skillStats.get('近战伤害%')??0
const reload=lib=>decode(encode(lib))

test('装备库珠宝按实值共享，替换、拆卸、换孔、退点保留物品，不能在同一方案重复镶嵌',()=>{
  const l=library([ruby,jade,ring],true)
  for(const r of [l.plans[0].route,l.plans[0].route2])r.jewels[one]='计划留孔'
  const filled=reload(socket(l,one,0)),plan=filled.plans[0]
  assert.equal(JSON.parse(encode(filled)).version,10)
  assert.equal(itemJewel(ruby).values.get('护甲%'),17)
  assert.deepEqual(itemJewel(ruby).unknown,['击退距离提高 10%'])
  assert.deepEqual([...equippedIds(plan)],[0])
  assert.deepEqual(plan.route.jewels,plan.route2.jewels)
  assert.throws(()=>socket(filled,two,0),/已镶嵌/)
  assert.throws(()=>socket(l,one,2),/珠宝/)
  assert.throws(()=>socket(l,16878,0),/点亮/)
  const replaced=socket(filled,one,1)
  const empty=reload(socket(replaced,one))
  const moved=reload(socket(empty,two,1))
  assert.equal(empty.plans[0].route.jewels[one],'计划留孔')
  assert.equal(empty.items.length,3)
  assert.deepEqual(empty.plans[0].route.ids,l.plans[0].route.ids)
  assert.deepEqual([...jewelPositions(moved.plans[0].route)],[[1,two]])
  for(const mode of [1,2]){
    const delta=state=>melee(state,mode)-melee(l,mode)
    assert.deepEqual([filled,replaced,empty,moved].map(delta),[10,7,0,7])
  }
  const refunded={...plan,route:refund(plan.route,one),route2:refund(plan.route2,one)}
  const after=reload({...filled,plans:[refunded]})
  assert.equal(equippedIds(after.plans[0]).size,0)
  assert.equal(after.items[0].raw,ruby.raw)
  assert.equal(melee(socket(after,two,0)),melee(after)+10)
})

test('停用武器组 Ⅲ 后退孔再分配，重新启用不能恢复已拆下的珠宝',()=>{
  const l=library([ruby])
  const route=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),one)
  const p=l.plans[0]
  Object.assign(p,{route,route2:route,route3:route})
  Object.assign(p,changeJewel(p,l.items,one,0))
  Object.assign(p,projectTree(p,1,refund(p.route,50042)))
  const map=combinedTree(p)
  Object.assign(p,editShared(map,refund(map.shared,one)))
  assert.equal(equippedIds(p).size,0)
  const empty=combinedTree(p)
  Object.assign(p,editShared(empty,allocate(empty.shared,one)))
  Object.assign(p,projectTree(p,1,allocate(p.route,50042)))
  assert.deepEqual(reload(l).plans[0].route3.jewels,{})
  assert.equal(reload(socket(l,one,0)).plans[0].route3.jewels[one].item,0)
})

test('库内编号跟随方案复制、批量删除、合并、精简试算，锁定和删除保护适用于珠宝',()=>{
  const l=socket(socket(library([ring,ruby,{...jade,locked:true}],true),one,1),two,2)
  l.plans.push(copyPlan(l.plans[0],'副本'))
  const copy=socket(l,one)
  assert.equal(copy.plans[1].route.jewels[one].item,1)
  const compact=trialLibrary(l)
  assert.equal(compact.items.length,2)
  assert.equal(melee(compact),melee(l))
  const merged=reload(merge(library([jade]),l))
  assert.equal(merged.items.length,3)
  assert.deepEqual([...jewelPositions(merged.plans[1].route)],[[2,one],[0,two]])
  assert.equal(merged.items[0].locked,true)
  const shifted=reload(removeItems(merged,new Set([0,1])))
  assert.equal(shifted.items.length,2)
  for(const p of shifted.plans.slice(1))assert.equal(p.route2.jewels[one].item,1)
  const removed=reload(removeItems(shifted,new Set([1])))
  for(const p of removed.plans.slice(1)){
    assert.deepEqual(p.route.jewels,{[two]:{item:0}})
    assert.deepEqual(p.route.jewels,p.route2.jewels)
    assert.ok(p.route.ids.includes(one))
  }
})

test('旧版计入珠宝自动入库，共享同一原文，保留同款多颗和普通备注，重开不会重复入库',()=>{
  const l=library([],true)
  const note='计入珠宝｜劲风精华（红玉，30 崇高石）｜护甲提高 17%｜近战伤害提高 10%'
  for(const r of [l.plans[0].route,l.plans[0].route2])r.jewels={[one]:note,[two]:note}
  l.plans.push(copyPlan(l.plans[0],'副本'))
  const migrated=reload(l)
  assert.equal(migrated.items.length,2)
  assert.equal(migrated.items[0].raw,note)
  assert.equal(encode(reload(migrated)),encode(migrated))
  assert.equal(melee(migrated),melee(l))
  assert.equal(melee(socket(migrated,one)),melee(l)-10)
  const ordinary=library([])
  ordinary.plans[0].route.jewels[one]='近战伤害提高 20%'
  assert.equal(reload(ordinary).items.length,0)
  assert.equal(melee(reload(ordinary)),melee(library([])))
})

test('无效编号、装备种类、重复镶嵌与伪装的旧版本不可载入',()=>{
  const l=socket(library([ruby,ring],true),one,0)
  for(const wrong of [-1,1,2,0.5,'0',null]){
    const file=JSON.parse(encode(l))
    file.plans[0].route.jewels[one]={item:wrong}
    assert.throws(()=>decode(JSON.stringify(file)))
  }
  const file=JSON.parse(encode(l))
  file.version=9
  assert.throws(()=>decode(JSON.stringify(file)))
  file.version=10
  delete file.plans[0].route2.jewels[one]
  assert.throws(()=>decode(JSON.stringify(file)),/共享同一颗/)
  file.plans[0].route2.jewels[one]={item:0}
  file.plans[0].route.jewels[two]={item:0}
  assert.throws(()=>decode(JSON.stringify(file)))
})

test('市集替换库内珠宝扣除原有词条，同款不重复加成',()=>{
  const l=decode(readFileSync('examples/双持测试.json','utf8'))
  const p=l.plans[l.active]
  p.route=allocate(emptyRoute(),one)
  delete p.route2
  Object.assign(p,changeJewel(p,l.items,one,l.items.push(ruby)-1))
  const {start}=tradeGains(l,'左戒',{})
  assert.match(jewelNotice(start),/替换「劲风精华」/)
  assert.equal(jewelTrial(start,preferences(l.weights))(itemJewel(ruby).values).rating.score,0)
})

const life=n=>parseItem('物品类别: 珠宝\n稀有度: 魔法\n生命红玉'+n+'\n--------\n生命上限提高 '+n+'%')
const start=l=>baseline(l.items,l.plans[l.active],sceneConditions(l),undefined,0,undefined,undefined,'cycles',l)

test('按指定孔比较镶嵌、替换和拆卸，评分随真实生命变化，试算不修改天赋、装备或存档',()=>{
  const l=library([life(10),life(20),life(20)],true)
  const opts=preferences({dps:0,defence:100,travel:0})
  const filled=socket(l,two,1),a=start(l),b=start(filled)
  const before=encode(filled)
  const first=rateJewel(a,opts,two,1)
  const empty=rateJewel(b,opts,one,0),replace=rateJewel(b,opts,two,0),remove=rateJewel(b,opts,two)
  assert.equal(jewelTarget(b.before.route,0).id,one)
  assert.equal(jewelTarget(b.before.route,0,two).id,two)
  assert.equal(jewelTarget(b.before.route,1,one).id,two)
  assert.equal(jewelTarget(b.before.route,1).item,undefined)
  assert.deepEqual([empty,replace,remove].map(x=>x.summary.action),['镶嵌','替换','拆卸'])
  assert.ok(empty.summary.rating.score>0&&replace.summary.rating.score<0&&remove.summary.rating.score<replace.summary.rating.score)
  assert.equal(rateJewel(b,opts,two,2).summary.rating.score,0)
  assert.ok(Math.abs((100+first.summary.rating.score)*(100+remove.summary.rating.score)-10000)<1e-6)
  for(const [trial,hole,i] of [[empty,one,0],[replace,two,0],[remove,two]]){
    const actual=character(socket(filled,hole,i))
    assert.deepEqual(trial.result.after.rows,actual.rows)
    assert.deepEqual(trial.result.after.route.ids,b.before.route.ids)
    assert.deepEqual(trial.result.after.route.jewels,actual.route.jewels)
    assert.equal(trial.summary.rating.score,trial.summary.rating.defence)
  }
  assert.throws(()=>rateJewel(b,opts,one,1),/已镶嵌/)
  assert.equal(encode(filled),before)
  const none={...l,plans:[{name:'无孔',gear:{}}]}
  const simulated=rateJewel(start(none),opts,undefined,1)
  assert.equal(simulated.summary.action,'空孔试算')
  assert.ok(simulated.summary.rating.score>0)
  assert.deepEqual(simulated.result.after.route.jewels,{})
})

test('珠宝输出沿用刷图和首领权重，替换扣除旧珠宝并提示未计入词条',()=>{
  const l=decode(readFileSync('examples/双持测试.json','utf8'))
  const p=l.plans[l.active]
  p.route=allocate(allocate(emptyRoute(),one),two)
  delete p.route2
  // A bigger gap than 10% → 7% avoids identical rounded hits on the low-level boss.
  const old=l.items.push(ruby)-1,id=l.items.push(parseItem(jade.raw.replace('7%','5%')))-1
  Object.assign(p,changeJewel(p,l.items,two,old))
  const base=start(l),opts=preferences({dps:100,defence:0,travel:0,mappingShare:25})
  const swap=rateJewel(base,opts,two,id)
  const {rating,unknown}=swap.summary,{mapping,boss}=rating.scenes
  assert.deepEqual(unknown,['击退距离提高 10%'])
  assert.ok(mapping<0&&boss<0)
  assert.ok(Math.abs(rating.score-(mapping*.25+boss*.75))<1e-8)
  const next={...l,plans:[{...p,...changeJewel(p,l.items,two,id)}],active:0}
  assert.equal(swap.result.damage.to,start(next).dps)
  assert.ok(rateJewel(base,opts,one,id).summary.rating.score>0)
})

test('试算线程精简装备库后仍按原孔位评分，可重放相同的替换和拆卸',()=>{
  const l=reload(socket(library([ring,life(10),life(20)],true),two,2))
  const opts=preferences(l.weights),base=start(l)
  const input={library:trialLibrary(l),c:sceneConditions(l),choice:0,opts}
  assert.equal(input.library.items.length,1)
  const remove=rateJewel(base,opts,two).summary,swap=rateJewel(base,opts,two,1).summary
  assert.deepEqual(structuredClone(calculate('removals',input)).jewels.get(two),remove)
  assert.deepEqual(calculate('jewel',structuredClone({...input,hole:two,item:l.items[1]})),swap)
  for(const [i,score] of [[1,swap],[2,remove]]){
    const snapshot=captureComparison('替换测试',l,l.items[i],undefined,two)
    const replay=replayComparison(JSON.parse(JSON.stringify(snapshot)))
    assert.equal(replay.slot,'珠宝孔 #'+two+' · '+score.action)
    assert.equal(replay.score,score.rating.score)
  }
})

test('珠宝攻速词条修正同时作用于新旧珠宝，保留原始分项和面板',()=>{
  const speed=n=>parseItem('物品类别: 珠宝\n稀有度: 魔法\n迅捷红玉\n--------\n攻击速度提高 '+n+'%')
  const l=socket(library([speed(2),speed(4)]),one,0)
  const opts=preferences({dps:0,defence:0,travel:100,walk:0,dash:100})
  for(const item of [1,undefined]){
    const normal=rateJewel(start(l),opts,one,item).summary.rating
    const adjusted=rateJewel(start(l),{...opts,attackSpeedAffix:0},one,item).summary.rating
    assert.ok(item==null?normal.score<0:normal.score>0)
    assert.equal(adjusted.score,0)
    assert.equal(adjusted.travel,normal.travel)
    assert.equal(adjusted.affixAdjustment,-normal.score)
  }
})

function offline(t,lib){
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,el=s=>d.querySelector(s)
  w.localStorage.setItem(storageKey,encode(lib))
  const read=()=>decode(w.localStorage.getItem(storageKey))
  const index=()=>read().plans[0].route.jewels[one]?.item
  const button=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label&&!b.disabled)
  async function wait(check){
    for(let i=0;i<250;i++){
      if(check())return
      await new Promise(r=>setTimeout(r,20))
    }
    assert.fail(String(check)+' '+el('.jewelBox')?.textContent)
  }
  async function click(label){
    await wait(()=>button(label))
    button(label).click()
  }
  w.eval(el('script').textContent)
  return {w,d,el,read,index,click,wait}
}

test('离线页面从装备库粘贴镶嵌，定位孔位拆卸、撤销、重做、重新镶嵌和替换',async t=>{
  const {w,d,el,read,index,click,wait}=offline(t,library([]))
  await click('＋ 粘贴装备')
  await wait(()=>el('textarea'))
  const input=el('textarea')
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(input,ruby.raw+'\n'+jade.raw)
  input.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait(()=>el('.jewelScore[data-action="镶嵌"] .sceneGains'))
  assert.match(el('.jewelScore').textContent,/输出未计分.*部分评分/)
  await click('加入装备库 · 2 件')
  await wait(()=>el('.jewelScore[data-action="镶嵌"]'))
  await click('镶嵌珠宝')
  await wait(()=>index()===0&&el('.wornBadge')&&el('.equippedJewels strong'))
  assert.match(el('.appliedJewel').textContent,/已镶嵌.*综合评分/)
  assert.match(el('.wornBadge').textContent,/已镶嵌/)
  await click('定位珠宝孔')
  await wait(()=>el('.inspector .jewelBox'))
  assert.match(el('.jewelBox').textContent,/劲风精华.*未计入.*击退距离/)
  await wait(()=>el('.jewelScore[data-action="拆卸"]'))
  await click('拆卸珠宝')
  await wait(()=>index()==null)
  assert.match(el('.appliedJewel').textContent,/已拆卸/)
  assert.equal(read().items.length,2)
  await click('撤销')
  await wait(()=>index()===0)
  await click('重做')
  await wait(()=>index()==null)
  await click('珠宝')
  await wait(()=>el('[data-node="11753"]'))
  el('[data-node="11753"]').click()
  await click('镶嵌珠宝')
  await wait(()=>index()===0)
  const choice=el('[aria-label="装备库珠宝"]')
  choice.value='1'
  choice.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>el('.jewelScore[data-action="替换"]')&&el('.jewelScore[data-action="拆卸"]'))
  await click('替换珠宝')
  await wait(()=>index()===1)
  assert.match(el('.appliedJewel').textContent,/已替换/)
  await click('装备')
  await wait(()=>el('.equippedJewels'))
  assert.match(el('.equippedJewels').textContent,/锐利翡翠/)
  await click('批量删除')
  await wait(()=>el('.row input'))
  assert.deepEqual([...d.querySelectorAll('.row input')].map(i=>i.disabled),[false,true])
})

test('装备评分页切换目标孔、替换、拆卸、粘贴入库，预览与实际操作分离',async t=>{
  const {el,w,read,click,wait}=offline(t,socket(library([life(10),life(20)],true),two,1))
  const change=(label,value)=>{
    const select=el('[aria-label="'+label+'"]')
    select.value=String(value)
    select.dispatchEvent(new w.Event('change',{bubbles:true}))
  }
  await wait(()=>el('.jewelScore[data-action="镶嵌"] .gain'))
  change('目标珠宝孔',two)
  await wait(()=>el('.jewelScore[data-action="替换"] strong .loss'))
  const expected=el('.jewelScore strong .loss').textContent
  await click('装备评分')
  await wait(()=>el('.totalScore .loss'))
  assert.equal(el('.totalScore .loss').textContent,expected)
  assert.equal(el('[aria-label="评估珠宝孔"]').value,String(two))
  change('评估珠宝孔',one)
  await wait(()=>el('.totalScore .gain'))
  assert.equal(read().plans[0].route.jewels[two].item,1)
  assert.equal(read().plans[0].route.jewels[one],undefined)
  change('评估珠宝孔',two)
  await click('替换珠宝')
  await wait(()=>read().plans[0].route.jewels[two].item===0&&el('.appliedJewel'))
  assert.match(el('.totalScore').textContent,/拆卸后/)
  assert.equal(el('.appliedJewel .loss').textContent,expected)
  await click('拆卸珠宝')
  await wait(()=>!read().plans[0].route.jewels[two]&&el('.totalScore .gain'))
  assert.equal(read().items.length,2)
  const input=el('[aria-label="粘贴装备原文"]')
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(input,life(15).raw)
  input.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait(()=>el('.ratingHero').textContent.includes('入库并镶嵌珠宝'))
  assert.equal(read().items.length,2)
  await click('入库并镶嵌珠宝')
  await wait(()=>read().items.length===3)
  assert.equal(read().plans[0].route.jewels[one].item,2)
})
