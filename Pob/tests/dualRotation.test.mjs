import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {decode} from '../src/plans.ts'
import {character} from '../src/character.ts'
import {link,skills} from '../src/gems.ts'
import {defaults} from '../src/battleRules.ts'
import {skillRotation} from '../src/skillRotation.ts'
import {createShades} from '../src/shades.ts'

function setup(id='ShadowAssaultPlayer',dual=true){
  const p=character(decode(readFileSync('examples/双持测试.json','utf8')))
  p.skillStats=new Map()
  for(const hand of [p.hands.main,p.hands.off])Object.assign(hand,{category:'匕首',attacksPerSecond:2})
  if(!dual)p.hands={...p.hands,off:undefined,dual:false}
  const g={...link(skills.get(id)),level:12,supports:[]}
  const run=(patch={},perAction=false)=>skillRotation(g,p,{...defaults,ambush:false,...patch},0,perAction)
  return {p,g,run}
}
const attempts=(r,i)=>r.streams.filter(s=>s.index===i).reduce((n,s)=>n+s.attempts,0)
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)

test('暗影突袭普通打击取平均，冲刺按每把武器分别结算，连招不重复触发',()=>{
  for(const dual of [true,false]){
    const {run}=setup(undefined,dual)
    const rate=run().rate
    const r=run({seconds:9/rate})
    near(attempts(r,0),rate)
    near(attempts(r,1)*9/rate,(1+2+3)*(dual?2:1))
    assert.equal(r.streams.at(-1).hit.multiplier,1.9)
    assert.equal(r.hit.multiplier,.84)
    assert.equal(attempts(run({},true),1),0)
  }
})
test('渐入佳境追加末击，伏击跳过前两击，半轮按比例折算',()=>{
  const {g,run}=setup()
  g.supports=['SupportCrescendoPlayer']
  const rate=run().rate
  near(attempts(run({seconds:4/rate}),1)*4/rate,6)
  near(attempts(run({seconds:2/rate}),1)*2/rate,3)
  near(attempts(run({seconds:4/rate,ambush:true}),1)*4/rate,18)
  assert.ok(run({seconds:300,manaLimited:true}).rate<rate)
})
test('幽影上限、持续时间、过期边界及试穿状态隔离',()=>{
  const {g,p}=setup()
  const a=createShades()
  p.skillStats.set('幽影上限',1)
  assert.deepEqual([0,1,2,3,4,10].map(t=>a.add(g,t,p)),[1,2,3,4,4,1])
  p.skillStats.set('幽影持续时间%',100)
  const b=createShades()
  assert.equal(b.add(g,10,p),1)
  assert.equal(b.add(g,16,p),2)
})
test('暗夜之刃普通双持总增攻速，伏击改为两手各击中且伤害总降',()=>{
  for(const dual of [true,false]){
    const {run}=setup('BladeOfNightPlayer',dual)
    const normal=run(),ambush=run({ambush:true})
    near(normal.rate,1.6*(dual?1.3:1))
    near(ambush.rate,2.24)
    assert.equal(ambush.hit.dualDamage,dual?-35:0)
    near(attempts(ambush,0),ambush.rate*(dual?2:1))
  }
})
test('虚空匕首重叠受双持投射物总数限制，默认只命中一次',()=>{
  for(const dual of [true,false]){
    const {run}=setup('EtherealKnivesPlayer',dual)
    const r=run({'hits:EtherealKnivesPlayer':100})
    near(attempts(r,0)/r.rate,dual?14:11)
    near(attempts(run(),0),run().rate)
  }
})
