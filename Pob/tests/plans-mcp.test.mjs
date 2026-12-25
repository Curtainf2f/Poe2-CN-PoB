import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {planTools} from '../assistant/plans.ts'
import {compareTool} from '../assistant/compare.ts'
import {hash,syncSnapshot} from '../assistant/snapshot.ts'
import {decode,encode,readWeights,storageKey} from '../src/plans.ts'
import {JSDOM} from 'jsdom'
import {allocate,emptyRoute} from '../src/passives.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {defaults} from '../src/battleRules.ts'
import {defaultCombo} from '../src/comboSteps.ts'
import {app} from '../server.mjs'

const run=(tool,args={})=>tool.run(tool.inputSchema.parse(args))
function fixture(t,extraInt=0){
  const tmp=fileURLToPath(new URL('../../.tmp/',import.meta.url))
  mkdirSync(tmp,{recursive:true})
  const root=mkdtempSync(join(tmp,'plans-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'Pob/examples'),{recursive:true})
  mkdirSync(join(root,'saves'))
  const file='saves/测试.json',disk=join(root,file),path=join(root,'private/snapshot.json')
  const library=decode(readFileSync(new URL('../examples/双持测试.json',import.meta.url),'utf8'))
  if(extraInt){
    const ring=library.plans[0].gear.左戒
    library.items[ring]=parseItem(library.items[ring].raw+'\n+'+extraInt+' 智慧')
  }
  library.plans[0].wegame={id:'role',label:'测试'}
  const raw=encode(library)
  writeFileSync(disk,raw)
  library.plans[0].route.budget=26
  const snapshot={file:'测试.json',original:hash(raw),library:encode(library),weights:{dps:73,travel:2,defence:25},
    conditions:{...defaults,model:'map',grade:3,seconds:18},skill:6,part:1,combo:defaultCombo(library.plans[0].skills.groups)}
  return {file,disk,path,raw,snapshot,compare:compareTool(root,path),...planTools(root,path)}
}

test('按栏目读草稿或磁盘，磁盘版本和权重不受同名草稿影响',t=>{
  const {context,path,file,snapshot,raw}=fixture(t)
  syncSnapshot(snapshot,path)
  const short=run(context,{sections:[]})
  assert.equal(short.origin,'snapshot')
  assert.ok(!('conditions' in short)&&!('gear' in short)&&!('diskRevision' in short))
  const data=run(context,{file,sections:['weights','skills']})
  assert.equal(data.origin,'disk')
  assert.equal(data.diskRevision,hash(raw))
  assert.deepEqual(data.diskWeights,readWeights(decode(raw).weights))
  assert.equal(data.weights.dps,snapshot.weights.dps)
  assert.notEqual(data.weights.dps,data.diskWeights.dps)
  assert.ok(data.skills.length>0&&!('passives' in data))
  const full=run(context,{file})
  const all=run(context,{file,sections:['tree','skills','weights','gear','stats','combat','issues']})
  assert.deepEqual(all,full)
})

test('试算未给完整的宝石名称时提示候选 ID，不擅自选阶级或列出全库',t=>{
  const {simulate,file}=fixture(t)
  assert.throws(()=>run(simulate,{file,links:{1:['快速施法']}}),err=>
    err.message.includes('快速施法 I (SupportRapidCastingPlayer)')&&err.message.includes('pob_search')&&err.message.length<400)
})

test('只有一套方案启用闪现时不混算冷却回复与位移速度',t=>{
  const {compare,file,disk,raw}=fixture(t)
  const library=decode(raw)
  const next=structuredClone(library.plans[0])
  delete next.wegame
  next.name='闪现'
  next.skills.groups.push(link(skills.get('BlinkReservationPlayer')))
  library.plans.push(next)
  writeFileSync(disk,encode(library))
  const r=run(compare,{file,candidates:[2],weights:{walk:0,dash:0,blink:100}})
  assert.notEqual(r.base.travel.blinkUnit,r.rows[0].travel.blinkUnit)
  assert.equal(r.rows[0].rating.travel,null)
  assert.equal(r.rows[0].rating.missing,true)
})

test('网页同步失效的单技能选择时，助手对照也保留缺项而不自动改用另一技能',t=>{
  const {compare,path,snapshot}=fixture(t)
  const lib=decode(snapshot.library),combo={enabled:false,steps:[]}
  lib.plans[0].combat={boss:{combo,focus:{id:'ArcPlayer',index:-1,variants:[],choice:0}}}
  syncSnapshot({...snapshot,library:encode(lib),combo,skill:null},path)
  const result=run(compare)
  assert.equal(result.base.boss.dps,null)
  assert.match(result.base.boss.reason,/重新选择/)
  assert.ok(result.base.mapping.dps>0)
})

test('对照读取实时连招和草稿的独立编排，磁盘候选使用原文件，试算不写盘',t=>{
  const {compare,context,simulate,path,disk,raw,snapshot,file}=fixture(t)
  const library=decode(snapshot.library)
  library.scene='mapping'
  const combo={enabled:true,steps:[snapshot.combo.steps[0]]}
  library.plans[0].combat={boss:{combo:snapshot.combo},mapping:{combo:snapshot.combo}}
  syncSnapshot({...snapshot,library:encode(library),combo,conditions:{...defaults,grade:0,targets:4,rounds:3}},path)
  const r=run(compare,{candidates:[{mode:2},1,{file}],weights:{mappingShare:80}})
  assert.equal(r.origin,'snapshot')
  assert.equal(r.targets.mapping.targets,4)
  assert.equal(r.targets.mapping.rounds,3)
  assert.equal(r.weights.mappingShare,80)
  assert.equal(r.base.mapping.dps,run(simulate,{scene:'mapping'}).before.dps)
  assert.equal(r.base.boss.dps,run(simulate,{scene:'boss'}).before.dps)
  assert.equal(r.rows[0].source.mode,2)
  assert.equal(r.rows[1].source.mode,1)
  assert.equal(r.rows[1].rating.score,0)
  assert.equal(r.rows[1].origin,'snapshot')
  assert.equal(r.rows[2].origin,'disk')
  assert.notEqual(r.rows[2].mapping.skill,r.base.mapping.skill)
  assert.equal(readFileSync(disk,'utf8'),raw)
  assert.notEqual(run(context).weights.mappingShare,80)
})

test('改变角色等级时两场景均固定原怪物等级，不受查看场景影响',t=>{
  const {simulate,file}=fixture(t)
  for(const scene of ['mapping','boss']){
    const result=run(simulate,{file,scene,level:50})
    const other=scene==='mapping'?'boss':'mapping'
    const reference=run(simulate,{file,scene:other,level:50})
    assert.equal(result.after.target.level,result.before.target.level)
    assert.equal(result.rating.scenes[other],reference.rating.scenes[other])
    assert.equal(result.rating.score,reference.rating.score)
  }
})

test('构建后的本机页面自动同步浏览器中的权重、战斗条件和方案',async t=>{
  const {context,raw,path}=fixture(t)
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{
    url:'http://127.0.0.1:18742/',runScripts:'outside-only',pretendToBeVisual:true})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,raw)
  w.localStorage.setItem('pob.cn.rating.2',JSON.stringify({dps:81,affixWeights:{maximum_life:175}}))
  w.localStorage.setItem('pob.cn.battle.1',JSON.stringify({seconds:27}))
  let sent
  w.fetch=async(url,options)=>{
    if(url==='/api/trade'&&JSON.parse(options.body).action==='status')return Response.json({connected:false,verified:false,traffic:{mode:'normal'}})
    sent={url,data:JSON.parse(options.body)}
    return {ok:true}
  }
  w.eval(w.document.querySelector('script').textContent)
  for(let i=0;i<100&&!sent;i++)await new Promise(resolve=>setTimeout(resolve,50))
  assert.equal(sent?.url,'/api/context')
  syncSnapshot(sent.data,path)
  const c=run(context)
  assert.equal(c.conditions.seconds,27)
  assert.equal(c.weights.dps,81)
  assert.equal(c.weights.affixWeights.maximum_life,175)
  assert.equal(c.source.name,'双持连招测试')
})

