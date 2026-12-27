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
  const waitFor=async (ready,label)=>{
    const deadline=Date.now()+10000
    while(!ready()){
      if(Date.now()>=deadline)assert.fail(label+'超时，'+d.querySelector('.saveArea')?.textContent)
      await sleep(20)
    }
  }
  // 初次渲染时按钮已可用，但缓存尚未建立，此时打开文件会触发放弃修改确认。
  const idle=()=>d.querySelector('.saveButtons .primary')?.disabled===false&&!d.querySelector('.saveLamp.error')
  await waitFor(()=>idle()&&d.querySelector('#plan'),'初始化存档')
  const click=async (label,ready)=>{
    const node=[...d.querySelectorAll('button')].find(b=>b.textContent===label)
    assert.ok(node&&!node.disabled,label)
    const fileAction=handles&&node.closest('.saveButtons')
    node.click()
    if(ready)await waitFor(ready,label)
    else if(fileAction){
      await Promise.resolve() // 先让 React 提交点击事件中的 busy 状态
      await waitFor(idle,label)
    }
    else await sleep(75)
  }
  const select=async value=>{
    d.querySelector('#plan').value=String(value)
    d.querySelector('#plan').dispatchEvent(new w.Event('change',{bubbles:true}))
    await waitFor(()=>{
      const record=JSON.parse(w.localStorage.getItem(resumeKey))
      const text=record?(record.draft??record.original):w.localStorage.getItem(storageKey)
      return text&&JSON.parse(text).active===value
    },'缓存方案 '+value)
  }
  return {w,d,snapshot,click,select,waitFor,info:()=>d.querySelector('.saveArea').textContent}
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

test('重新读取可放弃草稿或获取外部更新，取消、读取中编辑和损坏文件不覆盖当前方案',async t=>{
  const handle=disk(),{w,d,click,select,info,waitFor}=await page(t,{handles:{read:handle}})
  await click('打开存档')
  await select(1)
  await click('重新读取原文件')
  assert.equal(d.querySelector('#plan').value,'1')
  assert.match(info(),/未保存/)
  w.confirm=()=>true
  await click('重新读取原文件')
  assert.equal(d.querySelector('#plan').value,'0')
  assert.doesNotMatch(info(),/未保存/)
  // The button becomes idle on render. SaveBar clears the stored draft in its following effect.
  await waitFor(()=>JSON.parse(w.localStorage.getItem(resumeKey)).draft===undefined,'重新读取后清除草稿')
  assert.equal(JSON.parse(w.localStorage.getItem(resumeKey)).draft,undefined)
  handle.value=edited
  await click('重新读取原文件')
  assert.equal(d.querySelector('#plan').value,'1')
  handle.value='{'
  await click('重新读取原文件')
  assert.match(info(),/无法打开/)
  assert.equal(d.querySelector('#plan').value,'1')
  let finish
  handle.getFile=async()=>({text:()=>new Promise(resolve=>{finish=resolve})})
  await click('重新读取原文件',()=>!!finish)
  await select(0)
  finish(other)
  await waitFor(()=>info().includes('读取时配装已更改'),'读取中编辑')
  assert.match(info(),/读取时配装已更改/)
  assert.equal(d.querySelector('#plan').value,'0')
  assert.equal(handle.writes,0)
})

