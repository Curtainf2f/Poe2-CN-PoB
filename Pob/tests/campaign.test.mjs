import {test} from 'node:test'
import assert from 'node:assert/strict'
import {character,rowValue} from '../src/character.ts'
import {decode,encode} from '../src/plans.ts'
import {emptyLoadout} from '../src/gems.ts'

test('剧情固定值及提高、精魂总量优先、方案隔离和存档校验',()=>{
  const campaign={beira:1,vorana:1,candle:1,vial:1,ngamahu:1,mist:1,venom:2}
  const lib={items:[],active:0,plans:[{name:'A',gear:{},campaign},{name:'B',gear:{}}]}
  const restored=decode(encode(lib))
  const a=character(restored),b=character(restored,1)
  const value=(p,key)=>p.rows.find(r=>r.name===key).value
  assert.equal(value(a,'生命上限'),Math.round((value(b,'生命上限')+30)*1.05))
  assert.equal(value(a,'冰霜抗性'),15)
  assert.equal(value(a,'混沌抗性'),0)
  assert.equal(a.spirit.left,30)
  assert.equal(a.campaign.notes.length,0)
  assert.equal(a.skillStats.get('元素异常阈值%'),30)
  restored.plans[0].skills={...emptyLoadout(),spirit:50}
  assert.equal(character(restored).spirit.left,50)
  for(const bad of [{mist:2},{unknown:1},{beira:'1'},null,[]]){
    lib.plans[0].campaign=bad
    assert.throws(()=>decode(encode(lib)))
  }
})

test('68 级武器大师面板，生命和魔力在合并提高后四舍五入',()=>{
  const row={flat:0,penalty:0,percent:false,story:0,gear:0,inc:0,storyInc:5}
  const stats=new Map()
  assert.equal(rowValue({...row,name:'生命上限',base:1092,gear:434,story:20,inc:5},stats),1701)
  assert.equal(rowValue({...row,name:'魔力上限',base:436},stats),458)
  assert.equal(rowValue({...row,name:'魔力上限',base:444},stats),466)
  assert.equal(rowValue({...row,name:'能量护盾上限',base:0,gear:209,inc:26,storyInc:30},stats),326)
})

test('第三章地炼从固定精魂切回自动，凋零姿态与废料回收共保留 60',()=>{
  const groups=['WitheringPresencePlayer','ScrapCollectorPlayer'].map(id=>({id,level:4,quality:0,count:1,enabled:true,supports:[]}))
  const skills={...emptyLoadout(),level:40,spirit:30,groups}
  const lib={items:[],active:0,plans:[{name:'地炼',gear:{},campaign:{stage:3,mist:1,bog:1},skills}]}
  const fixed=character(lib)
  assert.equal(fixed.autoSpirit,60)
  assert.equal(fixed.spiritTotal,30)
  skills.spirit=0
  const auto=character(decode(encode(lib)))
  assert.equal(auto.spiritTotal,60)
  assert.equal(auto.spirit.used,60)
  assert.equal(auto.spirit.left,0)
})

test('逐章扣三元素抗性，保留奖励、负值及混沌抗性，旧方案不扣',()=>{
  const campaign={beira:1,vorana:1}
  const lib={items:[],active:0,plans:[{name:'当前',gear:{},campaign},{name:'旧',gear:{}}]}
  for(const [stage,penalty] of [0,0,-10,-20,-30,-40,-50,-60].entries()){
    if(stage)campaign.stage=stage
    const saved=decode(encode(lib))
    const p=character(saved)
    assert.equal(p.campaign.penalty,penalty)
    assert.equal(p.campaign.net['冰霜抗性%'],15+penalty)
    assert.deepEqual(p.rows.filter(r=>r.percent&&r.name.endsWith('抗性')).map(r=>r.value),[5+penalty,15+penalty,5+penalty,0])
    assert.equal(p.rows.find(r=>r.name==='移动速度修正').value,0)
    assert.equal(character(saved,1).campaign.penalty,0)
  }
  for(const stage of [0,8,-1,2.5,'3']){
    campaign.stage=stage
    assert.throws(()=>decode(encode(lib)))
  }
})
