import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {parseItems} from '../src/parser.ts'
import {encode,decode,merge,removeItems,storageKey} from '../src/plans.ts'

const raw=parseItems(readFileSync('src/batch.txt','utf8')).map(i=>i.raw)
const legacy=JSON.stringify({raw,gear:{胸甲:4,主手:0}})
const base=decode(legacy,true)
test('批量删除按原编号一次重排，保留同名实物、关联方案和原始数据',()=>{
  const state={items:[...base.items,{...base.items[0]}],active:1,plans:[
    {name:'开荒',gear:{主手:0,胸甲:4,副手:7},wegame:{id:'role',label:'角色'}},
    {name:'双持',gear:{主手:6,副手:7,胸甲:3}},{name:'备用',gear:{主手:0,胸甲:4}}
  ]}
  const before=encode(state)
  assert.equal(removeItems(state,new Set([-1,1.5,10])),state)
  const next=removeItems(state,new Set([4,1,0,4,5,25]))
  assert.equal(encode(state),before)
  assert.deepEqual(next.items,[2,3,6,7].map(i=>state.items[i]))
  assert.equal(next.items[3],state.items[7])
  assert.deepEqual(next.plans.map(p=>p.gear),[{副手:3},{主手:2,副手:3,胸甲:1},{}])
  assert.equal(next.active,1)
  assert.deepEqual(next.plans[0].wegame,state.plans[0].wegame)
  assert.deepEqual(decode(encode(next)),next)
})

test('旧版迁移、多个方案导出恢复、合并重复物品',()=>{
  const state={...base,active:1,plans:[...base.plans,{name:'备用',gear:{胸甲:3}}]}
  const restored=decode(encode(state))
  assert.deepEqual(restored,state)
  const merged=merge(base,restored)
  assert.equal(merged.items.length,raw.length)
  assert.equal(merged.active,2)
  assert.equal(merged.plans[1].name,'默认方案 (2)')
  assert.equal(merged.plans[1].gear.胸甲,4)
  assert.equal(merged.plans[2].gear.胸甲,3)
  const other=decode(JSON.stringify({raw:[raw[6]],gear:{主手:0}}),true)
  assert.equal(merge(other,base).plans[1].gear.主手,1)
})
test('拒绝错误版本、无效槽位、重复穿戴和损坏文件',()=>{
  const valid=JSON.parse(encode(base))
  for(const gear of [{主手:99},{主手:0,副手:0},{手套:1},{未知:0}]){
    assert.throws(()=>decode(JSON.stringify({...valid,plans:[{name:'测试',gear}]})))
  }
  assert.throws(()=>decode(JSON.stringify({...valid,version:2})))
  assert.throws(()=>decode('[]'))
  assert.throws(()=>decode('{'))
})
test('离线界面迁移、新建、复制、改名、独立换装、删除、导出再导入',async t=>{
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window, d=w.document
  const wait=()=>new Promise(r=>setTimeout(r,50))
  const state=()=>decode(w.localStorage.getItem(storageKey))
  const click=async label=>{
    const b=[...d.querySelectorAll('button')].find(el=>el.textContent.trim()===label)
    assert.ok(b,label)
    b.click()
    await wait()
  }
  w.localStorage.setItem('pob.cn.gear.1',legacy)
  w.eval(d.querySelector('script').textContent)
  for(let i=0;i<30&&!w.localStorage.getItem(storageKey);i++)await wait()
  assert.deepEqual(state(),base)
  await click('复制')
  await click('保存')
  const level=()=>d.querySelector('.plans input[type=number]')
  assert.equal(level().placeholder,'未设')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(level(),'68')
  level().dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait()
  assert.equal(state().plans[1].skills.level,68)
  assert.equal(state().plans[0].skills,undefined)
  await click('卸下 · 主手')
  assert.equal(state().plans[1].gear.主手,undefined)
  assert.equal(state().plans[0].gear.主手,0)
  await click('重命名')
  const input=d.querySelector('#title')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(input,'测试')
  input.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait()
  await click('保存')
  assert.equal(state().plans[1].name,'测试')
  await click('新建')
  await click('保存')
  assert.deepEqual(state().plans[2].gear,{})
  await click('删除')
  await click('确认删除')
  assert.equal(state().plans.length,2)
  const menu=d.querySelector('#plan')
  menu.value='0'
  menu.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.equal(state().active,0)
  assert.equal(level().value,'')
  assert.equal(state().plans[1].skills.level,68)
  let backup
  w.URL.createObjectURL=blob=>{backup=blob;return 'blob:test'}
  w.HTMLAnchorElement.prototype.click=()=>{}
  await click('导出全部方案')
  const file=d.querySelector('input[type=file]')
  const content=await new Promise(resolve=>{
    const reader=new w.FileReader()
    reader.onload=()=>resolve(reader.result)
    reader.readAsText(backup)
  })
  const {weights,conditions,...exported}=decode(content)
  assert.equal(weights.dps,50)
  assert.equal(conditions.grade,3)
  assert.deepEqual(exported,state())
  Object.defineProperty(file,'files',{value:[{text:async()=>content}]})
  file.dispatchEvent(new w.Event('change',{bubbles:true}))
  for(let i=0;i<30&&state().plans.length!==4;i++)await wait()
  assert.equal(state().plans.length,4)
  assert.equal(state().items.length,7)
  assert.equal(w.localStorage.getItem('pob.cn.gear.1'),legacy)
})