test('旧托盘只接受标量权重时从同一草稿恢复词缀权重',async t=>{
  const {context,raw,path}=fixture(t)
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{
    url:'http://127.0.0.1:18742/',runScripts:'outside-only',pretendToBeVisual:true})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,raw)
  w.localStorage.setItem('pob.cn.rating.2',JSON.stringify({dps:81,affixWeights:{maximum_life:175}}))
  const posts=[]
  w.fetch=async(url,options)=>{
    const data=JSON.parse(options.body)
    if(url==='/api/trade'&&data.action==='status')return Response.json({connected:false,verified:false,traffic:{mode:'normal'}})
    posts.push(data)
    if(data.weights.affixWeights)return {ok:false,status:400}
    syncSnapshot(data,path)
    return {ok:true,status:200}
  }
  w.eval(w.document.querySelector('script').textContent)
  for(let i=0;i<100&&posts.length<2;i++)await new Promise(resolve=>setTimeout(resolve,50))
  assert.equal(posts.length,2)
  assert.equal(posts[1].library,posts[0].library)
  assert.equal(posts[1].weights.affixWeights,undefined)
  const c=run(context)
  assert.equal(c.origin,'snapshot')
  assert.equal(c.weights.affixWeights.maximum_life,175)
  assert.equal(c.weights.dps,81)
})

