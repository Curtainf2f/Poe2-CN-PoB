import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {decode,encode,storageKey,syncRole} from '../src/plans.ts'
import {parseItem} from '../src/parser.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {character} from '../src/character.ts'
import {targets,tryEquip} from '../src/equipment.ts'
import {previewHit} from '../src/damage.ts'
import {battle} from '../src/battle.ts'
import {defaults} from '../src/battleRules.ts'
import {baseline,assessSwap} from '../src/assessment.ts'
import {makeStep,selectable} from '../src/comboSteps.ts'
import {simulateCombo} from '../src/combo.ts'
import {tradeGains} from '../src/tradeGains.ts'
import {convert} from '../wegame.mjs'

const item=(type,...lines)=>parseItem(['物品类别: '+type,'稀有度: 魔法','测试'+type,'--------',...lines].join('\n'))
const gem=(id,...supports)=>({...link(skills.get(id)),level:6,supports})
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b)
test('国服剧情编号独立于普通树，恶魔术士和单只电火花灵体参与精魂、单技能和连招',()=>{
  const gem=(baseType,level,inventoryId,socketedItems=[])=>({baseType,inventoryId,socketedItems,
    properties:[{name:'等级',values:[[String(level),0]]}]})
  const spectre=gem('灵体：混沌狂热者',11,'SkillSlots',[{typeLine:'狂野碎片 I'},{typeLine:'穿透 I'}])
  spectre.properties.push({name:'保留',values:[['39 [Spirit|精魂]',0]]})
  const input={role:{class_name:'Infernalist',name:'测试',level:43,role_id:'123'},equipments:[],spirit:224,
    tree:{hashes:[23880,13174,14354,17386,34570,46213,49123,49308,52660],skill_overrides:{52660:null}},
    groups:[gem('火球',6,'SkillSlots'),gem('恶魔术士',11,'AscendancySkills',[gem('瘟疫',5),gem('精华吸取',5)]),spectre]}
  const warnings=[],read={},incoming=convert(input,warnings,read)
  assert.equal(read.route,true)
  assert.doesNotMatch(warnings.join(),/未计入天赋/)
  assert.match(warnings.join(),/剧毒饮剂/)
  const lib=decode(encode(incoming)),plan=lib.plans[0]
  assert.deepEqual(plan.route.ids,[23880,13174])
  assert.deepEqual(plan.campaign,{beira:1,mist:1,candle:1,garukhan:1,blackjaw:1,bog:1})
  plan.campaign.venom=1
  const [magus,zealot]=plan.skills.references
  assert.deepEqual(magus.levels,[5,5])
  Object.assign(zealot,{spark:true,count:1})
  assert.deepEqual(JSON.parse(encode(syncRole(lib,incoming,read).library)),JSON.parse(encode(lib)))
  assert.equal(incoming.plans[0].skills.references[1].spark,undefined)
  const p=character(lib),fire=plan.skills.groups[0],c={...defaults,chaos:0,lightning:0}
  assert.equal(p.storySpirit,60)
  assert.equal(p.skillStats.get('晕眩阈值%'),25)
  assert.deepEqual(p.spirit,{used:39,left:185,unknown:0})
  const full=battle(fire,p,c),[m,z]=full.minions
  close(m.dps,(20*1.07/1.8+431/60+29.5)*1.15*1.3)
  close(z.dps,(25+74)/2*1.79*1.15*1.07/1.2)
  const resisted=battle(fire,p,{...c,chaos:50,lightning:25})
  close(resisted.minions[0].dps,m.dps/2)
  close(resisted.minions[1].dps,z.dps*0.75)
  close(full.total-battle(fire,p,{...c,includeMinions:false}).total,m.dps+z.dps)
  const combo=simulateCombo(p,c,{enabled:true,steps:[makeStep(plan.skills.groups,fire)]},'cycles')
  close(combo.minionDamage,full.minionDps*combo.seconds)
  zealot.count=2
  assert.equal(character(lib).spirit.used,78)
  close(battle(fire,character(lib),c).minions[1].dps,z.dps*2)
  plan.skills.spirit=39
  assert.equal(battle(fire,character(lib),c).minions[1].dps,0)
  zealot.count=0
  assert.equal(character(lib).spirit.used,0)
  plan.route.ids.pop()
  assert.equal(battle(fire,character(lib),c).minions[0].dps,0)
  input.tree.hashes.push(51539)
  assert.equal(convert(input).plans[0].campaign.venom,1)
})
function setup(){
  const wand=item('法杖','物品等级: 20','--------','{ 显式词缀 }','施法速度提高 9%')
  const sceptre=item('权杖','精魂: 100','物品等级: 28','--------','{ 显式词缀 }','所有召唤生物技能等级 +2')
  const groups=[gem('RaiseZombiePlayer'),gem('FireballPlayer'),gem('PainOfferingPlayer','SupportDanseMacabrePlayer'),
    gem('SummonSkeletalArsonistsPlayer','SupportMultishotPlayerTwo','SupportElementalPenetrationPlayer')]
  const plan={name:'女巫',gear:{主手:0,副手:1},weapon2:{},skills:{...emptyLoadout(),level:32,spirit:130,groups}}
  const items=[wand,sceptre,item('权杖'),item('长杖')]
  const library={active:0,items,plans:[plan]}
  return {items,plan,library,groups,run:(g,changes={})=>battle(g,character(library),{...defaults,...changes})}
}

