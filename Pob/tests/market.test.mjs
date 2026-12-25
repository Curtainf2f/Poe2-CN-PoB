import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {marketSession} from '../marketSession.mjs'
import {JSDOM} from 'jsdom'
import {app} from '../server.mjs'
import {createMarket,marketItem} from '../market.mjs'
import {tradeQuery} from '../src/tradeSearch.ts'
import {autoSearch} from '../src/tradeAuto.ts'
import {calculate} from '../src/gearCalculations.ts'
import {readCandidate} from '../src/rating.ts'
import {panelDps} from '../src/tradeWeapons.ts'
import {decode,encode,storageKey} from '../src/plans.ts'

const league='测试区（专家）'
const session='local-test-session-placeholder-42'
const connect={action:'connect',session}
const filters={category:'weapon.dagger',level:60,status:'securable',price:1,currency:'exalted',floors:{dps:103}}
const weights=[{id:'explicit.stat_9187492',weight:100}]
const query=tradeQuery(filters,weights)
const command={action:'search',query,league,limit:30,sort:'sum'}
test('Windows 加密保存市集会话，重启恢复，更换、401 和断开清除',{skip:process.platform!=='win32'},async t=>{
  const root=join(import.meta.dirname,'../../.tmp')
  mkdirSync(root,{recursive:true})
  const folder=mkdtempSync(join(root,'market-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const file=join(folder,'market-session.dpapi')
  const status={action:'status'}
  const signal=new AbortController().signal
  const restart=()=>createMarket(async(url,options)=>{
    assert.equal(options.headers.Cookie,'POESESSID='+session+'2')
    return new Response(null,{status:401})
  },0,marketSession(folder))
  assert.equal((await restart()(connect))[0],200)
  assert.equal(readFileSync(file).includes(session),false)
  const market=restart()
  assert.deepEqual(await market(status),[200,{connected:true,verified:false,traffic:{mode:'normal',active:false,queued:0,wait:0}}])
  assert.equal((await market({...connect,session:session+'2'}))[0],200)
  assert.equal((await restart()(command,signal))[0],401)
  assert.equal(existsSync(file),false)
  writeFileSync(file,'damaged')
  const fresh=restart()
  assert.equal((await fresh(status))[1].connected,false)
  assert.equal((await fresh(connect))[0],200)
  assert.equal((await fresh({action:'disconnect'}))[0],200)
  assert.equal(existsSync(file),false)
  assert.equal((await restart()(status))[1].connected,false)
})
const prop=(name,value)=>({name,values:[[value,0]]})
const row=(name='示例 剖刀')=>({
  listing:{account:{name:'private'},whisper:'private',token:'private',price:{amount:1,currency:'exalted'}},
  item:{league,ilvl:59,frameType:2,identified:true,name,baseType:'充能短剑',note:'private',
    properties:[{name:'[Dagger|匕首]',values:[]},prop('[Physical|物理]伤害','9-49'),
      {name:'[ElementalDamage|元素]伤害',values:[['33-48',4],['5-76',6]]},prop('[Critical|暴击]率','15.00%'),prop('每秒攻击次数','1.81')],
    requirements:[prop('等级','58'),prop('[Dexterity|敏捷]','66'),prop('[Intelligence|智慧]','47')],
    implicitMods:[{description:'使用此[MartialWeapon|武器]施加的[Impale|穿刺]为[ElectrifiedImpale|电化]穿刺'}],
    explicitMods:[{description:'附加 33 - 48 [Fire|火焰]伤害',mods:[{name:'酷热的',tier:'P5'}]},
      {description:'所有近战技能等级 +1',mods:[{name:'示例',tier:'S3'}]}],
    extended:{dps:209.96,text:'private'}
  }
})
const ids=n=>Array.from({length:n},(_,i)=>'item'+i)
test('国服崇高石等价物省略通货编号，保留原币报价，单币查询仍按原币筛选',async()=>{
  const q=tradeQuery({...filters,currency:'equivalent',price:23},weights)
  const item=row()
  item.listing.price={amount:1,currency:'chaos'}
  assert.equal(marketItem(item,league,query),undefined)
  const service=createMarket(async(url,init)=>{
    if(url.includes('/fetch/'))return Response.json({result:[item]})
    assert.deepEqual(JSON.parse(init.body).query.filters.trade_filters.filters.price,{max:23})
    return Response.json({id:'id1',result:ids(1),total:1})
  },0)
  await service(connect)
  const [status,result]=await service({...command,query:q},new AbortController().signal)
  assert.equal(status,200)
  assert.equal(result.items[0].price,'1 混沌石')
  item.listing.price={amount:24,currency:'exalted'}
  assert.equal(marketItem(item,league,q),undefined)
})
const setup=async(t,remote)=>{
  const market=createMarket(remote,0)
  const server=app(undefined,null,undefined,()=>{},market).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const send=fetch
  const post=(data,from=origin)=>send(origin+'/api/trade',{method:'POST',headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify(data)})
  return {origin,post}
}

test('购买清单只接受带名称、基底的立即购买传奇和匹配类别的药剂词条',async()=>{
  let calls=0
  const service=createMarket(async()=>{
    calls++
    return Response.json({id:'ok',total:0,result:[]})
  },0)
  const signal=new AbortController().signal
  await service(connect,signal)
  const unique=tradeQuery({...filters,base:'庇护之剑',category:'weapon.onesword'},null)
  unique.name='翠绿獠牙'
  unique.filters.type_filters.filters.rarity.option='unique'
  const flask=tradeQuery({category:'flask.life',status:'securable',base:'终极生命药剂',price:2,currency:'exalted',
    required:{'explicit.stat_700317374':44}},null)
  const search=async query=>(await service({...command,query,sort:'price'},signal))[0]
  for(const q of [{...unique,name:undefined},{...unique,type:undefined},{...unique,status:{option:'any'}},
    {...flask,name:'无效'},{...flask,stats:query.stats},{...unique,stats:flask.stats}])assert.equal(await search(q),400)
  assert.equal(calls,0)
  assert.equal(await search(unique),200)
  assert.equal(await search(flask),200)
  assert.equal(calls,2)
  const chest=tradeQuery({category:'armour.chest',status:'securable',base:'恢弘盛装',price:80,currency:'divine',
    required:{'explicit.stat_150391334':55,'explicit.stat_2593651571':9,'explicit.stat_1123023256':10}},null)
  chest.name='无生之辱'
  chest.filters.type_filters.filters.rarity.option='unique'
  assert.equal(chest.stats[0].filters.length,3)
  assert.equal(await search(chest),200)
  assert.equal(await search({...unique,stats:chest.stats}),400)
  const item={name:chest.name,baseType:chest.type,frameType:3,ilvl:84,sockets:[{},{},{},{}],socketedItems:[{}]}
  const result=marketItem({item,listing:{price:{amount:68,currency:'divine'}}},league,chest)
  assert.match(result.raw,/插槽: SSSS\n/)
  assert.equal(result.occupied,1)
  assert.equal(result.socketCount,4)
})

test('市集同源授权与查询接口，限定交易区与查询结构，分批取回，清除后不可复用',async t=>{
  const calls=[]
  const {post}=await setup(t,async(url,options)=>{
    calls.push({url,options})
    if(options.method==='POST')return Response.json({id:'code_1',total:416,result:ids(45)})
    const idsInPath=new URL(url).pathname.split('/').pop().split(',')
    return Response.json({result:idsInPath.map(name=>row(name))})
  })
  assert.equal((await post(connect,'https://example.com')).status,403)
  assert.equal((await post(command)).status,401)
  assert.equal((await post({...connect,session:'x'.repeat(35000)})).status,413)
  assert.equal((await post({...connect,session:'POESESSID='+session+'; other=private'})).status,400)
  assert.deepEqual(await (await post(connect)).json(),{connected:true,verified:false})
  for(const invalid of [{action:'buy'},{...command,url:'https://example.com'}, {...command,league:'../foo'},
    {...command,sort:'whisper'},{...command,limit:900},{...command,query:{...query,extra:1}}])
    assert.equal((await post(invalid)).status,400)
  assert.equal(calls.length,0)
  const page=await (await post(command)).json()
  assert.equal(page.total,416)
  assert.equal(page.items.length,10)
  assert.doesNotMatch(JSON.stringify(page),/private|placeholder/)
  assert.equal(calls[0].url,'https://poe.game.qq.com/api/trade2/search/poe2/'+encodeURIComponent(league))
  assert.deepEqual(JSON.parse(calls[0].options.body),{query,sort:{'statgroup.0':'desc'}})
  assert.equal(calls[1].url,'https://poe.game.qq.com/api/trade2/fetch/'+ids(10).join(',')+'?query=code_1')
  const next=cursor=>post({action:'next',cursor})
  const second=await (await next(page.cursor)).json()
  assert.equal(second.items[0].raw.includes('item10'),true)
  assert.equal((await next(page.cursor)).status,409)
  const last=await (await next(second.cursor)).json()
  assert.equal(last.items.length,10)
  assert.equal(last.cursor,undefined)
  assert.equal(calls.length,4)
  for(const {options} of calls){
    assert.equal(options.redirect,'error')
    assert.equal(options.headers.Cookie,'POESESSID='+session)
  }
  assert.deepEqual(await (await post({action:'status'})).json(),{connected:true,verified:true,traffic:{mode:'normal',active:false,queued:0,wait:0}})
  assert.deepEqual(await (await post({action:'disconnect'})).json(),{connected:false,verified:false})
  assert.equal((await post(command)).status,401)
})

test('藏身处操作按挂牌单次授权，拒绝跨站、私聊令牌、重放和上次登录的链接',async t=>{
  const sent=[]
  const {post}=await setup(t,async(url,options)=>{
    if(url.endsWith('/whisper')){
      assert.equal(options.headers.Origin,'https://poe.game.qq.com')
      assert.equal(options.headers.Referer,'https://poe.game.qq.com/trade2/search/poe2/'+encodeURIComponent(league)+'/search')
      assert.equal(options.headers['X-Requested-With'],'XMLHttpRequest')
      sent.push({url,body:JSON.parse(options.body),cookie:options.headers.Cookie})
      return Response.json({success:true,private:'private'})
    }
    if(options.method==='POST')return Response.json({id:'search',result:ids(11)})
    return Response.json({result:ids(10).map((id,i)=>{
      const result=row(id)
      result.listing.whisper_token='private-message'
      if(i)result.listing.hideout_token='private-hideout-'+i
      return result
    })})
  })
  await post(connect)
  const page=await (await post(command)).json()
  assert.equal(page.items[0].travelId,undefined)
  assert.doesNotMatch(JSON.stringify(page),/private|placeholder/)
  const travel={action:'travel',travelId:page.items[2].travelId}
  assert.equal((await post(travel,'https://example.com')).status,403)
  assert.equal((await post({...travel,token:'private'})).status,400)
  assert.equal((await post({...travel,travelId:'unknown'})).status,400)
  assert.deepEqual(sent,[])
  assert.deepEqual(await (await post(travel)).json(),{sent:true})
  assert.equal((await post(travel)).status,410)
  assert.equal((await post({action:'next',cursor:page.cursor})).status,200)
  await post({...connect,session:session+'2'})
  assert.equal((await post({...travel,travelId:page.items[1].travelId})).status,410)
  assert.deepEqual(sent,[{url:'https://poe.game.qq.com/api/trade2/whisper',body:{token:'private-hideout-2'},cookie:'POESESSID='+session}])
})

test('传送被拒或限流时只允许手动重试，保留原查询来源、有效期和单次成功限制',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000})
  const signal=new AbortController().signal
  let attempt=0,searches=0
  const market=createMarket(async(url,options)=>{
    if(url.endsWith('/whisper')){
      assert.equal(options.headers.Referer,'https://poe.game.qq.com/trade2/search/poe2/'+encodeURIComponent(league)+'/query1')
      assert.deepEqual(JSON.parse(options.body),{token:'private-hideout'})
      attempt++
      if(attempt===1)return new Response('private',{status:403})
      if(attempt===2)return new Response('private',{status:429,headers:{'Retry-After':'12'}})
      return Response.json({success:true})
    }
    if(options.method==='POST')return Response.json({id:'query'+(++searches),result:ids(2)})
    return Response.json({result:ids(2).map(id=>{
      const item=row(id)
      item.listing.hideout_token='private-hideout'
      return item
    })})
  },0)
  await market(connect,signal)
  const [,page]=await market(command,signal)
  const travel=(i=0)=>market({action:'travel',travelId:page.items[i].travelId},signal)
  await market(command,signal)
  const first=travel()
  assert.equal((await travel())[0],409)
  const [status,fail]=await first
  assert.equal(status,403)
  assert.doesNotMatch(fail.error,/private/)
  assert.equal(attempt,1)
  assert.equal((await travel())[0],429)
  assert.equal((await travel())[0],429)
  assert.equal(attempt,2)
  t.mock.timers.tick(12000)
  assert.equal((await travel())[0],200)
  assert.equal((await travel())[0],410)
  t.mock.timers.tick(228000)
  assert.equal((await travel(1))[0],410)
  assert.equal(attempt,3)
})

