import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {parseItem} from '../src/parser.ts'
import {character} from '../src/character.ts'
import {defaults,ids,row} from '../src/battleRules.ts'
import {makeStep,readCombo} from '../src/comboSteps.ts'
import {simulateCombo} from '../src/combo.ts'
import {battle} from '../src/battle.ts'
import {emptyRoute,allocate,refund,counts,bonuses} from '../src/passives.ts'
import {gearFor,withGear,weaponSets} from '../src/equipment.ts'
import {editTree,splitTrees} from '../src/weaponTrees.ts'
import {decode,encode,normalizeSets,removeItems,switchWeaponSet,storageKey,trialLibrary} from '../src/plans.ts'
import {calculate} from '../src/gearCalculations.ts'
import {ratingDefaults} from '../src/rating.ts'
import {emptyLoadout,link,skills,readLoadout} from '../src/gems.ts'
import {weaponSkills,setWeaponLinks} from '../src/weaponSkills.ts'
import {describeBuild,selectPlan} from '../assistant/saves.ts'

const green=['SupportRapidAttacksPlayer','SupportMultishotPlayer','SupportNovaProjectilesPlayer']
const item=(type,extra='',damage=20)=>parseItem(['物品类别: '+type,'稀有度: 普通','测试'+type,'--------',
  '物理伤害: '+damage+'-'+(damage+4),'每秒攻击次数: 1.6','暴击率: 5%',extra].join('\n'))
function sample(){
  const route=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),32976)
  const group={...link(skills.get('ExplosiveGrenadePlayer')),supports:green.slice(0,1)}
  const skillsPlan={...emptyLoadout(),level:47,groups:[group]}
  const items=[item('战弩'),item('战弩','',40),item('战弩','',60)]
  const plan={name:'战弩',gear:{主手:0},weapon2:{主手:1},weapon3:{主手:2},...splitTrees({route}),skills:skillsPlan}
  const library={active:0,plans:[plan],items}
  const rows=()=>weaponSkills(plan,items,n=>character(library,0,n).activeGear)
  const [a,b,c]=rows()
  for(const w of [a,b,c])plan.skills=setWeaponLinks(plan.skills,w,green.slice(0,w===c?2:3))
  return {plan,items,library,rows,c,group}
}

function addSixGreen(plan){
  plan.skills.groups.push(...['OilGrenadePlayer','RapidShotAmmoPlayer'].map(id=>({...link(skills.get(id)),supports:[green[0],'SupportHeightenedAccuracyPlayer','SupportAddedLightningDamagePlayer']})))
}

test('后台试算只携带当前方案穿戴的物品，三组武器、技能引用与评分保持一致',()=>{
  const {library,items,plan,group}=sample()
  plan.gear.主手=25
  plan.weapon3.主手=0
  library.items.push(...Array.from({length:23},()=>item('战弩','',90)))
  library.plans.unshift({name:'其他方案',gear:{主手:4}})
  library.active=1
  const input={library,c:defaults,group,choice:0,combo:{enabled:false,steps:[]},opts:ratingDefaults}
  const compact=structuredClone({...input,library:trialLibrary(library)})
  assert.equal(compact.library.items.length,3)
  assert.equal(compact.library.plans.length,1)
  assert.equal(compact.group,compact.library.plans[0].skills.groups[0])
  assert.deepEqual(calculate('removals',compact),calculate('removals',input))
  const trial={slot:'主手',rules:{effects:new Set()},items:[{item:items[2],price:''}],goal:'score'}
  assert.deepEqual(calculate('trials',{...compact,...trial}),calculate('trials',{...input,...trial}))
  assert.equal(plan.gear.主手,25)
})

test('跨组三把战弩合计十绿不触发宝石爱好者，25% 鞋和 4% 胸甲显示 +20%',()=>{
  const {library,plan,items,c}=sample()
  plan.skills=setWeaponLinks(plan.skills,c,green)
  plan.gear.胸甲=items.push(parseItem('物品类别: 护甲\n稀有度: 普通\n披风锁甲\n--------\n护甲: 167\n闪避值: 148'))-1
  plan.gear.鞋子=items.push(parseItem('物品类别: 鞋子\n稀有度: 普通\n钢缘便鞋\n--------\n{ 显式词缀 }\n移动速度提高 25%'))-1
  const p=character(library)
  for(const mode of p.sets){
    assert.equal(p.alternate(mode).colors.green,4)
    assert.equal(row(p.alternate(mode),'移动速度修正'),20)
  }
})

