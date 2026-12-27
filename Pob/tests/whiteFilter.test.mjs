import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {createMarket} from '../market.mjs'
import {decode,storageKey} from '../src/plans.ts'
import {filterBuild,byEnglish} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop,settings} from '../src/itemFilter.ts'
import {chanceItems,lowerWhite,gradeWhites,whitePrefs,whiteQueue,whiteTargets,whiteBases} from '../src/whiteFilter.ts'
import {mergeCache} from '../src/portableMarket.ts'
import {craftTier} from '../src/baseTiers.ts'
import {hour,rateLeague as league} from '../src/tradeRates.ts'

const raw=readFileSync('examples/双持测试.json','utf8'),now=Date.now()
const base='双手巨剑',en='Greatsword',minLevel=82,key=en+'@'+minLevel
const sample=(prices,unit='exalted')=>({base,league,minLevel,at:now,
  offers:prices.map((amount,seller)=>({unit,amount,seller,indexed:now-5000}))})
const displayRates={league,fetchedAt:now,nextUpdate:now+hour,divine:{buy:100,at:now},chaos:{buy:10,at:now}}
const data=p=>({league,now,quotes:{},white:{[key]:p}})
const options=whitePrefs()
test('同底物等下限估价单调，旧单级样本失效，模拟与导出优先采用更高下限',()=>{
  const build=filterBuild(decode(raw)),b=whiteBases.get('时序权杖')
  assert.equal(lowerWhite(b,79).key,'Chronal Sceptre@>=79')
  assert.equal(lowerWhite(b,82),undefined)
  const make=(prices,minPrice=10,patch={})=>{
    const archive={quotes:{}},white={}
    for(const [i,price] of prices.entries()){
      const n=79+i,t=lowerWhite(b,n)
      const p={...sample(Array.isArray(price)?price:[price,price,price]),base:b.name,minLevel:n,...t&&{lower:true}}
      white[t?.key??b.en+'@82']=n===80?{...p,...patch}:p
    }
    white[b.en+'@=79']={...sample([1,1,1]),base:b.name,minLevel:79,exact:true}
    mergeCache(archive,league,{white})
    assert.ok(!archive.white[b.en+'@=79'])
    return generateFilter(build,{preset:'成型',profile:6,watch:[b.en],minPrice},{league,now,rates:displayRates,...archive})
  }
  const hit=(f,level,extra={})=>inspectDrop(f,{name:b.name,en:b.en,cls:b.cls,rarity:'普通',level,...extra})
  const values=f=>f.floors.slice().sort((a,b)=>a.minLevel-b.minLevel).map(q=>q.price)
  const f=make([78.66,40,80,155])
  assert.deepEqual(values(f),[40,40,80])
  assert.equal(hit(f,79).rule.name,'白装基底 B')
  assert.match(hit(f,79).reason,/物等 ≥ 80 的替代价/)
  assert.equal(hit(f,80).rule,hit(f,79).rule)
  assert.match(hit(f,81).reason,/80 E/)
  assert.match(hit(f,82).reason,/155 E/)
  assert.match(f.blocks[hit(f,79).index],/ItemLevel >= 79/)
  assert.doesNotMatch(f.blocks[hit(f,79).index],/ItemLevel </)
  for(const n of [undefined,78])assert.notEqual(hit(f,n).rule,hit(f,79).rule)
  for(const extra of [{mirrored:true},{corrupted:true},{rarity:'魔法'}])assert.notEqual(hit(f,79,extra).rule,hit(f,79).rule)
  const capped=make([65,90,80,8])
  assert.deepEqual(values(capped),[8,8,8])
  assert.ok(hit(capped,79).rule.hide)
  assert.ok(!hit(make([65,90,80,8],8),79).rule.hide)
  for(const patch of [{league:'永久'},{at:now-7*hour},{minLevel:81},{lower:undefined},{exact:true}])
    assert.equal(values(make([60,2,80,100],10,patch))[0],60)
  const partial=make([20,[],[],60])
  assert.match(hit(partial,81).reason,/20 E/)
  assert.match(hit(partial,82).reason,/60 E/)
  assert.deepEqual(values(make([78,[],7,80])),[7,undefined,7])
})
test('三位独立卖家的较低报价可限制估价，一两位卖家只作参考，机会石报价独立',()=>{
  const b=whiteBases.get('万用腰带'),t=lowerWhite(b,79)
  const make=(prices,patch={})=>{
    const p={...sample(prices),base:b.name,minLevel:79,lower:true,...patch}
    const white={[t.key]:p,[b.en+'@1']:{...sample([2,2,3]),base:b.name,minLevel:1}}
    return generateFilter(filterBuild(decode(raw)),{preset:'成型',profile:6},{league,now,quotes:{},white})
  }
  const f=make([15,20,20,40,40,40,40,40,40,40])
  assert.equal(f.floors[0].price,20)
  assert.equal(f.floors[0].median,40)
  assert.equal(f.floors[0].lowest,15)
  assert.equal(f.chanceQuotes.find(q=>q.base.en===b.en).price,2)
  const one=make([1,40,40,40,40,40])
  assert.equal(one.floors[0].price,40)
  const few=make([65,70]).floors[0]
  assert.equal(few.price,undefined)
  assert.ok(few.pending)
  assert.equal(make([1,2]).floors[0].stopped,false)
  const dup=sample([10,10,10,30,30,30,30,30]).offers
  dup[1].seller=dup[2].seller=0
  assert.equal(make([],{offers:dup}).floors[0].price,30)
  assert.equal(make([],{offers:dup.map(o=>({...o,level:78}))}).floors.length,0)
})
test('权杖自带技能不算镶嵌物，仍剔除有孔、不同技能、符文和额外嵌入物',async()=>{
  const base='时序权杖',skill={frameType:4,baseType:'刹那'}
  const variations=[{},{socketedItems:[]},{socketedItems:[{frameType:4,typeLine:'刹那'}]},
    {sockets:[{}]},{socketedItems:[{...skill,socket:0}]},{socketedItems:[{...skill,baseType:'寒冰'}]},
    {socketedItems:[skill,skill]},{socketedItems:[{frameType:5,baseType:'刹那'}]},{runeMods:['额外伤害']},{quality:10}]
  const ids=variations.map((_,i)=>'item'+i)
  const m=createMarket(async(url,opts)=>opts.body?Response.json({id:'s',total:10,result:ids}):
    Response.json({result:variations.map((v,i)=>({id:ids[i],item:{baseType:base,frameType:0,league,ilvl:79,sockets:[],
      grantedSkills:[{values:[['等级 17 刹那',0]]}],socketedItems:[skill],...v},
      listing:{indexed:new Date(now).toISOString(),account:{name:'seller'+i},price:{amount:65+i,currency:'exalted'}}}))}),0)
  await m({action:'connect',session:'a'.repeat(30)})
  const [status,p]=await m({action:'whiteBase',league,base,minLevel:79,lower:true})
  assert.equal(status,200)
  assert.deepEqual(p.offers.map(o=>o.amount),[65,66,67])
  assert.deepEqual(p.excluded,{quality:1,sockets:5,mods:1,other:0})
  assert.doesNotMatch(JSON.stringify(p),/刹那|seller1/)
})
test('白装按下限发送市集请求，逐件核对物等，完整样本可复用到更高下限',async()=>{
  const filters=[],levels=[78,79,80,82,79]
  const m=createMarket(async(url,opts)=>{
    if(opts.body){
      filters.push(JSON.parse(opts.body).query.filters.type_filters.filters)
      return Response.json({id:'q',total:5,result:levels.map((_,i)=>'item'+i)})
    }
    return Response.json({result:levels.map((ilvl,i)=>({id:'item'+i,item:{baseType:base,frameType:0,league,ilvl,quality:i===4?5:0},
      listing:{indexed:new Date(now).toISOString(),account:{name:'seller'+i},price:{amount:i+1,currency:'exalted'}}}))})
  },0)
  await m({action:'connect',session:'a'.repeat(30)})
  const query={action:'whiteBase',league,base,minLevel:79,lower:true}
  for(const patch of [{chance:true},{exact:true},{lower:false},{minLevel:82},{minLevel:0},{base:'无此底子'}])
    assert.equal((await m({...query,...patch}))[0],400)
  for(const n of [79,80,79]){
    const [status,p]=await m({...query,minLevel:n})
    assert.equal(status,200)
    assert.equal(p.lower,true)
    assert.deepEqual(p.offers.map(o=>o.level),levels.slice(1+n-79,4))
  }
  assert.deepEqual(filters,[{rarity:{option:'normal'},ilvl:{min:79}}])
})
test('机会石、传奇和做装候选共用暂无估价样式，缺价不改变物等和可见性，取得报价后自动换档',()=>{
  const build=filterBuild(decode(raw))
  const prefs={preset:'成型',profile:6,sound:true,watch:['Clasped Sceptre'],unique:{enabled:true,sounds:{未知:4}}}
  const create=(white={},quotes={},extra={})=>generateFilter(build,{...prefs,...extra},{league,now,white,quotes,rates:extra.rates})
  const hit=(filter,en,rarity='普通',level=82,extra={})=>{
    const b=byEnglish.get(en)
    return inspectDrop(filter,{en,name:b.name,cls:b.cls,rarity,level,...extra})
  }
  const f=create()
  for(const [name,rarity] of [['Heavy Belt','普通'],['Glass Shank','传奇'],[en,'普通'],['Clasped Sceptre','普通']]){
    const {rule,index}=hit(f,name,rarity)
    assert.ok(!rule.hide)
    assert.equal(rule.style.unpriced,true,name)
    assert.equal(rule.style.sound,4)
    assert.match(f.blocks[index],/暂无估价\r\nShow/)
    assert.match(f.blocks[index],/MinimapIcon 1 White Diamond\r\n    PlayAlertSound 4 180/)
  }
  assert.ok(hit(f,'Clasped Sceptre','普通',80).rule.hide)
  assert.ok(!hit(f,'Clasped Sceptre','魔法').rule.style?.unpriced)
  assert.equal(hit(f,'Glass Shank','传奇',82,{quality:23}).rule.name,'特殊传奇')
  const silent=create({},{},{sound:false})
  assert.doesNotMatch(silent.blocks[hit(silent,en).index],/PlayAlertSound/)
  assert.equal(hit(create({},{},{unique:{enabled:true}}),en).rule.style.sound,undefined)
  for(const p of [sample([]),sample([15,20]),sample([15,20,21],'divine'),{...sample([15,20,21]),at:now-7*hour}]){
    assert.ok(hit(create({[key]:p}),en).rule.style.unpriced)
  }
  const known=create({[key]:sample([11,12,13]),'Heavy Belt@1':{...sample([60,65,70]),base:'重革腰带',minLevel:1}},
    {'Glass Shank':{...sample([12,13,14]),base:'玻璃利片',identifiedFloor:true,complete:true,offers:sample([12,13,14]).offers.map(o=>({...o,name:'寒冬噬咬'}))}},{rates:displayRates})
  assert.equal(hit(known,en).rule.name,'白装基底 B')
  assert.equal(hit(known,'Heavy Belt').rule.name,'机会石白装 A')
  assert.equal(hit(known,'Glass Shank','传奇').rule.name,'传奇 B')
  assert.deepEqual(known.candidates,f.candidates)
  assert.deepEqual(known.chance.targets,f.chance.targets)
})
test('做装物等覆盖所有可查白底，握扣权杖 80 未达标，82 解锁精魂与友军伤害',()=>{
  const all=whiteTargets(options,[...whiteBases.values()],()=>1)
  assert.equal(all.length,whiteBases.size)
  for(const t of all)assert.equal(t.minLevel,craftTier(t.base).level)
  assert.equal(craftTier(byEnglish.get('Sanctified Staff')).level,80)
  const f=generateFilter(filterBuild(decode(raw)),{preset:'成型',profile:6,watch:['Clasped Sceptre']})
  assert.equal(f.candidates.find(t=>t.base.en==='Clasped Sceptre').minLevel,82)
  const hit=level=>inspectDrop(f,{en:'Clasped Sceptre',cls:'Sceptres',name:'握扣权杖',rarity:'普通',level})
  assert.ok(hit(80).rule.hide)
  assert.ok(hit(81).rule.hide)
  assert.equal(hit(82).rule.name,'手动关注')
  assert.match(hit(82).threshold.tier.affixes.join(),/精魂/)
  assert.match(hit(82).threshold.tier.affixes.join(),/友军/)
  assert.match(f.text,/BaseType == "Clasped Sceptre"\r\n    (?:Rarity Normal\r\n    )?ItemLevel >= 82/)
})