test('排除组可单独用于面板搜索，不能冒充加权组或带未知编号',async t=>{
  const {post}=await setup(t,async()=>Response.json({id:'search',result:[]}))
  await post(connect)
  const f={...filters,exclude:['explicit.stat_210067635','rune.stat_210067635']}
  const search={...command,query:tradeQuery(f,null)}
  assert.equal((await post(search)).status,400)
  assert.equal((await post({...search,sort:'dps'})).status,200)
  assert.equal((await post({...command,query:tradeQuery(f,weights)})).status,200)
  assert.equal((await post({...command,query:tradeQuery({...filters,exclude:['unknown']},weights)})).status,400)
})

test('国服结构化属性保留当前面板、词缀等阶和市集 DPS，过滤下架、超预算、错区及超等级物品',()=>{
  const data=marketItem(row(),league,query)
  const item=readCandidate(data.raw)
  assert.equal(data.price,'1 崇高石')
  assert.equal(data.marketDps,209.96)
  assert.equal(item.requiredLevel,58)
  assert.deepEqual(item.requirements,{敏捷:66,智慧:47})
  assert.equal(item.damage.闪电.max,76)
  assert.equal(item.damage.火焰.min,33)
  assert.deepEqual(item.unknownElements,[])
  assert.equal(panelDps(item).dps.toFixed(2),'199.10')
  assert.deepEqual(item.mods.map(m=>[m.type,m.tier]),[['implicit',null],['prefix',5],['suffix',3]])
  assert.equal(marketItem(null,league,query),undefined)
  for(const change of [r=>r.item.league='其他',r=>r.item.identified=false,r=>r.item.frameType=3,
    r=>r.listing.price.amount=2,r=>r.listing.price.currency='divine',r=>r.item.requirements[0]=prop('等级','61')]){
    const r=row()
    change(r)
    assert.equal(marketItem(r,league,query),undefined)
  }
})

