import {test} from 'node:test'
import assert from 'node:assert/strict'
import {convert,fetchPlan} from '../wegame.mjs'
import {decode,encode} from '../src/plans.ts'

test('WeGame 分享导入保留等级、精魂、辅助、连通天赋、副手和咒符',()=>{
  const warnings=[]
  const library=convert({
    role:{class_name:'Duelist',name:'测试',level:14},spirit:'30',
    tree:{hashes:[59915,99999999],specialisations:{}},
    equipments:[
      {baseType:'短剑',typeLine:'短剑',frameType:3,inventoryId:'Offhand',ilvl:8,
       properties:[{type:109,name:'艾兹麦 [Sword|单手剑]'}]},
      {baseType:'红玉咒符',typeLine:'红玉咒符',frameType:0,inventoryId:'Flask',ilvl:10,x:2,
       properties:[{type:109,name:'咒符'}]}
    ],groups:[{baseType:'充能挥砍',properties:[{name:'等级',values:[['4',0]]}],
      socketedItems:[{baseType:'闪电协调'},{baseType:'元素军械 I'}]}]
  },warnings)
  const p=decode(encode(library)).plans[0]
  assert.equal(p.gear.副手,0)
  assert.equal(p.gear.咒符一,1)
  assert.equal(p.skills.spirit,30)
  assert.equal(p.skills.level,14)
  assert.equal(p.skills.groups[0].level,4)
  assert.equal(p.skills.groups[0].supports.length,2)
  assert.deepEqual(p.route.ids,[59915])
  assert.match(warnings.join(),/99999999/)
})
test('仅接受 WeGame 角色分享链接',async()=>{
  await assert.rejects(()=>fetchPlan('https://example.com/helper/poe2/#/share/example'),/分享链接/)
})


import {app} from '../server.mjs'
import {once} from 'node:events'

test('WeGame 发送失败仅重试一次，失败时不把空装备当成卸下',async t=>{
  let attempts=0
  const server=app(link=>fetchPlan(link,async url=>{
    const failed=url.endsWith('/GetEquipments')&&++attempts<=3
    return Response.json({result:{error_code:failed?8000014:0},equipments:[],
      role:{name:'测试',level:23,class_name:'Duelist',role_id:'1'}})
  }))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const post=()=>fetch(origin+'/api/wegame',{method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify({link:'https://www.wegame.com.cn/helper/poe2/#/share/demo'})})
  const failed=await post()
  assert.equal(failed.status,502)
  assert.match((await failed.json()).error,/装备.*8000014.*现有方案已保留/)
  assert.equal(attempts,2)
  const recovered=await post()
  assert.equal(recovered.status,200)
  assert.equal((await recovered.json()).read.gear,true)
  assert.equal(attempts,4)
})

test('本机导入仅接受同源请求，可选接口失败仍保留角色',async t=>{
  const calls=[]
  const server=app(link=>fetchPlan(link,async(url,options)=>{
    calls.push(url.split('/').pop())
    assert.equal(JSON.parse(options.body).share_code,'demo')
    if(url.endsWith('/GetSkills'))throw Error('timeout')
    return Response.json({result:{error_code:0},role:{name:'测试',level:14,class_name:'Duelist',role_id:'1'},equipments:[]})
  }))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const link='https://www.wegame.com.cn/helper/poe2/#/share/demo'
  const post=(origin,value=link)=>fetch(base+'/api/wegame',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({link:value})})
  assert.equal((await fetch(base+'/health')).status,200)
  assert.equal((await fetch(base+'/wegame.mjs')).status,404)
  assert.equal((await post('null')).status,403)
  assert.equal((await post('https://example.org')).status,403)
  assert.equal((await post(base,'x'.repeat(1025))).status,413)
  assert.equal((await post(base,'bad')).status,400)
  assert.equal(calls.length,0)
  const result=await (await post(base)).json()
  assert.equal(calls.length,5)
  assert.equal(decode(result.json).plans[0].name,'测试 Lv.14')
  assert.ok(result.warnings.includes('未读取技能组'))
})