test('限定第二组的黏油榴弹在其他组也计入三色辅助并补齐十绿',()=>{
  const {plan,library}=sample()
  delete plan.skills.weaponLinks
  addSixGreen(plan)
  plan.skills.groups[1].id='GalvanicRoundsAmmoPlayer'
  plan.skills.groups.push({...link(skills.get('PermafrostBoltsAmmoPlayer')),supports:green.slice(0,2)})
  const before=character(library)
  assert.equal(before.colors.green,9)
  plan.skills.groups.push({...link(skills.get('OilGrenadePlayer')),weaponSet:2,
    supports:['SupportShortFusePlayer','SupportEncroachingGroundPlayer','SupportNovaProjectilesPlayer']})
  for(const mode of before.sets){
    const p=character(library,0,mode)
    assert.deepEqual(p.colors,{red:1,green:10,blue:1})
    assert.equal(p.movement.increased,before.movement.increased+5)
  }
})

test('47 级三组战弩各有 3 孔，9 → 10 → 9 只在点出宝石爱好者的树上改变移速',()=>{
  const {plan,library,rows,c,group}=sample()
  addSixGreen(plan)
  plan.skills.mode=3
  const before=character(library)
  assert.equal(before.alternate(1).colors.green,10)
  assert.deepEqual(before.colors,{red:0,green:9,blue:0})
  assert.deepEqual(rows().map(w=>[w.mode,w.skill.name,w.level,w.limit,w.supports.length]),
    [[1,'战弩射击',12,3,3],[2,'战弩射击',12,3,3],[3,'战弩射击',12,3,2]])
  plan.skills=setWeaponLinks(plan.skills,c,green)
  const full=character(library)
  for(const mode of [1,2,3]){
    const p=full.alternate(mode)
    assert.equal(p.colors.green,10)
    assert.equal(p.movement.increased,before.movement.increased+5)
    assert.ok(!p.extra.some(n=>n.id===32976))
    assert.equal(p.loadout.groups[0],group)
  }
  assert.equal(battle(group,full).total,battle(group,before).total)
  plan.route3=refund(plan.route3,32976)
  assert.equal(character(library,0,3).movement.increased,character(library,0,1).movement.increased-5)
  plan.skills=setWeaponLinks(plan.skills,c,green.slice(0,2))
  assert.equal(row(character(library),'移动速度修正'),row(before,'移动速度修正'))
  const b=bonuses(plan.route,1,undefined,{red:11,blue:10,green:9})
  assert.equal(b.totals.get('生命上限%'),(before.totals.get('生命上限%')??0)+5)
  assert.equal(b.totals.get('魔力上限%'),(before.totals.get('魔力上限%')??0)+5)
})

test('武器换类、装备需求、退升华和降级都不会让已失效的辅助凑数，恢复时保留连接',()=>{
  const {plan,library,items,rows,c}=sample()
  plan.skills=setWeaponLinks(plan.skills,c,green)
  const check=()=>character(library,0,weaponSets(plan).includes(3)?3:1).colors.green
  items[2]=item('战弩','需求: 等级 80')
  assert.equal(check(),1)
  assert.equal(rows()[2].enabled,false)
  items[2]=item('单手剑')
  assert.equal(rows()[2].skill.name,'剑挥砍')
  assert.equal(check(),1)
  items[2]=item('法杖','获得技能: 等级 12 火焰弹')
  assert.equal(rows()[2].skill.name,'火焰弹')
  assert.equal(rows()[2].limit,3)
  items[2]=item('战弩')
  for(const [level,limit] of [[35,2],[36,3],[64,4],[90,5]]){
    plan.skills.level=level
    assert.equal(rows()[2].limit,limit)
    assert.equal(check(),level===35?3:4)
  }
  plan.skills.mode=3
  plan.skills.groups[0].weaponSet=3
  Object.assign(plan,editTree(plan,3,refund(plan.route3,50042)))
  Object.assign(plan,normalizeSets(plan))
  assert.deepEqual(weaponSets(plan),[1,2])
  assert.equal(plan.skills.mode,1)
  assert.equal(plan.skills.groups[0].weaponSet,undefined)
  assert.equal(switchWeaponSet(library,3),library)
  assert.equal(check(),4)
  const parked=decode(encode(library)).plans[0]
  assert.equal(parked.skills.weaponLinks.length,3)
  Object.assign(plan,editTree(parked,1,allocate(parked.route,50042)))
  assert.equal(check(),4)
})

