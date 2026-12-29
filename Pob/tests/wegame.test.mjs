import {test} from 'node:test'
import assert from 'node:assert/strict'
import {convert,fetchPlan} from '../wegame.mjs'
import {decode,encode} from '../src/plans.ts'
import {allocate,emptyRoute,node} from '../src/passives.ts'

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
test('WeGame 按巨人之血导入双持双手剑，未点出时副手只入库',()=>{
  const route=allocate(emptyRoute(),32349)
  const skill_overrides=Object.fromEntries(route.ids.filter(id=>node(id).kind==='attribute').map(id=>[id,{grantedStrength:5}]))
  const input={role:{class_name:'Duelist',name:'测试',level:80},spirit:'100',groups:[],
    tree:{hashes:route.ids,skill_overrides},
    equipments:['Weapon','Offhand'].map(inventoryId=>({inventoryId,baseType:'神祝长剑',typeLine:'神祝长剑',
      frameType:2,ilvl:82,properties:[{type:109,name:'双手剑'}]}))}
  const read={}
  assert.deepEqual(decode(encode(convert(input,[],read))).plans[0].gear,{主手:0,副手:1})
  assert.equal(read.gear,true)
  input.tree.hashes=route.ids.filter(id=>id!==32349)
  const noGiant=convert(input,[],read)
  assert.equal(noGiant.plans[0].gear.副手,undefined)
  assert.equal(noGiant.items.length,2)
  assert.equal(read.gear,false)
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
  const {name,previousFor,uid,...saved}=lib.plans[2]
  const {name:oldName,wegame,uid:originalId,...before}=reopened.plans[0]
  assert.ok(uid&&uid!==originalId)
  assert.equal(lib.plans[0].uid,originalId)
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

import {character} from '../src/character.ts'
import {skills,socketed} from '../src/gems.ts'
import {gearFor} from '../src/equipment.ts'

function weaponMaster(){
  const branch=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),30726,0,0,49529)
  const route=allocate(branch,32976)
  const skill_overrides=Object.fromEntries(Object.keys(route.choices).map(id=>[id,{grantedStrength:5}]))
  skill_overrides[30726]={grantedSkill:'Metadata/Items/Gems/SkillGemAscendancyBloodOfTheArena',stats:['获得技能：<underline>{斗场之血}']}
  const gem=(inventoryId,x,baseType,...names)=>({inventoryId,x,baseType,
    properties:[{name:'等级',values:[['12']]}],socketedItems:names.map(baseType=>({baseType}))})
  return {role:{name:'测例',role_id:'abc',level:51,class_name:'Master at Arms'},spirit:60,
    equipments:[{inventoryId:'Weapon',typeLine:'测试弩',baseType:'测试弩',ilvl:45,frameType:0,properties:[{type:109,name:'战弩'}]}],
    tree:{hashes:route.ids,skill_overrides,specialisations:{set1:[49122],set2:[32805]}},
    groups:[
      gem('DefaultAttackSkills',2,'战弩射击','快速攻击 I','闪电协调','远射 I'),
      gem('DefaultAttackSkills',0,'战弩射击','快速攻击 II'),
      gem('DefaultAttackSkills',1,'战弩射击','快速攻击 I'),
      gem('AscendancySkills',0,'斗场之血'),
      gem('SkillSlots',5,'永冻弩箭','范围扩大 II','快速攻击 I'),
      gem('SkillSlots',0,'燃烧射击','野火','点燃 II','焚躯烈焰 II'),
      gem('SkillSlots',2,'快速射击','快速攻击 I','流线弹药','元素集中'),
      gem('SkillSlots',1,'黏油榴弹','短暂引信 I','侵蚀地面','新星投射物'),
      gem('SkillSlots',6,'电能弹药','闪电曝露','点燃 I'),
      gem('SkillSlots',3,'废料回收'),gem('SkillSlots',4,'凋零姿态','持续时间延长 I')
    ]}
}