test('同源同步当前草稿、评分、目标与连招，试算不写盘',async t=>{
  const {path,context,simulate,snapshot,disk,raw,file}=fixture(t)
  assert.equal(run(context).origin,'disk')
  const server=app(undefined,null,undefined,data=>syncSnapshot(data,path))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const post=origin=>fetch(url+'/api/context',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(snapshot)})
  assert.equal((await post('https://example.com')).status,403)
  assert.equal((await post(url)).status,200)
  const c=run(context)
  assert.equal(c.weights.dps,73)
  assert.equal(c.route.budget,26)
  assert.equal(run(context,{file}).route.budget,123)
  assert.equal(c.conditions.model,'map')
  const s=run(simulate,{conditions:{seconds:20},after:{skill:1}})
  assert.equal(s.conditions.seconds,20)
  assert.equal(s.before.dps,s.before.combo.dps)
  assert.equal(s.after.dps,s.after.skill.dps)
  assert.equal(run(context).conditions.seconds,18)
  assert.equal(readFileSync(disk,'utf8'),raw)
})

test('同步刷图草稿后助手能切回独立的首领战条件、连招与权重',t=>{
  const {context,simulate,path,snapshot}=fixture(t)
  const lib=decode(snapshot.library)
  lib.scene='mapping'
  lib.conditions={...defaults,model:'map'}
  lib.mappingConditions={...defaults,grade:0,targets:6,banner:2,bannerEffect:50}
  lib.weights=readWeights({area:15,mappingArea:80})
  const combo={enabled:true,steps:[snapshot.combo.steps[0]]}
  lib.plans[lib.active].combat={mapping:{combo},boss:{combo:snapshot.combo}}
  const library=encode(lib)
  assert.equal(encode(decode(library)),library)
  syncSnapshot({...snapshot,library,combo,conditions:lib.mappingConditions,weights:{...snapshot.weights,area:80,mappingArea:80}},path)
  const map=run(context)
  assert.equal(map.scene,'mapping')
  assert.equal(map.conditions.targets,6)
  assert.equal(map.conditions.bannerEffect,50)
  assert.equal(map.weights.area,80)
  assert.equal(run(simulate,{scene:'mapping'}).before.combo.steps.length,1)
  const boss=run(context,{scene:'boss'})
  assert.equal(boss.conditions.model,'map')
  assert.equal(boss.conditions.targets,1)
  assert.equal(boss.conditions.banner,0)
  assert.equal(boss.weights.area,15)
  assert.equal(run(simulate,{scene:'boss'}).before.combo.steps.length,snapshot.combo.steps.length)
  assert.equal(run(context).scene,'mapping')
})

