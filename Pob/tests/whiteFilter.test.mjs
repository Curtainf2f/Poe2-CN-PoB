import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {createMarket} from '../market.mjs'
import {decode,storageKey} from '../src/plans.ts'
import {filterBuild,byEnglish} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop,settings} from '../src/itemFilter.ts'
import {gradeWhites,whitePrefs,whiteQueue,whiteTargets} from '../src/whiteFilter.ts'
import {hour,rateLeague as league} from '../src/tradeRates.ts'

const raw=readFileSync('examples/双持测试.json','utf8'),now=Date.now()
const base='双手巨剑',en='Greatsword',minLevel=79,key=en+'@'+minLevel
const sample=(prices,unit='exalted')=>({base,league,minLevel,at:now,
  offers:prices.map((amount,seller)=>({unit,amount,seller,indexed:now-5000}))})
const data=p=>({league,now,quotes:{},white:{[key]:p}})
const options=whitePrefs()
test('白底查价按基底和最低物等去重，覆盖手动关注、机会石、特殊基底和高价传奇同底',()=>{
  const watched=[byEnglish.get(en)],grade={rows:[{base:byEnglish.get('Glass Shank'),tier:'A'}]}
  const targets=whiteTargets(options,watched,()=>79,grade)
  assert.equal(targets[0].key,key)
  assert.equal(new Set(targets.map(t=>t.key)).size,targets.length)
  for(const k of ['Heavy Belt@1','Glass Shank@1','Abyssal Signet@1','Vile Robe@82','Vile Robe@79'])
    assert.ok(targets.some(t=>t.key===k),k)
  assert.deepEqual(whiteTargets({...options,watchOnly:true},watched,()=>80).map(t=>t.key),[en+'@80'])
  assert.deepEqual(settings({white:{enabled:0,high:-1,top:'10'}}).white,options)
  assert.equal(whitePrefs({high:60}).top,60)
})
test('白底缓存按所选时长和挂牌时效判断，空结果可复用，缺项优先于已过期的前缀',()=>{
  const targets=whiteTargets(options,[],()=>1)
  const [first,second,third]=targets
  const quote=(t,hours)=>({league,base:t.base.name,minLevel:t.minLevel,at:now-hours*hour,offers:[]})
  const book={[first.key]:quote(first,2),[second.key]:quote(second,3)}
  const queue=(hours,rows=targets.slice(0,3))=>whiteQueue(rows,book,league,now,hours)
  assert.equal(options.cacheHours,6)
  assert.equal(whitePrefs({cacheHours:72}).cacheHours,6)
  assert.deepEqual(queue(options.cacheHours),[third])
  assert.deepEqual(queue(1),[third,second,first])
  assert.deepEqual(whiteQueue(targets.slice(0,3),book,league,now+24*hour,24),[third,second,first])
  assert.deepEqual(queue(1,[{...first,watched:true},second,third]).map(t=>t.key),[first.key,third.key,second.key])
  assert.equal(whiteQueue([first],book,'永久',now,24).length,1)
  const robe=queue(6,targets).filter(t=>t.base.en==='Vile Robe')
  assert.deepEqual(robe.map(t=>t.minLevel),[79,81,82])
  const target=targets.find(t=>t.key===key)
  const p=sample([55,55,55])
  const tier=(hours,age)=>gradeWhites([target],whitePrefs({cacheHours:hours}),{...data(p),now:now+age*hour})[0].tier
  assert.equal(tier(1,1),0)
  assert.equal(tier(6,2),2)
  assert.equal(tier(6,6),0)
  assert.equal(tier(24,8),2)
  p.offers[0].indexed=now-20*hour
  assert.equal(tier(24,8),0)
})
test('按卖家最低价去重，剔除离群报价，缺汇率、跨区、过期和样本不足不升级',()=>{
  const targets=whiteTargets({...options,watchOnly:true},[byEnglish.get(en)],()=>79)
  const grade=(p,extra)=>gradeWhites(targets,options,{...data(p),...extra})[0]
  const p=sample([10,10,10,600])
  assert.equal(grade(p).count,3)
  assert.equal(grade(p).tier,1)
  const dup=sample([25,55,40,60])
  dup.offers[1].seller=0
  assert.equal(grade(dup).count,3)
  assert.equal(grade(dup).price,40)
  const divine=sample([1,1,1],'divine')
  const rates={league,nextUpdate:now+hour,divine:{buy:300,at:now}}
  assert.equal(grade(divine,{rates}).price,300)
  assert.equal(grade(divine,{rates:{...rates,nextUpdate:now}}).tier,0)
  for(const bad of [sample([100,100]),divine,sample([100,100,100],'unknown'),{...p,at:now-hour},{...p,base:'其他'},
    {...p,minLevel:80},{...p,league:'永久'},{...p,at:now+10},{...p,offers:p.offers.map(o=>({...o,seller:0}))}])
    assert.equal(grade(bad).tier,0)
})
test('仅提升达到门槛的普通未腐化非镜像白底，预览与导出共用规则，低价保留原规则',()=>{
  const build=filterBuild(decode(raw)),prefs={preset:'成型',profile:6}
  const make=(n,extra={})=>generateFilter(build,{...prefs,...extra},data(sample([n,n,n])))
  const hit=(f,d={})=>inspectDrop(f,{en,level:80,name:base,cls:'Two Hand Swords',rarity:'普通',...d}).rule
  const old=generateFilter(build,prefs)
  assert.equal(hit(old).name,'热门做装白底')
  assert.deepEqual(make(9).rules,old.rules)
  assert.deepEqual(make(50,{white:whitePrefs({enabled:false})}).rules,old.rules)
  const high=make(50)
  assert.equal(hit(make(10)).name,'国服重点白底')
  assert.equal(hit(high).name,'国服高价白底')
  assert.match(high.text,/# \d+ 国服高价白底\r\nShow\r\n    BaseType == "Greatsword"\r\n    Rarity Normal\r\n    ItemLevel >= 79\r\n    Mirrored False\r\n    Corrupted False/)
  for(const d of [{level:78},{mirrored:true},{corrupted:true},{rarity:'魔法'},{rarity:'稀有'},{rarity:'传奇'},{sockets:3},{quality:21}])
    assert.deepEqual(hit(high,d),hit(old,d))
  assert.equal(hit(make(15,{white:whitePrefs({high:20})})).name,'热门做装白底')
})
test('市集白底限已知基底、普通、最低物等、近一天即时低价，排除非白底和特殊溢价，不传账号',async()=>{
  const variations=[{},{},{frameType:3},{ilvl:78},{sockets:[{}]},{corrupted:true},{mirrored:true},
    {properties:[{name:'品质'}]},{league:'永久'},{baseType:'其他'}]
  const ids=variations.map((_,i)=>'id'+i)
  const m=createMarket(async(url,opts)=>{
    if(opts.body){
      const {query,sort}=JSON.parse(opts.body)
      assert.deepEqual(sort,{price:'asc'})
      assert.equal(query.status.option,'securable')
      assert.equal(query.type,base)
      assert.deepEqual(query.filters.type_filters.filters,{rarity:{option:'normal'},ilvl:{min:79}})
      assert.equal(query.filters.trade_filters.filters.indexed.option,'1day')
      return Response.json({id:'test',result:ids})
    }
    return Response.json({result:variations.map((patch,i)=>({id:ids[i],item:{frameType:0,league,baseType:base,ilvl:80,...patch},
      listing:{indexed:new Date(now).toISOString(),price:{amount:12,currency:'exalted'},account:{name:'private'}}}))})
  },0)
  const run=patch=>m({action:'whiteBase',league,base,minLevel,...patch},new AbortController().signal)
  assert.equal((await run())[0],401)
  await m({action:'connect',session:'a'.repeat(30)})
  for(const bad of [{minLevel:0},{minLevel:101},{base:'不存在'},{query:{}}])assert.equal((await run(bad))[0],400)
  const [status,p]=await run()
  assert.equal(status,200)
  assert.deepEqual(p.offers.map(o=>o.seller),[0,0])
  assert.ok(!JSON.stringify(p).includes('private'))
})

test('同底复用完整样本时逐件检查物等，截断后不足十件须重新搜索，切区和换会话隔离',async()=>{
  let searches=0,details=0,levels=[79,80,82,83,84],total=5
  const m=createMarket(async(url,opts)=>{
    if(opts.body){
      searches++
      return Response.json({id:'test',total,result:levels.map((_,i)=>'id'+i)})
    }
    details++
    return Response.json({result:levels.map((ilvl,i)=>({id:'id'+i,item:{frameType:0,league,baseType:base,ilvl},
      listing:{indexed:new Date(now).toISOString(),price:{amount:i+1,currency:'exalted'},account:{name:'seller'+i}}}))})
  },0)
  const connect=()=>m({action:'connect',session:'a'.repeat(30)})
  const run=async(minLevel,region=league)=>{
    const [status,p]=await m({action:'whiteBase',league:region,base,minLevel},new AbortController().signal)
    assert.equal(status,200)
    assert.equal(p.minLevel,minLevel)
    return p
  }
  await connect()
  const low=await run(79)
  const high=await run(82)
  assert.equal(high.at,low.at)
  assert.deepEqual(high.offers.map(o=>o.amount),[3,4,5])
  assert.deepEqual(await run(79),low)
  assert.deepEqual([searches,details],[1,1])
  await run(82,'永久')
  assert.equal(searches,2)
  await connect()
  levels=Array(10).fill(82)
  total=11
  await run(79)
  assert.equal((await run(82)).offers.length,10)
  assert.equal(searches,3)
  levels=Array(10).fill(83)
  await run(83)
  assert.equal(searches,4)
  await run(80)
  assert.equal(searches,4)
  await run(78)
  assert.equal(searches,5)
  await connect()
  levels=[]
  total=0
  await run(79)
  assert.deepEqual((await run(82)).offers,[])
  assert.deepEqual([searches,details],[6,5])
})

test('本机导出等待最后一笔白底，缓存复用，取消或提前导出只下载指定文件',async t=>{
  const w=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#filter',runScripts:'outside-only'}).window
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,raw)
  const el=s=>w.document.querySelector(s)
  const button=text=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===text)
  const wait=async fn=>{
    for(let n=0;n<250;n++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,20))}
    assert.fail([String(fn),requests.length,files.length,el('.lootPrices [role=status]')?.textContent].join(' · '))
  }
  const files=[],requests=[]
  w.URL.createObjectURL=b=>{files.push(b);return 'blob:test'}
  w.URL.revokeObjectURL=()=>{}
  w.HTMLAnchorElement.prototype.click=()=>{}
  const contents=blob=>new Promise(resolve=>{
    const r=new w.FileReader()
    r.onload=()=>resolve(r.result)
    r.readAsText(blob)
  })
  let statusChecks=0
  w.fetch=async(url,opts)=>{
    if(url==='/api/trade-leagues')return Response.json({leagues:[league,'永久']})
    const body=opts.body&&JSON.parse(opts.body)
    if(body?.action==='status')return Response.json({connected:++statusChecks>1})
    if(body?.action==='whiteBase')return new Promise(resolve=>{
      requests.push({body,signal:opts.signal,resolve:()=>resolve(Response.json({...sample([55,55,55]),base:body.base,minLevel:body.minLevel}))})
    })
    return Response.json({})
  }
  w.eval(el('script').textContent)
  await wait(()=>el('.filterToolbar .primary')&&statusChecks===1)
  const start=()=>(button('补查后导出')??el('.filterToolbar .primary')).click()
  assert.equal(requests.length,0)
  start()
  await wait(()=>requests.length===1&&button('取消导出'))
  button('取消导出').click()
  assert.ok(requests[0].signal.aborted)
  requests[0].resolve()
  await wait(()=>!el('.filterToolbar .primary').disabled)
  assert.equal(files.length,0)
  start()
  await wait(()=>requests.length===2)
  requests[1].resolve()
  await wait(()=>requests.length===3&&button('用已查结果导出'))
  button('用已查结果导出').click()
  requests[2].resolve()
  assert.match(await contents(files[0]),/国服高价白底\r\nShow\r\n    BaseType == "Heavy Belt"/)
  await wait(()=>!el('.filterToolbar .primary').disabled)
  start()
  await wait(()=>requests.length===4)
  assert.equal(requests[3].body.base,requests[2].body.base)
  assert.equal(files.length,1)
  for(let i=3;i<150;i++){
    await wait(()=>requests[i]||files.length===2)
    if(files.length===2)break
    requests[i].resolve()
  }
  assert.equal(files.length,2)
  const text=await contents(files[1])
  assert.match(text,/白底已查 (\d+)\/\1 /)
  button('规则文件').click()
  await wait(()=>el('.filterCode'))
  assert.equal(el('.filterCode').textContent,text)
  assert.deepEqual(JSON.parse(w.localStorage.getItem(storageKey)),JSON.parse(raw))
  const before=requests.length
  start()
  await wait(()=>files.length===3)
  assert.equal(requests.length,before)
  const select=el('[aria-label="白底行情交易区"]')
  select.value='永久'
  select.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>!el('.filterCode').textContent.includes('国服高价白底'))
  assert.equal(files.length,3)
})