test('刷图召唤物只计一次，苦痛奉献和威吓按生效比例折算',()=>{
  const {library,groups,run}=setup()
  groups.push(gem('IntimidatePlayer'))
  const fire=groups[1],c={...defaults,grade:0,targets:7}
  const base=run(fire,c).minionDps
  const offering={...c,painOffering:true,offeringEffect:50}
  close(run(fire,{...c,targets:1}).minionDps,base)
  close(run(fire,{...offering,offeringEffect:0}).minionDps,base)
  const half=run(fire,offering).minionDps
  assert.ok(half>base&&half<run(fire,{...offering,offeringEffect:100}).minionDps)
  const effect={...offering,intimidate:true,intimidateEffect:40}
  const r=simulateCombo(character(library),effect,{enabled:true,steps:[makeStep(groups,fire)]})
  close(r.minionDamage/r.seconds,half*1.04)
  close(run(fire,effect).minionDps,half*1.04)
})

test('法杖与权杖同组，不算双持，阻止双权杖和双手武器冲突，读档及 WeGame 导入保留副手',()=>{
  const {items,plan,library}=setup()
  assert.deepEqual(targets(items[1]),['主手','副手'])
  assert.deepEqual(tryEquip({主手:0},items,'副手',1).next,plan.gear)
  assert.match(tryEquip({主手:1},items,'副手',2).blocked,/权杖/)
  assert.match(tryEquip({主手:3},items,'副手',1).blocked,/长杖/)
  assert.deepEqual(tryEquip(plan.gear,items,'主手',3).next,{主手:3})
  assert.deepEqual(tryEquip(plan.gear,items,'主手',2).next,{主手:2})
  const p=character(decode(encode(library)))
  assert.equal(p.gear.副手,1)
  assert.equal(p.hands.dual,false)
  assert.equal(p.hands.off,undefined)
  assert.equal(p.alternate().gear.副手,undefined)
  assert.equal(p.spiritTotal,130)
  plan.skills.spirit=0
  assert.equal(character(library).spiritTotal,100)
  const imported=convert({role:{class_name:'Witch',level:32,name:'测试'},groups:[],spirit:'130',
    equipments:['法杖','权杖'].map((type,i)=>({inventoryId:i?'Offhand':'Weapon',properties:[{type:109,name:type}],
      baseType:type,typeLine:type,frameType:0,ilvl:20}))})
  assert.deepEqual(imported.plans[0].gear,plan.gear)
})