test('助手追加方案时保存刷图试算的具体步骤，保留原首领战连招和选中方案',t=>{
  const {simulate,save_plan,file,disk,snapshot}=fixture(t,14)
  const lib=decode(readFileSync(disk,'utf8'))
  lib.plans[0].combat={boss:{combo:snapshot.combo}}
  writeFileSync(disk,encode(lib))
  const trial={file,scene:'mapping',after:{combo:[{skill:'沙暴斩',repeat:2}]}}
  const result=run(simulate,trial)
  assert.ok(result.validation,result.blocked)
  run(save_plan,{trial,name:'刷图两连',destination:file,validation:result.validation})
  const saved=decode(readFileSync(disk,'utf8'))
  assert.equal(saved.active,0)
  const [original,added]=saved.plans
  assert.equal(original.combat.mapping,undefined)
  assert.deepEqual(added.combat.boss,original.combat.boss)
  assert.equal(added.combat.mapping.combo.steps[0].repeat,2)
  const replay=run(simulate,{file,plan:2,scene:'mapping'})
  assert.equal(replay.before.dps,result.after.dps)
})

test('旧版升级保留原始方案和元数据，追加后拒绝重名与过期校验值',t=>{
  const {simulate,save_plan,disk,file}=fixture(t)
  const original={format:'pob-cn',version:1,active:1,raw:[],plans:[{name:'甲',gear:{},memo:'保留'},{name:'乙',gear:{}}]}
  writeFileSync(disk,JSON.stringify(original))
  const trial={file,plan:1,route:{ids:[]},budget:26}
  const request={trial,name:'丙',destination:file,validation:run(simulate,trial).validation}
  assert.throws(()=>run(save_plan,{...request,name:'甲'}),/同名/)
  assert.equal(run(save_plan,request).plan,3)
  const result=JSON.parse(readFileSync(disk,'utf8'))
  assert.equal(result.active,1)
  assert.deepEqual(result.plans.slice(0,2),original.plans)
  assert.equal(result.plans[2].route.budget,26)
  assert.throws(()=>run(save_plan,{...request,name:'丁'}),/重新试算/)
})

test('简化模式选中战旗或威吓设置时，助手沿用页面的默认输出技能和范围权重',t=>{
  const {path,snapshot,simulate}=fixture(t)
  for(const skill of [2,4]){
    syncSnapshot({...snapshot,skill,weights:{...snapshot.weights,area:75},conditions:{...snapshot.conditions,
      simple:true,banner:2,intimidate:true,rageEnabled:true,rage:16},combo:{enabled:false,steps:[]}},path)
    const s=run(simulate)
    assert.equal(s.before.skill.group,1)
    assert.equal(s.before.rageMore,16)
    assert.equal(s.weights.area,75)
    assert.equal(s.rating.output,0)
  }
})

test('助手试算将防御流派的攻击代价和一击线收益分开，切换怒火不影响平均承伤',t=>{
  const {simulate}=fixture(t)
  const route={asc:'Duelist1',role:'Duelist',ids:[45394,30726,1276,57008],choices:{30726:19496,57008:60964}}
  const trial=rageEnabled=>run(simulate,{route,conditions:{rageEnabled,rage:44}})
  const on=trial(true),off=trial(false)
  assert.equal(on.after.rage.stacks,30)
  assert.equal(on.after.rageMore,21)
  assert.equal(on.after.rage.delaySeconds,4)
  assert.equal(on.after.survival.delayedLifePercent,15)
  assert.equal(on.after.survival.mean,off.after.survival.mean)
  assert.ok(on.after.survival.weakest.limit>off.after.survival.weakest.limit)
  assert.ok(on.rating.limit>off.rating.limit)
  assert.ok(!on.after.omitted.passives.some(p=>p.id===57008))
})

