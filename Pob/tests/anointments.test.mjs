import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {ingredients,recipes,anointmentOnly} from '../src/anointments.ts'
import {parseStat} from '../src/affixes.ts'
import {parseItem} from '../src/parser.ts'
import {summarize,unmodelled} from '../src/totals.ts'
import {character} from '../src/character.ts'
import {active,allocate,bonuses,counts,emptyRoute,paths,readRoute,resolve,tree} from '../src/passives.ts'
import {emptyLoadout} from '../src/gems.ts'
import {buffed,defaults,row,withPassives} from '../src/battleRules.ts'
import {comboRage} from '../src/comboRage.ts'
import {encode,decode} from '../src/plans.ts'
import {nodeScorer} from '../src/treePlanning.ts'
import {preferences} from '../src/rating.ts'

const item=(category,...lines)=>parseItem(['物品类别: '+category,'稀有度: 稀有','测试',category,'--------',...lines].join('\n'))
const oil=(...names)=>item('项链','{ 强化 }',...names.map(name=>'配置 '+name))
const library=(amulet,attrs={})=>({active:0,items:[amulet],plans:[{name:'涂油',gear:{项链:0},route:emptyRoute(),
  skills:{...emptyLoadout(),level:90},...attrs}]})

test('国服强化、附魔和无标题文本整行解析，保留原文、材料次序和已有装备属性',()=>{
  for(const header of ['{ 强化 }','{附魔词缀}','{ 附魔属性 }','{ enchantMods }','{ 显式词缀 }','']){
    const raw=header?'配置 兽性怒火':'配置　兽性怒火 (enchant)'
    const a=item('项链',header,raw,'--------','+25 生命上限')
    assert.equal(a.mods[0].stats[0].statId,'anoint:10873')
    assert.equal(a.mods[0].stats[0].raw,raw)
    assert.deepEqual(a.anointments,[10873])
    assert.deepEqual(a.unmatched,[])
    const t=summarize([a],{项链:0})
    assert.equal(t.totals.maximum_life,25)
    assert.deepEqual(t.excluded,[])
    assert.equal(t.bonuses.size,0)
  }
  assert.equal(ingredients(10873),'稀释的液化愤怒 → 液化憎恶 → 浓缩的液化恐惧')
  assert.equal(parseStat('配置：守刃者').statId,parseStat('配置 Bladekeeper').statId)
  assert.equal(parseStat('配置 2 个恶劣之珠宝插槽').statId,'mod:配置#个恶劣之珠宝插槽')
})

test('兽性怒火同时参与近战回怒和每十层物理增伤，装备不提供路线或天赋点',()=>{
  const lib=library(oil('兽性怒火')),plan=lib.plans[0]
  const saved=encode(lib),p=character(decode(saved))
  assert.deepEqual(p.route.ids,[])
  assert.equal(counts(p.route).total,0)
  assert.deepEqual(paths(p.route,0).to(10873),paths(emptyRoute(),0).to(10873))
  assert.equal(p.skillStats.get('近战击中获得怒火'),1)
  assert.equal(p.skillStats.get('每10怒火物理伤害%'),12)
  assert.deepEqual(p.extra,[])
  const phys=rage=>buffed(p,{...defaults,rageEnabled:true,rage}).skillStats.get('物理伤害%')??0
  assert.deepEqual([9,10,19,20,30].map(phys),[0,12,12,24,36])
  const tracker=comboRage(0,p)
  tracker.hit(0,p,1,0)
  tracker.hit(0.4,p,1,0)
  tracker.hit(0.5,p,1,0)
  assert.equal(tracker.value(1),2)
  assert.deepEqual(nodeScorer(lib,defaults,preferences({}))(10873).single.omitted,[])
  assert.equal(encode(lib),saved)
  plan.gear={}
  assert.equal(character(lib).skillStats.has('近战击中获得怒火'),false)
})

test('多条涂油按生效武器组和已点天赋去重，旧版专属点、独立树、卸下或失效均不串组',()=>{
  const a=oil('壮汉','兽性怒火','兽性怒火')
  const route={...emptyRoute(),ids:[10873],weapons:{10873:1}}
  const lib=library(a,{route})
  lib.items.push(item('单手剑','{ 强化 }','配置 壮汉'),item('单手剑','{ 强化 }','配置 典范'))
  const plan=lib.plans[0]
  plan.gear.主手=1
  plan.weapon2={主手:2}
  const p=character(lib),alt=p.alternate()
  assert.equal(p.totals.get('力量'),25)
  assert.equal(alt.totals.get('力量'),30)
  assert.equal(p.totals.get('近战击中获得怒火'),1)
  assert.equal(alt.totals.get('近战击中获得怒火'),1)
  assert.equal(active(alt.route,10873,2),false)
  assert.equal(p.anointments.at(-1).duplicate,'tree')
  assert.equal(alt.anointments.at(-1).duplicate,'gear')
  plan.route=allocate(emptyRoute(),10873)
  plan.route2=emptyRoute()
  assert.equal(character(lib).anointments.at(-1).duplicate,'tree')
  assert.equal(character(lib,0,2).totals.get('近战击中获得怒火'),1)
  a.requiredLevel=95
  assert.equal(character(lib,0,2).totals.has('近战击中获得怒火'),false)
  assert.equal(character(lib,0,2).totals.get('力量'),5)
})