test('原存档未配置第三组时默认沿用第一组，独立武器、专精、技能绑定和辅助通过第 9 版读写与删库',()=>{
  const {plan,library}=sample()
  const legacy={...plan,route3:undefined,weapon3:undefined,skills:{...plan.skills,weaponLinks:undefined}}
  const old=decode(encode({...library,plans:[legacy]})).plans[0]
  assert.deepEqual(gearFor(old,3),old.gear)
  assert.deepEqual(gearFor(withGear(old,{},3),3),{})
  const changed=withGear(old,{...old.gear,主手:2},1)
  assert.equal(gearFor(changed,3).主手,old.gear.主手)
  assert.equal(gearFor(changed,2).主手,old.weapon2.主手)
  assert.equal(gearFor(changed,1).主手,2)
  assert.equal(withGear(old,{...old.gear,鞋子:3},1).weapon3,undefined)
  assert.deepEqual(gearFor(withGear(old,{},1),3),{主手:old.gear.主手})
  assert.deepEqual(weaponSets(old),[1,2,3])
  Object.assign(plan,editTree(plan,3,allocate(plan.route3,49122)))
  assert.equal(counts(plan.route3).asc,2)
  assert.ok(!plan.route.ids.includes(49122)&&!plan.route2.ids.includes(49122))
  plan.skills.mode=plan.skills.groups[0].weaponSet=3
  const raw=encode(library),restored=decode(raw)
  assert.equal(JSON.parse(raw).version,9)
  assert.equal(encode(restored),raw)
  assert.equal(gearFor(restored.plans[0]).主手,2)
  assert.deepEqual(withGear(plan,{}).weapon3,{})
  assert.equal(withGear(plan,{}).gear.主手,0)
  const remapped=removeItems(restored,new Set([0]))
  assert.equal(remapped.plans[0].weapon3.主手,1)
  assert.equal(character(remapped).colors.green,3)
  const report=describeBuild(selectPlan({mode:3},restored,{file:'测试',modified:''},''))
  assert.equal(report.weaponSets[2].主手,3)
  assert.equal(report.weaponSkills[2].counted,2)
  assert.equal(report.supportCounts.green,3)
  for(const patch of [{mode:4},{id:'Melee1HSword'},{id:'invalid'},{supports:[green[0],green[0]]}]){
    const entry=plan.skills.weaponLinks[0]
    assert.throws(()=>readLoadout({...plan.skills,weaponLinks:[{...entry,...patch}]},true))
  }
  assert.throws(()=>readLoadout({...plan.skills,weaponLinks:[...plan.skills.weaponLinks,plan.skills.weaponLinks[0]]},true))
})

test('各色插槽同时驱动对应的抗性上限，普通技能跨组只计一次',()=>{
  const {plan,library,group}=sample()
  const apply=colors=>bonuses({...plan.route,ids:[4547,4579,52257,32151]},1,undefined,colors)
  const {totals,extra}=apply({red:5,blue:5,green:5})
  for(const e of ['火焰','闪电','冰霜'])assert.equal(totals.get(e+'抗性上限%'),2)
  assert.equal(totals.get('元素抗性上限%'),1)
  assert.deepEqual(extra,[])
  assert.equal(apply({red:5,green:5,blue:4}).totals.has('元素抗性上限%'),false)
  const infusion=bonuses({...plan.route,ids:[36728]},1,undefined,{red:5,green:6,blue:9})
  assert.equal(infusion.totals.get('闪电抗性上限%'),2)
  assert.equal(infusion.totals.get('冰霜抗性上限%'),3)
  group.enabled=false
  group.weaponSet=3
  assert.equal(character(library).colors.green,4)
  assert.equal(character(library).alternate(3).colors.green,3)
  group.supports=[]
  assert.equal(character(library,0,3).colors.green,2)
})

test('连招每步使用独立武器，限定 Ⅲ 组的技能从 Ⅱ 组起手也用 Ⅲ 组面板',()=>{
  const {library,plan}=sample()
  library.items=library.items.map((_,i)=>item('单手剑','',20+30*i))
  const g=link(skills.get(ids.blood)),groups=plan.skills.groups=[g]
  const steps=[1,2,3].map(mode=>({...makeStep(groups,g),mode,hold:false,followCurrent:false}))
  const combo=readCombo({enabled:true,steps},groups)
  const p=character(library)
  const result=simulateCombo(p,{...defaults,rounds:2,swapSeconds:0.2},combo)
  assert.equal(result.error,'')
  assert.deepEqual(result.timeline.slice(0,4).map(t=>t.mode),[1,2,3,1])
  const [one,two,three]=result.rows.map(r=>r.damage/r.casts)
  assert.ok(one<two&&two<three)
  g.weaponSet=3
  assert.equal(battle(g,p.alternate(2)).mode,3)
  assert.equal(battle(g,p.alternate(2)).total,battle(g,p.alternate(3)).total)
})