test('等级、数量、有效等级保留与装备评分同步，召唤技能单组可独立查看',()=>{
  const {items,plan,library,groups,run}=setup()
  const [zombie,fire,,bomb]=groups
  bomb.autoCount=false
  assert.equal(character(library).spirit.used,44)
  const solo={includeMinions:false}
  const z=run(zombie,solo),b=run(bomb,solo),hero=run(fire,solo)
  assert.ok(z.total>0&&b.total>0&&hero.total>0)
  assert.equal(z.base.hit.level,8)
  assert.equal(b.base.hit.level,8)
  assert.equal(hero.base.hit.level,6)
  assert.equal(z.base.use.demand,0)
  close(run(fire).total,hero.total+z.total+b.total)
  close(run(bomb).total,z.total+b.total)
  const current=baseline(items,plan,defaults)
  assert.equal(current.active.g,fire)
  const removed=assessSwap(current,{主手:0})
  assert.ok(removed.damage.to<removed.damage.from)
  close(removed.damage.minions.from,z.total+b.total)
  close(removed.damage.minions.from-removed.damage.minions.to,removed.damage.from-removed.damage.to)
  assert.equal(removed.after.spirit.used,47)
  assert.equal(removed.after.spiritTotal,130)
  assert.ok(tradeGains(library,'副手',{weaponType:'权杖'}).rows.some(r=>r.text.includes('召唤生物技能等级')&&r.dps>0))
  zombie.count=4
  bomb.count=2
  const copy=decode(encode(library))
  assert.equal(copy.plans[0].skills.groups[0].count,4)
  close(run(fire).total,hero.total+4*z.total+2*b.total)
  assert.equal(character(library).spirit.used,88)
  bomb.count=3
  assert.equal(character(library).spirit.left,-2)
  close(run(fire).total,hero.total+4*z.total)
  bomb.override=110
  close(run(fire).total,hero.total+4*z.total+3*b.total)
  zombie.enabled=false
  close(run(fire).total,hero.total+3*b.total)
  bomb.weaponSet=2
  close(run(fire).total,hero.total)
})

test('友方基础伤害、范围、减免、多重射击及元素穿透按召唤物自身计算，不套用角色装备和怒火',()=>{
  const {plan,library,groups,run}=setup()
  const [zombie,fire,,bomb]=groups
  bomb.autoCount=false
  const solo={includeMinions:false,armour:0,fire:0}
  const z=run(zombie,solo),b=run(bomb,solo)
  // Gem 8 -> actor 16, floor(ally damage) 35, then floor the two endpoints.
  assert.deepEqual(z.base.hit.hands[0].ranges,[{element:'物理',min:18,max:34}])
  close(z.total,26*1.05*0.8)
  assert.equal(z.area,null)
  assert.equal(b.area,1)
  assert.equal(b.base.hit.panelRate,0.8)
  assert.deepEqual(b.base.hit.hands[0].ranges,[{element:'物理',min:4,max:7},{element:'火焰',min:9,max:16}])
  assert.equal(b.byType[1].pens[0],30)
  close(run(bomb,{...solo,fire:30}).total,b.total)
  assert.ok(run(bomb,{...solo,fire:50}).total<b.total)
  close(run(bomb,{...solo,['hits:'+bomb.id]:8}).total,3*b.total)
  assert.ok(run(zombie,{...solo,armour:150}).total<z.total)
  close(run(zombie,{...solo,rageEnabled:true,rage:30,parry:true}).total,z.total)
  const player=run(fire,solo).total
  const profile=character(library)
  profile.skillStats.set('攻击速度%',200)
  profile.skillStats.set('伤害%',900)
  profile.skillStats.set('无法造成物理伤害',1)
  close(previewHit(zombie,profile).dps,z.base.hit.dps)
  plan.route={...emptyRoute('Witch'),ids:[95,3823,56284,33240,34553,45343]}
  const p=character(library)
  assert.equal(p.skillStats.get('召唤生物伤害%'),30)
  assert.equal(p.skillStats.get('召唤生物攻击速度%'),9)
  assert.equal(p.spirit.used,39)
  assert.equal(run(bomb,solo).area,1.08)
  assert.ok(run(bomb,{...solo,hitRecently:true}).total>run(bomb,solo).total)
  assert.ok(run(zombie,{...solo,painOffering:true}).total>run(zombie,solo).total)
  assert.ok(run(zombie,{...solo,painOffering:true,danseMacabre:true}).total>run(zombie,{...solo,painOffering:true}).total)
  close(run(fire,{...solo,hitRecently:true,painOffering:true}).total,player)
  library.items.push(item('头盔','物品等级: 20','--------','{ 显式词缀 }','召唤生物的伤害提高 30%','召唤生物的攻击和施法速度提高 3%'))
  plan.gear.头盔=library.items.length-1
  assert.equal(character(library).skillStats.get('召唤生物伤害%'),60)
  assert.equal(character(library).skillStats.get('召唤生物攻击速度%'),12)
  close(run(fire,solo).total,player)
})

