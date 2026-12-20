import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {assessSwap,baseline} from '../src/assessment.ts'
import {defaults,ids} from '../src/battleRules.ts'
import {comparisons} from '../src/comparison.ts'
import {bases,blank,preview,saveDraft} from '../src/craft.ts'
import {captureFocus,restoreFocus} from '../src/encounter.ts'
import {emptyLoadout,skills,link} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {decode,encode,prepareImport,SnapshotMismatch,storageKey} from '../src/plans.ts'
import {allocate,emptyRoute} from '../src/passives.ts'

const item=(type,...lines)=>parseItem(['物品类别: '+type,'稀有度: 普通','测试'+type,'--------',...lines].join('\n'))
const make=(gear={},groups=[])=>({name:'测试',gear,skills:{...emptyLoadout(),level:16,groups}})
const group=id=>link(skills.get(id))
const sword=()=>item('单手剑','物理伤害: 10-20','每秒攻击次数: 1.55','暴击率: 5%')
const library=(items,...plans)=>({items,plans,active:0})

test('副手冲突返回拒绝理由，切换双手武器和弓保留正确的关联槽位',()=>{
  const items=[sword(),item('箭袋'),item('盾牌'),item('双手剑'),item('弓')]
  const pick=(gear,id)=>comparisons(items,gear,id)[0]
  const original={主手:0,副手:2}
  assert.match(pick(original,1).blocked,/箭袋/)
  assert.match(pick({主手:3},2).blocked,/双手剑/)
  assert.deepEqual(pick(original,3).affected,['主手','副手'])
  assert.deepEqual(pick(original,3).next,{主手:3})
  assert.deepEqual(pick({主手:4},1).next,{主手:4,副手:1})
  assert.deepEqual(original,{主手:0,副手:2})
})

test('替换腰带联动力量、生命和其他装备需求，候选不能靠自身力量满足穿戴',()=>{
  const items=[item('腰带','+18 生命上限','+7 力量'),item('腰带','冰霜抗性 +9%'),
    item('护甲','需求: 力量 12'),item('手套','需求: 等级 80','需求: 力量 40','+50 力量')]
  const plan=make({腰带:0,胸甲:2})
  const original=structuredClone({items,plan})
  const start=baseline(items,plan,defaults)
  const option=comparisons(items,plan.gear,1)[0]
  assert.equal(option.changes.find(r=>r.key==='maximum_life').delta,-18)
  const result=assessSwap(start,option.next)
  assert.equal(result.rows.find(r=>r.name==='生命上限').delta,-32)
  assert.equal(result.rows.find(r=>r.name==='冰霜抗性').delta,9)
  assert.ok(result.issues.some(s=>s.includes('胸甲需要力量')))
  assert.equal(result.damage,undefined)
  const high=assessSwap(start,{...plan.gear,手套:3})
  assert.ok(high.issues.some(s=>s.includes('等级 80')))
  assert.ok(high.issues.some(s=>s.includes('手套需要力量')))
  assert.deepEqual({items,plan},original)
})

test('戒指逐槽试穿，固定精魂与自动精魂分开提示，武器失效不能报零伤害',()=>{
  const g=group(ids.blood)
  const plan=make({主手:0,左戒:1,右戒:2},[g,group(ids.banner)])
  const items=[sword(),item('戒指','+30 精魂'),item('戒指','+10 生命上限'),item('戒指','+15 生命上限')]
  const [left,right]=comparisons(items,plan.gear,3)
  const start=baseline(items,plan,defaults,g)
  const a=assessSwap(start,left.next),b=assessSwap(start,right.next)
  assert.ok(a.issues.some(s=>s.includes('精魂不足')))
  assert.equal(a.rows.find(r=>r.name==='剩余精魂').delta,-30)
  assert.equal(b.rows.find(r=>r.name==='生命上限').delta,5)
  assert.equal(b.rows.some(r=>r.name==='剩余精魂'),false)
  assert.equal(assessSwap(start,{}).damage.to,null)
  const fixed=baseline(items,{...plan,skills:{...plan.skills,spirit:30}},defaults,g)
  assert.match(assessSwap(fixed,left.next).notes.join(' '),/固定为 30.*缺少 30/)
})