test('涂油可为其他装备补属性，不能满足自身需求，通灵魔符不把项链涂油算给角色',()=>{
  const lib=library(oil('壮汉'))
  const plan=lib.plans[0],base=row(character(library(item('项链'))),'力量')
  lib.items.push(item('手套','需求: 力量 '+(base+20)))
  plan.gear.手套=1
  assert.equal(character(lib).activeGear.手套,1)
  lib.items[0].requirements.力量=base+1
  assert.deepEqual(character(lib).activeGear,{})
  delete lib.items[0].requirements.力量
  plan.route.ids=[39935]
  const minion=character(lib)
  assert.equal(row(minion,'力量'),base)
  assert.match(minion.excluded.find(unmodelled).reason,/召唤生物/)
})

test('按武器与战斗条件计算其他涂油，独有天赋只进入效果，保留未模拟说明',()=>{
  const lib=library(oil('刀刃乱舞','杀手本能','典范','先祖之恩','元素调和','增幅血肉'))
  const p=character(lib)
  assert.equal(p.totals.get('攻击速度%'),10)
  assert.equal(p.totals.get('技能品质'),5)
  assert.equal(p.totals.get('元素抗性上限%'),1)
  assert.equal(p.totals.get('曝露效果%'),25)
  assert.equal(withPassives(p,{...defaults,lowLife:true,fullLife:false}).skillStats.get('攻击伤害%'),60)
  assert.equal(withPassives(p,{...defaults,rageEnabled:true,rage:23}).skillStats.get('闪避值%'),23)
  assert.deepEqual(p.extra,[{id:17696,lines:['获得 2 个额外技能栏位']}])
  assert.equal(resolve(p.route,17696).name,'增幅血肉')
  assert.throws(()=>readRoute({...emptyRoute(),ids:[20686]}))
  lib.items.push(item('单手剑'),item('单手剑'))
  lib.plans[0].gear={项链:0,主手:1,副手:2}
  assert.equal(character(lib).totals.get('攻击速度%'),18)
})

test('同名不猜，允许按名称加编号消歧，误填、版本冲突和无配方天赋不提供收益',()=>{
  const p=character(library(oil('精准打击','爆破专家 #27417','兽性怒火 #25482','兽性怒火后缀','巨人之血','雄伟英姿')))
  assert.deepEqual(p.anointments,[])
  assert.deepEqual(p.excluded.map(e=>e.code),['ambiguous','conflict','unknown','unknown','unknown','unknown'])
  assert.ok(p.excluded.every(unmodelled))
  const picked=character(library(oil('精准打击 #45177')))
  assert.equal(picked.totals.get('敏捷'),10)
  assert.equal(picked.totals.get('命中值%'),20)
  assert.equal(picked.totals.has('攻击范围效果%'),false)
  assert.deepEqual(character(library(item('项链','{ 未核对 }','配置 壮汉'))).anointments,[])
})

test('完整配方目录逐条核对解析、天赋归属、数值、条件与遗留效果',()=>{
  assert.equal(recipes.size,963)
  const bare=character(library(item('项链')))
  for(const r of recipes.values()){
    const text=r.name+' #'+r.id
    if(r.conflict)continue
    const lib=library(oil(text)),p=character(lib)
    assert.equal(p.anointments[0]?.id,r.passive,text)
    assert.deepEqual(p.excluded,[],text)
    assert.ok(tree.has(r.passive)!==anointmentOnly.has(r.passive),text)
    const expected=bonuses({...bare.route,ids:[r.passive]},1,bare.hands,bare.colors)
    for(const [k,v] of expected.totals)assert.equal(p.totals.get(k),v,text+' '+k)
    for(const key of ['conditional','extra','inactive'])assert.deepEqual(p[key],expected[key],text)
    assert.ok([...p.skillStats.values()].every(Number.isFinite),text)
  }
})

test('离线装备卡、天赋汇总和节点详情能显示涂油，定位后仍未花点',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,el=s=>d.querySelector(s)
  w.localStorage.setItem('pob.cn.plans.1',encode(library(oil('兽性怒火','典范','精准打击'))))
  w.Path2D=class {moveTo(){} lineTo(){}}
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({measureText:()=>({width:50})},{get:(o,k)=>o[k]??(()=>{})})
  w.requestAnimationFrame=f=>w.setTimeout(f,1)
  w.cancelAnimationFrame=i=>w.clearTimeout(i)
  w.eval(el('script').textContent)
  async function wait(test){
    for(let i=0;i<200&&!test();i++)await new Promise(r=>setTimeout(r,20))
    assert.ok(test(),String(test))
  }
  await wait(()=>el('.inventory .row'))
  el('.inventory .row').click()
  await wait(()=>el('.stat.anointment'))
  assert.match(el('.stat.anointment').textContent,/配置 兽性怒火.*稀释的液化愤怒.*近战击中时获得 1 怒火.*提高 12%/)
  assert.doesNotMatch(d.body.textContent,/未识别\s*配置 兽性怒火/)
  assert.match(d.body.textContent,/天赋重名.*#19183.*#45177/)
  ;[...d.querySelectorAll('.pageTabs button')].find(b=>b.textContent==='天赋树').click()
  await wait(()=>el('.inspectorTabs'))
  el('.inspectorTabs button:last-child').click()
  await wait(()=>el('.nodeSummary'))
  assert.match(el('.nodeSummary').textContent,/装备涂油.*兽性怒火.*典范.*近战击中获得怒火/)
  el('.nodeSummary .otherEffects button').click()
  await wait(()=>el('.nodeTitle')?.textContent.includes('兽性怒火'))
  assert.match(el('.nodeActions').textContent,/涂油 · 稀释的液化愤怒 → 液化憎恶 → 浓缩的液化恐惧/)
  assert.deepEqual(decode(w.localStorage.getItem('pob.cn.plans.1')).plans[0].route.ids,[])
})
