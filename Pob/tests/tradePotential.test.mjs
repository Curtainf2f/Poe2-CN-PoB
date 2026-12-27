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

test('换符文先扣原抗性，保留同类显式词条。腐化只用已有孔，品质与原文不变',()=>{
  const l=listing('鞋子','{ 符文 }\n冰霜抗性 +18%\n{ 显式词缀 }\n冰霜抗性 +38%\n--------\n已腐化')
  const before=structuredClone(l),opts={rune:'身躯',replaceRunes:true}
  const x=projectListing(l,opts)
  assert.equal(x.item.quality,10)
  assert.equal(x.item.defences.能量护盾,110)
  assert.deepEqual(x.item.mods.flatMap(m=>m.stats).filter(s=>s.statId==='cold_resistance').map(s=>s.value),[38])
  assert.deepEqual(x.item.mods.filter(m=>m.type==='rune').map(m=>m.stats[0].value),[90])
  assert.match(x.note,/覆盖原镶嵌 × 1/)
  assert.deepEqual(l,before)
  const empty=listing('胸甲','--------\n已腐化')
  assert.equal(projectListing(empty,opts).item,empty.item)
  assert.equal(projectListing({...empty,socketCount:1},opts).item.mods.filter(m=>m.type==='rune').length,1)
  const merged=listing('鞋子','{ 符文 }\n+150 生命上限\n--------\n已腐化')
  const swap=projectListing({...merged,occupied:2,socketCount:2},{rune:'冰川',replaceRunes:true})
  assert.deepEqual(swap.item.mods.filter(m=>m.type==='rune').map(m=>m.stats[0].value),[22,22])
})

test('非腐化防具可同时补品质和换符文，未知孔、绑定、无法核对的局部防御与镜像不覆盖',()=>{
  const opts={rune:'身躯',replaceRunes:true}
  const l=listing('头盔','{ 符文 }\n+12 力量')
  const p=projectListing(l,opts)
  assert.equal(p.item.quality,20)
  assert.equal(p.item.defences.能量护盾,120)
  assert.deepEqual(p.item.mods.filter(m=>m.type==='rune').map(m=>m.stats[0].value),[90])
  for(const x of [{...l,unknownSockets:true},listing('鞋子','{ 符文 }\n护甲、闪避和能量护盾提高 18%'),
    listing('鞋子','{ 符文 }\n+12 力量\n插槽绑定'),listing('鞋子','{ 符文 }\n+12 力量\n--------\n已镜像')]){
    assert.deepEqual(projectListing(x,opts).item.mods,x.item.mods)
  }
})

test('换下两枚合并的钢铁符文，先回算挂牌闪避值，不能把原防御和新生命重复计分',()=>{
  const raw=['物品类别: 护甲','稀有度: 稀有','试验 外套','滑击背心','--------','品质: +20%','闪避值: 2201',
    '物品等级: 80','{ 符文 }','护甲、闪避和能量护盾提高 36%','{ 显式词缀 }','闪避值提高 105%','+242 点闪避值'].join('\n')
  const l={item:readCandidate(raw),price:'1 神圣石',occupied:2,socketCount:2}
  const x=projectListing(l,{rune:'身躯',replaceRunes:true})
  assert.equal(l.item.defences.闪避值,2201)
  assert.equal(x.item.defences.闪避值,1872)
  assert.deepEqual(x.item.mods.filter(m=>m.type==='rune').map(m=>m.stats[0].value),[90,90])
  assert.match(x.note,/已扣除/)
  const mismatch=projectListing({...l,item:readCandidate(raw.replace('2201','2301'))},{replaceRunes:true})
  assert.equal(mismatch.item.defences.闪避值,2301)
  assert.match(mismatch.note,/跳过换符文/)
})

test('领主锁甲双钢铁符文与局部护闪相加，再乘品质，覆盖时不重复叠加',()=>{
  const raw=['物品类别: 护甲','稀有度: 稀有','鹰翼 避难所','领主锁甲','--------','护甲: 788','闪避值: 745',
    '物品等级: 81','{ 显式词缀 }','+42 护甲','+50 点闪避值','护甲与闪避提高 42%','护甲与闪避提高 108%'].join('\n')
  const l={item:readCandidate(raw),price:'10 混沌石'}
  const p=projectListing(l,{rune:'钢铁'})
  assert.equal(p.item.defences.护甲,1096)
  assert.equal(p.item.defences.闪避值,1037)
  assert.equal(l.item.defences.护甲,788)
  const q=projectListing({...l,item:p.item,occupied:2,socketCount:2},{rune:'钢铁',replaceRunes:true})
  assert.deepEqual(q.item.defences,p.item.defences)
})
