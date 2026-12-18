import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {character} from '../src/character.ts'
import {defaults,mappingDefaults,readConditions,buffed} from '../src/battleRules.ts'
import {battle} from '../src/battle.ts'
import {simulateCombo} from '../src/combo.ts'
import {defaultCombo,makeStep} from '../src/comboSteps.ts'
import {decode,encode,sceneConditions,storageKey} from '../src/plans.ts'
import {withSettings} from '../src/saveFiles.ts'
import {link,skills} from '../src/gems.ts'
import {battle as query,gains} from '../assistant/combat.ts'
import {swap} from '../assistant/gear.ts'

const path='examples/双持测试.json'
const read=()=>decode(readFileSync(path,'utf8'))
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
const run=(tool,args)=>tool.run(tool.inputSchema.parse({file:'Pob/'+path,...args}))

test('刷图单次命中独立计数，主目标击杀时间不被群体秒伤缩短，连锁按实际段数',()=>{
  const lib=read(),p=character(lib),groups=p.loadout.groups
  const sand=groups[5],combo={enabled:true,steps:[makeStep(groups,sand)]}
  const c={...mappingDefaults,evasion:0,targets:4,rounds:1}
  const single=battle(sand,p,{...c,targets:1}),pack=battle(sand,p,c)
  near(pack.total,single.total*4)
  near(pack.mainDps,single.total)
  near(pack.ttk,single.ttk)
  const one=simulateCombo(p,c,combo),score=simulateCombo(p,c,combo,'cycles')
  assert.equal(one.cycle.rounds,1)
  const intermittent={enabled:true,steps:[{...combo.steps[0],every:3}]}
  near(simulateCombo(p,c,intermittent).damage,one.damage)
  assert.equal(score.cycle.warmup,0)
  assert.equal(score.rows[0].casts,1)
  near(score.dps,one.dps)
  near(one.damage,one.mainDamage*4)
  const charged=simulateCombo(p,{...c,projectiles:0},defaultCombo(groups))
  assert.ok(charged.rows[2].damage>charged.rows[2].mainDamage*4)
  near(charged.damage,charged.rows.reduce((n,r)=>n+r.damage,0))
  assert.equal(simulateCombo(p,{...c,rounds:2},combo,'cycles').cycle.warmup,2)
})

test('战旗、威吓与自定义技能增益可独立缩放，固定效果不消耗动作',()=>{
  const lib=read(),p=character(lib),groups=p.loadout.groups
  const combo=defaultCombo(groups),c={...defaults,evasion:0,armour:0}
  const calc=(patch={})=>simulateCombo(p,{...c,...patch},combo)
  const off=calc(),full=calc({banner:2}),half=calc({banner:2,bannerEffect:50})
  near(calc({banner:2,bannerEffect:0}).dps,off.dps)
  assert.ok(full.dps>half.dps&&half.dps>off.dps)
  assert.equal(half.actions,off.actions)
  assert.equal(half.rows[3].casts,0)
  const partial=calc({intimidate:true,intimidateEffect:50})
  near(partial.damage,off.damage*1.05)
  near(partial.seconds,off.seconds)
  near(battle(groups[5],p,{...c,intimidate:true,intimidateEffect:30}).total,battle(groups[5],p,c).total*1.03)
  const spell=link(skills.get('ArcPlayer'))
  groups.push(spell,spell)
  const manual=readConditions({...c,'more:ArcPlayer':30,'area:ArcPlayer':20,'speed:ArcPlayer':12,'taken:ArcPlayer':20,'effect:ArcPlayer':50})
  const scaled=buffed(p,manual).skillStats,base=buffed(p,c).skillStats
  for(const [key,bonus] of [['范围效果%',10],['攻击速度%',6],['手填敌人承伤%',10]])
    near(scaled.get(key),(base.get(key)??0)+bonus)
  near(calc({...manual,'enabled:ArcPlayer':0}).dps,off.dps)
  near(calc({...manual,'effect:ArcPlayer':0}).dps,off.dps)
  assert.ok(calc(manual).dps>off.dps)
})

test('存档区分首领与刷图，助手按场景选择目标和权重，拒绝跨场景错误',()=>{
  const lib=read()
  lib.scene='mapping'
  lib.conditions={...defaults,model:'map',targets:6}
  lib.mappingConditions={...mappingDefaults,grade:2,targets:7,banner:2,bannerEffect:35}
  const saved=decode(encode(lib))
  assert.equal(sceneConditions(saved).targets,7)
  assert.equal(sceneConditions(saved).grade,2)
  assert.equal(sceneConditions(saved).bannerEffect,35)
  assert.equal(sceneConditions(saved,'boss').targets,1)
  assert.equal(sceneConditions(saved,'boss').model,'map')
  assert.equal(sceneConditions(saved,'boss').banner,0)
  const args={scene:'mapping',skill:'沙暴斩',conditions:{targets:6}}
  const r=run(query,args)
  near(r.rotation.dps,r.rotation.mainDps*6)
  assert.equal(r.target.name,'普通怪物')
  assert.equal(run(gains,args).areaWeight,60)
  assert.equal(run(gains,{...args,weights:{area:25}}).areaWeight,25)
  assert.equal(run(swap,{...args,item:4}).weights.area,60)
  assert.equal(run(gains,{scene:'boss'}).areaWeight,10)
  for(const inputs of [{scene:'boss',conditions:{targets:3}},{scene:'mapping',target:'地图首领'},
    {scene:'mapping',conditions:{targets:1.5}},{conditions:{bannerEffect:101}},{conditions:{'effect:ArcPlayer':150}}])
    assert.throws(()=>run(query,inputs))
})