test('同底三种用途独立，旧不限物等报价只给已启用的机会石候选，不能把普通底当成传奇',()=>{
  const watch=['Heavy Belt'],plan={preset:'成型',profile:6,watch}
  const book={...sample([66,70,72]),minLevel:1,base:'重革腰带'}
  const market={league,now,quotes:{},white:{'Heavy Belt@1':book},rates:displayRates}
  const make=chance=>generateFilter(filterBuild(decode(raw)),{...plan,chance},market)
  const f=make()
  const hit=(filter,level,rarity='普通',extra={})=>inspectDrop(filter,{name:book.base,en:watch[0],cls:'Belts',rarity,level,...extra}).rule
  assert.equal(f.whites.find(r=>r.base.en===watch[0]).price,undefined)
  assert.equal(f.chanceQuotes.find(r=>r.base.en===watch[0]).price,70)
  assert.equal(hit(f,36).name,'机会石白装 A')
  assert.equal(hit(f,36,'传奇').rarity,'传奇')
  for(const key of ['corrupted','mirrored'])assert.ok(hit(f,36,'普通',{[key]:true}).hide)
  const restyled=generateFilter(filterBuild(decode(raw)),{...plan,unique:{a:1,b:2.5,sounds:{B:9}}},market)
  assert.equal(hit(restyled,36).name,'机会石白装 B')
  assert.equal(hit(restyled,36).style.sound,9)
  assert.deepEqual(restyled.chance.targets,f.chance.targets)
})

