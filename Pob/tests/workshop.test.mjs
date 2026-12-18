import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {decode,storageKey} from '../src/plans.ts'

const page=readFileSync('装备解析器.html','utf8')
async function open(t,initial,url='https://curtainf2f.github.io/Poe2-CN-PoB/'){
  const dom=new JSDOM(page,{url,runScripts:'outside-only'})
  const w=dom.window,d=w.document
  t.after(()=>w.close())
  if(initial) w.localStorage.setItem(storageKey,initial)
  const saved=()=>w.localStorage.getItem(storageKey)
  const all=s=>[...d.querySelectorAll(s)]
  const el=s=>d.querySelector(s)
  const wait=()=>new Promise(r=>setTimeout(r,50))
  const button=name=>all('button').find(b=>b.textContent===name)
  async function click(target){
    const b=typeof target==='string'?button(target):target
    assert.ok(b&&!b.disabled,String(target))
    b.click()
    await wait()
  }
  async function change(target,value){
    const input=el(target)
    assert.ok(input,target)
    const select=input.tagName==='SELECT'
    Object.getOwnPropertyDescriptor((select?w.HTMLSelectElement:w.HTMLInputElement).prototype,'value').set.call(input,value)
    input.dispatchEvent(new w.Event(select?'change':'input',{bubbles:true}))
    await wait()
  }
  w.eval(d.querySelector('script').textContent)
  await new Promise(r=>setTimeout(r,150))
  return {saved,all,el,click,button,change}
}

test('离线界面实物编辑、预览、取消与保存后独立换装',async t=>{
  const {saved,el,all,click,button,change}=await open(t)
  await click('加载示例装备')
  await click(all('.row').at(-1))
  await click('装备 · 手套')
  const before=saved()
  await click('复制并编辑')
  await change('input[aria-label="生命上限"]','9')
  assert.ok(button('保存到装备库').disabled)
  assert.match(el('.check').textContent,/超出范围/)
  await change('input[aria-label="生命上限"]','19')
  await change('input[aria-label="火焰抗性滑块"]','10')
  assert.deepEqual(all('[data-change] td:last-child').map(n=>n.textContent),['+8','+1%'])
  assert.equal(saved(),before)
  await click('取消编辑')
  assert.equal(saved(),before)
  await click('复制并编辑')
  await click('全部取上限')
  await click('保存到装备库')
  assert.equal(decode(saved()).plans[0].gear.手套,7)
  await click('替换 · 手套')
  const reopened=await open(t,saved())
  assert.equal(reopened.el('[data-stat=maximum_life]').textContent,'+19')
  assert.equal(reopened.all('.row .simTag').length,1)
  assert.equal(decode(reopened.saved()).items[7].mods[0].stats[0].value,11)
})

test('离线界面空白创建、筛选、同组冲突、替换、切阶与固定值',async t=>{
  const {saved,el,all,click,button,change}=await open(t)
  await click('加载示例装备')
  await click('新建目标装备')
  await change('input[type=search]','健壮')
  assert.equal(all('[data-add]').length,1)
  await click(el('[data-add=IncreasedLife1]'))
  await click(el('[data-add=IncreasedLife1]'))
  assert.ok(button('保存到装备库').disabled)
  assert.match(el('.check').textContent,/同组/)
  await click(el('.roll:nth-of-type(2) .remove'))
  await click('替换')
  await change('input[type=search]','魔力上限')
  await click(el('[data-add=IncreasedMana1]'))
  assert.equal(all('.roll').length,1)
  assert.ok(el('[data-mod=IncreasedMana1]'))
  await click(el('.remove'))
  await change('input[type=search]','生命上限')
  await click(el('[data-add=IncreasedLife1]'))
  await change('.baseFields input','6')
  await change('.roll select','IncreasedLife2')
  assert.match(el('.check').textContent,/超出范围/)
  await click('取上限')
  await change('.baseFields input','5')
  assert.match(el('.check').textContent,/物等不足/)
  await change('.baseFields input','6')
  await click('保存到装备库')
  const state=decode(saved())
  assert.equal(state.items.at(-1).simulation.draft.rolls[0].tier,8)
  assert.deepEqual(state.plans[0].gear,{})
  await click(all('.row')[2])
  await click('复制并编辑')
  assert.equal(all('.editPanel input[type=range]').length,0)
  assert.match(el('.editPanel').textContent,/固定值/)
})

test('无法读取本地文件时不覆盖旧存档',async t=>{
  const broken='{"format":"pob-cn","version":2,"entries":[{}]}'
  const {click,saved}=await open(t,broken)
  await click('新建目标装备')
  await click('保存到装备库')
  assert.equal(saved(),broken)
})

test('剧情选择互斥、复制独立和面板联动',async t=>{
  const {click,saved,el}=await open(t)
  await click('剧情')
  await click('+5 力量')
  await click('火焰抗性 +5%')
  await click('+20 生命上限')
  assert.deepEqual(decode(saved()).plans[0].campaign,{ngamahu:2,candle:1})
  await click('复制')
  await click('保存')
  await click('✓ +20 生命上限')
  assert.equal(decode(saved()).plans[0].campaign.candle,1)
  assert.deepEqual(decode(saved()).plans[1].campaign,{ngamahu:2})
  await click('面板')
  assert.match(el('table').textContent,/剧情/)
})

test('主线进度独立于奖励，清空奖励保留惩罚',async t=>{
  const {click,change,el,saved}=await open(t)
  await click('剧情')
  await change('select[aria-label="主线进度"]','7')
  await click('冰霜抗性 +10%')
  assert.match(el('.campaign section:last-child').textContent,/冰霜抗性-50%/)
  el('main').ownerDocument.defaultView.confirm=()=>true
  await click('清空剧情奖励')
  assert.deepEqual(decode(saved()).plans[0].campaign,{stage:7})
  await click('面板')
  assert.match(el('table').textContent,/主线惩罚/)
  assert.match(el('table').textContent,/-60%/)
})

test('静态网页提示使用本机服务，不显示 WeGame 分享输入框',async t=>{
  const {click,el,button}=await open(t)
  await click('WeGame 导入')
  assert.equal(el('input[aria-label="WeGame 分享链接"]'),null)
  assert.match(el('.plans a[href$="/releases/latest"]').parentElement.textContent,/静态网页版.*本机服务/)
  assert.ok(button('导出全部方案'))
})

test('WeGame 导入界面首次绑定旧方案，再导入只刷新关联方案',async t=>{
  const {click,change,el,saved}=await open(t,undefined,'http://127.0.0.1:18742/')
  const w=el('main').ownerDocument.defaultView
  let level=14
  w.fetch=async()=>Response.json({json:JSON.stringify({format:'pob-cn',version:6,entries:[],active:0,
    plans:[{name:'角色 Lv.'+level,gear:{},wegame:{id:'demo',label:'角色 Lv.'+level}}]}),
    read:{gear:true},warnings:[]})
  await click('剧情')
  await change('select[aria-label="主线进度"]','5')
  await click('+20 生命上限')
  for(level of [14,15]){
    await click('WeGame 导入')
    if(level===14)await click(el('.plans form input[type=checkbox]'))
    await change('input[aria-label="WeGame 分享链接"]','https://www.wegame.com.cn/helper/poe2/#/share/demo')
    await click('导入角色')
    const lib=decode(saved())
    assert.equal(lib.plans.length,1)
    assert.equal(lib.plans[0].wegame?.label,'角色 Lv.'+level)
    assert.deepEqual(lib.plans[0].campaign,{stage:5,candle:1})
  }
})