test('删除装备可取消，确认后跨方案卸下，保留其他装备及空库存档',async t=>{
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  const w=dom.window
  t.after(()=>w.close())
  const initial={items:[base.items[0],base.items[4]],active:1,plans:[
    {name:'开荒',gear:{主手:0,胸甲:1}},{name:'备用',gear:{主手:0}},{name:'其他',gear:{胸甲:1}}]}
  w.localStorage.setItem(storageKey,encode(initial))
  const state=()=>decode(w.localStorage.getItem(storageKey))
  const wait=()=>new Promise(r=>setTimeout(r,100))
  const button=()=>[...w.document.querySelectorAll('button')].find(b=>b.textContent==='删除装备')
  w.eval(w.document.querySelector('script').textContent)
  await wait()
  let message
  w.confirm=text=>{message=text;return false}
  button().click()
  await wait()
  assert.match(message,/开荒、备用/)
  assert.doesNotMatch(message,/其他/)
  assert.ok(message.includes(initial.items[0].name||initial.items[0].base))
  assert.deepEqual(state(),initial)
  w.confirm=()=>true
  button().click()
  await wait()
  assert.deepEqual(state().plans.map(p=>p.gear),[{胸甲:0},{},{胸甲:0}])
  assert.deepEqual(state().items,[base.items[4]])
  assert.equal(state().active,1)
  button().click()
  await wait()
  assert.deepEqual(state().items,[])
  assert.deepEqual(state().plans.map(p=>p.gear),[{},{},{}])
  assert.equal(button(),undefined)
})

test('同名武器仅当前组显示已装备，切组后两组仍受删除保护',async t=>{
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  const w=dom.window,d=w.document
  t.after(()=>w.close())
  const items=parseItems([raw[0],raw[0].replace('1.55','1.81')].join('\n\n'))
  w.localStorage.setItem(storageKey,encode({items,active:0,plans:[
    {name:'双组',gear:{主手:1},weapon2:{主手:0}}
  ]}))
  w.eval(d.querySelector('script').textContent)
  const badges=()=>[...d.querySelectorAll('.inventory .row')].map(row=>row.querySelector('.itemBadges')?.textContent)
  async function until(fn){
    for(let i=0;i<100&&!fn();i++)await new Promise(r=>setTimeout(r,20))
    assert.ok(fn())
  }
  await until(()=>badges().length===2)
  assert.deepEqual(badges(),['武器组 Ⅱ','已装备'])
  d.querySelectorAll('.weaponSets button')[1].click()
  await until(()=>badges()[0]==='已装备')
  assert.deepEqual(badges(),['已装备','武器组 Ⅰ'])
  const batch=[...d.querySelectorAll('button')].find(b=>b.textContent==='批量删除')
  batch.click()
  await until(()=>d.querySelectorAll('.inventory input:disabled').length===2)
})