test('登录失效立即清除会话，限流不发重试，失败不透传上游内容',async()=>{
  const signal=new AbortController().signal
  let n=0
  const market=createMarket(async()=>{
    n++
    return new Response('private',{status:n===1?401:429,headers:{'Retry-After':'12'}})
  },0)
  await market(connect,signal)
  assert.equal((await market(command,signal))[0],401)
  assert.equal((await market({action:'status'},signal))[1].connected,false)
  await market(connect,signal)
  for(let i=0;i<2;i++){
    const [code,data]=await market(command,signal)
    assert.equal(code,429)
    assert.doesNotMatch(data.error,/private/)
  }
  assert.equal(n,2)
})

test('自动搜集按主轮试穿收益补搜基底，跨轮合并，切换条件时丢弃迟到数据',async t=>{
  const search={primary:tradeQuery(filters,null),weighted:query,field:'dps',attack:true,supplement:{filters,rows:weights,minimum:0.001}}
  const calls=[],updates=[]
  const controller=new AbortController()
  const opts={search,league,part:'匕首',mode:'normal',signal:controller.signal,progress:()=>{},update:v=>updates.push(v),
    score:items=>items.map(listing=>({listing,gain:5}))}
  let stop=false
  t.mock.method(globalThis,'fetch',async (url,{body})=>{
    const input=JSON.parse(body)
    calls.push(input)
    if(stop)controller.abort()
    return Response.json({requested:2,total:45,items:[marketItem(row(),league,query),marketItem(row('第'+calls.length+'件'),league,query)]})
  })
  assert.equal(await autoSearch(opts),4)
  assert.deepEqual(calls.map(x=>[x.sort,x.query.type]),[['dps',undefined],['sum',undefined],['sum','充能短剑']])
  assert.deepEqual(updates.map(v=>v.length),[2,3,4])
  stop=true
  await assert.rejects(autoSearch(opts),e=>e.name==='AbortError')
  assert.equal(updates.length,3)
})

