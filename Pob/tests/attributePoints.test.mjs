import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assessPlan,assessSwap,baseline} from '../src/assessment.ts'
import {applyAttributeShift,fitAttributes} from '../src/attributePoints.ts'
import {defaults,ids,row} from '../src/battleRules.ts'
import {character} from '../src/character.ts'
import {withGear} from '../src/equipment.ts'
import {filterBuild} from '../src/filterBuild.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {outfitNeeds} from '../src/outfit.ts'
import {parseItem} from '../src/parser.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {decode,encode} from '../src/plans.ts'
import {ratingDefaults} from '../src/rating.ts'
import {tradeGains} from '../src/tradeGains.ts'
import {probeBases} from '../src/tradeStrategy.ts'
import {rankTrials,scoredTrials} from '../src/tradeWeapons.ts'
import {weaponComparison} from '../src/weaponComparison.ts'

const item=(type,...lines)=>parseItem(['物品类别: '+type,'稀有度: 普通','测试'+type,'--------',...lines].join('\n'))
const plan=(route=allocate(emptyRoute(),28510))=>({name:'属性测试',gear:{},route,skills:{...emptyLoadout(),level:60}})
const library=(items,p)=>({items,plans:[p],active:0})
const stats=p=>['力量','敏捷','智慧'].map(k=>row(p,k))

test('市集和单件试穿只移动够用的过路点，按调点后生命和魔力评分，原方案与候选不变',()=>{
  const p=plan()
  const items=[item('鞋子','需求: 敏捷 12','需求: 智慧 12','+50 生命上限'),item('鞋子','+50 生命上限')]
  const saved=structuredClone({items,p})
  const start=baseline(items,p,defaults)
  assert.deepEqual(stats(start.before),[26,11,7])
  const gear={鞋子:0},r=assessSwap(start,gear)
  assert.deepEqual(r.issues,[])
  assert.deepEqual(stats(r.after),[16,16,12])
  assert.equal(r.attributeShift.count,2)
  assert.deepEqual(r.gaps,{力量:0,敏捷:0,智慧:0})
  assert.equal(row(r.after,'生命上限')-row(start.before,'生命上限'),30)
  assert.equal(row(r.after,'魔力上限')-row(start.before,'魔力上限'),10)
  const adjusted=applyAttributeShift(withGear(p,gear),r.attributeShift)
  assert.deepEqual(assessPlan(start,adjusted).rows,r.rows)
  assert.deepEqual(stats(character(decode(encode(library(items,adjusted))))),[16,16,12])
  assert.equal(assessSwap(start,{鞋子:1}).attributeShift,undefined)
  const ranked=rankTrials(scoredTrials(start,'鞋子',items.map(item=>({item,price:''})),ratingDefaults),'defence')
  assert.equal(ranked[0].listing.item,items[1])
  assert.equal(ranked[1].listing.item,items[0])
  assert.ok(ranked[1].gain>0&&ranked[0].gain>ranked[1].gain)
  assert.deepEqual(ranked[1].attributeShift,r.attributeShift)
  assert.deepEqual({items,p},saved)
})

test('不可借用固定属性、重复花一个点、靠自身加成穿戴或无视等级',()=>{
  const p=plan(allocate(emptyRoute(),42350))
  const items=[item('鞋子','需求: 敏捷 12','需求: 智慧 8'),item('鞋子','需求: 智慧 13','+20 智慧'),
    item('鞋子','需求: 智慧 12','需求: 等级 70'),item('鞋子','需求: 智慧 12')]
  const start=baseline(items,p,defaults)
  const rows=scoredTrials(start,'鞋子',items.map(item=>({item,price:''})),ratingDefaults)
  assert.match(rows[0].issues.join(),/敏捷.*智慧/)
  assert.match(rows[1].issues.join(),/智慧 13/)
  assert.match(rows[2].issues.join(),/等级 70/)
  assert.equal(rows[0].attributeShift,undefined)
  assert.equal(rows[3].issues.length,0)
  assert.equal(scoredTrials(start,'鞋子',[rows[2].listing],ratingDefaults,{effects:new Set(),ignoreLevel:true})[0].issues.length,0)
  p.route={...emptyRoute(),ids:[57047]}
  assert.ok(assessSwap(baseline(items,p,defaults),{鞋子:3}).issues.length)
})

test('按装备和启用技能中更高的门槛留点，换下属性装备后重新启用连带失效的装备',()=>{
  const p=plan()
  p.gear={头盔:0,左戒:1,手套:2}
  p.skills.groups=[{...link(skills.get(ids.charged)),level:4}]
  const items=[item('头盔','需求: 敏捷 16','+8 智慧'),item('戒指','+5 敏捷'),item('手套','需求: 智慧 15'),
    item('戒指','需求: 智慧 16'),item('戒指','需求: 智慧 21')]
  const start=baseline(items,p,defaults)
  const trial=id=>assessSwap(start,{...p.gear,左戒:id})
  const r=trial(3)
  assert.equal(r.attributeShift.count,2)
  assert.deepEqual(r.after.activeGear,{头盔:0,左戒:3,手套:2})
  assert.deepEqual(r.issues,[])
  assert.ok(trial(4).issues.length,'力量降到 11 会导致技能失效')
  p.skills.groups[0].enabled=false
  assert.equal(trial(4).attributeShift.count,3)
  const base=tradeGains(library(items,p),'左戒')
  assert.equal(base.attributeShift.count,1)
  assert.equal(base.gaps.敏捷,0)
})

