import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseItem} from '../src/parser.ts'
import {summarize} from '../src/totals.ts'
test('分享装备的魔力药剂与未分前后缀的显式属性',()=>{
  const flask=parseItem('物品类别: 魔力药剂\n2 秒内回复 50 魔力\n目前有 40 充能次数')
  assert.deepEqual(flask.flask,{seconds:2,mana:50,charges:40})
  const helm=parseItem('物品类别: 头盔\n{ 显式词缀 }\n+10 魔力上限')
  assert.equal(summarize([helm],{头盔:0}).totals.maximum_mana,10)
})
const raw = readFileSync(new URL('../src/gloves.txt',import.meta.url),'utf8')
const item = parseItem(raw)
test('手套基础信息与防御',()=>{
  assert.deepEqual([item.category,item.rarity,item.name,item.base,item.requiredLevel,item.itemLevel],
    ['手套','稀有','暴风 灵掌','绳索袖带',5,5])
  assert.deepEqual(item.defences,{护甲:13,能量护盾:6})
  assert.deepEqual(item.unmatched,[])
  assert.equal(item.raw,raw)
})
test('四条词缀及范围',()=>{
  assert.deepEqual(item.mods.map(m=>{
    const s=m.stats[0]
    return [m.type,m.name,m.tier,m.tags.join(),s.statId,s.value,s.min,s.max,s.unit]
  }),[
    ['prefix','健壮的',9,'生命','maximum_life',11,10,19,'flat'],
    ['suffix','成功之',8,'生命','life_on_kill',6,4,6,'flat'],
    ['suffix','技巧之',4,'攻击,速度','attack_speed_increased',6,5,7,'percent'],
    ['suffix','幼龙之',8,'元素,火焰,抗性','fire_resistance',9,6,10,'percent']
  ])
})
test('换行与冒号',()=>{
  for(const sep of ['\r\n','\r','\n']){
    const other=parseItem(raw.replace(/\r?\n/g,sep).replaceAll(':','：'))
    assert.equal(other.itemLevel,5)
    assert.equal(other.mods[3].tier,8)
  }
})
test('复合词缀保留未知行，分隔后不再归入词缀',()=>{
  const other=parseItem(raw+'\n未知 1 到 3\n+5 力量\n--------\n已腐化')
  const stats=other.mods[3].stats
  assert.deepEqual(stats[1],{raw:'未知 1 到 3',statId:null})
  assert.equal(stats[2].value,5)
  assert.equal(stats[2].min,null)
  assert.deepEqual(other.unmatched,['已腐化'])
})
test('缺少字段不猜等阶',()=>{
  const other=parseItem('{ 后缀属性 "测试" }\n火焰抗性 +9%')
  assert.equal(other.mods[0].tier,null)
  assert.equal(other.itemLevel,null)
  assert.equal(other.mods[0].stats[0].value,9)
})

import {parseItems} from '../src/parser.ts'
const batch = readFileSync(new URL('../src/batch.txt',import.meta.url),'utf8')
const items = parseItems(batch)
test('连续粘贴、重复装备与 Markdown 转义',()=>{
  assert.deepEqual(items.map(i=>i.base),['短剑','赤红项链','磨损便鞋','环锁甲','环锁甲','次级生命药剂','短剑'])
  const escaped = batch.trim().split(/\r?\n/).map(l=>l ? l.replace(/^----/,'\\----')+'\\':'').join('\r\n')
  const parsed = parseItems(escaped)
  assert.equal(parsed.map(i=>i.raw).join(''),escaped)
  assert.deepEqual(parsed.map(i=>i.base),items.map(i=>i.base))
  for(const i of [...items,...parsed]){
    assert.deepEqual(i.unmatched,[])
    assert.ok(i.mods.every(m=>m.stats.length && m.stats.every(s=>s.statId)))
  }
})
test('短剑面板与附加伤害分别保存',()=>{
  const sword=items[0]
  assert.equal(sword.name,'闪烁的 吸收之 短剑')
  assert.deepEqual(sword.physicalDamage,{min:7,max:14,augmented:true})
  assert.equal(sword.criticalChance,5)
  assert.equal(sword.attacksPerSecond,1.55)
  const s=sword.mods[0].stats[0]
  assert.deepEqual(s.low,{value:1,min:1,max:2})
  assert.deepEqual(s.high,{value:5,min:4,max:5})
  assert.equal(sword.mods[1].stats[0].statId,'mana_on_kill')
  assert.deepEqual(items[6].skills,['招架'])
  assert.equal(items[6].physicalDamage.augmented,false)
})
test('项链基底、固定移速与荆棘',()=>{
  const implicit=items[1].mods[0]
  assert.equal(implicit.type,'implicit')
  assert.equal(implicit.tier,null)
  assert.equal(implicit.stats[0].value,2.5)
  assert.equal(items[2].mods[0].stats[0].value,10)
  assert.equal(items[2].mods[0].stats[0].min,null)
  assert.equal(items[3].mods[0].stats[0].statId,'physical_thorns_damage')
  assert.equal(items[4].mods[1].stats[0].value,8)
})
test('药剂回复、充能及说明',()=>{
  const {description,...values}=items[5].flask
  assert.match(description,/水井/)
  assert.deepEqual(values,{seconds:3,life:50,capacity:60,cost:10,charges:20})
})
