import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {craftBatch,planCraft} from '../src/crafting.ts'
import {parseItems,parseItem} from '../src/parser.ts'
import {craftPrices,craftPool,materials} from '../src/craftingData.ts'
import {craft} from '../assistant/crafting.ts'
import {rateLeague,hour} from '../src/tradeRates.ts'
import data from '../data/crafting.json' with {type:'json'}
const sample=readFileSync(new URL('../src/craftExamples.txt',import.meta.url),'utf8').trim()
const [sword,helm,arrow,gloves,shoes]=parseItems(sample)
const find=(p,...tools)=>p.routes.find(r=>r.tools.join()===tools.join())
const run=args=>craft.run(craft.inputSchema.parse(args))
const white='物品类别: 鞋子\n稀有度: 普通\n沙誓鞋履\n--------\n物品等级: 81'
test('离线库按来源、部位及材料收录，所有路线均有来源',()=>{
  assert.equal(Object.keys(data.pools).length,56)
  for(const key in data.pools){
    const rows=craftPool(key)
    assert.ok(rows.some(x=>x.kind==='normal'))
    for(const r of rows){
      if(r.kind==='normal')assert.ok(r.tier>=1&&r.weight>0&&r.groups.length)
      if(['essence','perfect_essence'].includes(r.kind))assert.ok(materials.get(r.name)?.slug)
    }
  }
  assert.equal(materials.get('完美增幅石').min,70)
  assert.equal(materials.get('完美崇高石').min,50)
  assert.equal(materials.get('啃噬颚骨').max,64)
})
test('五件连续高级描述分开计数，基底和复合词不多占格，低点伤满后缀停手',()=>{
  const plans=craftBatch(sample.split('\n').join('\\\n'))
  assert.equal(plans.length,5)
  assert.deepEqual(plans.flatMap(p=>p.errors),[])
  assert.deepEqual(plans.map(x=>x.current.length),[5,2,1,5,1])
  assert.match(plans[0].verdict,/低阶点伤/)
  assert.equal(plans[0].next,undefined)
  assert.ok(plans[0].notes.some(n=>n.includes('110.8')))
  assert.equal(plans[2].implicit.length,1)
  assert.ok(plans[2].normalRows.some(r=>r.groups.includes('LightningDamage')&&r.reason))
  assert.ok(find(plans[2],'增幅石').targets.every(r=>r.side==='后缀'))
  assert.ok(!find(plans[2],'强效急速精华'))
})
test('蓝头盔留复合生命，精华补纯生命，已占火抗被排除。假设升级后不能再用升级精华',()=>{
  const p=planCraft(helm,{goal:'生命',mode:'自用',prices:{强效身躯精华:2},budget:5})
  assert.deepEqual(p.next.tools,['强效身躯精华'])
  const r=find(p,'强效身躯精华')
  assert.match(r.targets[0].text,/120—139/)
  assert.ok(!find(p,'强效绝缘精华')&&!find(p,'增幅石'))
  assert.equal(r.cost,2)
  const path=[{material:'强效身躯精华',id:r.targets[0].id}]
  const after=planCraft(helm,{path,prices:{强效身躯精华:2},budget:2})
  assert.equal(after.rarity,'稀有')
  assert.deepEqual(after.slots,{前缀:1,后缀:2})
  assert.equal(after.stepCost.cost,2)
  assert.equal(find(after,'崇高石').blocked,'超预算')
  assert.ok(!find(after,'强效身躯精华'))
  assert.ok(after.normalRows.filter(r=>r.groups.includes('IncreasedLife')).every(r=>r.reason))
  assert.ok(planCraft(helm,{path:[...path,...path]}).errors.length)
  assert.ok(find(after,'左旋崇高预兆','崇高石').targets.every(x=>x.side==='前缀'))
  assert.ok(find(after,'右旋崇高预兆','崇高石').targets.every(x=>x.side==='后缀'))
})
test('袖带只空前缀，不浪费定侧预兆。满后缀的合金不能靠删前缀塞入',()=>{
  const p=planCraft(gloves)
  assert.deepEqual(p.slots,{前缀:1,后缀:0})
  assert.ok(!find(p,'左旋崇高预兆','崇高石')&&!find(p,'强效崇高预兆','崇高石'))
  assert.ok(find(p,'崇高石').targets.every(x=>x.side==='前缀'&&!x.groups.includes('PhysicalDamage')))
  assert.ok(find(p,'右旋结晶预兆','迅捷合金'))
  assert.ok(!find(p,'左旋结晶预兆','迅捷合金'))
  assert.ok(find(p,'棱镜合金')&&find(p,'血兽丝线'))
  assert.ok(!find(p,'啃噬肋骨')&&find(p,'遗存肋骨'))
  assert.ok(!find(p,'遗存颚骨'))
  assert.ok(find(p,'破溃宝珠'))
  const route=find(p,'崇高石')
  const full=planCraft(gloves,{path:[{material:'崇高石',id:route.targets[0].id}]})
  assert.ok(!find(full,'崇高石'))
  assert.match(find(full,'遗存肋骨').risk,/随机移除/)
})
test('物等 81 鞋上限 30，82 解锁 35；单条和插槽分开，目标与检索均识别短名',()=>{
  const p=planCraft(shoes,{goal:'35%移速'})
  assert.match(p.verdict,/达不到/)
  assert.equal(p.goals[0].best,'移动速度提高 30%')
  assert.equal(p.goals[0].next.level,82)
  assert.ok(!find(p,'强效丰裕精华'))
  assert.ok(!find(p,'强效急速精华'))
  assert.equal(planCraft({...shoes,itemLevel:82}).goals[0].best,'移动速度提高 35%')
  assert.equal(run({raw:shoes.raw,action:'pool',query:'移速'}).total,6)
  assert.ok(run({raw:shoes.raw,action:'sockets',query:'移速'}).rows.some(r=>r.text==='移动速度提高 5%'))
  const add=find(p,'增幅石')
  const two=planCraft(shoes,{path:[{material:'增幅石',id:add.targets[0].id}]})
  assert.ok(find(two,'富豪石')&&!find(two,'增幅石'))
  assert.deepEqual(two.free,{前缀:0,后缀:0})
})
test('低物等货币限制，白底与蓝装路线不同，低价值成品阻止追投',()=>{
  const p=craftBatch(white)[0]
  assert.ok(find(p,'完美蜕变石')&&find(p,'点金石')&&!find(p,'增幅石'))
  const low=planCraft({...arrow,itemLevel:65})
  assert.ok(find(low,'高级增幅石')&&!find(low,'完美增幅石'))
  assert.match(planCraft(gloves,{sale:5,alternative:4}).verdict,/停手/)
  assert.equal(find(planCraft(gloves,{sale:5,alternative:6}),'崇高石').blocked,'成本已吃掉价差')
  assert.equal(planCraft(shoes,{budget:0}).next,undefined)
  assert.throws(()=>craftBatch(sample,{sale:5}))
})
test('未知、矛盾、重复占位及不可修改状态无路线；分裂保护与已渎灵复核',()=>{
  for(const raw of [helm.raw.replace('火焰抗性','闪电抗性'),helm.raw.replace('卡马萨冠冕','不明底材'),
    white.replace('物品等级','需求等级'),helm.raw.replace('后缀','前缀'),...['被腐化','已圣化','已镜像','未鉴定'].map(x=>white+'\n--------\n'+x)]){
    const p=craftBatch(raw)[0]
    assert.ok(p.errors.length,raw);assert.equal(p.routes.length,0)
  }
  const split=craftBatch(gloves.raw.replace('前缀属性','破碎的 前缀属性'))[0]
  assert.ok(!find(split,'破溃宝珠'))
  assert.doesNotMatch(find(split,'剥离石').risk,/锻炼的/)
  const desecrated=craftBatch(gloves.raw.replace(/\{ 后缀属性 "海象之"[^]*$/,'{ 渎灵的 后缀属性 "阿曼娜姆之" }\n+15% 火焰与混沌抗性'))[0]
  assert.deepEqual(desecrated.errors,[])
  assert.ok(find(desecrated,'光明预兆','剥离石')&&!find(desecrated,'遗存肋骨'))
})
test('三词翡翠只余后缀，精炼催化剂与普通首饰分开',()=>{
  const p=craftBatch('物品类别: 珠宝\n稀有度: 稀有\n试验\n翡翠\n--------\n物品等级: 81\n--------\n{ 前缀 }\n弓类伤害提高 11%\n{ 前缀 }\n闪电伤害提高 8%\n{ 后缀 }\n攻击速度提高 4%')[0]
  assert.deepEqual(p.errors,[])
  assert.deepEqual(p.slots,{前缀:0,后缀:1})
  assert.ok(find(p,'精炼血肉催化剂')&&!find(p,'血肉催化剂'))
  assert.ok(find(p,'遗存头骨'))
})
test('行情只取普通赛季未过期且有有效验证的 E 报价。CLI 结果带出处和缺价说明',()=>{
  const now=Date.now(),q={name:'富豪石',category:'通货仓库',unit:'e',raw:2,buy:2,active:true,at:now}
  const read=(patch,league=rateLeague)=>craftPrices({league,fetchedAt:now,prices:{'Regal Orb':{...q,...patch}}},now).prices
  assert.equal(read({}).富豪石,2)
  for(const change of [{active:false},{unit:'d'},{at:now-4*hour},{category:'预兆'}])assert.deepEqual(read(change),{})
  assert.deepEqual(read({},'永久'),{})
  const r=run({raw:helm.raw,action:'routes',query:'强效身躯精华'}).items[0].routes.rows[0]
  assert.deepEqual(r.missing,['强效身躯精华'])
  assert.match(r.urls[0],/Greater_Essence_of_the_Body/)
})

test('保留暴击拦截随机移除后缀，左旋移除前缀不误伤。历史成本不能被缺价隐藏',()=>{
  const p=planCraft(gloves,{keep:'暴击'})
  assert.equal(find(p,'右旋结晶预兆','迅捷合金').blocked,'可能破坏指定保留词')
  assert.equal(find(p,'混沌石').blocked,'可能破坏指定保留词')
  assert.equal(find(p,'左旋剥离预兆','剥离石').blocked,'待核材料价')
  assert.equal(find(p,'崇高石').blocked,undefined)
  const r=find(planCraft(helm),'强效身躯精华')
  const path=[{material:r.tools[0],id:r.targets[0].id}]
  const next=planCraft(helm,{budget:2,path,prices:{强效身躯精华:2}})
  assert.equal(next.next,undefined)
  assert.equal(find(next,'完美崇高石').blocked,'超预算')
})

test('材料传入只读工具，独立戒指检验同侧互斥与催化，矛盾名称不误选',()=>{
  const raw='物品类别: 戒指\n稀有度: 魔法\n岩浆之 红玉戒指\n--------\n物品等级: 80\n--------\n{ 后缀属性 "岩浆之" (等阶：2) }\n火焰抗性 +40%'
  const p=craftBatch(raw)[0]
  assert.deepEqual(p.errors,[])
  assert.ok(find(p,'血肉催化剂')&&!find(p,'精炼血肉催化剂'))
  assert.ok(!find(p,'强效绝缘精华'))
  assert.ok(craftBatch(raw.replace('火焰抗性','冰霜抗性'))[0].errors.length)
  assert.deepEqual(craftBatch(raw.replace('岩浆之 ','').replace('魔法\n红玉戒指','魔法\n普通名称\n红玉戒指').replace('"岩浆之"',''))[0].errors,[])
})

test('MCP 可筛选白底并按物等开始推演，拒绝混淆物等和穿戴等级',()=>{
  const b=run({action:'bases',query:'火灵箭袋'}).rows[0]
  assert.match(b.implicit[0],/火焰伤害/)
  const r=run({base:b.name,level:79}).items[0]
  assert.equal(r.rarity,'普通')
  assert.equal(r.level,79)
  assert.equal(r.baseInfo.level,8)
  assert.ok(r.next.tools[0].endsWith('蜕变石'))
  assert.throws(()=>run({base:b.name}))
  assert.throws(()=>run({base:b.name,level:79,raw:sample}))
})
