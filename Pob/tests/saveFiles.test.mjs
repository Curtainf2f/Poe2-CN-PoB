import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {decode,encode,storageKey} from '../src/plans.ts'
import {makeStep,readCombo} from '../src/comboSteps.ts'
import {withSettings,openDisk,saveDisk,refresh,resumeKey,suggestedName} from '../src/saveFiles.ts'

const sample=readFileSync('examples/技能对比示例.json','utf8')
const other=readFileSync('examples/天赋对比示例.json','utf8')
const edited=encode({...decode(sample),active:1})

function disk(name='测试.json',value=sample){
  return {
    name,value,permission:'granted',writes:0,
    async getFile(){return {text:async()=>this.value}},
    async requestPermission(){return this.permission},
    async queryPermission(){return this.permission},
    async isSameEntry(other){return this===other},
    async createWritable(){
      let pending
      return {
        write:async data=>{pending=data},
        close:async()=>{this.value=pending;this.writes++},
        abort:async()=>{pending=undefined}
      }
    }
  }
}

test('技能后添加第二棵天赋树，保存后当前版本与重新打开的版本一致',async()=>{
  const lib=withSettings(decode(sample))
  const plan=lib.plans[0]
  plan.route=decode(other).plans[0].route
  plan.route2=structuredClone(plan.route)
  plan.weapon2={}
  const text=encode(lib)
  assert.ok(plan.route2&&plan.skills)
  assert.equal(encode(decode(text)),text)
  const handle=disk()
  const previous={kind:'file',name:handle.name,token:'fixture',original:sample,canonical:encode(decode(sample)),handle}
  const saving=saveDisk(text,'unused',previous)
  plan.name+=' · 继续修改'
  const next=await saving
  assert.equal(next.canonical,text)
  assert.equal(handle.value,text)
  assert.notEqual(encode(lib),next.canonical)
})

test('同名文件写回前检查权限、最新内容，取消和写入中断不宣称已保存',async()=>{
  const handle=disk()
  const doc={kind:'file',name:handle.name,token:'fixture',original:sample,canonical:encode(decode(sample)),handle}
  handle.permission='denied'
  await assert.rejects(saveDisk(edited,'unused',doc),/权限/)
  await assert.rejects(refresh(doc),/授权/)
  assert.equal(handle.writes,0)
  handle.permission='granted'
  handle.value=other
  assert.deepEqual((await refresh(doc)).library,withSettings(decode(other)))
  handle.queryPermission=async()=>'prompt'
  await assert.rejects(refresh(doc),/授权/)
  assert.deepEqual((await refresh(doc,true)).library,withSettings(decode(other)))
  handle.queryPermission=async()=>'granted'
  await assert.rejects(saveDisk(edited,'unused',doc),/别处修改/)
  assert.equal(handle.value,other)
  handle.value=sample
  const next=await saveDisk(edited,'unused',doc)
  assert.equal(handle.value,edited)
  assert.equal(next.token,doc.token)
  assert.equal(await refresh(next),undefined)
  let aborted=false
  handle.createWritable=async()=>({write:async()=>{throw Error('IO')},abort:async()=>{aborted=true}})
  await assert.rejects(saveDisk(sample,'unused',next),/IO/)
  assert.ok(aborted)
  assert.equal(handle.value,edited)
  assert.equal(suggestedName('A/B:C'),'A_B_C.json')
})

async function page(t,{cache=[],handles,confirm=false}={}){
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://offline.test',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document
  const snapshot=()=>Object.entries(w.localStorage)
  const sleep=ms=>new Promise(r=>setTimeout(r,ms))
  for(const [key,text] of cache)w.localStorage.setItem(key,text)
  if(handles){
    w.showOpenFilePicker=async()=>[handles.read]
    w.showSaveFilePicker=async()=>{
      if(!handles.write)throw new w.DOMException('Cancelled','AbortError')
      return handles.write
    }
  }
  w.confirm=()=>confirm
  w.HTMLAnchorElement.prototype.click=()=>assert.fail('保存不能触发下载')
  w.eval(d.querySelector('script').textContent)
  await sleep(230)
  const click=async label=>{
    const node=[...d.querySelectorAll('button')].find(b=>b.textContent===label)
    assert.ok(node&&!node.disabled,label)
    node.click()
    await sleep(75)
  }
  const select=async value=>{
    d.querySelector('#plan').value=String(value)
    d.querySelector('#plan').dispatchEvent(new w.Event('change',{bubbles:true}))
    await sleep(75)
  }
  return {w,d,snapshot,click,select,info:()=>d.querySelector('.saveArea').textContent}
}

test('全局评分优先继承当前方案，切换存档和重开后沿用，取消调整不写回',async t=>{
  const lib=decode(sample)
  const old=lib.plans.map((p,i)=>['pob.cn.rating.1.'+JSON.stringify(['local',p.name]),
    JSON.stringify({dps:i?88:24,defence:i?4:59,travel:17,oneShot:70,walk:30,dash:70,attackSkill:i?'':'0-old'})])
  const handle=disk('另一个存档.json',other)
  const first=await page(t,{handles:{read:handle},cache:[[storageKey,encode(lib)],...old]})
  const field=(p,k)=>p.d.querySelector('[aria-label="'+k+'权重"]').value
  await first.click('评分权重')
  assert.equal(field(first,'输出'),'24')
  assert.equal(field(first,'一击线'),'70')
  assert.match(first.d.querySelector('dialog').textContent,/原位移组已变更/)
  await first.click('恢复默认')
  await first.click('取消')
  await first.select(1)
  await first.click('评分权重')
  assert.equal(field(first,'输出'),'24')
  assert.doesNotMatch(first.d.querySelector('dialog').textContent,/原位移组已变更/)
  await first.click('冷却传送')
  assert.doesNotMatch(first.d.querySelector('dialog').textContent,/手感|掷弹冷却/)
  await first.click('应用设置')
  await first.click('打开存档')
  await first.click('评分权重')
  assert.equal(field(first,'生存'),'59')
  assert.equal(field(first,'冷却回复'),'70')
  await first.click('取消')
  assert.equal(handle.writes,0)
  assert.equal(handle.value,other)
  const reopened=await page(t,{cache:first.snapshot()})
  await reopened.click('评分权重')
  assert.equal(field(reopened,'生存'),'59')
  assert.equal(field(reopened,'冷却回复'),'70')
  for(const [key,value] of old)assert.equal(reopened.w.localStorage.getItem(key),value)
})