test('重复技能保留实际选中组',t=>{
  const {path,snapshot,simulate}=fixture(t)
  const library=decode(snapshot.library)
  const groups=library.plans[0].skills.groups
  groups.push({...groups[0],quality:3})
  syncSnapshot({...snapshot,library:encode(library),skill:groups.length,combo:{enabled:false,steps:[]}},path)
  const s=run(simulate)
  assert.equal(s.before.skill.quality,3)
  assert.equal(s.after.skill.group,groups.length)
})

test('同步、试算和另存支持分开编辑第二棵树和限定技能，不覆盖旧存档的第一棵树',t=>{
  // Empty passive tree leaves 7 intelligence. Level 4 Arctic Armour needs 21.
  const {path,context,simulate,save_plan,snapshot,disk,raw,file}=fixture(t,14)
  syncSnapshot(snapshot,path)
  const trial={treeSet:2,route:{ids:[]},groups:[{skill:'浸血之刃',weaponSet:2}],after:{skill:1},level:50,spirit:100}
  const result=run(simulate,trial)
  assert.ok(result.validation,result.blocked)
  assert.equal(result.after.skill.mode,2)
  assert.equal(readFileSync(disk,'utf8'),raw)
  run(save_plan,{trial,name:'两棵树',destination:file,validation:result.validation})
  const stored=decode(readFileSync(disk,'utf8'))
  assert.deepEqual(stored.plans[0],decode(raw).plans[0])
  const one=run(context,{file,plan:2,mode:1}),two=run(context,{file,plan:2,mode:2})
  assert.ok(one.route.ids.length)
  assert.deepEqual(two.route.ids,[])
  assert.equal(two.loadout.groups[0].weaponSet,2)
  syncSnapshot({...snapshot,library:encode({...stored,active:1}),combo:defaultCombo(stored.plans[1].skills.groups),skill:1},path)
  assert.deepEqual(run(context).trees.route2.ids,[])
})

test('一次试算并保存两棵独立树，校验覆盖第二棵树且不改变起手组',t=>{
  const {file,context,simulate,save_plan,disk,raw}=fixture(t,14)
  const original=run(context,{file}).route
  const route2={ids:original.ids,choices:original.choices}
  const trial={file,mode:1,route:{ids:[]},route2,groups:[{skill:'浸血之刃'}],after:{skill:1},level:50,budget:60}
  const result=run(simulate,trial)
  assert.ok(result.validation,result.blocked)
  assert.equal(result.treeBudgets[0].used.total,0)
  assert.ok(result.treeBudgets[1].used.total>1)
  assert.equal(run(simulate,{...trial,budget:1}).validation,null)
  assert.throws(()=>run(simulate,{...trial,treeSet:1}),/treeSet/)
  assert.throws(()=>run(simulate,{file,route2}),/route/)
  const args={trial,name:'双树同时替换',destination:file,validation:result.validation}
  assert.throws(()=>run(save_plan,{...args,trial:{...trial,route2:{ids:[]}}}),/重新试算/)
  assert.equal(readFileSync(disk,'utf8'),raw)
  const {plan}=run(save_plan,args)
  const c=run(context,{file,plan})
  assert.equal(c.loadout.mode,1)
  assert.deepEqual(c.trees.route.ids,[])
  assert.deepEqual(c.trees.route2.ids,original.ids)
})