test('旧缓存可跨页面复用，立即导出不发请求，提前查价只补缺项且不下载',async t=>{
  const w=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#filter',runScripts:'outside-only'}).window
  t.after(()=>w.close())
  const el=s=>w.document.querySelector(s)
  const button=text=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===text)
  const status=()=>el('.lootPrices [role=status]')?.textContent
  const wait=async fn=>{
    for(let i=0;i<250;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}
    assert.fail(String(fn)+' · '+status())
  }
  const storage='pob.cn.white.1.'+league
  const [missing,other,...rest]=whiteTargets(options,[],()=>1)
  const cached=t=>({base:t.base.name,minLevel:t.minLevel,at:now-2*hour,league,offers:[]})
  const book=Object.fromEntries(rest.map(t=>[t.key,cached(t)]))
  w.localStorage.setItem(storageKey,raw)
  w.localStorage.setItem(storage,JSON.stringify(book))
  const files=[],requests=[]
  w.URL.createObjectURL=b=>{files.push(b);return 'blob:test'}
  w.HTMLAnchorElement.prototype.click=()=>{}
  w.fetch=async(url,opts)=>{
    if(url==='/api/trade-leagues')return Response.json({leagues:[league]})
    const body=opts.body&&JSON.parse(opts.body)
    if(body?.action==='status'){
      requests.push(body)
      return Response.json({connected:requests.length>1})
    }
    if(body?.action==='whiteBase'){
      requests.push(body)
      return Response.json({...cached(missing),at:now})
    }
    return Response.json({})
  }
  w.eval(el('script').textContent)
  await wait(()=>status()?.includes('待查 2 项')&&requests.length===1)
  el('.filterToolbar .primary').click()
  assert.equal(files.length,1)
  assert.equal(requests.length,1)
  // A second tab completed one of the two missing targets while this page was open.
  book[other.key]=cached(other)
  w.localStorage.setItem(storage,JSON.stringify(book))
  w.dispatchEvent(new w.StorageEvent('storage',{key:storage}))
  await wait(()=>status().includes('待查 1 项'))
  button('提前查价').click()
  await wait(()=>status().includes('查价完成'))
  assert.equal(files.length,1)
  assert.deepEqual(requests.map(b=>b.base??b.action),['status','status',missing.base.name])
  assert.deepEqual(JSON.parse(w.localStorage.getItem(storage))[other.key],book[other.key])
  el('.filterToolbar .primary').click()
  await wait(()=>files.length===2)
  assert.equal(files.length,2)
  assert.equal(requests.length,3)
  const hours=el('[aria-label="白底缓存时长"]')
  hours.value='1'
  hours.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>status().includes('待查 '+(rest.length+1)+' 项'))
  assert.equal(requests.length,3)
})

test('过期低价不补查也不提级，边界、缺汇率、空结果和少卖家继续补查',()=>{
  const targets=whiteTargets({...options,watchOnly:true},[byEnglish.get(en)],()=>79)
  const later=now+8*24*hour
  const pending=(p,limit=10)=>whiteQueue(targets,data(p).white,league,later,6,limit).length
  const low=sample([1,9,9,9])
  assert.equal(options.stopBelow,10)
  assert.equal(pending(low),0)
  assert.equal(pending(low,0),1)
  assert.equal(pending(low,9),1)
  const row=gradeWhites(targets,whitePrefs({high:5}),{...data(low),now:later})[0]
  assert.equal(row.stopped,true)
  assert.equal(row.tier,0)
  assert.equal(row.price,undefined)
  for(const p of [sample([9,10,11]),sample([]),sample([1,1]),sample([1,1,1],'chaos'),
    sample([1,1,3,6,6]),{...low,league:'永久'},{...low,minLevel:80}])assert.equal(pending(p),1)
})