test('130 精魂、12% 保留效能的旧方案自动召唤三个焚焰使，换装按各组有效等级重算',()=>{
  const {items,plan,library,groups,run}=setup()
  const [zombie,fire,,bomb]=groups
  plan.route=allocate(emptyRoute('Witch'),33240)
  const original=encode(library)
  const p=character(library)
  assert.deepEqual(p.spirit,{used:117,left:13,unknown:0})
  assert.deepEqual(p.alternate().spirit,{used:126,left:4,unknown:0})
  assert.equal(p.reservations.get(bomb).each,39)
  assert.equal(p.reservations.get(bomb).auto,true)
  assert.equal(run(fire).minions[1].count,3)
  assert.equal(run(fire).minions[0].count,1)
  const three=run(bomb,{includeMinions:false}).total
  assert.equal(encode(library),original)
  assert.equal(bomb.count,1)
  plan.skills.spirit=117
  const swap=assessSwap(baseline(items,plan,defaults),{主手:0})
  assert.equal(swap.after.reservations.get(bomb).count,2)
  plan.skills.spirit=116
  close(run(bomb,{includeMinions:false}).total,three*2/3)
  plan.skills.spirit=38
  assert.equal(run(fire).minions[1].count,0)
  assert.equal(run(bomb,{includeMinions:false}).total,0)
  assert.equal(character(library).spirit.left,38)
  assert.ok(run(zombie,{includeMinions:false}).total>0)
  plan.skills.spirit=130
  bomb.autoCount=false
  close(run(bomb,{includeMinions:false}).total,three/3)
  assert.equal(character(decode(encode(library))).spirit.used,39)
  bomb.autoCount=true
  assert.equal(character(decode(encode(library))).spirit.used,117)
})

test('手填和其他保留先扣，混编默认保留手动数量，多组自动按列表顺序，未确定保留不虚算',()=>{
  const {plan,groups,library}=setup()
  const bomb=groups[3]
  const fixed=gem('GhostDancePlayer')
  fixed.override=42
  groups.push(fixed)
  const allocation=()=>character(library).reservations.get(bomb)
  assert.equal(allocation().count,2)
  assert.equal(character(library).spirit.left,0)
  fixed.enabled=false
  plan.skills.spirit=140
  assert.equal(allocation().count,3)
  const other=gem('SummonSkeletalSnipersPlayer')
  groups.push(other)
  assert.equal(allocation().auto,false)
  assert.equal(allocation().count,1)
  other.override=50
  bomb.autoCount=true
  assert.equal(allocation().count,2)
  delete other.override
  other.autoCount=true
  assert.equal(allocation().count,3)
  assert.equal(character(library).reservations.get(other).count,0)
  groups.push(gem('BlasphemyPlayer'))
  assert.equal(allocation().count,0)
  assert.equal(allocation().total,null)
  assert.equal(character(library).spirit.unknown,1)
})