test('MCP 拒绝跨组重叠，历史方案可读，修复前不可取得保存校验值',t=>{
  const {file,disk,raw,context,simulate,save_plan}=fixture(t,14)
  const master=allocate({...emptyRoute(),asc:'Duelist1'},50042)
  const base=allocate(allocate(master,42350,0,0),61438,0,1)
  const next=allocate(base,97)
  const route=({ids,choices,asc})=>({ids,choices,asc})
  const trial={file,level:60,route:route(next),route2:route(next),route3:route(base)}
  assert.throws(()=>run(simulate,trial),/#97.*重复/)
  assert.throws(()=>run(save_plan,{trial,name:'重复',destination:file,validation:'invalid'}),/#97.*重复/)
  const old=JSON.parse(raw)
  old.version=9
  Object.assign(old.plans[0],{route:next,route2:next,route3:base})
  writeFileSync(disk,JSON.stringify(old))
  assert.deepEqual(run(context,{file}).points.conflicts,[97])
  const result=run(simulate,{file,level:60})
  assert.equal(result.validation,null)
  assert.match(result.blocked,/#97/)
  const fixed=run(simulate,{...trial,route3:route(next)})
  assert.deepEqual(fixed.budget.conflicts,[])
  assert.ok(fixed.validation,fixed.blocked)
})

test('MCP 读旧珠宝后保留三个武器组的镶嵌，追加方案时补齐装备库且原方案保持原文',t=>{
  const {file,disk,raw,context,simulate,save_plan}=fixture(t,14)
  const data=JSON.parse(raw),item=data.entries.length
  const route=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),11753)
  route.choices[Object.keys(route.choices)[0]]=1
  route.jewels[11753]='计入珠宝｜劲风精华｜近战伤害提高 10%'
  Object.assign(data.plans[0],{route,route2:route,route3:route})
  data.version=9
  writeFileSync(disk,JSON.stringify(data))
  const initial=run(context,{file})
  assert.equal(initial.jewels[0].item,item+1)
  assert.equal(initial.jewels[0].socket,11753)
  const tree={ids:route.ids,choices:route.choices,asc:route.asc}
  const trial={file,route:tree,route2:tree,route3:tree,level:60}
  const result=run(simulate,trial)
  assert.ok(result.validation,result.blocked)
  assert.throws(()=>run(simulate,{...trial,route:{...tree,jewels:{11753:{item:item+1}}}}),/珠宝孔/)
  run(save_plan,{trial,name:'珠宝保留',destination:file,validation:result.validation})
  const saved=JSON.parse(readFileSync(disk,'utf8'))
  assert.equal(saved.version,10)
  assert.equal(saved.entries.length,item+1)
  assert.deepEqual(saved.plans[0],data.plans[0])
  const loaded=decode(JSON.stringify(saved))
  assert.equal(loaded.items.length,item+1)
  for(const p of loaded.plans)for(const r of [p.route,p.route2,p.route3])assert.equal(r.jewels[11753].item,item)
})

test('MCP 单组、三树、旧标记试算和追加保存都不能绕过珠宝与基石的共享限制',t=>{
  const {file,disk,raw,simulate,save_plan}=fixture(t,14)
  const route=({ids,choices,asc})=>({ids,choices,asc})
  const base=allocate({...emptyRoute(),asc:'Duelist1'},50042)
  for(const id of [11753,33420]){
    const next=route(allocate(base,id))
    const trial={file,level:60,route:next,route2:next,route3:next}
    const good=run(simulate,trial)
    assert.equal(good.treeBudgets.length,3)
    for(const bad of [
      {file,treeSet:2,route:route(allocate(emptyRoute(),id))},
      {file,route:{...next,weapons:{[id]:1}}},
      {...trial,route2:route(base)},
      {...trial,route3:{...next,choices:{...next.choices,42350:1}}}
    ]){
      assert.throws(()=>run(simulate,bad),/共享路径/)
      assert.throws(()=>run(save_plan,{trial:bad,name:'非法',destination:file,validation:good.validation??'invalid'}),/共享路径/)
    }
  }
  assert.equal(readFileSync(disk,'utf8'),raw)
})

test('授予技能通过独立 key 试算与存盘，不占普通技能组',t=>{
  const {file,context,simulate,save_plan,disk}=fixture(t)
  const route=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),30726,0,0,49529)
  const bow=parseItem('物品类别: 战弩\n稀有度: 普通\n测试战弩\n--------\n物理伤害: 20-30\n每秒攻击次数: 1.5\n暴击率: 5%')
  const plan={name:'原方案',gear:{主手:0},route,skills:{...emptyLoadout(),level:91,groups:[link(skills.get('ExplosiveGrenadePlayer'))]}}
  writeFileSync(disk,encode({items:[bow],plans:[plan],active:0}))
  const original=run(context,{file})
  const [{key}]=original.grantedSkills
  const trial={file,grantLinks:{[key]:['物理专精']}}
  const s=run(simulate,trial)
  assert.ok(s.validation,s.blocked)
  assert.equal(s.after.supportCounts.blue,1)
  assert.throws(()=>run(simulate,{file,grantLinks:{'grant/missing':[]}}),/找不到天赋/)
  const saved=run(save_plan,{trial,name:'升华辅助',destination:file,validation:s.validation})
  const next=run(context,{file,plan:saved.plan})
  assert.deepEqual(next.skills,original.skills)
  assert.deepEqual(next.grantedSkills[0].supports,['物理专精'])
  assert.equal(next.grantedSkills[0].effectiveLevel,21)
})