test('新建的所有基底带出属性需求，旧版模拟原文可以精确恢复，篡改失败',()=>{
  const keys={str:'力量',dex:'敏捷',int:'智慧'}
  for(const b of bases){
    const it=preview(blank(b))
    for(const [k,name] of Object.entries(keys))assert.equal(it.requirements[name],b.requirements[k],b.name)
  }
  const d=blank(bases.find(b=>b.name==='绳索袖带'))
  const obj=JSON.parse(encode(library([saveDraft(d)],make())))
  obj.entries[0].raw=preview(d,true).raw
  const before=JSON.stringify(obj)
  const restored=decode(before)
  assert.deepEqual(restored.items[0].requirements,{力量:6,智慧:6})
  assert.deepEqual(JSON.parse(encode(restored)),obj)
  obj.entries[0].raw+='\n+1 力量'
  assert.throws(()=>decode(JSON.stringify(obj)))
})

test('选中形态随唯一技能恢复，重复技能换序、失效形态、删除需复核',()=>{
  const a=group(ids.charged),b={...a,level:a.level+1}
  const focus=captureFocus([a],a,2)
  assert.equal(restoreFocus([group(ids.blood),b],focus).group,b)
  assert.equal(restoreFocus([b],focus).choice,2)
  const dup=captureFocus([a,b],b,2)
  assert.equal(restoreFocus([a,b],dup).group,b)
  assert.equal(restoreFocus([b,a],dup).group,undefined)
  assert.match(restoreFocus([a],dup).notice,/重新选择/)
  assert.equal(restoreFocus([a],{...focus,choice:90}).choice,0)
})

test('旧快照仅在追加预检时迁移，不兼容方案可单独跳过，损坏存档仍拒绝',()=>{
  const p={...make({},[group('ArcPlayer')]),route:emptyRoute()}
  const data=JSON.parse(encode(library([],p,{...p,name:'未知宝石'},{...p,name:'当前版本'})))
  data.active=2
  data.plans[0].route.version='1.0-20261201'
  data.plans[1].skills.version='1.0-20261201'
  data.plans[1].skills.groups[0].id='obsolete'
  const text=JSON.stringify(data)
  assert.throws(()=>decode(text),SnapshotMismatch)
  const r=prepareImport(text)
  assert.deepEqual(r.migrated,['测试（天赋）'])
  assert.deepEqual(r.skipped,['未知宝石（技能）'])
  assert.deepEqual(r.library.plans.map(p=>p.name),['测试','当前版本'])
  assert.equal(r.library.active,1)
  assert.deepEqual(decode(encode(r.library)),r.library)
  assert.equal(JSON.stringify(data),text)
  data.plans[0].route.version='1.0-20991231'
  assert.equal(prepareImport(JSON.stringify(data)).skipped.length,2)
  data.plans[2].skills.groups[0].level=0
  assert.throws(()=>prepareImport(JSON.stringify(data)))
})

const page=readFileSync('装备解析器.html','utf8')
async function waitFor(fn){
  for(let i=0;i<100;i++){
    if(fn())return
    await new Promise(r=>setTimeout(r,20))
  }
  assert.fail('等待界面超时 · '+fn)
}
async function open(t,data){
  const {window:w}=new JSDOM(page,{url:'https://test.local',runScripts:'outside-only'})
  t.after(()=>w.close())
  for(const [key,value] of Object.entries(data))w.localStorage.setItem(key,value)
  const d=w.document
  w.eval(d.querySelector('script').textContent)
  const el=s=>d.querySelector(s)
  await waitFor(()=>el('#plan'))
  const click=name=>{
    const b=[...d.querySelectorAll('button')].find(n=>n.textContent.trim()===name)
    assert.ok(b&&!b.disabled,name)
    b.click()
  }
  return {w,d,el,click}
}

test('离线装备预览显示调点数量，确认装备后才写入，刷新能按新分配穿戴',async t=>{
  const p={...make(),route:allocate(emptyRoute(),42350)}
  const data=library([item('鞋子','需求: 智慧 12','+20 生命上限')],p)
  const raw=encode(decode(encode(data)))
  const {w,d,el}=await open(t,{[storageKey]:raw})
  d.querySelector('.row').click()
  await waitFor(()=>el('.choice button')?.textContent.includes('并调点'))
  assert.match(el('.swapResult').textContent,/调整 1 点.*力量→智慧/)
  assert.equal(w.localStorage.getItem(storageKey),raw)
  el('.choice button').click()
  const saved=()=>decode(w.localStorage.getItem(storageKey)).plans[0]
  await waitFor(()=>saved().gear.鞋子===0)
  assert.equal(saved().route.choices[42350],2)
  assert.deepEqual(baseline(data.items,saved(),defaults).before.failures,[])
})