test('无文件选择器时，浏览器内命名存档可保存、恢复、切回本机并再次打开',async t=>{
  const first=await page(t,{cache:[[storageKey,encode(decode(sample))]]})
  await first.click('保存')
  // React 提交保存结果后才会在 effect 中更新恢复记录。不能在旧草稿仍存在时复制缓存。
  const saved=active=>{
    const record=JSON.parse(first.w.localStorage.getItem(resumeKey))
    return record?.kind==='slot'&&record.draft===undefined&&JSON.parse(record.original).active===active
      &&first.d.querySelector('.saveInfo [role=status]').textContent.startsWith('已保存')
  }
  await first.click('确认保存',()=>saved(0))
  await first.select(1)
  first.w.confirm=()=>true
  await first.click('重新读取存档',()=>first.d.querySelector('#plan').value==='0'&&first.info().includes('已重新读取存档'))
  assert.equal(first.d.querySelector('#plan').value,'0')
  await first.select(1)
  await first.click('保存',()=>saved(1))
  const again=await page(t,{cache:first.snapshot()})
  assert.equal(again.d.querySelector('#plan').value,'1')
  assert.doesNotMatch(again.info(),/未保存|别处修改/)
  await again.click('返回本机方案库',()=>again.d.querySelector('.saveKind').textContent==='本机方案库')
  assert.equal(again.d.querySelector('#plan').value,'0')
  await again.click('打开存档')
  await again.click('打开',()=>again.d.querySelector('.saveKind').textContent==='浏览器存档')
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

test('离线版从旧浏览器导出偏好和白底缓存，另一浏览器打开后可修改和另存',async t=>{
  const {whiteBases}=await import('../src/whiteFilter.ts')
  const {rateLeague}=await import('../src/tradeRates.ts')
  const base=[...whiteBases.values()][0],key=base.en+'@80',at=Date.now()-3000
  const book={[key]:{league:rateLeague,at,base:base.name,minLevel:80,offers:[],travelId:'不应备份'}}
  const first=await page(t,{cache:[[storageKey,sample],['pob.cn.trade.league',rateLeague],
    ['pob.cn.white.1.'+rateLeague,JSON.stringify(book)],['pob.cn.reference.stars.1','["test"]']]})
  const {w}=first
  let blob
  w.URL.createObjectURL=value=>{blob=value;return 'blob:test'}
  w.HTMLAnchorElement.prototype.click=()=>{}
  await first.click('市集')
  const price=d=>[...d.querySelectorAll('.tradeFields label')].find(l=>l.textContent.startsWith('一口价上限'))?.querySelector('input')
  const field=price(first.d)
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(field,'27')
  field.dispatchEvent(new w.Event('input',{bubbles:true}))
  await new Promise(resolve=>setTimeout(resolve,100))
  await first.click('导出全部方案')
  const value=await new Promise(resolve=>{
    const r=new w.FileReader()
    r.onload=()=>resolve(r.result)
    r.readAsText(blob)
  })
  assert.doesNotMatch(value,/不应备份/)
  const read=disk('导出.json',value),write=disk('副本.json')
  const second=await page(t,{handles:{read,write},cache:[['pob.cn.reference.stars.1','["新浏览器"]']]})
  await second.click('打开存档')
  await second.click('市集')
  assert.equal(price(second.d).value,'27')
  await second.click('整套选装')
  await second.click('双持组合')
  await second.click('另存为')
  const result=decode(write.value)
  assert.deepEqual(result.preferences.stars,['test'])
  assert.equal(result.marketCache[rateLeague].white[key].at,at)
  const prefs=result.plans[result.active].preferences.options
  assert.deepEqual(prefs.outfit.selected,['主手','副手'])
  assert.equal(prefs.outfit.unit,'E')
  assert.equal(prefs.outfit.price,'100')
  assert.equal(prefs.trade.outfit,true)
  assert.doesNotMatch(second.info(),/有未保存/)
})

test('没有文件写入权限时可从 JSON 恢复整库副本，保留已有同名档',async t=>{
  const existing='pob.cn.save.1.导出'
  const {w,d,click,info}=await page(t,{cache:[[existing,sample]]})
  await click('打开存档')
  const file=d.querySelector('[aria-label="选择完整备份"]')
  const text=encode({...decode(other),preferences:{stars:['收藏'],currency:'equivalent'}})
  Object.defineProperty(file,'files',{value:[{name:'导出.json',text:async()=>text}]})
  file.dispatchEvent(new w.Event('change',{bubbles:true}))
  for(let i=0;i<50&&!info().includes('导出 (2)');i++)await new Promise(r=>setTimeout(r,30))
  assert.match(info(),/导出 \(2\)/)
  assert.equal(w.localStorage.getItem(existing),sample)
  assert.equal(decode(w.localStorage.getItem(existing+' (2)')).preferences.currency,'equivalent')
  assert.doesNotMatch(info(),/有未保存/)
})

test('未进入过滤器时导出也读取当前区后台缓存，不触发查价，服务故障仍可下载',async t=>{
  const {rateLeague:league}=await import('../src/tradeRates.ts')
  const {uniqueBases}=await import('../src/uniqueFilter.ts')
  const {base}=uniqueBases[0],at=Date.now()-5000
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:5173',runScripts:'outside-only'})
  t.after(()=>w.close())
  const requests=[],backups=[]
  let offline=false
  w.localStorage.setItem(storageKey,sample)
  w.localStorage.setItem('pob.cn.trade.league',league)
  w.fetch=async(url,{body})=>{
    if(url!=='/api/trade')return Response.json({})
    if(JSON.parse(body).action==='status')return Response.json({connected:false,verified:false,traffic:{mode:'normal'}})
    requests.push(JSON.parse(body))
    if(offline)throw Error('offline')
    return Response.json({league,white:{},quotes:{[base.en]:{league,base:base.name,at,identifiedFloor:true,complete:true,offers:[],token:'禁止导出'}}})
  }
  w.URL.createObjectURL=blob=>{backups.push(blob);return 'blob:test'}
  w.HTMLAnchorElement.prototype.click=()=>{}
  const d=w.document
  w.eval(d.querySelector('script').textContent)
  const wait=async fn=>{
    for(let i=0;i<100&&!fn();i++)await new Promise(resolve=>setTimeout(resolve,25))
    assert.ok(fn())
  }
  const button=()=>[...d.querySelectorAll('button')].find(b=>b.textContent==='导出全部方案')
  await wait(button)
  button().click()
  await wait(()=>backups[0])
  const value=await new Promise(resolve=>{
    const reader=new w.FileReader()
    reader.onload=()=>resolve(reader.result)
    reader.readAsText(backups[0])
  })
  assert.deepEqual(requests,[{action:'filterCache',league}])
  assert.equal(decode(value).marketCache[league].quotes[base.en].at,at)
  assert.doesNotMatch(value,/禁止导出/)
  offline=true
  button().click()
  await wait(()=>backups[1])
  const retry=await new Promise(resolve=>{
    const reader=new w.FileReader()
    reader.onload=()=>resolve(reader.result)
    reader.readAsText(backups[1])
  })
  assert.equal(decode(retry).marketCache[league].quotes[base.en].at,at)
})