test('WeGame 从旧路径识别大漠之沙，按明示等级区分两把剑的血池，同级时不猜手位',()=>{
  const input=weaponMaster(),warnings=[],read={}
  const route=allocate(allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),30726,0,0,52303),32349)
  input.tree.hashes=route.ids
  const overrides=input.tree.skill_overrides
  for(const id of route.ids)if(node(id).kind==='attribute')overrides[id]={grantedStrength:5}
  overrides[30726]={grantedSkill:'Metadata/Items/Gems/SkillGemAscendancySandOfTheSlums'}
  input.role.level=93
  input.equipments=['Weapon','Offhand'].map((inventoryId,i)=>({inventoryId,baseType:'先祖之剑',typeLine:'先祖之剑',
    frameType:2,ilvl:81,properties:[{type:109,name:'双手剑'}],grantedSkills:[{values:[['等级 '+(19-i)+' 鲜血地面',25]]}]}))
  const pool=(level,baseType)=>({baseType:'鲜血地面',properties:[{name:'等级',values:[[String(level)]]}],socketedItems:[{baseType}]})
  input.groups=[{inventoryId:'AscendancySkills',baseType:'大漠之沙',socketedItems:[{baseType:'侵蚀之沙'}]},
    pool(18,'侵蚀地面'),pool(19,'持久地面 II')]
  const library=decode(encode(convert(input,warnings,read)))
  assert.deepEqual(warnings,[])
  assert.deepEqual(library.plans[0].skills.grantLinks,[{id:'SandDiskPlayer',supports:['SupportErodingSandsPlayer']}])
  assert.deepEqual(library.plans[0].skills.weaponLinks.map(w=>[w.slot,w.supports]),
    [['副手',['SupportEncroachingGroundPlayer']],['主手',['SupportPersistentGroundPlayerTwo']]])
  input.equipments[1].grantedSkills=input.equipments[0].grantedSkills
  input.groups[0].baseType='沙丘之沙'
  input.groups[1]=pool(19,'侵蚀地面')
  const ambiguous=convert(input,warnings,{})
  assert.equal(ambiguous.plans[0].skills.weaponLinks,undefined)
  assert.deepEqual(ambiguous.plans[0].skills.grantLinks,library.plans[0].skills.grantLinks)
  assert.match(warnings.join(),/未匹配武器技能 鲜血地面/)
})

test('WeGame 斗场之血连接升华辅助，未读取时保留，明确空孔时清空',()=>{
  const input=weaponMaster(),read={},warnings=[]
  const gem=input.groups.find(g=>g.inventoryId==='AscendancySkills')
  gem.socketedItems=[{baseType:'物理专精'}]
  const library=convert(input,warnings,read)
  assert.deepEqual(warnings,[])
  assert.deepEqual(read.grantLinks,['WeaponmasterBloodLossReservationPlayer'])
  assert.equal(character(library).grantedSkills[0].supports[0],'SupportPhysicalMasteryPlayer')
  const update=groups=>{
    const read={},source=convert({...input,groups},[],read)
    return decode(encode(syncRole(library,source,read).library))
  }
  assert.equal(character(update(input.groups.filter(g=>g!==gem))).grantedSkills[0].supports.length,1)
  delete gem.socketedItems
  assert.equal(character(update(input.groups)).grantedSkills[0].supports.length,1)
  gem.socketedItems=[]
  assert.deepEqual(character(update(input.groups)).grantedSkills[0].supports,[])
})

test('WeGame 按组拼接专属天赋，缺装备沿用第一组，基础攻击分组计入 1、1、3 颗绿辅助',()=>{
  const input=weaponMaster(),read={},warnings=[]
  const lib=convert(input,warnings,read),p=lib.plans[0]
  assert.deepEqual(warnings,[])
  assert.ok(read.route&&read.groups&&!read.weapon2&&!read.weapon3)
  assert.deepEqual(p.route.ids,[...input.tree.hashes,49122])
  assert.deepEqual(p.route2.ids,[...input.tree.hashes,32805])
  assert.equal(p.route3,undefined)
  assert.equal(p.route2.choices[30726],49529)
  assert.equal(lib.items.length,1)
  for(const mode of [1,2,3]){
    assert.deepEqual(gearFor(p,mode),{主手:0})
    assert.deepEqual(character(lib,0,mode).colors,{red:5,green:mode===3?8:6,blue:4})
  }
  assert.deepEqual(p.skills.groups.map(g=>skills.get(g.id).name),['燃烧射击','黏油榴弹','快速射击','废料回收','凋零姿态','永冻弩箭','电能弹药'])
  assert.deepEqual(socketed(p.skills.groups[5]).map(s=>s.name),['范围扩大 II','快速攻击 I'])
  const links=p.skills.weaponLinks
  assert.deepEqual(links.map(w=>socketed(w).map(s=>s.name)),[['快速攻击 II'],['快速攻击 I'],['快速攻击 I','闪电协调','远射 I']])
})