test('旧浏览器的首领战连招、轮数和范围权重迁入存档，不覆盖刷图或已保存的编排',t=>{
  const lib=read(),plan=lib.plans[0]
  const key=JSON.stringify(['local',plan.name])
  const combo={enabled:true,steps:[makeStep(plan.skills.groups,plan.skills.groups[5])]}
  const cached={'pob.cn.combos.1':{[key]:combo},'pob.cn.battle.1':{rounds:10},'pob.cn.rating.2':{area:35}}
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>JSON.stringify(cached[k])??null}})
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous)
    else delete globalThis.localStorage})
  const migrated=decode(encode(withSettings(lib)))
  assert.equal(migrated.plans[0].combat.boss.combo.steps.length,1)
  assert.equal(migrated.plans[0].combat.mapping,undefined)
  assert.equal(migrated.conditions.rounds,10)
  assert.equal(migrated.weights.area,35)
  assert.equal(sceneConditions(migrated,'mapping').rounds,10)
  assert.equal(migrated.weights.mappingArea,60)
  combo.enabled=false
  assert.equal(withSettings(migrated).plans[0].combat.boss.combo.enabled,true)
})

test('离线页切换场景隔离顺序、目标、增益、单轮和权重，另存后在新浏览器重开',async t=>{
  async function page(cache){
    const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#monster',runScripts:'outside-only'})
    t.after(()=>w.close())
    for(const [k,v] of Object.entries(cache))w.localStorage.setItem(k,v)
    const d=w.document,find=s=>d.querySelector(s),label=s=>find('[aria-label="'+s+'"]')
    const wait=async check=>{
      for(let i=0;i<150;i++){
        if(check())return
        await new Promise(resolve=>setTimeout(resolve,20))
      }
      assert.fail(String(check))
    }
    w.eval(find('script').textContent)
    await wait(()=>find('.monsterNumbers strong'))
    const settle=()=>new Promise(resolve=>setTimeout(resolve,35))
    const click=async title=>{
      const button=[...d.querySelectorAll('button')].find(el=>el.textContent.trim()===title)
      assert.ok(button&&!button.disabled,title)
      button.click()
      await settle()
    }
    const input=async (name,value)=>{
      const el=label(name)
      assert.ok(el,name)
      Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(el,String(value))
      el.dispatchEvent(new w.Event('input',{bubbles:true}))
      await settle()
    }
    return {w,click,find,input,label,wait,settle}
  }
  const lib=read()
  const a=await page({[storageKey]:encode(lib)})
  const {click,find,input,label,settle}=a
  const dps=()=>find('.monsterNumbers strong').textContent
  await click('评分权重')
  assert.equal(label('刷图权重').value,'60')
  await input('刷图权重',73)
  await click('应用设置')
  await click('地图首领')
  await click('多轮')
  await input('循环次数',1)
  assert.ok(label('循环次数'))
  await input('循环次数',3)
  await input('首领秒伤权重',90)
  label('上移第 2 步').click()
  await settle()
  const boss=dps(),first=label('第 1 步技能或效果').value
  await click('刷图')
  assert.ok(!label('指定首领'))
  assert.equal(label('循环次数').value,'10')
  await click('单轮')
  assert.notEqual(label('第 1 步技能或效果').value,first)
  assert.equal(label('每次命中单位数').value,'5')
  assert.match(find('.cycleSummary').textContent,/单轮伤害/)
  assert.match(find('.cycleSummary').textContent,/收招后自动结算/)
  assert.equal(find('input[aria-label="收招后观察（秒）"]'),null)
  await input('每次命中单位数',8)
  await click('稀有怪物')
  await input('群体秒伤权重',20)
  label('移除第 2 步').click()
  await settle()
  label('战旗效果').click()
  await settle()
  await input('战旗生效比例 %',45)
  const mapping=dps()
  assert.notEqual(mapping,boss)
  await click('面板')
  assert.equal(find('.damageNumbers strong').textContent,mapping)
  await click('首领战')
  assert.equal(find('.damageNumbers strong').textContent,boss)
  await click('战斗设置')
  assert.equal(label('第 1 步技能或效果').value,first)
  assert.equal(label('战旗效果').checked,false)
  assert.equal(label('循环次数').value,'3')
  assert.equal(label('首领秒伤权重').value,'90')
  assert.equal(label('每次命中单位数'),null)
  await click('刷图')
  assert.equal(dps(),mapping)
  await click('保存')
  await click('确认保存')
  const [key]=Object.keys(a.w.localStorage).filter(k=>k.startsWith('pob.cn.save.1.'))
  assert.ok(key)
  const b=await page({[key]:a.w.localStorage.getItem(key)})
  await b.click('打开存档')
  await b.click('打开')
  await b.wait(()=>b.label('每次命中单位数')?.value==='8')
  assert.equal(b.find('.monsterNumbers strong').textContent,mapping)
  assert.equal(b.label('群体秒伤权重').value,'20')
  assert.equal(b.label('战旗生效比例 %').value,'45')
  assert.equal(b.label('第 2 步技能或效果'),null)
  await b.click('评分权重')
  assert.equal(b.label('刷图权重').value,'73')
  await b.click('取消')
  await b.click('首领战')
  assert.equal(b.find('.monsterNumbers strong').textContent,boss)
})