test('辅助评分可从 Ⅲ 组起手，限定组和连招指定的 Ⅲ 组优先，试算不切换面板',()=>{
  const {library,plan,group}=sample()
  const input={library,c:defaults,group,choice:0,combo:{enabled:false,steps:[]},opts:ratingDefaults,index:0}
  const trial=(mode,combo=input.combo)=>calculate('supports',structuredClone({...input,library:trialLibrary(library),mode,combo}))
    .candidates.get('SupportAddedLightningDamagePlayer')
  const a=trial(1),b=trial(3)
  assert.ok(b.boss.from>a.boss.from&&b.boss.to>a.boss.to)
  assert.equal(b.boss.from,battle(group,character(library,0,3),defaults,0,true).total)
  const combo={enabled:true,steps:[{...makeStep(plan.skills.groups,group),mode:3,followCurrent:false}]}
  const picked=trial(1,combo)
  assert.equal(picked.boss.from,simulateCombo(character(library),defaults,combo,'cycles').dps)
  group.weaponSet=3
  assert.equal(trial(1).boss.to,b.boss.to)
  assert.equal(plan.skills.mode,1)
  assert.deepEqual(group.supports,green.slice(0,1))
})

test('武器组 Ⅲ 自带技能的推荐按独立颜色阈值评分，同色互换不增加秒伤',()=>{
  const {library,plan,group,c}=sample()
  addSixGreen(plan)
  const input={library,c:defaults,group,choice:0,combo:{enabled:false,steps:[]},opts:ratingDefaults,index:0,mode:3,weapon:c.key}
  const result=calculate('supports',input).candidates.get(green[2])
  assert.ok(result.recommended&&result.travel>0&&result.score>0)
  assert.equal(result.boss.dps,0)
  plan.skills=setWeaponLinks(plan.skills,c,green)
  assert.equal(calculate('supports',input).candidates.size,0)
  const swap=calculate('supports',{...input,replace:2}).candidates
  assert.equal(swap.get('SupportHeightenedAccuracyPlayer').score,0)
  assert.ok([...swap.values()].some(o=>o.travel<0&&!o.recommended))
  assert.equal(plan.skills.mode,1)
  assert.deepEqual(plan.skills.weaponLinks.map(w=>w.supports),[green,green,green])
})

async function openOffline(t,library){
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local/',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,get=s=>d.querySelector(s)
  const saved=()=>decode(w.localStorage.getItem(storageKey)).plans[0]
  const wait=async f=>{
    for(let i=0;i<200;i++){
      if(f())return
      await new Promise(done=>setTimeout(done,20))
    }
    assert.fail(String(f))
  }
  const click=name=>[...d.querySelectorAll('button')].find(b=>b.textContent===name).click()
  w.localStorage.setItem(storageKey,encode(library))
  w.eval(get('script').textContent)
  await wait(()=>get('.weaponSets button'))
  return {w,d,get,click,wait,saved}
}