test('离线换装禁用空操作，JSON 按需渲染，刷新后形态及试穿目标一致',async t=>{
  const items=[sword(),sword(),item('箭袋'),item('腰带','+7 力量','+18 生命上限'),item('腰带','冰霜抗性 +9%')]
  const state=library(items,make({主手:0,副手:1,腰带:3},[group(ids.blood),group(ids.charged)]))
  const raw=encode(decode(encode(state)))
  const {w,d,el,click}=await open(t,{[storageKey]:raw})
  const selectItem=i=>d.querySelectorAll('.row')[i].click()
  selectItem(2)
  await waitFor(()=>el('.choice button')?.disabled)
  assert.match(el('.choice').textContent,/箭袋需要搭配弓/)
  assert.equal(el('.swapResult'),null)
  const details=el('.inventory+details')
  assert.equal(details.querySelector('pre'),null)
  details.querySelector('summary').click()
  await waitFor(()=>details.querySelector('pre'))
  assert.equal(JSON.parse(details.querySelector('pre').textContent).length,items.length)
  details.querySelector('summary').click()
  await waitFor(()=>!details.querySelector('pre'))
  click('战斗设置')
  await waitFor(()=>el('.rotationList'))
  d.querySelectorAll('.rotationList button')[1].click()
  await waitFor(()=>el('[aria-label="实战技能形态"]')?.options.length===3)
  const form=el('[aria-label="实战技能形态"]')
  form.value='2'
  form.dispatchEvent(new w.Event('change',{bubbles:true}))
  await waitFor(()=>w.localStorage.getItem('pob.cn.skillFocus.1')?.includes('"choice":2'))
  click('地图首领')
  await waitFor(()=>el('.monsterBanner').textContent.includes('地图首领'))
  const dps=el('.monsterNumbers strong').textContent
  click('面板')
  await waitFor(()=>el('.damageNumbers strong'))
  assert.equal(el('.damageNumbers strong').textContent,dps)
  assert.match(el('.damageOverview h2').textContent,/充能挥砍.*投射物/)
  assert.equal(el('.hitCard'),null)
  click('设置技能使用')
  const part='[aria-label="输出技能形态"]'
  await waitFor(()=>el(part)?.value==='2')
  assert.equal(w.localStorage.getItem(storageKey),raw)
  const next=await open(t,{...w.localStorage})
  next.d.querySelectorAll('.row')[4].click()
  await waitFor(()=>next.el('[data-character="生命上限"]'))
  next.click('试穿优先')
  await waitFor(()=>next.el('.gearDetails>nav+.compare'))
  assert.equal(next.el('[data-character="生命上限"] td:last-child').textContent,'-32')
  assert.match(next.el('.swapResult').textContent,/充能挥砍.*投射物.*地图首领/)
  assert.equal(next.w.localStorage.getItem(storageKey),raw)
})

test('离线追加旧存档先列出迁移与跳过的方案，取消不写入，确认只追加通过项',async t=>{
  const data=JSON.parse(encode(library([],
    make({},[group(ids.blood)]),{...make({},[group(ids.blood)]),name:'不兼容'})))
  data.plans[0].skills.version='1.0-20261201'
  data.plans[1].skills.version='future'
  const raw=encode(library([],{name:'原方案',gear:{}}))
  const {w,el}=await open(t,{[storageKey]:raw})
  const input=el('input[type=file]')
  Object.defineProperty(input,'files',{value:[{text:async()=>JSON.stringify(data)}]})
  let message='',proceed=false
  w.confirm=text=>{message=text;return proceed}
  const submit=()=>input.dispatchEvent(new w.Event('change',{bubbles:true}))
  submit()
  await waitFor(()=>el('.plans').textContent.includes('已取消导入'))
  assert.match(message,/当前目录.*测试（技能）/)
  assert.match(message,/跳过.*不兼容（技能）/)
  assert.equal(w.localStorage.getItem(storageKey),raw)
  proceed=true
  submit()
  await waitFor(()=>el('#plan').options.length===2)
  await waitFor(()=>decode(w.localStorage.getItem(storageKey)).plans.length===2)
  assert.deepEqual(decode(w.localStorage.getItem(storageKey)).plans.map(p=>p.name),['原方案','测试'])
})