test('通用门槛按白装中位价过滤机会石候选，等于门槛保留，未知价不隐藏，做装和传奇独立',()=>{
  const build=filterBuild(decode(raw))
  const key='Heavy Belt@1',base='重革腰带'
  const q=(prices,extra={})=>({...sample(prices),base,minLevel:1,...extra})
  const make=(p,minPrice=10,opts={},market={})=>generateFilter(build,
    {preset:'成型',strategy:'基底优先',minPrice,...opts},{league,now,quotes:{},white:{[key]:p},rates:displayRates,...market})
  const hit=(f,level=36,extra={})=>inspectDrop(f,{name:base,en:'Heavy Belt',cls:'Belts',rarity:'普通',level,...extra})
  const low=q([8,9,10])
  const f=make(low)
  assert.equal(hit(f).rule.name,'隐藏低价机会石白装')
  assert.match(hit(f).reason,/9 E，低于通用门槛 10 E/)
  assert.match(f.text,/隐藏低价机会石白装\r\nHide\r\n    BaseType == "Heavy Belt"\r\n    Rarity Normal\r\n    Mirrored False\r\n    Corrupted False/)
  assert.equal(hit(make(low,9)).rule.name,'机会石白装 C')
  assert.equal(hit(make(low,0)).rule.name,'机会石白装 C')
  assert.equal(hit(make(q([10,10,10]))).rule.name,'机会石白装 B')
  assert.ok(hit(make(q([55,55,55]),60)).rule.hide)
  for(const p of [undefined,q([1,2]),q([]),q([1,2,3],{league:'永久'}),q([1,2,3],{minLevel:82})])
    assert.equal(hit(make(p)).rule.name,'机会石候选')
  const expired=make(low,10,{}, {now:now+7*hour})
  assert.equal(hit(expired).rule.name,'隐藏低价机会石白装')
  assert.ok(expired.chanceQuotes.find(t=>t.key===key).stopped)
  for(const special of [{quality:21},{rarity:'传奇'},{rarity:'魔法'},{corrupted:true},{mirrored:true}])
    assert.ok(!hit(f,36,special).rule.hide)
  const craft=make(low,10,{watch:['Heavy Belt']},{white:{[key]:low,'Heavy Belt@82':q([65,70,75],{minLevel:82})}})
  assert.equal(hit(craft,82).rule.name,'白装基底 A')
  assert.ok(hit(craft,81).rule.hide)
  assert.equal(hit(make(low,10,{watch:['Heavy Belt']}),82).rule.name,'手动关注')
})
test('只在全部同底传奇的可靠最高价不足一颗机会石时忽略白装，沿用上次可靠成本，不用残缺样本或历史最低价',()=>{
  const base='重革腰带',en='Heavy Belt'
  const names=chanceItems().rows.find(r=>r.base.en===en).names
  const offers=names.flatMap(name=>[0,1,2].map(seller=>({name,seller,amount:4,unit:'exalted'})))
  const quote={base,league,at:now,identifiedFloor:true,complete:true,offers}
  const orb={name:'机会石',category:'通货仓库',buy:5,ceiling:6,raw:5,unit:'e',at:now}
  const data=(patch={},cost=orb)=>({league,now,quotes:{[en]:{...quote,...patch}},
    materials:{league,fetchedAt:now,nextUpdate:now+hour,prices:{'Orb of Chance':cost}}})
  const skip=d=>!chanceItems(d).targets.some(t=>t.base.en===en)
  assert.ok(skip(data()))
  assert.ok(skip({...data(),now:now+30*24*hour}))
  for(const patch of [{complete:false},{at:now+hour},{league:'永久'},{variants:true},{identifiedFloor:false},
    {offers:offers.slice(1)},{offers:offers.map(o=>({...o,seller:0}))},
    {offers:[{...offers[0],amount:5},...offers.slice(1)],lowestE:2},
    {offers:offers.map(o=>({...o,unit:'divine'}))}])assert.ok(!skip(data(patch)))
  for(const cost of [{...orb,at:now+hour},{...orb,ceiling:undefined},{...orb,buy:4}])
    assert.ok(!skip(data({},cost)))
  const f=generateFilter(filterBuild(decode(raw)),{preset:'成型',profile:6,watch:[en],minPrice:0},data())
  assert.ok(!f.chance.targets.some(t=>t.base.en===en))
  assert.ok(f.candidates.some(t=>t.key===en+'@82'))
  assert.ok(!f.rules.some(r=>r.name.includes('机会石')&&r.bases?.includes(en)))
  assert.equal(inspectDrop(f,{en,name:base,rarity:'普通',level:82}).rule.name,'手动关注')
})
test('通用低价门槛兼容旧方案，单独设置高价提示不会放行低价物品',()=>{
  const old=settings({unique:{stopBelow:7},white:{stopBelow:15}})
  assert.equal(old.minPrice,7)
  for(const minPrice of [0,0.5,15]){
    const next=settings({...old,minPrice})
    assert.equal(next.white.stopBelow,minPrice)
    assert.equal(next.unique.stopBelow,minPrice)
    assert.deepEqual(settings(next),next)
  }
  assert.equal(settings({minPrice:-1}).minPrice,10)
  assert.equal(settings({minPrice:NaN}).minPrice,10)
})
test('机会石白装必须显式请求，不发送物等条件，缓存与同底 82 级白装隔离',async()=>{
  const calls=[]
  const market=createMarket(async(url,opts)=>{
    calls.push(JSON.parse(opts.body).query.filters.type_filters.filters)
    return Response.json({result:[],total:0})
  },0)
  await market({action:'connect',session:'a'.repeat(30)})
  const body={action:'whiteBase',league,base:'重革腰带',minLevel:1}
  assert.equal((await market(body))[0],400)
  assert.equal((await market({...body,chance:true,minLevel:82}))[0],400)
  assert.equal((await market({...body,chance:true}))[0],200)
  assert.equal((await market({...body,minLevel:82}))[0],200)
  assert.deepEqual(calls,[{rarity:{option:'normal'}},{rarity:{option:'normal'},ilvl:{min:82}}])
})
test('白底查价按完整词缀池去重，机会石白装和高价传奇同底单独选择',()=>{
  const watched=[byEnglish.get(en)]
  const targets=whiteTargets(options,watched,()=>79)
  assert.equal(targets[0].key,key)
  assert.equal(new Set(targets.map(t=>t.key)).size,targets.length)
  for(const k of ['Abyssal Signet@82','Vile Robe@82'])
    assert.ok(targets.some(t=>t.key===k),k)
  assert.equal(new Set(targets.map(t=>t.base.en)).size,targets.length)
  assert.ok(targets.every(t=>t.minLevel>=80&&t.minLevel>=craftTier(t.base).level))
  assert.ok(!targets.some(t=>t.base.en==='Heavy Belt'||t.base.en==='Glass Shank'))
  const chance=chanceItems().targets.map(t=>t.key)
  assert.equal(chance.length,3)
  assert.ok(chance.includes('Heavy Belt@1'))
  assert.ok(!chance.includes('Glass Shank@1'))
  assert.deepEqual(whiteTargets({...options,watchOnly:true},watched,()=>80).map(t=>t.key),[en+'@82'])
  assert.deepEqual(whiteTargets({...options,watchOnly:true},watched,()=>85).map(t=>t.key),[en+'@85'])
  assert.deepEqual(settings({white:{enabled:0,high:-1,top:'10'}}).white,options)
  assert.equal(whitePrefs({high:60}).top,undefined)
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
  assert.deepEqual(robe.map(t=>t.minLevel),[82])
  const target=targets.find(t=>t.key===key)
  const p=sample([55,55,55])
  const tier=(hours,age)=>gradeWhites([target],whitePrefs({cacheHours:hours}),{...data(p),now:now+age*hour})[0].tier
  assert.equal(tier(1,1),'C')
  assert.equal(tier(6,2),'C')
  assert.equal(tier(6,6),'C')
  assert.equal(tier(24,8),'C')
  p.offers[0].indexed=now-20*hour
  assert.equal(tier(24,8),'C')
  assert.equal(whiteQueue([target],data(p).white,league,now+8*hour,24).length,1)
  p.offers[0].indexed=now-25*hour
  assert.equal(tier(24,8),'未知')
})
test('按卖家最低价去重，剔除离群报价，缺汇率、跨区、时间错误和样本不足不升级',()=>{
  const targets=whiteTargets({...options,watchOnly:true},[byEnglish.get(en)],()=>79)
  const grade=(p,extra)=>gradeWhites(targets,options,{...data(p),...extra})[0]
  const p=sample([10,10,10,600])
  assert.equal(grade(p).count,3)
  assert.equal(grade(p).tier,'C')
  const dup=sample([25,55,40,60])
  dup.offers[1].seller=0
  assert.equal(grade(dup).count,3)
  assert.equal(grade(dup).price,40)
  const divine=sample([1,1,1],'divine')
  const rates={league,nextUpdate:now+hour,divine:{buy:300,at:now}}
  assert.equal(grade(divine,{rates}).price,300)
  assert.equal(grade(divine,{rates:{...rates,nextUpdate:now}}).tier,'S')
  for(const bad of [sample([100,100]),divine,sample([100,100,100],'unknown'),{...p,at:now-hour},{...p,base:'其他'},
    {...p,minLevel:80},{...p,league:'永久'},{...p,at:now+10},{...p,offers:p.offers.map(o=>({...o,seller:0}))}])
    assert.equal(grade(bad).tier,'未知')
})
test('通用门槛过滤低价做装白底，普通未腐化非镜像白底的预览与导出共用规则',()=>{
  const build=filterBuild(decode(raw)),prefs={preset:'成型',profile:6}
  const make=(n,extra={})=>generateFilter(build,{...prefs,...extra},{...data(sample([n,n,n])),rates:displayRates})
  const hit=(f,d={})=>inspectDrop(f,{en,level:82,name:base,cls:'Two Hand Swords',rarity:'普通',...d}).rule
  const old=generateFilter(build,prefs,{league,now,rates:displayRates,quotes:{}})
  assert.equal(hit(old).name,'热门做装白底')
  assert.ok(hit(make(9)).hide)
  assert.equal(hit(make(9,{watch:[en]})).name,'手动关注')
  assert.equal(hit(make(9,{minPrice:0})).name,'白装基底 C')
  assert.deepEqual(make(50,{white:whitePrefs({enabled:false})}).rules,old.rules)
  const high=make(50)
  assert.equal(hit(make(10)).name,'白装基底 B')
  assert.equal(hit(high).name,'白装基底 A')
  assert.match(high.text,/# \d+ 白装基底 A\r\nShow\r\n    BaseType == "Greatsword"\r\n    Rarity Normal\r\n    ItemLevel >= 82\r\n    Mirrored False\r\n    Corrupted False/)
  for(const d of [{level:78},{mirrored:true},{corrupted:true},{rarity:'魔法'},{rarity:'稀有'},{rarity:'传奇'},{sockets:3},{quality:21}])
    assert.deepEqual(hit(high,d),hit(old,d))
  assert.equal(hit(make(15,{unique:{b:2}})).name,'白装基底 C')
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
      assert.deepEqual(query.filters.type_filters.filters,{rarity:{option:'normal'},ilvl:{min:82}})
      assert.equal(query.filters.trade_filters.filters.indexed.option,'1day')
      return Response.json({id:'test',result:ids})
    }
    return Response.json({result:variations.map((patch,i)=>({id:ids[i],item:{frameType:0,league,baseType:base,ilvl:82,...patch},
      listing:{indexed:new Date(now).toISOString(),price:{amount:12,currency:'exalted'},account:{name:'private'}}}))})
  },0)
  const run=patch=>m({action:'whiteBase',league,base,minLevel,...patch},new AbortController().signal)
  assert.equal((await run())[0],401)
  await m({action:'connect',session:'a'.repeat(30)})
  for(const bad of [{minLevel:0},{minLevel:1},{minLevel:81},{minLevel:101},{base:'不存在'},{query:{}}])assert.equal((await run(bad))[0],400)
  const [status,p]=await run()
  assert.equal(status,200)
  assert.deepEqual(p.offers.map(o=>o.seller),[0,0])
  assert.ok(!JSON.stringify(p).includes('private'))
})