test('后台自适应试算中停止时，迟到的结果不能再触发搜索',async()=>{
  const controller=new AbortController()
  const {promise,resolve}=Promise.withResolvers()
  let calls=0
  const discovery={filters,part:'匕首',goal:'score',anchor:readCandidate(marketItem(row(),league,query).raw),byDps:false,skip:[]}
  const search=autoSearch({league,part:'匕首',mode:'adaptive',signal:controller.signal,discovery,
    score:async items=>{
      calls++
      await promise
      return items.map(listing=>({listing,gain:1}))
    },
    update:()=>assert.fail('不应更新候选'),progress:()=>assert.fail('不应启动下一轮'),
    request:()=>assert.fail('不应继续联网')})
  assert.equal(calls,1)
  controller.abort()
  resolve()
  await assert.rejects(search,e=>e.name==='AbortError')
  assert.equal(calls,1)
})

test('切换部位时不等待上次试算，迟到的权重和基底不能覆盖新选择',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,readFileSync('examples/双持测试.json','utf8'))
  const jobs=[]
  w.URL.createObjectURL=()=>'blob:test'
  w.Worker=class extends w.EventTarget{
    postMessage(message){
      const {job,input}=structuredClone(message)
      jobs.push({slot:input.slot,finish:()=>this.onmessage({data:{value:structuredClone(calculate(job,input))}})})
    }
  }
  const wait=async fn=>{
    for(let i=0;i<250;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(fn))
  }
  const el=s=>w.document.querySelector(s)
  w.fetch=async url=>Response.json(url==='/api/trade-leagues'?{leagues:[league]}:{connected:false,verified:false})
  w.eval(el('script').textContent)
  await wait(()=>jobs.length===1)
  assert.equal(jobs[0].slot,'左戒')
  const choose=name=>[...w.document.querySelectorAll('.slotButtons button')].find(b=>b.textContent===name).click()
  choose('右戒')
  await wait(()=>el('.slotButtons [aria-pressed=true]').textContent==='右戒')
  choose('主手')
  await wait(()=>el('.slotButtons [aria-pressed=true]').textContent==='主手')
  assert.equal(el('.basePreview'),null)
  jobs[0].finish()
  await wait(()=>jobs.length===2)
  assert.equal(jobs[1].slot,'主手')
  assert.equal(el('.tradeRow'),null)
  jobs[1].finish()
  await wait(()=>el('.tradeRow')&&el('.basePreview'))
  assert.match(el('.tradeTable summary').textContent,/主手/)
  assert.equal(jobs.length,2)
})