test('WeGame 首次关联单树方案，更新三组武器和专精，部分返回不清掉手动配置和未读取的辅助',()=>{
  const input=weaponMaster(),read={}
  input.tree.specialisations.set3=[8478]
  input.equipments.push({...input.equipments[0],inventoryId:'Weapon3',typeLine:'另一把弩'})
  const fresh=convert(input,[],read)
  const old=structuredClone(fresh),p=old.plans[0]
  delete p.wegame
  delete p.route2
  delete p.route3
  delete p.weapon3
  delete p.skills.weaponLinks
  p.weapon2={}
  p.route.budget=64
  p.skills.mode=2
  p.skills.groups[0].weaponSet=1
  p.skills.groups[1].weaponSet=2
  const linked=decode(encode(syncRole(old,fresh,read,true).library)),q=linked.plans[0]
  assert.equal(linked.plans.length,2)
  assert.equal(q.route3.budget,64)
  assert.deepEqual(q.route3.ids,[...input.tree.hashes,8478])
  assert.deepEqual(q.weapon2,{主手:0})
  assert.deepEqual(q.weapon3,{主手:1})
  assert.deepEqual(q.skills.weaponLinks,fresh.plans[0].skills.weaponLinks)
  assert.deepEqual(q.skills.groups.slice(0,2).map(g=>g.weaponSet),[1,2])
  assert.equal(encode(syncRole(linked,fresh,read).library),encode(linked))
  const partial=weaponMaster(),status={},warnings=[]
  partial.groups.shift()
  partial.groups[0].socketedItems=[]
  partial.groups[1].socketedItems=[{baseType:'未知辅助'}]
  partial.equipments[0].typeLine='新弩'
  partial.tree.hashes.push(99999999)
  const update=convert(partial,warnings,status)
  assert.ok(status.groups&&!status.route)
  assert.match(warnings.join(),/99999999/)
  const result=decode(encode(syncRole(linked,update,status).library)),r=result.plans[0]
  assert.deepEqual(r.route3,q.route3)
  assert.deepEqual(r.weapon2,{主手:2})
  assert.deepEqual(r.weapon3,{主手:1})
  assert.deepEqual(r.skills.weaponLinks,q.skills.weaponLinks.filter(w=>w.mode!==1))
  assert.equal(encode(syncRole(result,update,status).library),encode(result))
})

test('WeGame 威吓的两颗辅助可完整导入、更新旧方案并保存重读',()=>{
  const input=weaponMaster(),previous=convert(input)
  input.groups.unshift({inventoryId:'SkillSlots',x:7,baseType:'威吓',
    properties:[{name:'等级',values:[['9',0]]}],socketedItems:[{baseType:'野性残暴 I'},{baseType:'狂怒 I'}]})
  const warnings=[],read={},fresh=convert(input,warnings,read)
  assert.deepEqual(warnings,[])
  assert.equal(read.groups,true)
  const updated=decode(encode(syncRole(previous,fresh,read).library))
  const sheet=updated.plans[updated.active].skills
  assert.equal(sheet.groups.length,8)
  assert.equal(sheet.groups[7].id,'IntimidatePlayer')
  assert.equal(sheet.groups[7].level,9)
  assert.deepEqual(socketed(sheet.groups[7]).map(s=>s.name),['野性残暴 I','狂怒 I'])
  assert.deepEqual(character(updated).colors,{red:7,green:6,blue:4})
  assert.equal(encode(syncRole(updated,fresh,read).library),encode(updated))
})