test('文件打开独立于合并，保存写回原件，另存为切换目标，取消和坏档保留现状',async t=>{
  const handles={read:disk(),write:null}
  const {w,d,click,select,info}=await page(t,{handles})
  const home=w.localStorage.getItem(storageKey)
  await click('打开存档')
  assert.equal(d.querySelectorAll('#plan option').length,2)
  await select(1)
  assert.match(info(),/未保存/)
  assert.equal(handles.read.value,sample)
  await click('保存')
  assert.equal(handles.read.value,encode(withSettings(decode(edited))))
  await click('另存为')
  assert.match(info(),/测试.json/)
  const copy=handles.write=disk('副本.json','')
  await click('另存为')
  await select(0)
  await click('保存')
  assert.equal(decode(copy.value).active,0)
  assert.equal(decode(handles.read.value).active,1)
  handles.read=disk('坏档.json','{')
  await click('打开存档')
  assert.match(info(),/无法打开/)
  assert.match(info(),/副本.json/)
  await click('返回本机方案库')
  assert.equal(w.localStorage.getItem(storageKey),home)
  assert.equal(w.localStorage.getItem(resumeKey),null)
})

test('重新打开恢复上次文件及未保存修改，无法保留句柄时拒绝误写其他文件',async t=>{
  const selected=disk(),handles={read:selected}
  const first=await page(t,{handles})
  await first.click('打开存档')
  await first.select(1)
  const second=await page(t,{handles,cache:first.snapshot()})
  assert.equal(second.d.querySelector('#plan').value,'1')
  assert.match(second.info(),/未保存/)
  await second.click('返回本机方案库')
  assert.match(second.info(),/测试.json/)
  handles.read=disk('其他.json')
  await second.click('保存')
  assert.equal(handles.read.writes,0)
  handles.read=selected
  await second.click('保存')
  assert.equal(selected.value,encode(withSettings(decode(edited))))
})

test('无文件选择器时，浏览器内命名存档可保存、恢复、切回本机并再次打开',async t=>{
  const first=await page(t,{cache:[[storageKey,encode(decode(sample))]]})
  await first.click('保存')
  await first.click('确认保存')
  await first.select(1)
  await first.click('保存')
  const again=await page(t,{cache:first.snapshot()})
  assert.equal(again.d.querySelector('#plan').value,'1')
  await again.click('返回本机方案库')
  assert.equal(again.d.querySelector('#plan').value,'0')
  await again.click('打开存档')
  await again.click('打开')
  assert.equal(again.d.querySelector('#plan').value,'1')
})

test('仅更改权重和怪物也能保存、恢复草稿，跨浏览器打开以文件为准',async t=>{
  const handles={read:disk()}
  const first=await page(t,{handles})
  await first.click('打开存档')
  assert.doesNotMatch(first.info(),/未保存/)
  await first.click('战斗设置')
  await first.click('地图首领')
  assert.match(first.info(),/未保存/)
  const next=await page(t,{handles,cache:first.snapshot()})
  assert.match(next.info(),/未保存/)
  await next.click('保存')
  assert.equal(decode(handles.read.value).conditions.model,'map')
  await next.click('评分权重')
  await next.click('冷却传送')
  await next.click('应用设置')
  assert.match(next.info(),/未保存/)
  await next.click('保存')
  assert.doesNotMatch(next.info(),/未保存/)
  assert.equal(JSON.parse(handles.read.value).weights.blink,70)
  const fresh=await page(t,{handles})
  await fresh.click('打开存档')
  await fresh.click('战斗设置')
  assert.match(fresh.d.querySelector('.monsterBanner').textContent,/地图首领/)
  await fresh.click('评分权重')
  assert.equal(fresh.d.querySelector('[aria-label="冷却回复权重"]').value,'70')
})

test('重开同一文件恢复连招，同名不同文件和另存副本各自独立',async t=>{
  let handle=disk()
  const previous=globalThis.window
  t.after(()=>{if(previous===undefined)delete globalThis.window;else globalThis.window=previous})
  globalThis.window={showOpenFilePicker:async()=>[handle],showSaveFilePicker:async()=>handle}
  const a=await openDisk()
  const key=session=>JSON.stringify([session.target.token,session.library.plans[session.library.active].name])
  const groups=a.library.plans[a.library.active].skills.groups
  const cache={[key(a)]:{enabled:true,steps:[{...makeStep(groups,groups[0]),repeat:7}]}}
  const original=handle
  handle=disk()
  const b=await openDisk()
  assert.notEqual(key(a),key(b))
  const copy=await saveDisk(a.target.canonical,'副本.json',a.target,true)
  assert.equal(copy.token,b.target.token)
  handle={...original,isSameEntry:async other=>other===original}
  const reopened=await openDisk()
  assert.equal(readCombo(cache[key(reopened)],groups).steps[0].repeat,7)
})