test('本机版一次连接即可自动查询、排名和断开，凭据不进入存档、同步或浏览器存储',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  const raw=encode(decode(readFileSync('examples/双持测试.json','utf8')))
  w.localStorage.setItem(storageKey,raw)
  const actions=[],snapshots=[]
  const market=createMarket(async(url,options)=>{
    if(url.endsWith('/whisper')){
      assert.deepEqual(JSON.parse(options.body),{token:'private-hideout'})
      if(!actions.includes('travel'))return new Response('private',{status:403})
      return Response.json({success:true})
    }
    if(options.method==='POST'){
      const {query,sort}=JSON.parse(options.body)
      assert.equal(query.filters.type_filters.filters.category.option,'weapon.onesword')
      assert.deepEqual(sort,{dps:'desc'})
      return Response.json({total:2,result:ids(2),id:'example'})
    }
    return Response.json({result:ids(2).map(name=>{
      const r=row(name)
      if(name==='item0')r.listing.hideout_token='private-hideout'
      else r.item.explicitMods.push({description:'攻击速度提高 20%'})
      r.item.baseType='练习剑'
      r.item.properties=[prop('物理伤害','120-155'),prop('暴击率','5.00%'),prop('每秒攻击次数','1.50')]
      r.item.requirements=[prop('等级','10')]
      return r
    })})
  },0)
  w.fetch=async (url,options)=>{
    if(url==='/api/context'){snapshots.push(options.body);return Response.json({ok:true})}
    if(url==='/api/trade-leagues')return Response.json({leagues:[league]})
    assert.equal(url,'/api/trade')
    const data=JSON.parse(options.body)
    const [status,result]=await market(data,new AbortController().signal)
    actions.push(data.action)
    return Response.json(result,{status})
  }
  const el=s=>w.document.querySelector(s)
  const btn=name=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===name)
  const wait=async fn=>{
    for(let i=0;i<250;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(fn)+' '+el('.guide')?.textContent)
  }
  w.eval(el('script').textContent)
  await wait(()=>btn('POESESSID 设置')&&el('.tradeFields').textContent.includes(league))
  btn('鞋子').click()
  await wait(()=>btn('移速 ≥ 30%'))
  const travelLimit=()=>w.document.querySelectorAll('.tradeLimits input[type=checkbox]')[2]
  travelLimit().click()
  await wait(()=>btn('重置换装门槛'))
  btn('移速 ≥ 30%').click()
  await wait(()=>el('.requiredStats input')?.value==='30')
  assert.ok(travelLimit().checked)
  btn('5').click()
  await wait(()=>btn('5').getAttribute('aria-pressed')==='true')
  assert.ok(travelLimit().checked)
  btn('1').click()
  await wait(()=>btn('1').getAttribute('aria-pressed')==='true')
  btn('重置换装门槛').click()
  await wait(()=>!travelLimit().checked)
  btn('左戒').click()
  await wait(()=>!el('.requiredStats input'))
  btn('鞋子').click()
  await wait(()=>el('.requiredStats input')?.value==='30')
  el('.requiredStats button[aria-label^="移除"]').click()
  await wait(()=>!el('.requiredStats input'))
  btn('副手').click()
  await wait(()=>el('[aria-label="攻速计分"]')&&btn('POESESSID 设置'))
  assert.equal(el('.tradePaste,.guideActions,.tradeDirect'),null)
  assert.equal(el('.marketLogin'),null)
  assert.equal(btn('一键搜索并排名').disabled,true)
  btn('POESESSID 设置').click()
  await wait(()=>el('dialog.marketLogin[open]'))
  assert.match(el('.marketLogin').textContent,/F12.*Cookie.*poe\.game\.qq\.com.*POESESSID/)
  assert.equal(el('.marketLogin input').type,'password')
  const first=el('.marketLogin input')
  first.value='POESESSID='+session
  btn('设置会话').click()
  await wait(()=>el('.marketLogin [role=alert]'))
  assert.ok(!actions.includes('connect'))
  btn('取消').click()
  await wait(()=>!el('.marketLogin'))
  assert.equal(first.value,'')
  btn('POESESSID 设置').click()
  await wait(()=>btn('设置会话'))
  el('.marketLogin input').value=session
  btn('设置会话').click()
  await wait(()=>!el('.marketLogin')&&!btn('一键搜索并排名').disabled)
  assert.ok(!actions.includes('search'))
  btn('一键搜索并排名').click()
  await wait(()=>el('.rankItem')&&btn('一键搜索并排名'))
  assert.equal(w.document.querySelectorAll('.rankItem').length,2)
  assert.equal(el('.marketLogin'),null)
  assert.equal(el('.rankDetail a').href,'https://poe.game.qq.com/trade2/search/poe2/'+encodeURIComponent(league)+'/example')
  assert.ok(!actions.includes('travel'))
  const go=btn('前往藏身处')
  go.closest('.rankItem').querySelector('summary').click()
  assert.ok(go.closest('.listingActions').querySelector('.primary'))
  assert.ok(go.closest('.listingActions').querySelector('.removeListing'))
  assert.equal(el('.rankDetail .listingExtra').open,false)
  assert.ok(el('.rankDetail .equipmentFacts'))
  assert.ok(go.closest('.rankItem').textContent.includes('item0'))
  go.click()
  await wait(()=>btn('重试前往藏身处')&&!go.disabled)
  assert.match(el('.rankItem [role=status]').textContent,/403/)
  assert.equal(go.closest('.listingActions').querySelector('a').href,el('.rankDetail a').href)
  assert.equal(actions.filter(a=>a==='travel').length,1)
  assert.ok(go.closest('.rankItem').open)
  go.click()
  await wait(()=>el('.rankItem [role=status]')?.textContent.includes('已发送'))
  assert.ok(go.disabled)
  assert.ok(go.closest('.rankItem').open)
  const speed=el('[aria-label="攻速计分"]')
  function setMode(value){
    speed.value=value
    speed.dispatchEvent(new w.Event('change',{bubbles:true}))
  }
  setMode('exclude')
  await wait(()=>w.document.querySelectorAll('.rankItem').length===1)
  assert.ok(el('.rankItem').textContent.includes('item0'))
  setMode('actual')
  await wait(()=>w.document.querySelectorAll('.rankItem').length===2&&btn('POESESSID 设置'))
  btn('POESESSID 设置').click()
  await wait(()=>btn('确认更换'))
  assert.equal(el('.marketLogin input').value,'')
  el('.marketLogin input').value=session+'2'
  btn('确认更换').click()
  await wait(()=>!el('.marketLogin'))
  btn('一键搜索并排名').click()
  await wait(()=>actions.filter(a=>a==='search').length===2&&!btn('POESESSID 设置').disabled)
  btn('POESESSID 设置').click()
  await wait(()=>btn('断开并清除'))
  btn('断开并清除').click()
  await wait(()=>!el('.marketLogin')&&btn('一键搜索并排名').disabled)
  assert.deepEqual(actions.filter(a=>a!=='status'),['connect','search','travel','travel','connect','search','disconnect'])
  assert.ok(![JSON.stringify(w.localStorage),JSON.stringify(w.sessionStorage),...snapshots].some(v=>v.includes(session)))
  assert.equal(w.localStorage.getItem(storageKey),raw)
  btn('评分权重').click()
  await wait(()=>el('.ratingDialog[open]'))
  const weight=()=>el('[aria-label="攻速词条权重"]')
  assert.equal(weight().value,'100')
  const life=()=>el('[aria-label="+# 生命上限权重"]')
  life().closest('tr').querySelectorAll('button')[4].click()
  await wait(()=>life().value==='200')
  assert.equal(weight().value,'100')
  btn('忽略').click()
  await wait(()=>weight().value==='0')
  btn('应用设置').click()
  await wait(()=>!weight()&&el('.ratingSummary').textContent.includes('攻速词条 0%'))
  assert.equal(JSON.parse(w.localStorage.getItem('pob.cn.rating.2')).attackSpeedAffix,0)
  btn('评分权重').click()
  await wait(()=>weight()?.value==='0')
  assert.equal(life().value,'200')
  btn('全部还原 100%').click()
  await wait(()=>weight().value==='100'&&life().value==='100')
  btn('恢复默认').click()
  await wait(()=>weight().value==='100')
  btn('取消').click()
  await wait(()=>!weight())
  assert.ok(el('.ratingSummary').textContent.includes('攻速词条 0%'))
})