test('离线成品给大漠之沙补侵蚀之沙，双剑鲜血地面各自保存四孔，切组和卸下只停用对应辅助',async t=>{
  const route=allocate(allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),30726,0,0,52303),32349)
  const items=[19,18].map(level=>item('双手剑','获得技能: 等级 '+level+' 鲜血地面'))
  const existing=['SupportMagnifiedAreaPlayerTwo','SupportElementalArmamentPlayerTwo','SupportImpalePlayer','ProlongedDurationSupportPlayerTwo']
  const plan={name:'双血池',gear:{主手:0,副手:1},weapon2:{},weapon3:{},route,skills:{...emptyLoadout(),level:93,
    groups:[link(skills.get('EvisceratePlayer'))],grantLinks:[{id:'SandDiskPlayer',supports:existing}]}}
  const library={items,active:0,plans:[plan]}
  const {get,click,wait,saved}=await openOffline(t,library)
  click('技能')
  const button=name=>get('[aria-label="'+name+'"]')
  await wait(()=>button('天赋授予 大漠之沙'))
  button('天赋授予 大漠之沙').click()
  await wait(()=>button('连接侵蚀之沙'))
  assert.ok(button('连接沙暴'))
  button('连接侵蚀之沙').click()
  await wait(()=>saved().skills.grantLinks[0].supports.length===5)
  assert.deepEqual(saved().skills.grantLinks[0].supports,[...existing,'SupportErodingSandsPlayer'])
  const links=['持久地面 II','持续时间延长 II','侵蚀地面','范围扩大 II']
  for(const [slot,level] of [['主手',19],['副手',18]]){
    const row=button('武器组 Ⅰ '+slot+' 鲜血地面')
    assert.ok(row.textContent.includes('等级 '+level))
    row.click()
    await wait(()=>get('.skillEditor [aria-label="已连接 0 / 4"]'))
    assert.equal(button('连接侵蚀之沙'),null)
    for(const [i,name] of links.entries()){
      button('连接'+name).click()
      await wait(()=>get('.skillEditor [aria-label="已连接 '+(i+1)+' / 4"]'))
    }
    assert.equal(get('.gemFinder .gemRow'),null)
  }
  await wait(()=>saved().skills.weaponLinks?.[1]?.supports.length===4)
  const restored={...library,plans:[saved()]}
  const report=describeBuild(selectPlan({mode:1},restored,{file:'测试',modified:''},''))
  const pools=report.weaponSkills.filter(w=>w.name==='鲜血地面')
  assert.deepEqual(pools.map(w=>[w.slot,w.level,w.sockets,w.counted,w.supports]),
    [['主手',19,4,4,links],['副手',18,4,4,links]])
  assert.deepEqual(restored.plans[0].skills.groups,plan.skills.groups)
  const base=character(restored,0,2).colors
  const colors=added=>({...base,red:base.red+added,blue:base.blue+added})
  assert.deepEqual(character(restored).colors,colors(4))
  delete restored.plans[0].gear.副手
  assert.deepEqual(character(restored).colors,colors(2))
  assert.equal(restored.plans[0].skills.weaponLinks.length,2)
  get('.linkedSupport [aria-label="移除侵蚀地面"]').click()
  await wait(()=>saved().skills.weaponLinks.find(w=>w.slot==='副手').supports.length===3)
  assert.equal(saved().skills.weaponLinks.find(w=>w.slot==='主手').supports.length,4)
})

test('离线成品从武器组 Ⅲ 的基础攻击补齐十绿，辅助筛选、满孔、移除和面板一致',async t=>{
  const {library,plan}=sample()
  addSixGreen(plan)
  plan.weapon3={} // Explicitly unequip to exercise the manual copy action.
  const {w,d,get,click,wait,saved}=await openOffline(t,library)
  assert.equal(d.querySelectorAll('.weaponSets button').length,3)
  click('技能')
  await wait(()=>get('.weaponSkillRow'))
  const start=get('[aria-label="辅助试算起手武器组"]')
  assert.equal(start.options[2].textContent,'起手武器组 Ⅲ')
  start.value='3'
  start.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>start.value==='3'&&get('.supportDetail'))
  assert.equal(saved().skills.mode,1)
  const third=d.querySelectorAll('.weaponSkillRow')[2]
  assert.match(third.textContent,/未装备主手/)
  third.click()
  await wait(()=>saved().skills.mode===3&&get('.weaponSets button'))
  click('从武器组 Ⅰ 复制主副手')
  await wait(()=>saved().weapon3?.主手===0)
  click('技能')
  await wait(()=>get('.weaponSkillRow'))
  assert.equal(d.querySelectorAll('.weaponSkillRow').length,3)
  assert.match(get('.supportMeter .c2').textContent,/还差 1 颗/)
  get('[aria-label="武器组 Ⅲ 主手 战弩射击"]').click()
  await wait(()=>get('.skillEditor .nativeSockets'))
  const color=get('[aria-label="辅助颜色"]')
  color.value='2'
  color.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>!get('.gemFinder .gemIcon.c1'))
  get('[aria-label="连接新星投射物"]').click()
  await wait(()=>get('.supportMeter .c2').textContent.includes('已生效'))
  assert.deepEqual(saved().skills.groups,plan.skills.groups)
  assert.deepEqual(saved().skills.weaponLinks.map(w=>w.supports.length),[3,3,3])
  assert.equal(get('.gemFinder .gemRow'),null)
  get('[aria-label="替换新星投射物"]').click()
  await wait(()=>get('.supportDetail'))
  const swap=get('[aria-label$="替换新星投射物"]:not(:disabled)[aria-label^="用"]')
  assert.ok(swap)
  swap.click()
  await wait(()=>saved().skills.weaponLinks[2].supports[2]!==green[2])
  assert.deepEqual(saved().skills.weaponLinks.slice(0,2).map(w=>w.supports),[green,green])
  d.querySelectorAll('.linkedSupport [aria-label^="移除"]')[2].click()
  await wait(()=>saved().skills.weaponLinks[2].supports.length===2)
  click('面板')
  await wait(()=>get('.setDamage'))
  assert.equal(d.querySelectorAll('.setDamage>div').length,3)
  assert.match(get('.supportMeter .c2').textContent,/还差 1 颗/)
})