test('博闻广记按国服面板将 136 敏捷取整为 146，初穿、调点和整套缺口一致',()=>{
  const p=plan()
  p.route.ids.push(57047)
  p.gear={左戒:0,鞋子:1}
  const ring=n=>item('戒指','+177 力量','+'+n+' 敏捷','+85 智慧')
  const items=[ring(125),item('鞋子','需求: 敏捷 146')]
  const profile=()=>character(library(items,p))
  const needed=()=>outfitNeeds(items,p,{slots:['右戒'],rate:400,budget:1,lockAttributes:true}).need[1]
  assert.deepEqual(stats(profile()),[217,146,98])
  assert.deepEqual(profile().failures,[])
  assert.equal(needed(),0)
  items[0]=ring(120)
  assert.equal(needed(),5)
  const fit=fitAttributes(items,p,profile())
  assert.equal(fit.shift.count,1)
  assert.equal(row(fit.profile,'敏捷'),146)
  assert.deepEqual(fit.profile.failures,[])
})

test('整点需求沿用百分比取整、巨人之血、最高属性满足宝石需求的规则',()=>{
  const p=plan()
  p.route.ids.push(57047)
  const items=[item('单手剑','需求: 敏捷 17'),item('单手剑','需求: 敏捷 6'),item('手套','需求: 敏捷 26')]
  const trial=(slot,id)=>assessSwap(baseline(items,p,defaults),{[slot]:id})
  assert.equal(trial('主手',0).attributeShift.count,1)
  p.route.ids.push(32349)
  assert.equal(trial('主手',1).attributeShift.count,2)
  p.skills.groups=[{...link(skills.get(ids.charged)),level:6}]
  assert.ok(trial('手套',2).issues.length)
  p.route.ids.push(53108)
  const r=trial('手套',2)
  assert.equal(r.attributeShift.count,3)
  assert.deepEqual(r.issues,[])
  assert.equal(r.after.skillStats.get('最高属性索引'),1)
})

test('武器组专属点不能借用，独立树上的共享点同步，优先调整本组专属点',()=>{
  const p=plan(allocate(emptyRoute(),42350,2))
  const items=[item('单手剑','需求: 敏捷 16')]
  const trial=mode=>assessSwap(baseline(items,p,defaults,undefined,0,mode),{主手:0})
  assert.ok(trial(1).issues.length)
  assert.equal(trial(2).attributeShift.changes[0].mode,2)
  p.route=allocate(emptyRoute(),61438)
  p.route2=allocate(emptyRoute(),42350)
  const first=trial(1)
  assert.equal(first.attributeShift.changes[0].mode,1)
  assert.deepEqual(stats(first.after.alternate(2)),[16,11,7])
  const second=trial(2)
  assert.equal(second.attributeShift.changes[0].mode,0)
  assert.deepEqual(stats(second.after.alternate(1)),[16,16,7])
  assert.deepEqual(p.route2.choices,{42350:0})
})

test('基底参考、只看装备的武器对照均能识别调点可穿的候选，当前面板照原分配显示',()=>{
  const p=plan(allocate(emptyRoute(),61438))
  const items=[item('单手剑','需求: 智慧 17')]
  const lib=library(items,p)
  assert.equal(weaponComparison(lib,'主手')(items[0]).attributeShift.count,2)
  const choices=probeBases(baseline(items,p,defaults),'鞋子','鞋子',60,ratingDefaults)
  assert.ok(choices.some(c=>c.name==='裹布鞋履'))
  p.gear.主手=0
  const start=baseline(items,p,defaults)
  assert.ok(assessSwap(start,p.gear).issues.length)
  assert.ok(assessPlan(start,p).issues.length)
  assert.equal(fitAttributes(items,p,character(lib)).shift.count,2)
})

test('共享点调整后可在另一组初穿，切回后仍需满足，不能两组互相自撑',()=>{
  const p=plan(allocate(emptyRoute(),42350))
  p.weapon2={主手:1}
  const items=[item('鞋子','需求: 智慧 17','+5 智慧'),item('单手剑','+5 智慧')]
  const trial=()=>assessSwap(baseline(items,p,defaults),{鞋子:0})
  const r=trial()
  assert.equal(r.attributeShift.count,1)
  assert.deepEqual(r.issues,[])
  assert.equal(r.after.alternate(2).activeGear.鞋子,0)
  items[1]=item('单手剑','+4 智慧')
  assert.match(trial().issues.join(),/智慧 17/)
  items[1]=item('单手剑','+10 智慧')
  items[0]=item('鞋子','需求: 智慧 18','+5 智慧')
  assert.match(trial().issues.join(),/智慧 18/)
})

test('掉落过滤器的基底提示给出调点成本，不能透支节点',()=>{
  const p=plan()
  p.skills.level=25
  p.skills.groups=[link(skills.get(ids.charged))]
  const find=()=>filterBuild(library([],p)).suggestions.find(s=>s.base.name==='弯刀')
  assert.match(find().reason,/切换 2 个过路属性点/)
  p.route=allocate(emptyRoute(),42350)
  assert.equal(find(),undefined)
})
