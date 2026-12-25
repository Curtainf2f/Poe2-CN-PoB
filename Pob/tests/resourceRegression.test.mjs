import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaults,readConditions,supplies} from '../src/battleRules.ts'
import {character} from '../src/character.ts'
import {parseItem} from '../src/parser.ts'
import {ratingDefaults} from '../src/rating.ts'
import {survival} from '../src/survival.ts'
import {unmodelled} from '../src/totals.ts'

function build(gear){
  return character({active:0,items:Object.values(gear),plans:[{
    name:'测试',gear:Object.fromEntries(Object.keys(gear).map((s,i)=>[s,i]))
  }]})
}
const item=(slot,...lines)=>parseItem(['物品类别: '+slot,'稀有度: 魔法','测试','--------',...lines].join('\n'))

test('珠宝末尾的操作说明归入物品属性，未识别的效果仍然提示',()=>{
  const note='放置到一个天赋树的珠宝插槽中以产生效果。右键点击以移出插槽。'
  const jewel=item('珠宝','攻击伤害提高 10%','--------',note,'待核对的珠宝效果')
  assert.ok(jewel.properties.includes(note))
  assert.deepEqual(jewel.unmatched,['待核对的珠宝效果'])
})

test('传奇魔符的无引号背景文字与未识别的效果分开保留',()=>{
  const lore=['艾兹麦首批拓荒者中，几位心有所感之人','循微光乘舟而去。在雾霭笼罩的林中岛上，','塔斯的布莉姬正静候他们的到来。']
  const talisman=parseItem(['物品类别: 魔符','稀有度: 传奇','爱神曼陀罗','易形魔符','--------','待核对效果',...lore].join('\n'))
  assert.deepEqual(talisman.unmatched,['待核对效果'])
  assert.deepEqual(talisman.flavour,lore)
})

test('国服新旧充能词条都按击败次数计算，保留区间，掉落来源不当作未知词条',()=>{
  const base=['2 秒内回复 100 魔力','每次使用会从 40 充能次数中消耗 10 次','目前有 0 充能次数','{ 后缀属性 }']
  const results=['一点充能','一个能量球'].map(name=>{
    const flask=item('魔力药剂',...base,'击败敌人时有 30 (26-30)% 的几率获得'+name,'--------','引路石掉落')
    assert.equal(flask.panel.来源,'引路石掉落')
    assert.equal(flask.mods[0].stats[0].min,26)
    assert.deepEqual(flask.unmatched,[])
    const p=build({魔力药剂:flask})
    assert.deepEqual(p.excluded.filter(unmodelled),[])
    return supplies(p,{...defaults,grade:0,seconds:10,kills:15,flasks:true}).rows[0]
  })
  assert.deepEqual(results[0],results[1])
  assert.equal(results[0].onKill,0.3)
  assert.equal(results[0].gain,1.2)
  assert.equal(results[0].uses,1)
})

test('止血咒符按开始流血间隔触发，最后一次只计算剩余时间，免疫或禁用时不耗充能',()=>{
  const charm=item('咒符','持续 3 秒','每次使用会从 40 充能次数中消耗 20 次','目前有 40 充能次数',
    '可以免疫流血','--------','{ 基底词缀 }','你开始流血时自动使用')
  const p=build({咒符一:charm})
  const run=c=>supplies(p,readConditions(c)).rows[0]
  assert.equal(run({}).uses,0)
  const c={seconds:6,bleedInterval:1.5}
  const s=run(c)
  assert.deepEqual([s.uses,s.uptime,s.bleedImmune,s.remaining],[2,4.5,4.5,0])
  assert.deepEqual(p.excluded.filter(unmodelled),[])
  p.skillStats.set('免疫混沌与流血',1)
  assert.equal(run(c).remaining,40)
  p.skillStats.delete('免疫混沌与流血')
  p.skillStats.set('无法使用咒符',1)
  assert.equal(run(c).uses,0)
})

test('自身无法被冻结时不消耗解冻咒符，与无法冻结敌人区分',()=>{
  const charm=item('咒符','持续 3 秒','每次使用会从 40 充能次数中消耗 20 次','可以免疫冻结','陷入冻结时自动使用')
  const run=stat=>supplies(build({咒符一:charm,鞋子:item('鞋子','{ 显式词缀 }',stat)}),{...defaults,freezeInterval:1}).rows[0]
  assert.equal(run('无法被冻结').uses,0)
  assert.equal(run('无法冻结').uses,2)
})

test('魔力分摊与生命延后同时生效时，仅提高一击线，不多算可持续消耗的魔力',()=>{
  const p=build({项链:item('项链','{ 显式词缀 }','+500 魔力上限')})
  const view=()=>survival(p,undefined,1,{...ratingDefaults,element:'物理',avoid:false,hit:200})
  p.skillStats.set('魔力先于生命%',25)
  const normal=view()
  p.skillStats.set('击中生命损失延后%',50)
  const delayed=view()
  assert.equal(delayed.mean,normal.mean)
  assert.equal(delayed.weakest.limit,normal.weakest.limit*2)
  assert.equal(delayed.weakest.manaLoss,50)
  assert.equal(delayed.weakest.delayedLife,75)
})
