import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {equip,restore} from '../src/equipment.ts'
import {parseItems} from '../src/parser.ts'

const items=parseItems(readFileSync('src/batch.txt','utf8'))
test('不兼容槽位、独立戒指和无效存档',()=>{
  const rings=[...items,{category:'戒指',base:'A'},{category:'戒指',base:'B'}]
  const gear=restore(rings,{左戒:7,右戒:8,手套:0,鞋子:999})
  assert.deepEqual(gear,{左戒:7,右戒:8})
  assert.deepEqual(equip(gear,rings,'左戒',0),gear)
  assert.deepEqual(equip(gear,rings,'左戒',8),{左戒:8})
})
test('离线界面穿戴、换手、替换、悬浮、保存、卸下与追加', async t=>{
  const page=readFileSync('装备解析器.html','utf8')
  async function open(saved){
    const dom=new JSDOM(page,{url:'https://local.test',runScripts:'outside-only'})
    const w=dom.window
    t.after(()=>w.close())
    if(saved) w.localStorage.setItem('pob.cn.plans.1',saved)
    w.eval(w.document.querySelector('script').textContent)
    await new Promise(r=>setTimeout(r,100))
    return w
  }
  let w=await open()
  const all=s=>[...w.document.querySelectorAll(s)]
  const wait=()=>new Promise(r=>setTimeout(r,35))
  async function click(name){
    const el=typeof name==='number'?all('.row')[name-1]:all('button').find(b=>b.textContent.trim()===name)
    assert.ok(el,name)
    el.click()
    await wait()
  }
  assert.equal(all('.inventory .row').length,0)
  await click('加载示例装备')
  assert.equal(all('.inventory .row').length,8)
  assert.equal(all('.summaryPanel')[0].open,false)
  all('.summaryPanel summary')[0].click()
  const total=key=>all('[data-stat="'+key+'"]')[0].textContent
  assert.equal(total('dexterity'),'0')
  const catalog=all('.catalog')[0]
  catalog.querySelector('summary').click()
  assert.ok(catalog.open)
  assert.match(catalog.textContent,/绳索袖带/)
  assert.match(catalog.textContent,/FourGlovesStrInt1/)
  assert.equal(all('.catalogMod').length,4)
  assert.equal(all('.catalogBlocked').length,25)
  all('.blockedTiers summary')[0].click()
  assert.match(all('.catalogBlocked')[0].textContent,/物等不足，需 6 级/)
  const level=all('.catalogFilters input')[0]
  const group=all('.catalogFilters select')[0]
  group.value='IncreasedLife'
  group.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.equal(all('.catalogMod').length,1)
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(level,'6')
  level.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait()
  assert.equal(all('.catalogMod').length,2)
  assert.match(all('.catalogMod')[1].textContent,/健康的/)
  catalog.querySelector('summary').click()
  const slot=i=>all('.slots button')[i].textContent
  assert.equal(all('.row').length,8)
  await click('装备 · 主手')
  await click('移至 · 副手')
  assert.match(slot(0),/空/)
  assert.match(slot(2),/#1 /)
  const saved=w.localStorage.getItem('pob.cn.plans.1')
  await click(7)
  const diff=(slot,key)=>all('[data-slot="'+slot+'"] [data-change="'+key+'"] td').map(td=>td.textContent)
  assert.deepEqual(diff('副手','dexterity'),['0','5','+5'])
  assert.deepEqual(diff('副手','mana_on_kill'),['3','0','-3'])
  assert.deepEqual(diff('主手','mana_on_kill'),[])
  assert.equal(w.localStorage.getItem('pob.cn.plans.1'),saved)
  await click('装备 · 主手')
  await click(4)
  await click('装备 · 胸甲')
  await click(5)
  assert.equal(all('.unchanged').length,1)
  await click('替换 · 胸甲')
  assert.match(slot(4),/#5 /)
  all('.row')[1].dispatchEvent(new w.MouseEvent('mouseover',{bubbles:true}))
  await wait()
  assert.match(all('article')[0].textContent,/赤红项链/)
  assert.equal(total('dexterity'),'+13')
  assert.equal(total('life_regeneration_per_second'),'0')
  w=await open(w.localStorage.getItem('pob.cn.plans.1'))
  assert.match(slot(4),/#5 /)
  assert.match(slot(0),/#7 /)
  assert.match(slot(2),/#1 /)
  assert.equal(total('dexterity'),'+13')
  for(let i=0;i<100&&!all('.removalPreview').length;i++)await wait()
  assert.match(slot(0),/%/)
  assert.match(slot(2),/%/)
  assert.match(all('.removalPreview')[0].textContent,/卸下副手.*综合评分.*输出.*生存.*跑图/)
  assert.equal(total('mana_on_kill'),'+3')
  await click('卸下 · 副手')
  assert.equal(total('mana_on_kill'),'0')
  assert.match(slot(2),/空/)
  assert.doesNotMatch(all('header')[0].textContent,/粘贴装备/)
  assert.equal(all('.libraryActions button')[0].textContent,'＋ 粘贴装备')
  function paste(target,text){
    const event=new w.Event('paste',{bubbles:true,cancelable:true})
    Object.defineProperty(event,'clipboardData',{value:{getData:()=>text}})
    target.dispatchEvent(event)
    return event.defaultPrevented
  }
  const raw='物品类别: 戒指\n稀有度: 普通\n测试戒指\n--------\n+10 敏捷'
  const before=w.localStorage.getItem('pob.cn.plans.1')
  assert.equal(paste(all('.findItem')[0],raw),false)
  assert.equal(paste(w.document,'普通文本'),false)
  assert.equal(paste(w.document,raw),true)
  await wait()
  assert.equal(all('.gearLibrary textarea')[0].value,raw)
  assert.equal(w.localStorage.getItem('pob.cn.plans.1'),before)
  await click('取消')
  await click('＋ 粘贴装备')
  await click('手套')
  await click('加入装备库 · 1 件')
  assert.deepEqual(diff('手套','fire_resistance'),['0%','9%','+9%'])
  await click('装备 · 手套')
  assert.deepEqual(diff('手套','fire_resistance'),['9%','0%','-9%'])
  assert.equal(total('armour'),'+38')
  assert.equal(total('fire_resistance'),'+9%')
  assert.match(slot(3),/#9 /)
  assert.match(slot(0),/#7 /)
  await click('＋ 粘贴装备')
  await click('批量示例')
  await click(2)
  await click('取消')
  assert.match(all('.row[aria-pressed=true]')[0].textContent,/#9\D/)
  await click('＋ 粘贴装备')
  await click('批量示例')
  await click(2)
  await click('加入装备库 · 7 件')
  assert.match(all('.row[aria-pressed=true]')[0].textContent,/#11\D/)
  const field=all('.findItem')[0]
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(field,'＃１　单手剑')
  field.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait()
  assert.equal(all('.inventory .row').length,1)
  field.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
  await wait()
  assert.match(all('.row[aria-pressed=true]')[0].textContent,/#1\D/)
  field.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
  await wait()
  assert.equal(field.value,'')
  assert.equal(all('.inventory .row').length,16)
  await click('评分与估价')
  await click('装备')
  await click('上锁')
  await click('装备评估')
  assert.equal(all('[aria-label="从装备库评估"]')[0].value,'0')
  await click('装备')
  assert.equal(paste(w.document,raw),true)
  await wait()
  all('.gearLibrary textarea')[0].dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}))
  await wait()
  assert.match(all('.row[aria-pressed=true]')[0].textContent,/#17\D/)
})

import {summarize} from '../src/totals.ts'
test('腰带固定护甲计入总值，防具局部护甲不重复相加',()=>{
  const gearItems=parseItems([
    ['护甲',83,17],['手套',24,11],['鞋子',41,19],['腰带',0,14]
  ].map(([category,panel,flat])=>[
    '物品类别: '+category,'稀有度: 魔法','测试装备','--------',
    panel?'护甲: '+panel:'','--------','{ 显式词缀 }','+'+flat+' 护甲'
  ].join('\n')).join('\n'))
  const gear={胸甲:0,手套:1,鞋子:2}
  assert.equal(summarize(gearItems,gear).totals.armour,148)
  assert.equal(summarize(gearItems,{...gear,腰带:3}).totals.armour,162)
})
test('样本全套装备只统计穿戴的那一件环锁甲，伤害与瓶内生命单独处理',()=>{
  const all=items.concat(parseItems(readFileSync('src/gloves.txt','utf8')))
  const gear={主手:0,副手:6,项链:1,鞋子:2,胸甲:3,生命药剂:5,手套:7}
  const {totals,excluded}=summarize(all,gear)
  assert.deepEqual(totals,{
    strength:0,dexterity:13,intelligence:0,maximum_life:11,maximum_mana:0,
    life_regeneration_per_second:2.5,armour:38,evasion:31,energy_shield:16,
    fire_resistance:9,cold_resistance:0,lightning_resistance:0,chaos_resistance:0,
    attack_speed_increased:6,movement_speed_increased:10,life_on_kill:6,mana_on_kill:3
  })
  assert.deepEqual(excluded.map(x=>x.code),['damage'])
  const {bonuses}=summarize(all,gear)
  assert.deepEqual([bonuses.get('物理荆棘下限'),bonuses.get('物理荆棘上限')],[1,3])
  assert.deepEqual(summarize(all,equip(gear,all,'胸甲',4)).totals,totals)
  assert.equal(summarize(all,equip(gear,all,'手套')).totals.armour,25)
})
test('保留未知属性、负抗性以及武器攻速来源',()=>{
  const sword=parseItems(items[6].raw+'\n火焰抗性 -5%\n攻击速度提高 12%\n未知效果')
  const {totals,excluded}=summarize(sword,{主手:0})
  assert.equal(totals.fire_resistance,-5)
  assert.equal(totals.attack_speed_increased,0)
  assert.equal(excluded.length,2)
  assert.equal(excluded[1].raw,'未知效果')
})

import {comparisons} from '../src/comparison.ts'
test('分别预览左右戒指，替换后另一枚保持不变',()=>{
  const rings=[3,8,5].map(n=>parseItems('物品类别: 戒指\n稀有度: 普通\n测试戒指\n--------\n{ 基底词缀 — 属性 }\n+'+n+' 敏捷')[0])
  const gear=Object.freeze({左戒:0,右戒:1})
  const [left,right]=comparisons(rings,gear,2)
  assert.deepEqual(left.changes,[{key:'dexterity',from:11,to:13,delta:2}])
  assert.deepEqual(right.changes,[{key:'dexterity',from:11,to:8,delta:-3}])
  assert.deepEqual(left.next,{左戒:2,右戒:1})
  assert.deepEqual(right.next,{左戒:0,右戒:2})
})
test('短剑换手覆盖、移至空槽、卸下与同值替换',()=>{
  const [remove,move]=comparisons(items,{主手:0,副手:6,胸甲:3},0)
  assert.deepEqual(move.next,{副手:0,胸甲:3})
  assert.deepEqual(move.changes,[{key:'dexterity',from:13,to:8,delta:-5}])
  assert.deepEqual(remove.changes,[{key:'mana_on_kill',from:3,to:0,delta:-3}])
  assert.deepEqual(comparisons(items,{主手:0},0)[1].changes,[])
  assert.deepEqual(comparisons(items,{胸甲:3},4)[0].changes,[])
})


test('羁绊与渎灵占位符保留原文并区分真正的未知属性',async()=>{
  const {summarize}=await import('../src/totals.ts')
  const raw='物品类别: 单手剑\n稀有度: 稀有\n测试\n短剑\n--------\n{ runeMods }\n羁绊： 你造成的感电强度提高 30%\n{ veiledMods }\nPrefix02\nSuffix01\n未知描述'
  const [item]=parseItems(raw)
  assert.equal(item.raw,raw)
  assert.deepEqual(summarize([item],{主手:0}).excluded.map(e=>e.code),['bonded','hiddenPrefix','hiddenSuffix','unknown'])
})