test('助手可为旧存档试装 Ⅲ 组、独立选专精、分组统计绿辅助并保存为新方案',t=>{
  const {file,context,simulate,save_plan,disk}=fixture(t)
  const route=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),32976)
  const bow=parseItem('物品类别: 战弩\n稀有度: 普通\n测试战弩\n--------\n物理伤害: 20-30\n每秒攻击次数: 1.5\n暴击率: 5%')
  const base={name:'原方案',gear:{主手:0},weapon2:{主手:0},route,skills:{...emptyLoadout(),level:47,
    groups:[{...link(skills.get('ExplosiveGrenadePlayer')),supports:['SupportRapidAttacksPlayer']}]}}
  const raw=encode({items:[bow],plans:[base],active:0})
  writeFileSync(disk,raw)
  const original=run(context,{file})
  assert.equal(original.weaponSets.length,3)
  assert.equal(original.weaponSkills.length,3)
  assert.equal(original.weaponSets[2].主手,original.weaponSets[0].主手)
  const green=['快速攻击 I','多重射击 I','新星投射物']
  const third=allocate(route,49122)
  const trial={file,weapon3:{主手:1},treeSet:3,route:{ids:third.ids,choices:third.choices},
    weaponLinks:Object.fromEntries([1,2,3].map(i=>[i+'/主手/MeleeCrossbow',green]))}
  const s=run(simulate,trial)
  assert.ok(s.validation,s.blocked)
  assert.equal(s.after.supportCounts.green,4)
  assert.equal(s.after.stats.移动速度修正,s.before.stats.移动速度修正)
  assert.equal(s.treeBudgets.length,3)
  assert.equal(s.treeBudgets[2].used.asc,2)
  assert.throws(()=>run(simulate,{...trial,weapon3:{主手:2}}),/编号/)
  assert.throws(()=>run(simulate,{...trial,weaponLinks:{'3/主手/MeleeCrossbow':[...green,'穿透 I']}}),/插槽/)
  assert.equal(readFileSync(disk,'utf8'),raw)
  const {plan}=run(save_plan,{trial,name:'三把弩',destination:file,validation:s.validation})
  const restored=run(context,{file,plan,mode:3})
  assert.deepEqual(restored.weaponSkills.map(w=>w.counted),[0,0,3])
  assert.ok(restored.trees.route3.ids.includes(49122))
  assert.equal(run(context,{file}).supportCounts.green,1)
})

test('只改磁盘评分权重，保留其他字段并拒绝过期版本、空权重和越界路径',t=>{
  const {file,context,save_weights,disk,raw}=fixture(t)
  const {diskRevision}=run(context,{file})
  const args={file,diskRevision,weights:{area:61,affixWeights:{maximum_life:155}}}
  assert.throws(()=>run(save_weights,{...args,file:'../test.json'}))
  assert.throws(()=>run(save_weights,{...args,file:'Pob/examples/test.json'}))
  assert.throws(()=>run(save_weights,{...args,weights:{area:101}}))
  assert.throws(()=>run(save_weights,{...args,weights:{dps:0,travel:0,defence:0}}))
  assert.equal(readFileSync(disk,'utf8'),raw)
  const saved=run(save_weights,args)
  assert.throws(()=>run(save_weights,args),/存档已变化/)
  run(save_weights,{file,diskRevision:saved.diskRevision,weights:{area:60}})
  const data=JSON.parse(readFileSync(disk,'utf8')),before=JSON.parse(raw)
  assert.deepEqual(data,{...before,weights:{...before.weights,...args.weights,area:60}})
  assert.equal(run(context,{file}).diskWeights.area,60)
})