import {syncRole,merge} from '../src/plans.ts'
function fixture(id,level,partial=false){
  const read={}
  const source=convert({role:{name:'同名',level,role_id:id,class_name:'Duelist'},
    equipments:level===14?[{baseType:'短剑',typeLine:'短剑',frameType:3,inventoryId:'Offhand',ilvl:8,
      properties:[{type:109,name:'艾兹麦 [Sword|单手剑]'}]}]:[],
    ...partial?{}:{tree:{hashes:[59915]},spirit:level*2,groups:[{baseType:'充能挥砍',
      properties:[{name:'等级',values:[['4',0]]}]}]}},[],read)
  return {source,read}
}

test('存档关联按角色 ID 匹配，重新打开后更新原方案，保留手动设置',()=>{
  const a=fixture('a',14),b=fixture('b',14),refresh=fixture('a',15)
  const old=a.source.plans[0]
  old.campaign={stage:7,beira:1}
  old.skills.mode=2
  old.skills.groups[0].enabled=false
  old.route.budget=88
  old.name='我的配装'
  const both=syncRole(a.source,b.source,b.read).library
  assert.equal(both.plans.length,2)
  assert.equal(both.items.length,1)
  const reopened=decode(encode(both))
  const result=syncRole(reopened,refresh.source,refresh.read)
  assert.equal(result.updated,true)
  const lib=decode(encode(result.library))
  assert.equal(lib.active,0)
  assert.equal(lib.plans.length,3)
  const {name,previousFor,...saved}=lib.plans[2]
  const {name:oldName,wegame,...before}=reopened.plans[0]
  assert.equal(name,oldName+' · 上一版')
  assert.equal(previousFor,wegame.id)
  assert.deepEqual(saved,before)
  assert.deepEqual(lib.plans[1],reopened.plans[1])
  const p=lib.plans[0]
  assert.deepEqual(p.campaign,old.campaign)
  assert.equal(p.name,old.name)
  assert.equal(p.route.budget,88)
  assert.equal(p.skills.mode,2)
  assert.equal(p.skills.groups[0].enabled,false)
  assert.equal(p.skills.spirit,30)
  assert.equal(p.skills.level,15)
  assert.deepEqual(p.gear,{})
  assert.equal(lib.items.length,1)
  assert.equal(encode(syncRole(lib,refresh.source,refresh.read).library),encode(lib))
})

test('旧方案显式关联，接口缺失保留原值，同角色合并不重复绑定',()=>{
  const {source,read}=fixture('a',14)
  const legacy={items:[],active:0,plans:[{name:'旧',gear:{},campaign:{stage:2}}]}
  const linked=syncRole(legacy,source,read,true).library
  assert.equal(linked.plans.length,2)
  assert.deepEqual(linked.plans[1].campaign,{stage:2})
  const partial=fixture('a',16,true)
  const result=syncRole(linked,partial.source,partial.read).library
  const p=result.plans[0]
  assert.equal(p.skills.level,16)
  assert.equal(p.skills.spirit,28)
  assert.equal(p.skills.groups.length,1)
  assert.deepEqual(p.route.ids,[59915])
  assert.equal(p.campaign.stage,2)
  assert.equal(result.plans.length,2)
  assert.equal(result.plans[1].skills.level,14)
  const merged=decode(encode(merge(result,source)))
  assert.equal(merged.plans[2].wegame,undefined)
  const bad=JSON.parse(encode(merged))
  bad.plans[2].wegame=p.wegame
  assert.throws(()=>decode(JSON.stringify(bad)))
  assert.equal(syncRole(legacy,source,read).library.plans.length,2)
})

test('同名角色分别轮换上一版，合并副本和同名手动方案保持独立',()=>{
  let lib=fixture('a',14).source
  const manual={name:lib.plans[0].name+' · 上一版',gear:{}}
  lib.plans.push(manual)
  function refresh(id,level){
    const {source,read}=fixture(id,level)
    lib=decode(encode(syncRole(lib,source,read).library))
  }
  refresh('b',14)
  refresh('a',15)
  refresh('b',16)
  assert.deepEqual(lib.plans[1],manual)
  assert.equal(lib.plans.length,5)
  lib=decode(encode(merge(lib,lib)))
  const copies=structuredClone(lib.plans.slice(5))
  assert.ok(copies.every(p=>!p.wegame&&!p.previousFor))
  refresh('a',17)
  refresh('a',18)
  assert.deepEqual(lib.plans.slice(5),copies)
  assert.deepEqual(lib.plans.filter(p=>p.previousFor).map(p=>[p.previousFor,p.skills.level]),[['a',17],['b',14]])
  assert.equal(lib.plans[lib.active].skills.level,18)
})
