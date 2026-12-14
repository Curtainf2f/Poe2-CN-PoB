import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseItem} from '../src/parser.ts'

const data = key=>JSON.parse(readFileSync('data/'+key+'.json','utf8'))
const item = parseItem(readFileSync('src/gloves.txt','utf8'))
test('绳索袖带基底与实物分离，核对四条词缀',()=>{
  const [base]=data('bases')
  assert.equal(base.name,item.base)
  assert.equal(base.slot,item.category)
  assert.deepEqual(base.requirements,{level:5,str:6,int:6})
  assert.deepEqual(base.defences,{Armour:{min:13,max:13},EnergyShield:{min:6,max:6}})
  assert.equal(data('manifest').clientVersion,null)
  assert.deepEqual(data('report'),{matched:4,unmatched:[]})
  const mods=data('mods')
  assert.equal(new Set(mods.map(m=>m.id)).size,4)
  assert.equal(mods.length,item.mods.length)
  for(const {name,type,tags,tier,stats:[s]} of item.mods){
    const m=mods.find(m=>m.statId===s.statId)
    assert.deepEqual([m.name,m.type,m.tags,m.sampleTier,m.min,m.max,m.unit,m.baseId],
                     [name,type,tags,tier,s.min,s.max,s.unit,base.id])
    assert.ok(m.min<=s.value && s.value<=m.max)
  }
})

import {filterTiers,describe} from '../src/catalogRules.ts'
const tiers=data('tiers')
const [base]=data('bases')
test('逐级校验四组候选与实物，物等边界包含本级',()=>{
  assert.equal(new Set(tiers.map(t=>t.id)).size,29)
  assert.equal(tiers.length,29)
  assert.equal(new Set(tiers.map(t=>t.group)).size,4)
  for(const t of tiers){
    assert.equal(filterTiers([t],base,t.minLevel).available.length,1)
    assert.equal(filterTiers([t],base,t.minLevel-1).excluded.length,1)
  }
  const {available,excluded}=filterTiers(tiers,base,5)
  assert.equal(available.length,4)
  assert.equal(excluded.length,25)
  for(const m of data('mods')){
    const t=available.find(t=>t.id===m.id)
    assert.ok(t.sampleVerified)
    assert.equal(t.tier,m.sampleTier)
    assert.equal(describe(t.components[0]),m.description)
  }
  assert.equal(filterTiers(tiers,base,6).available.length,5)
  assert.equal(filterTiers(tiers,base,82).available.length,29)
})
test('保留排除原因与标签优先级，未收录基底不推断',()=>{
  const t={...tiers[0],rules:[{tag:'gloves',allowed:false},{tag:'armour',allowed:true}]}
  assert.deepEqual(filterTiers([t],{...base,id:'other'},NaN).excluded[0].reasons,
    ['当前基底未收录此词缀','排除标签 gloves','物等须为正整数'])
  assert.equal(filterTiers(tiers,{...base,tags:['default']},82).available.length,0)
  assert.equal(filterTiers(tiers,base,5.5).available.length,0)
})
test('同一词缀容纳多条属性和独立上下限',()=>{
  const sword={...tiers[0],components:[
    {template:'附加 {0} - {1} 物理伤害',values:[{min:1,max:2,step:1},{min:4,max:5,step:1}]},
    {template:'固定值 {0}',values:[{min:2.5,max:2.5,step:0.1}]}]}
  const {available}=filterTiers([sword],base,82)
  assert.equal(available.length,1)
  assert.deepEqual(available[0].components.map(describe),['附加 (1—2) - (4—5) 物理伤害','固定值 2.5'])
})