test('整套替换、保存验证与保留旧方案，拒绝过期、超限和错误路径',t=>{
  // Empty passive tree leaves 7 intelligence. Level 4 Arctic Armour needs 21.
  const {path,context,simulate,save_plan,snapshot,disk,raw,file}=fixture(t,14)
  syncSnapshot(snapshot,path)
  const trial={route:{ids:[]},groups:[{skill:'浸血之刃',level:1,supports:['SupportLifeLeechPlayer']},
    {skill:'ArcticArmourPlayer',level:4}],after:{skill:1},level:50,spirit:100}
  const s=run(simulate,trial)
  assert.ok(s.validation,s.blocked)
  assert.equal(s.budget.used.total,0)
  assert.equal(s.after.skill.id,'ChannelledBloodiedBladePlayer')
  assert.equal(run(simulate,{...trial,limits:{tier2:0}}).validation,null)
  assert.equal(run(simulate,{...trial,limits:{sockets:0}}).validation,null)
  assert.equal(run(simulate,{budget:1}).validation,null)
  assert.throws(()=>run(simulate,{route:{ids:[999999999]}}))
  assert.throws(()=>run(context,{file:'../outside.json'}))
  const request={trial,name:'新方案',destination:file,validation:s.validation}
  assert.throws(()=>run(save_plan,{...request,destination:'../outside.json'}))
  assert.throws(()=>run(save_plan,{...request,trial:{...trial,level:49}}))
  assert.equal(readFileSync(disk,'utf8'),raw)
  assert.equal(run(save_plan,request).plan,2)
  const saved=decode(readFileSync(disk,'utf8'))
  assert.equal(saved.active,0)
  assert.deepEqual(saved.plans[0],decode(raw).plans[0])
  assert.equal(saved.plans[1].wegame,undefined)
  assert.equal(saved.plans[1].skills.groups[0].supports.length,1)
  const fresh=run(context,{file,plan:2})
  assert.equal(fresh.route.budget,26) // Preserve the old field for saved file compatibility.
  assert.equal(fresh.points.budget,49) // Level 50, no quest rewards.
  assert.throws(()=>run(save_plan,request))
  assert.equal(decode(readFileSync(disk,'utf8')).plans.length,2)
})

test('低属性角色不能取得高等级技能方案的保存校验值，双属性恰好满足时通过',t=>{
  const {simulate,file,disk,raw}=fixture(t),l=decode(raw),plan=l.plans[l.active]
  plan.route=emptyRoute('Shadow')
  plan.skills.level=90
  l.items[0]=parseItem('物品类别: 匕首\n稀有度: 普通\n幻影短剑\n--------\n物理伤害: 40-40\n暴击率: 15.00%\n每秒攻击次数: 2.00')
  plan.gear={主手:0}
  plan.skills.groups=[]
  const args={file,groups:[{skill:'暗夜之刃',level:20}]}
  writeFileSync(disk,encode(l))
  const result=run(simulate,args)
  assert.equal(result.validation,null)
  assert.match(result.blocked,/敏捷 86/)
  assert.match(result.blocked,/智慧 86/)
  assert.equal(result.after.attributeGaps.敏捷,75)
  plan.gear.项链=l.items.push(parseItem('物品类别: 项链\n稀有度: 稀有\n测试项链\n项链\n--------\n+75 敏捷\n+75 智慧'))-1
  writeFileSync(disk,encode(l))
  const valid=run(simulate,args)
  assert.deepEqual(valid.after.issues,[])
  assert.ok(valid.validation)
})