test('市集接受加权、必选、排除组合，拒绝负数下限和未知编号',async()=>{
  const market=createMarket(async()=>Response.json({id:'test',total:0,result:[]}),0)
  const send=async body=>(await market(body,new AbortController().signal))[0]
  await send(connect)
  const q=tradeQuery({...filters,category:'armour.boots',required:{'explicit.stat_2250533757':30},
    exclude:['explicit.stat_3372524247']},[{id:'explicit.stat_3299347043',weight:1}])
  assert.deepEqual(q.stats.map(g=>g.type),['weight','and','not'])
  assert.equal(await send({...command,query:q}),200)
  q.stats[1].filters[0].value.min=-1
  assert.equal(await send({...command,query:q}),400)
  q.stats[1].filters[0]={id:'other',value:{min:1}}
  assert.equal(await send({...command,query:q}),400)
})

test('市集切换只看装备，保留预算与必选移速，跨等级展示装备分，切回清空榜单',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,encode(decode(readFileSync('examples/双持测试.json','utf8'))))
  const queries=[]
  const first=Promise.withResolvers(),second=Promise.withResolvers()
  let fail=false
  w.fetch=async(url,{body})=>{
    if(url==='/api/context')return Response.json({ok:true})
    if(url==='/api/trade-leagues')return Response.json({leagues:[league]})
    const data=JSON.parse(body)
    if(data.action==='status')return Response.json({connected:true,verified:true})
    if(fail)return Response.json({error:'请检查市集筛选条件或会话格式。'},{status:400})
    if(data.action==='next'){
      await second.promise
      return Response.json({total:5347,requested:10,items:[]})
    }
    queries.push(data.query)
    if(queries.length===1)await first.promise
    return Response.json({total:5347,requested:10,cursor:queries.length===1?'page2':undefined,items:[{price:'10 崇高石',raw:['物品类别: 鞋子','稀有度: 稀有','兽语 行靴','沙誓鞋履','--------',
      '物品等级: 81','等级: 75','智慧: 175','{ 显式词缀 }','移动速度提高 30%','+133 生命上限','冰霜抗性 +39%'].join('\n')}]})
  }
  const el=s=>w.document.querySelector(s)
  const btn=name=>[...w.document.querySelectorAll('.tradePage button')].find(b=>b.textContent===name)
  async function wait(fn){
    for(let i=0;i<350;i++){
      if(fn())return
      await new Promise(r=>setTimeout(r,20))
    }
    assert.fail(String(fn)+' '+el('.guide')?.textContent)
  }
  w.eval(el('script').textContent)
  await wait(()=>btn('鞋子'))
  btn('鞋子').click()
  await wait(()=>btn('移速 ≥ 30%'))
  btn('移速 ≥ 30%').click()
  await wait(()=>el('.requiredStats input')?.value==='30')
  btn('30').click()
  await wait(()=>btn('30').getAttribute('aria-pressed')==='true')
  btn('只看装备').click()
  await wait(()=>!el('.tradeLimits')&&btn('一键搜索并排名')&&!btn('一键搜索并排名').disabled)
  assert.deepEqual([...w.document.querySelectorAll('.dpsFloors label')].map(l=>l.textContent),['护甲 下限','闪避 下限','能量护盾 下限'])
  const floor=el('.dpsFloors input')
  const setFloor=value=>{
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(floor,value)
    floor.dispatchEvent(new w.Event('input',{bubbles:true}))
  }
  setFloor('200')
  await wait(()=>floor.getAttribute('value')==='200')
  setFloor('')
  await wait(()=>floor.getAttribute('value')===''&&btn('一键搜索并排名')?.disabled===false)
  btn('一键搜索并排名').click()
  await wait(()=>el('.marketProgress progress')&&btn('停止搜索'))
  assert.match(el('.marketProgress').textContent,/等待首批挂牌.*第 1 \/ 4 轮/s)
  first.resolve()
  await wait(()=>el('.rankItem')&&el('.marketProgress progress')?.value===10)
  assert.equal(el('.marketProgress progress').max,30)
  assert.match(el('.marketProgress').textContent,/第 2 批挂牌.*匹配 5347 件.*已读 10 \/ 30 件/s)
  second.resolve()
  await wait(()=>el('.rankItem')&&btn('一键搜索并排名'))
  assert.match(el('.marketProgress').textContent,/搜索完成.*累计读取 50 件.*去重后 1 件/s)
  assert.equal(queries.length,4)
  assert.equal(el('[aria-label="搜索范围"]').value,'normal')
  for(const q of queries){
    assert.ok(!q.filters.req_filters)
    assert.equal(q.filters.trade_filters.filters.price.max,30)
    assert.equal(q.stats.find(x=>x.type==='and').filters[0].value.min,30)
  }
  assert.match(el('.rankItem').textContent,/兽语 行靴.*218\.85/s)
  assert.match(el('.listingHighlights').textContent,/移速 .30%.*生命 .133.*冰抗 .39%/)
  assert.match(el('.equipmentFacts').textContent,/移动速度提高 30%.*生命上限.*冰霜抗性/s)
  assert.equal(el('.rankDetail pre').closest('details').open,false)
  assert.ok(!el('.rankContext').textContent.includes('当前秒伤'))
  el('.tradePotential input').click()
  await wait(()=>el('.rankUp')?.textContent==='259.35')
  assert.match(el('.listingHighlights').textContent,/生命 .223/)
  assert.match(el('.projectionNote').textContent,/完美身躯符文/)
  assert.doesNotMatch(el('.rankDetail pre').textContent,/完美身躯|90 生命/)
  el('.tradePotential input').click()
  await wait(()=>el('.rankUp')?.textContent==='218.85'&&btn('一键搜索并排名'))
  assert.equal(queries.length,4)
  fail=true
  btn('一键搜索并排名').click()
  await wait(()=>el('.autoTrade [role=alert]'))
  assert.match(el('.marketProgress').textContent,/搜索失败/)
  assert.match(el('.autoTrade [role=alert]').textContent,/重启服务/)
  assert.match(el('.rankItem').textContent,/兽语 行靴.*218\.85/s)
  assert.ok(!el('.marketProgress progress'))
  assert.doesNotMatch(el('.autoTrade').textContent,/等待首批挂牌|查询中/)
  btn('角色试穿').click()
  await wait(()=>el('.tradeLimits')&&!el('.rankItem'))
  assert.equal(el('.requiredStats input').value,'30')
})

test('上万条匹配只按市集排序读有限批次，重复、无效、分页与补搜共用上限',async()=>{
  const rounds=Array.from({length:12},(_,i)=>({name:'分轮'+i,query,sort:'sum'}))
  const search={primary:query,itemRounds:rounds,attack:false}
  for(const [mode,max] of [['quick',10],['normal',150],['deep',150]]){
    const progress=[],calls=[]
    let left=0
    const count=await autoSearch({search,league,part:'匕首',mode,signal:new AbortController().signal,
      score:()=>[],update(){},progress:p=>progress.push(p),request:async body=>{
        calls.push(body.action)
        assert.ok(calls.length<=max/10)
        if(body.action==='search'){
          assert.equal(body.sort,'sum')
          left=body.limit
        }
        left-=10
        return {total:10000,requested:10,items:[marketItem(row(),league,query)],cursor:left?'more':undefined}
      }})
    assert.equal(count,1)
    assert.equal(progress.at(-1).readTotal,max)
    assert.equal(progress.at(-1).duplicates,max/10-1)
    assert.equal(progress.at(-1).skipped,max*0.9)
  }
})