test('同底复用完整样本时逐件检查物等，截断后不足十件须重新搜索，切区和换会话隔离',async()=>{
  let searches=0,details=0,levels=[83,84,86,87,88],total=5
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
  const low=await run(83)
  const high=await run(86)
  assert.equal(high.at,low.at)
  assert.deepEqual(high.offers.map(o=>o.amount),[3,4,5])
  assert.deepEqual(await run(83),low)
  assert.deepEqual([searches,details],[1,1])
  await run(86,'永久')
  assert.equal(searches,2)
  await connect()
  levels=Array(10).fill(86)
  total=11
  await run(83)
  assert.equal((await run(86)).offers.length,10)
  assert.equal(searches,3)
  levels=Array(10).fill(87)
  await run(87)
  assert.equal(searches,4)
  await run(84)
  assert.equal(searches,4)
  await run(82)
  assert.equal(searches,5)
  await connect()
  levels=[]
  total=0
  await run(83)
  assert.deepEqual((await run(86)).offers,[])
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
  assert.match(await contents(files[0]),/白装基底 C\r\nShow\r\n    BaseType == "Ancestral Sword"/)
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
  assert.match(text,/白底已查 (\d+)\/\1\r/)
  button('规则文件').click()
  await wait(()=>el('.filterCode'))
  assert.equal(el('.filterCode').textContent,text)
  assert.deepEqual(JSON.parse(w.localStorage.getItem(storageKey)),JSON.parse(raw))
  const before=requests.length
  start()
  await wait(()=>files.length===3)
  assert.equal(requests.length,before)
  const select=el('[aria-label="过滤器交易区"]')
  select.value='永久'
  select.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>!el('.filterCode').textContent.includes('白装基底 C'))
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

test('低价停查后保留估价和过滤，边界、缺汇率、空结果和少卖家继续补查',()=>{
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
  assert.equal(row.tier,'C')
  assert.equal(row.price,9)
  assert.equal(row.below,true)
  assert.equal(row.due,false)
  for(const p of [sample([9,10,11]),sample([]),sample([1,1]),sample([1,1,1],'chaos'),
    sample([1,1,3,6,6]),{...low,league:'永久'},{...low,minLevel:80}])assert.equal(pending(p),1)
})