test('连招的召唤物按实际在场时间计一次，扣除预热并区分武器组',()=>{
  const {library,groups,run}=setup()
  const [zombie,fire,,bomb]=groups
  const combo={enabled:true,steps:[makeStep(groups,fire)]}
  assert.equal(selectable(zombie),false)
  const sim=(timing,includeMinions=true)=>simulateCombo(character(library),{...defaults,includeMinions},combo,timing)
  for(const timing of ['window','rounds','cycles']){
    const full=sim(timing),hero=sim(timing,false)
    assert.equal(full.error,'')
    close(full.minionDamage,run(fire).minionDps*full.seconds)
    close(full.dps,hero.dps+run(fire).minionDps)
    close(full.rows[0].damage,hero.damage)
  }
  bomb.weaponSet=1
  zombie.enabled=false
  combo.steps[0].mode=1
  combo.steps.push({...makeStep(groups,fire),mode:2})
  const mixed=sim('cycles')
  assert.equal(mixed.error,'')
  assert.equal(mixed.minions.length,1)
  close(mixed.minionDamage,mixed.rows[0].elapsed*run(fire).minionDps)
})

test('离线版装备副手后显示召唤物分项，可开关合计并打开单个召唤物面板',async t=>{
  const {library,plan}=setup()
  delete plan.gear.副手
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,encode(library))
  const find=s=>w.document.querySelector(s)
  const button=name=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===name)
  async function wait(check){
    for(let i=0;i<160;i++){if(check())return;await new Promise(resolve=>setTimeout(resolve,25))}
    assert.fail(String(check))
  }
  w.eval(find('script').textContent)
  await wait(()=>find('.itemName'))
  const target=[...w.document.querySelectorAll('.itemName')].find(e=>e.textContent.includes('#2'))
  target.closest('button').click()
  await wait(()=>find('.choice[data-slot="副手"] button'))
  const equip=find('.choice[data-slot="副手"] button')
  assert.match(equip.textContent,/装备 · 副手/)
  assert.ok(!equip.disabled)
  equip.click()
  await wait(()=>find('.slots').textContent.includes('#2'))
  button('战斗设置').click()
  await wait(()=>find('.monsterReport .minionSummary'))
  assert.match(find('.minionSummary').textContent,/魔侍焚焰使 Lv.8/)
  find('[aria-label="合计在场召唤物秒伤"]').click()
  await wait(()=>!find('.monsterReport .minionSummary'))
  find('.rotationList button').click()
  await wait(()=>find('.minionSummary')?.textContent.includes('魔卫复苏'))
  button('技能详情 →').click()
  await wait(()=>find('.hitCard')?.textContent.includes('单个召唤物'))
  assert.ok([...w.document.querySelectorAll('.skillEditor label')].some(e=>e.textContent==='数量'&&e.querySelector('input')?.max==='10'))
  const arsonist=[...w.document.querySelectorAll('.groupList button')].find(b=>b.textContent.includes('魔侍焚焰使'))
  arsonist.click()
  const auto=()=>[...w.document.querySelectorAll('.skillEditor label')].find(e=>e.textContent==='按精魂自动计算数量')?.querySelector('input')
  await wait(()=>auto()?.checked)
  assert.match(find('.skillEditor').textContent,/自动 2 个/)
  assert.match(find('.reserveBox').textContent,/精魂 88/)
  auto().click()
  await wait(()=>!auto()?.checked&&find('.reserveBox').textContent.includes('精魂 44'))
  auto().click()
  await wait(()=>auto()?.checked&&find('.reserveBox').textContent.includes('精魂 88'))
})
