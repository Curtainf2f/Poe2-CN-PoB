import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadData,reviewData} from '../scripts/review-data.mjs'
test('候选数据复核可重复，完整快照零变更，记录缺列、同名异义、数值路径、校准项和样本失效',()=>{
  const original=loadData(),next=structuredClone(original)
  const clean=reviewData(original,next)
  assert.equal(clean.errors.length+clean.changed.length+clean.invalidSamples.length,0)
  assert.deepEqual(clean,reviewData(original,next))
  delete next.gems.gems[0].tier
  next.mechanics.gems.ChannelledSandScourPlayer.Mana[2]++
  next.mechanics.combat.playerResistanceCap++
  next.trade.stats.push({...next.trade.stats[0],id:'desecrated.stat_99999999'})
  next.filterBases.bases.find(b=>b.name==='绳索袖带').panel.ar=9
  const report=reviewData(original,next)
  assert.match(report.errors[0],/gems.*tier/)
  assert.ok(report.changed.some(c=>c.path==='mechanics[ChannelledSandScourPlayer].record.Mana.2'))
  assert.equal(report.calibration[0].path,'mechanics.combat.playerResistanceCap')
  assert.ok(report.ambiguous.some(c=>c.ids.includes('desecrated.stat_99999999')))
  assert.match(report.invalidSamples[0],/绳索袖带/)
  assert.deepEqual(loadData().gems.gems[0],original.gems.gems[0])
})
