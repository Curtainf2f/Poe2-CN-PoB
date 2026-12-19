import test from 'node:test'
import assert from 'node:assert/strict'
import {readCandidate} from '../src/rating.ts'
import {projectListing} from '../src/tradePotential.ts'
import {rankItems} from '../src/itemTrade.ts'

function listing(part='鞋子',mods='',quality=10){
  const raw=['物品类别: '+part,'稀有度: 稀有','兽语 行靴','沙誓鞋履','--------','品质: +'+quality+'%',
    part==='战弩'?'物理伤害: 110-220':'能量护盾: 110','物品等级: 81','{ 显式词缀 }','移动速度提高 30%',mods].join('\n')
  return {item:readCandidate(raw),price:'30 崇高石'}
}

test('装备同分按完整报价排序，分数价格和千分位可比较，未知价格排最后',()=>{
  const rows=['','1,000 崇高石','2 崇高石','3/2 崇高石','1×崇高石'].map(price=>({...listing(),price}))
  assert.deepEqual(rankItems('鞋子',rows).map(r=>r.listing.price),['1×崇高石','3/2 崇高石','2 崇高石','1,000 崇高石',''])
})

test('满品质补孔只改变预测副本，鞋子仍只计指定属性',()=>{
  const l=listing(),before=structuredClone(l)
  const [row]=rankItems('鞋子',[l],{})
  assert.equal(row.projection.item.defences.能量护盾,120)
  assert.equal(row.itemScore,160.5)
  assert.equal(rankItems('鞋子',[l])[0].itemScore,120)
  assert.equal(rankItems('鞋子',[l],{rune:'冰川'})[0].itemScore,142)
  assert.ok(rankItems('鞋子',[l],{level:10})[0].itemScore<160.5)
  assert.deepEqual(l,before)
})
test('腐化不加工，已有符文和超上限品质保留，未知孔位不叠加',()=>{
  const l=listing('鞋子','--------\n已腐化')
  assert.equal(projectListing(l,{}).item,l.item)
  const filled=listing('鞋子','{ 符文 }\n冰霜抗性 +18%',24)
  const p=projectListing(filled,{})
  assert.equal(p.item.quality,24)
  assert.equal(p.item.mods.length,filled.item.mods.length)
  assert.equal(projectListing({...listing(),unknownSockets:true},{}).item.mods.length,listing().item.mods.length)
  for(const occupied of [0,1,2,3]){
    const chest=projectListing({...listing('胸甲'),occupied},{})
    assert.equal(chest.item.mods.filter(m=>m.type==='rune').length,Math.max(0,2-occupied))
  }
})
test('战弩按两个钢铁符文和品质折算，已有局部物理提高与符文相加',()=>{
  const weapon=listing('战弩','物理伤害提高 100%')
  assert.equal(projectListing(weapon,{}).item.damage.物理.min,144)
  assert.equal(projectListing(listing('战弩'),{}).item.damage.物理.min,168)
})