test('WeGame 未知天赋不覆盖已知加点，缺少第三组时不创建独立树，第一组显式清空可更新',()=>{
  const input=weaponMaster(),old=convert(input),p=old.plans[0]
  assert.equal(p.route3,undefined)
  input.tree.hashes.push(99999999)
  const read={},fresh=convert(input,[],read)
  const synced=syncRole(old,fresh,read).library
  assert.equal(synced.plans[0].route3,undefined)
  input.tree.specialisations.set1=[]
  const next={},partial=convert(input,[],next)
  assert.ok(syncRole(synced,partial,next).library.plans[0].route.ids.includes(49122))
  const accepted=syncRole(synced,partial,next,false,true).library
  assert.ok(!accepted.plans[0].route.ids.includes(49122))
  assert.ok(accepted.plans.find(p=>p.previousFor).route.ids.includes(49122))
  input.tree.hashes.pop()
  const complete={},updated=convert(input,[],complete)
  assert.ok(!syncRole(synced,updated,complete).library.plans[0].route.ids.includes(49122))
})

test('轻盾和权杖的无位置技能按装备匹配，灵体和升华镶嵌独立保留',()=>{
  const warnings=[],read={}
  const item=(inventoryId,baseType,name,skill)=>({inventoryId,baseType,typeLine:baseType,frameType:2,ilvl:35,
    properties:[{type:109,name}],grantedSkills:[{values:[[skill,25]]}]})
  const gem=(baseType,inventoryId,socketedItems=[])=>({baseType,inventoryId,socketedItems,
    properties:[{name:'等级',values:[['11',0]]},{name:'保留',values:[['39 [Spirit|精魂]',0]]}]})
  const result=convert({role:{name:'测试',role_id:'42',level:43,class_name:'Infernalist'},spirit:224,
    tree:{hashes:[23880,13174]},equipments:[
      item('Offhand','嵌板轻盾','艾兹麦 [Buckler|轻盾]','招架'),
      item('Weapon','罪孽权杖','[Sceptre|权杖]','等级 10 魔侍武士召唤生物')],
    groups:[gem('魔侍武士',null),gem('招架',null),gem('火球','SkillSlots'),
      gem('恶魔术士','AscendancySkills',[{typeLine:'瘟疫'},{typeLine:'精华吸取'}]),
      gem('灵体：混沌狂热者','SkillSlots',[{typeLine:'穿透 I'}])]},warnings,read)
  const plan=decode(encode(result)).plans[0]
  assert.ok(read.gear&&read.groups)
  assert.equal(plan.gear.副手,0)
  assert.deepEqual(result.items[0].skills,['等级 11 招架'])
  assert.deepEqual(read.weaponLinks,['1/主手/SummonSkeletalWarriors','1/副手/Parry'])
  assert.equal(plan.skills.groups.length,1)
  assert.deepEqual(plan.skills.references[0].sockets,['瘟疫','精华吸取'])
  assert.equal(plan.skills.references[1].reserve,39)
  assert.doesNotMatch(warnings.join(),/未匹配|未导入|仅入库/)
})

test('WeGame 缺失或空的第三组同步共享路线，保留第三组专精',()=>{
  const input=weaponMaster(),added=input.tree.hashes.pop()
  const previous=convert(input),p=previous.plans[0]
  p.route3={...structuredClone(p.route),ids:[...input.tree.hashes,8478]}
  input.tree.hashes.push(added)
  for(const third of [undefined,[]]){
    input.tree.specialisations.set3=third
    const read={},fresh=convert(input,[],read)
    assert.equal(fresh.plans[0].route3,undefined)
    const {library,notes}=syncRole(previous,fresh,read)
    const q=decode(encode(library)).plans[0]
    assert.deepEqual(q.route3.ids,[...input.tree.hashes,8478])
    assert.ok(q.route.ids.includes(added)&&q.route2.ids.includes(added))
    assert.deepEqual(q.skills.weaponLinks,p.skills.weaponLinks)
    assert.match(notes.join(),/Ⅲ 专属天赋，已同步共享路线/)
    assert.equal(encode(syncRole(library,fresh,read).library),encode(library))
  }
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
