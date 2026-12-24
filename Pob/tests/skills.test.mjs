import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {skills,supports,link,emptyLoadout,ledger,readLoadout,reservation,conflict,detach,matches} from '../src/gems.ts'
import {character,round} from '../src/character.ts'
import {defaults,supplies} from '../src/battleRules.ts'
import {previewHit} from '../src/damage.ts'
import {spellHit} from './spellReference.mjs'
import {decode,encode,merge} from '../src/plans.ts'

const base=id=>link(skills.get(id))
const arc=()=>base('ArcPlayer')
const fast=supports.get('SupportRapidCastingPlayer')
const clarity=supports.get('SupportClarityPlayer')
const fixture=()=>decode(readFileSync('examples/技能对比示例.json','utf8'))
test('精准与清晰按所在组、启用状态和精魂余额生效，同类增益只取最高阶',()=>{
  const ash={...base('HeraldOfAshPlayer'),supports:['SupportPrecisionPlayer',clarity.id]}
  const heal={...base('TimeOfNeedPlayer'),weaponSet:2,supports:['SupportPrecisionPlayerTwo','SupportClarityPlayerTwo']}
  const sheet={...emptyLoadout(),level:80,spirit:120,groups:[ash,heal]}
  const library={items:[],active:0,plans:[{gear:{},skills:sheet}]}
  const check=(mode,used,bonus)=>{
    const p=character(library,0,mode)
    assert.equal(p.spirit.used,used)
    assert.equal(p.skillStats.get('命中值%')??0,bonus)
    const mana=p.rows.find(r=>r.name==='魔力上限').value
    assert.equal(round(supplies(p,defaults).regen),round(mana*0.04*(1+bonus/100)))
  }
  check(1,50,30)
  check(2,120,50)
  sheet.spirit=119
  check(2,120,0)
  heal.enabled=false
  check(2,50,30)
  ash.enabled=false
  check(1,0,0)
})
test('六个法术逐级核对通用伤害计算与独立简表',()=>{
  const p=character({items:[],plans:[{gear:{}}],active:0})
  const spells=[...skills.values()].filter(s=>s.hits)
  assert.equal(spells.length,6)
  for(const s of spells)for(let level=s.tier;level<=20;level++){
    const g={...link(s),level}
    const ref=spellHit(g,p.totals),hit=previewHit(g,p)
    assert.ok(Math.abs(hit.dps-ref.dps)<1e-6,s.name+' '+level)
    assert.ok(Math.abs(hit.average-ref.average)<1e-6,s.name+' '+level)
  }
})
test('目录中的简中和英文名、等阶、等级数据齐全，所有组合都可以执行初筛',()=>{
  assert.equal(skills.size,290)
  assert.equal(supports.size,484)
  let accepted=0
  for(const g of [...skills.values(),...supports.values()]){
    assert.ok(g.name&&g.en&&g.tier>0&&g.tags.length>0)
    assert.ok(!/[?/:#]/.test(decodeURIComponent(g.path)))
    if(g.support) continue
    assert.equal(g.req.length,20)
    const group=link(g)
    for(const level of [g.tier,20]){
      const sample={...group,level}
      const hit=spellHit(sample,new Map())
      if(g.hits) assert.ok(hit?.dps>0)
      const r=reservation(sample)
      if(g.spirit) assert.ok(r.total>0)
      assert.deepEqual(readLoadout({...emptyLoadout(),groups:[sample]}).groups[0],sample)
    }
    for(const s of supports.values()) if(!conflict(group,s)) accepted++
  }
  assert.ok(accepted>1000&&accepted<skills.size*supports.size)
})
test('辅助按逆波兰表达式、技能类型、召唤物、已连接和同族排除',()=>{
  assert.ok(matches(['A','B','NOT','AND','C'],new Set(['A'])))
  assert.ok(!matches(['A','B','NOT','AND','C'],new Set(['A','B'])))
  const group=arc()
  assert.equal(conflict(group,fast),'')
  assert.ok(conflict(group,clarity))
  assert.ok(conflict(group,supports.get('SupportRapidAttacksPlayer')))
  group.supports.push(fast.id)
  assert.match(conflict(group,fast),/已连接/)
  assert.match(conflict(group,supports.get('SupportRapidCastingPlayerTwo')),/同组/)
  assert.equal(detach(group,fast.id).supports.length,0)
  assert.equal(conflict(base('SummonSkeletalSnipersPlayer'),supports.get('SupportRapidAttacksPlayer')),'')
})
test('威吓可同时辅助战吼和震波，分别检查类型、触发限制和同族冲突',()=>{
  const brutality=supports.get('SupportBrutalityPlayer'),rage=supports.get('SupportRagePlayer')
  const cry=base('IntimidatePlayer')
  for(const support of [brutality,rage,supports.get('SupportEnragedWarcryPlayer')]){
    assert.equal(conflict(cry,support),'')
    cry.supports.push(support.id)
  }
  assert.deepEqual(readLoadout({...emptyLoadout(),groups:[cry]}).groups[0],cry)
  assert.deepEqual(detach(cry,brutality.id).supports,cry.supports.slice(1))
  assert.match(conflict(cry,supports.get('SupportRagePlayerTwo')),/同组/)
  assert.ok(conflict(cry,supports.get('SupportCadencePlayer')))
  assert.ok(conflict(cry,{...fast,need:['Melee','Warcry','AND'],ban:[]}))
  assert.ok(conflict(base('AncestralCryPlayer'),rage))
  assert.ok(!skills.get(cry.id).types.includes('Melee'))
})
test('风舞者的飓风之力可连四个击中与范围辅助，和本体的精魂保留分开校验',()=>{
  const wind={...base('WindDancerPlayer'),level:18,
    supports:['SupportMagnifiedAreaPlayerTwo','SupportBlindPlayerTwo','SupportMaimPlayer','SupportPinPlayer']}
  const sheet=readLoadout({...emptyLoadout(),level:91,spirit:30,groups:[wind]})
  assert.deepEqual(sheet.groups[0],wind)
  assert.deepEqual(ledger(sheet),{left:0,used:30,unknown:0})
  assert.equal(conflict(wind,clarity),'')
  assert.equal(reservation({...wind,supports:[...wind.supports,clarity.id]}).total,40)
  assert.match(conflict(wind,supports.get('SupportMagnifiedAreaPlayer')),/同组/)
  for(const id of ['SupportRapidAttacksPlayerTwo','SupportRagePlayer','SupportMomentumPlayer'])
    assert.ok(conflict(wind,supports.get(id)),id)
  assert.ok(conflict(wind,{...fast,need:['Hit','Persistent','AND'],ban:[]}))
  assert.ok(conflict(base('BerserkPlayer'),supports.get('SupportMaimPlayer')))
})
test('巨狼猛扑的辅助可分别作用于跃击和掠食者印记，印记不能借用跃击的命中标签',()=>{
  const pounce={...base('WolfPouncePlayer'),level:18,weaponSet:3,
    supports:['SupportCooldownRecoveryPlayerTwo','SupportRapidAttacksPlayerTwo','SupportMarkForDeathPlayerTwo','SupportMarkOfSiphoningPlayerTwo']}
  const sheet=readLoadout({...emptyLoadout(),level:91,mode:3,groups:[pounce]},true)
  assert.deepEqual(sheet.groups[0],pounce)
  assert.equal(conflict(pounce,supports.get('ProlongedDurationSupportPlayerTwo')),'')
  assert.match(conflict(pounce,supports.get('SupportMarkOfSiphoningPlayer')),/同组/)
  assert.ok(conflict(pounce,{...fast,need:['Hit','Mark','AND'],ban:[]}))
  assert.ok(conflict(base('EngagePlayer'),supports.get('SupportMarkForDeathPlayerTwo')))
  assert.ok(!skills.get(pounce.id).types.includes('Mark'))
})
test('逐级精魂，数量，辅助额外保留和倍率，品质效率，未知保留与手动覆盖',()=>{
  const sniper={...base('SummonSkeletalSnipersPlayer'),count:3}
  assert.equal(reservation(sniper).total,270)
  sniper.level=20
  sniper.supports.push('SupportHulkingMinionsPlayer')
  assert.equal(reservation(sniper).total,117)
  const ghost={...base('GhostDancePlayer'),quality:20,supports:[clarity.id]}
  assert.equal(reservation(ghost).total,33)
  const unknown=base('BlasphemyPlayer')
  assert.equal(reservation(unknown).total,null)
  const loadout={...emptyLoadout(),spirit:30,groups:[unknown,ghost,{...sniper,enabled:false}]}
  assert.deepEqual(ledger(loadout),{left:-3,used:33,unknown:1})
  unknown.override=60
  assert.deepEqual(ledger(readLoadout(loadout)),{left:-63,used:93,unknown:0})
})
test('技能存档可与 v1 至 v3 合并，并拒绝非法等级、未知 ID、冲突辅助与错误版本',()=>{
  const lib=fixture(),data=JSON.parse(encode(lib))
  assert.equal(data.version,4)
  const old=decode(readFileSync('examples/天赋对比示例.json','utf8'))
  const combined=merge(old,lib)
  assert.deepEqual(decode(encode(combined)),combined)
  for(const patch of [{version:'old'},{level:0},{mode:3},{spirit:-1},{groups:[null]}]){
    assert.throws(()=>readLoadout({...lib.plans[0].skills,...patch}))
  }
  for(const patch of [{quality:21},{count:2},{level:4},{id:fast.id},{enabled:1},{override:0},
    {supports:[fast.id,fast.id]},{supports:['missing']},{supports:[clarity.id]}]){
    const broken=structuredClone(data)
    Object.assign(broken.plans[0].skills.groups[0],patch)
    assert.throws(()=>decode(JSON.stringify(broken)),/技能组合/)
  }
  data.version=3
  assert.throws(()=>decode(JSON.stringify(data)))
})
test('角色面板合并天赋、装备与等级，并单独统计武器物理秒伤',()=>{
  const demo=fixture()
  assert.deepEqual(character(demo).rows.slice(0,6).map(r=>r.value),[7,7,30,198,146,0])
  assert.equal(character(demo,1).rows[5].value,10)
  const armour=character(decode(readFileSync('examples/天赋对比示例.json','utf8')))
  assert.equal(armour.rows[6].value,12)
  assert.equal(armour.rows[7].value,16)
  const gloves=decode(readFileSync('examples/手套对比示例.json','utf8'))
  assert.equal(character(gloves,1).rows[3].value-character(gloves,0).rows[3].value,8)
  assert.equal(character(gloves,1).rows[8].value-character(gloves,0).rows[8].value,1)
  const sword=decode(JSON.stringify({format:'pob-cn',version:1,active:0,
    plans:[{name:'测试',gear:{主手:0}}],raw:[readFileSync('src/batch.txt','utf8').split('物品类别: 项链')[0]]}))
  assert.equal(character(sword).weapon.dps,16.28)
})
test('电弧在相同等级下的暴击期望、施法速度、总增和未支持效果',()=>{
  const a=character(fixture()),b=character(fixture(),1)
  const hit=spellHit(a.loadout.groups[0],a.totals),other=spellHit(b.loadout.groups[0],b.totals)
  assert.equal(hit.lo,3)
  assert.equal(hit.hi,59)
  assert.equal(hit.crit,9)
  assert.equal(round(hit.dps),38.86)
  assert.equal(other.crit,0)
  assert.equal(round(other.dps),36.64)
  assert.equal(spellHit(base('LightningArrowPlayer'),a.totals),undefined)
  const g=arc()
  g.supports.push([...supports.values()].find(s=>!conflict(g,s)&&!s.spell).id)
  assert.equal(spellHit(g,new Map()).ignored.length,1)
})


test('离线成品可对比同名法术，复制方案后断开辅助不改变原件',async t=>{
  const {JSDOM}=await import('jsdom')
  const {storageKey}=await import('../src/plans.ts')
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,wait=()=>new Promise(r=>setTimeout(r,80))
  w.localStorage.setItem(storageKey,encode(fixture()))
  w.eval(d.querySelector('script').textContent)
  await new Promise(r=>setTimeout(r,250))
  async function click(label){
    const b=[...d.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label)
    assert.ok(b&&!b.disabled,label)
    b.click()
    await wait()
  }
  await click('面板')
  const select=d.querySelector('[aria-label=对比方案]')
  select.value='1'
  select.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.match(d.querySelector('.damageNumbers').textContent,/综合秒伤44.37.*对比方案秒伤 41.63当前 \+2.74/)
  await click('技能')
  await click('复制')
  await click('保存')
  await click('移除快速施法 I')
  const result=decode(w.localStorage.getItem(storageKey))
  assert.equal(result.active,2)
  assert.deepEqual(result.plans[0].skills.groups[0].supports,[fast.id])
  assert.deepEqual(result.plans[2].skills.groups[0].supports,[])
})

