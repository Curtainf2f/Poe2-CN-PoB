import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {tree,roles,resolve,node,readRoute,emptyRoute,allocate,refund,changeAsc,paths,
  chooseEffect,counts,bonuses,profession} from '../src/passives.ts'
import {encode,decode,merge,removeItem,storageKey} from '../src/plans.ts'

test('离线图所有连接可逆，所有实节点连通，职业替换和升华起点可解析',()=>{
  const roots=new Set()
  const ascendancies=new Set()
  assert.equal(roles.length,10)
  for(const role of roles){
    const r=emptyRoute(role.id)
    roots.add(role.start)
    assert.equal(resolve(r,role.start).name,role.name)
    for(const asc of role.asc){
      const a=changeAsc(r,asc.id)
      assert.equal(profession(a).asc.name,asc.name)
      assert.equal(resolve(a,asc.start).name,asc.name)
      const p=paths(a,0,true)
      assert.equal(p.distance.get(asc.start),0)
      assert.ok(p.distance.size>3)
      roots.add(asc.start);ascendancies.add(asc.id)
      for(const [id] of p.distance){
        if(id!==asc.start)assert.doesNotThrow(()=>readRoute(allocate(a,id)))
      }
    }
  }
  assert.equal(ascendancies.size,27)
  assert.equal(roots.size,32)
  for(const id of roots){
    const n=node(id)
    for(const k of n.links){
      assert.ok(node(k).links.includes(id))
      assert.equal(node(k).branch,n.branch)
      roots.add(k)
    }
  }
  assert.equal(roots.size,tree.size)
  assert.equal(tree.size,4960)
  assert.equal(resolve(emptyRoute('Duelist'),59915).name,'攻击伤害')
  assert.equal(resolve(emptyRoute('Mercenary'),59915).name,'投射物伤害')
  assert.equal(node(32349).name,'巨人之血')
})

test('决斗者两条五点路线，复合属性分开计算，条件效果保留原文',()=>{
  const r=emptyRoute()
  const defence=allocate(r,56910)
  assert.deepEqual(defence.ids,[59779,97,52442,34061,56910])
  assert.equal(paths(defence,0).distance.get(44605),3)
  assert.deepEqual(Object.fromEntries(bonuses(defence,0).totals),
    {护甲:10,闪避值:8,'攻击速度%':6,'护甲%':27,'闪避值%':12,'格挡率%':10,力量:5,敏捷:5})
  const offence=allocate(allocate(r,59915),44605)
  assert.equal(counts(offence).shared,5)
  assert.equal(bonuses(offence,0).totals.get('攻击伤害%'),35)
  assert.equal(bonuses(offence,0).extra[0].id,44605)
  assert.equal(r.ids.length,0)
})

test('多源寻路不穿越其他职业起点，拆环后保留替代连接，退回断开分支',()=>{
  const base=emptyRoute()
  assert.throws(()=>allocate(base,47175))
  assert.equal(paths(base,0).distance.has(47175),false)
  const ring=allocate(allocate(allocate(base,59915),59779),97)
  assert.deepEqual(refund(ring,59779).ids,[59915,97])
  assert.deepEqual(refund(refund(ring,59779),59915).ids,[])
  const far=allocate(base,32349,0,1)
  assert.equal(counts(far).total,18)
  assert.equal(bonuses(far,0).totals.get('敏捷'),80)
  const changed=chooseEffect(far,42350,2)
  assert.equal(bonuses(changed,0).totals.get('敏捷'),75)
  assert.equal(bonuses(changed,0).totals.get('智慧'),5)
  assert.deepEqual(refund(changed,42350).ids,[59779])
  assert.deepEqual(refund(changed,42350).choices,{})
})

test('武器组只沿共享和本组寻路，统计取较多的一组',()=>{
  const base=allocate(emptyRoute(),59779)
  const first=allocate(base,97,1)
  assert.equal(paths(first,2).distance.has(97),false)
  assert.equal(paths(first,0).distance.has(97),false)
  const both=allocate(first,61438,2,2)
  assert.deepEqual(counts(both),{shared:1,first:1,second:2,total:3,asc:0,granted:0,sockets:0})
  assert.equal(bonuses(both,1).totals.get('攻击速度%'),3)
  assert.equal(bonuses(both,2).totals.get('攻击速度%'),undefined)
  assert.equal(bonuses(both,2).totals.get('智慧'),10)
  assert.equal(bonuses(both,0).totals.get('智慧'),undefined)
  assert.deepEqual(readRoute(both),both)
  assert.deepEqual(refund(both,59779).ids,[])
  assert.throws(()=>readRoute({...both,weapons:{97:1,42350:2}}))
})

