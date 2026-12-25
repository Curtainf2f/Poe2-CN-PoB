// 由打包脚本用 ZIP 内的 node.exe 运行。临时端口不会复用已启动的托盘服务。
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const root=process.argv[2]
const file=name=>readFileSync(join(root,name))
const load=name=>import(pathToFileURL(join(root,'runtime',name)))
assert.equal(process.execPath,join(root,'runtime','node.exe'))
const {convert}=await load('wegame.mjs')
const {latest,snapshotPath}=await load('assistant/snapshot.ts')
assert.ok(snapshotPath.startsWith(join(dirname(root),'.poe2-cn-pob')+'\\'))
const role=convert({role:{name:'测试',level:14,class_name:'Duelist'},equipments:[]})
assert.equal(role.plans[0].skills.level,14)

const probe=createServer().listen(0,'127.0.0.1')
await once(probe,'listening')
const port=probe.address().port
await new Promise(resolve=>probe.close(resolve))
const launcher=spawn(join(root,'装备解析器.exe'),['--check-port',String(port)],
  {cwd:dirname(root),windowsHide:true,timeout:30000})
const exit=once(launcher,'close')
try{
  const [ready]=await Promise.race([once(launcher.stdout,'data'),exit])
  assert.equal(ready?.[0],1,'启动器未能启动包内服务，请查看托盘日志')
  const origin='http://127.0.0.1:'+port
  assert.equal(await (await fetch(origin+'/health')).text(),'poe2-cn-pob')
  const market=await fetch(origin+'/api/trade',{method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify({action:'status'})})
  assert.deepEqual(await market.json(),{connected:false,verified:false,
    traffic:{mode:'normal',active:false,queued:0,wait:0}})
  const page=await fetch(origin+'/')
  assert.equal(page.status,200)
  assert.deepEqual(Buffer.from(await page.arrayBuffer()),file('装备解析器.html'))
  const library=file('examples/手套对比示例.json').toString('utf8')
  const snapshot={library,file:null,original:null,conditions:{},weights:{},skill:null,part:1,
    combo:{enabled:false,steps:[]}}
  const result=await fetch(origin+'/api/context',{method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify(snapshot)})
  assert.equal(result.status,200)
  assert.equal(latest().library,library)
  const {allocate,emptyRoute}=await load('src/passives.ts')
  const {parseItem}=await load('src/parser.ts')
  const {encode,decode}=await load('src/plans.ts')
  const {character}=await load('src/character.ts')
  role.items.push(parseItem('物品类别: 战弩\n稀有度: 普通\n测试战弩'))
  const plan=role.plans[0]
  plan.route=allocate({...emptyRoute(),asc:'Duelist1'},50042)
  plan.weapon3={主手:0}
  plan.skills.mode=3
  plan.skills.weaponLinks=[{mode:3,slot:'主手',id:'MeleeCrossbow',supports:['SupportRapidAttacksPlayer']}]
  const updated=await fetch(origin+'/api/context',{method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify({...snapshot,library:encode(role)})})
  assert.equal(updated.status,200)
  assert.equal(character(decode(latest().library)).colors.green,1)
}finally{
  launcher.stdin.end()
  const [code]=await exit
  assert.equal(code,0,'启动器自检退出异常，请检查启动日志')
}
console.log('Portable launcher OK:',process.version,process.arch)