test('装备库多选支持跨搜索、取消确认、按当前方案保护和显式卸下后清空',async t=>{
  const initial={items:base.items,active:0,plans:[
    {name:'开荒',gear:{主手:0}},{name:'备用',gear:{主手:0,胸甲:4}}]}
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test',runScripts:'outside-only'})
  const w=dom.window,d=w.document
  t.after(()=>w.close())
  const el=s=>d.querySelector(s)
  const button=name=>[...d.querySelectorAll('button')].find(b=>b.textContent===name)
  const state=()=>decode(w.localStorage.getItem(storageKey))
  const checks=()=>[...d.querySelectorAll('.row input')]
  const selected=()=>checks().filter(e=>e.checked).length
  async function until(fn){
    for(let i=0;i<100;i++){
      if(fn())return
      await new Promise(r=>setTimeout(r,20))
    }
    assert.fail('等待装备库更新超时 '+fn)
  }
  function search(text){
    const field=el('.findItem')
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(field,text)
    field.dispatchEvent(new w.Event('input',{bubbles:true}))
  }
  w.localStorage.setItem(storageKey,encode(initial))
  w.eval(d.querySelector('script').textContent)
  await until(()=>button('批量删除'))
  const firstRow=()=>el('.inventory .row')
  assert.equal(firstRow().querySelector('.wornBadge').textContent,'已装备')
  firstRow().click()
  await until(()=>firstRow().getAttribute('aria-pressed')==='true')
  button('上锁').click()
  await until(()=>firstRow().querySelector('.lockBadge'))
  assert.equal(firstRow().querySelector('.itemBadges').textContent,'已上锁已装备')
  button('解锁').click()
  await until(()=>!firstRow().querySelector('.lockBadge'))
  d.querySelectorAll('.inventory .row')[4].click()
  await until(()=>el('.inventory .row[aria-pressed=true]')===d.querySelectorAll('.inventory .row')[4])
  button('上锁').click()
  await until(()=>button('解锁')&&state().items[4].locked)
  assert.ok(button('删除装备').disabled)
  const locked=merge(initial,state())
  assert.equal(locked.items.length,7)
  assert.ok(removeItems(locked,new Set([1,4])).items[3].locked)
  button('批量删除').click()
  await until(()=>checks().length===7)
  assert.ok(firstRow().querySelector('.wornBadge'))
  assert.equal(checks()[4].closest('.row').querySelector('.lockBadge').textContent,'已上锁')
  el('.batchTools input').click()
  await until(()=>!checks()[0].disabled)
  button('全选结果').click()
  await until(()=>selected()===6)
  assert.ok(checks()[4].disabled&&!checks()[4].checked)
  button('退出多选').click()
  await until(()=>button('解锁'))
  button('解锁').click()
  await until(()=>!state().items[4].locked)
  button('批量删除').click()
  await until(()=>checks().length===7)
  assert.deepEqual(checks().map(e=>e.disabled),[true,false,false,false,false,false,false])
  assert.equal(button('删除所选（0）').disabled,true)
  assert.equal(button('删除装备'),undefined)
  button('仅选闲置（5）').click()
  await until(()=>selected()===5)
  assert.equal(checks()[4].checked,false,'备用方案的胸甲在其他方案中也受保护')
  button('全选结果').click()
  await until(()=>selected()===6)
  button('清空选择').click()
  await until(()=>selected()===0)
  checks()[1].click()
  await until(()=>selected()===1)
  search('单手剑')
  await until(()=>checks().length===2)
  button('全选结果').click()
  await until(()=>button('删除所选（2）'))
  assert.match(el('.batchTools').textContent,/1 件不在当前搜索结果/)
  let message='',proceed=false
  w.confirm=text=>{message=text;return proceed}
  button('删除所选（2）').click()
  assert.match(message,/2 件装备.*#2.*#7.*1 件不在当前搜索结果/s)
  assert.deepEqual(state(),initial)
  proceed=true
  button('删除所选（2）').click()
  await until(()=>state().items.length===5)
  assert.deepEqual(state().plans.map(p=>p.gear),[{主手:0},{主手:0,胸甲:3}])
  assert.deepEqual(state().items,[0,2,3,4,5].map(i=>base.items[i]))
  search('')
  button('批量删除').click()
  await until(()=>checks().length===5)
  const unlock=()=>el('.batchTools input').click()
  unlock()
  await until(()=>!checks()[0].disabled)
  button('全选结果').click()
  await until(()=>selected()===5)
  unlock()
  await until(()=>selected()===4)
  button('退出多选').click()
  await until(()=>button('批量删除'))
  button('批量删除').click()
  await until(()=>checks().length===5)
  assert.equal(selected(),0)
  assert.ok(checks()[0].disabled)
  unlock()
  await until(()=>!checks()[0].disabled)
  button('全选结果').click()
  await until(()=>button('删除所选（5）'))
  button('删除所选（5）').click()
  await until(()=>state().items.length===0)
  assert.match(message,/开荒、备用/)
  assert.deepEqual(state().plans.map(p=>p.gear),[{},{}])
  assert.equal(button('批量删除'),undefined)
  button('撤销删除').click()
  await until(()=>state().items.length===5)
  assert.deepEqual(state().items,[0,2,3,4,5].map(i=>base.items[i]))
  assert.deepEqual(state().plans.map(p=>p.gear),[{主手:0},{主手:0,胸甲:3}])
  assert.equal(button('撤销删除'),undefined)
  button('删除装备').click()
  await until(()=>state().items.length===4&&button('撤销删除'))
  button('上锁').click()
  await until(()=>button('解锁'))
  assert.equal(button('撤销删除'),undefined,'后续操作不能被旧撤销记录覆盖')
})