test('升华独立计点，互斥子节点、选项分支与特殊前置',()=>{
  const start=changeAsc(emptyRoute(),'Duelist1')
  assert.throws(()=>allocate(emptyRoute(),635))
  const asc=allocate(start,635,2,0,19007)
  assert.equal(counts(asc).asc,2)
  assert.deepEqual(asc.weapons,{})
  assert.throws(()=>allocate(asc,40578))
  const picked=allocate(asc,52449)
  const swapped=chooseEffect(picked,635,19993)
  assert.deepEqual(swapped.ids,asc.ids)
  assert.doesNotThrow(()=>allocate(swapped,40578))
  const exclusive=allocate(start,37)
  assert.equal(counts(exclusive).asc,4)
  assert.throws(()=>allocate(exclusive,1718))
  assert.throws(()=>readRoute({...exclusive,ids:[...exclusive.ids,1718]}))
  const advanced=allocate(exclusive,34463)
  assert.equal(counts(advanced).granted,1)
  assert.equal(counts(advanced).total,0)
  assert.deepEqual(changeAsc(allocate(advanced,59779),'Duelist2').ids,[59779])
  const oracle=changeAsc(emptyRoute('Druid'),'Druid1')
  const locked=[...tree.values()].find(n=>n.requires?.includes(5571))
  assert.throws(()=>allocate(oracle,locked.id))
  const oracleOpen=allocate(oracle,5571)
  const oracleNode=[...tree.values()].find(n=>n.requires?.includes(5571)&&paths(oracleOpen,0).distance.has(n.id))
  const allocated=allocate(oracleOpen,oracleNode.id)
  assert.ok(!refund(allocated,5571).ids.includes(oracleNode.id))
})

test('混合存档 v3 兼容旧装备与模拟副本，珠宝备注、删除和合并可往返',()=>{
  const original=decode(readFileSync('examples/手套对比示例.json','utf8'))
  const r=allocate(emptyRoute(),11753)
  r.jewels[11753]='火抗 / 攻速'
  const state={...original,plans:[{...original.plans[0],route:r},original.plans[1]]}
  const file=encode(state)
  assert.equal(JSON.parse(file).version,3)
  assert.deepEqual(decode(file),state)
  const merged=merge(original,decode(file))
  assert.equal(merged.items.length,2)
  assert.deepEqual(merged.plans[2].route,r)
  assert.deepEqual(removeItem(merged,0).plans[2].route,r)
  const refundAll=refund(r,r.ids[0])
  assert.deepEqual(refundAll.jewels,{})
  for(const broken of [{version:'future'},{ids:[32349]},{ids:[59915,59915]},{ids:[-1]},
    {role:'??'},{asc:'Druid1'},{budget:0},{choices:{59779:2}},{jewels:{59779:'bad'}}]){
    const data=JSON.parse(file)
    Object.assign(data.plans[0].route,broken)
    assert.throws(()=>decode(JSON.stringify(data)))
  }
})

test('离线界面搜索与分配、撤销、复制方案、刷新恢复',async t=>{
  const open=async saved=>{
    const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
    const w=dom.window,d=w.document
    t.after(()=>w.close())
    const wait=()=>new Promise(r=>setTimeout(r,75))
    if(saved)w.localStorage.setItem(storageKey,saved)
    w.eval(d.querySelector('script').textContent)
    await new Promise(r=>setTimeout(r,220))
    async function click(label){
      const b=label.startsWith('[')?d.querySelector(label):[...d.querySelectorAll('button')].find(b=>b.textContent===label)
      assert.ok(b&&!b.disabled,label)
      b.click()
      await wait()
    }
    const read=()=>w.localStorage.getItem(storageKey)
    const current=()=>{const lib=decode(read());return lib.plans[lib.active].route}
    await click('天赋树')
    return {w,d,wait,click,read,current}
  }
  const {w,d,wait,click,read,current}=await open()
  const input=d.querySelector('input[aria-label=搜索天赋]')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(input,'巨人之血')
  input.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait()
  await click('[data-node="32349"]')
  assert.equal(current(),undefined)
  await click('敏捷')
  await click('点亮路线 · +18 点')
  assert.equal(current().choices[42350],1)
  await click('撤销')
  assert.equal(current().ids.length,0)
  await click('重做')
  await click('复制')
  await click('保存')
  await click('已点亮')
  await click('[data-node="59779"]')
  await click('退回 18 个节点')
  assert.deepEqual(current().ids,[])
  assert.equal(decode(read()).plans[0].route.ids.length,18)
  const after=await open(read())
  assert.deepEqual(after.current().ids,[])
  assert.equal(decode(after.read()).plans[0].route.choices[42350],1)
})
