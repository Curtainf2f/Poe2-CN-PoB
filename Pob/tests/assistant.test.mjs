import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {search,detail} from '../assistant/reference.ts'
import {build,items} from '../assistant/saves.ts'
import {battle,gains,list} from '../assistant/combat.ts'
import {compareTool} from '../assistant/compare.ts'
import {swap,upgrades} from '../assistant/gear.ts'
import {links} from '../assistant/supports.ts'
import {planning} from '../assistant/tree.ts'
import {decode} from '../src/plans.ts'
import {baseline,assessSwap} from '../src/assessment.ts'
import {defaults} from '../src/battleRules.ts'
import {preset} from '../src/monster.ts'

const run=(tool,args)=>tool.run(tool.inputSchema.parse(args))
const script=fileURLToPath(new URL('../pob.mjs',import.meta.url))
const file='Pob/examples/双持测试.json',example='Pob/examples/技能对比示例.json'
const read=()=>readFileSync(new URL('../examples/双持测试.json',import.meta.url),'utf8')
const ring='物品类别: 戒指\n稀有度: 普通\n测试戒指\n--------\n+50 生命上限'

test('pob_tree 武器组跳过珠宝、基石目标并解释，仍返回其他可达目标',()=>{
  const args={file,points:30,nodes:[11753,33420,33838]}
  const result=run(planning,{...args,allocation:'weapon1'})
  assert.deepEqual(result.routes.map(r=>r.id),[33838])
  assert.match(result.notes.join(),/#11753.*共享路径.*#33420.*共享路径/)
  assert.deepEqual(run(planning,{...args,allocation:'shared'}).routes.map(r=>r.id),args.nodes)
})

test('助手按部位、物等查询，详情按等级读宝石和兼容列表',()=>{
  const mod={pool:'手套（力智）',itemLevel:5}
  const r=run(search,{category:'mod',query:'生命上限',...mod})
  const {tables}=run(detail,{key:r.rows[0].key,...mod})
  assert.deepEqual(tables[0].rows.map(v=>v.name),['健壮的'])
  assert.match(tables[0].rows[0].text,/10.*19/)
  const arc=run(search,{category:'skill',query:'Arc',limit:1})
  assert.equal(arc.rows[0].name,'电弧')
  const gem=run(detail,{key:arc.rows[0].key,level:5,related:'快速施法',limit:1})
  assert.equal(gem.requiredLevel,14)
  assert.equal(gem.compatible.next,1)
  assert.equal(gem.compatible.rows[0].name,'快速施法 I')
  assert.throws(()=>run(detail,{key:arc.rows[0].key,level:1}),/最低等级/)
  assert.throws(()=>run(search,{category:'mod',pool:'不存在'}),/未知属性分类/)
})

test('只打开项目存档，方案、装备编号从 1 开始，旧方案不会推断需求',()=>{
  assert.throws(()=>run(build,{file:'Pob/../Pob/examples/双持测试.json'}),/pob_list/)
  assert.throws(()=>run(build,{file:'Pob/package.json'}),/pob_list/)
  assert.throws(()=>run(build,{file,plan:9}),/找不到方案/)
  const second=run(build,{file:example,plan:2,passives:true})
  assert.equal(second.stats.能量护盾上限,10)
  assert.equal(second.passives.length,4)
  assert.equal(run(build,{file:example,plan:second.source.name}).source.plan,2)
  const found=run(items,{file,query:'戒指',limit:1})
  assert.equal(found.total,2)
  assert.equal(found.rows[0].item,4)
  assert.equal(run(items,{file,item:4}).slot,'右戒')
  const old=run(swap,{file:'Pob/examples/手套对比示例.json',item:2})
  assert.equal(old.skill,null)
  assert.ok(old.results[0].diagnostics.every(s=>s.findings.some(v=>v.reason.includes('仍可核对防御'))))
  assert.equal(old.attributeGaps,null)
  assert.equal(old.results[0].changes.find(r=>r.name==='生命上限').delta,8)
  assert.match(old.results[0].notes.join(' '),/等级未设置/)
})

test('指定形态与首领复用相同循环，拒绝同名首领、无法计算的组与无效条件',()=>{
  const args={file,skill:'充能挥砍',part:'投射物',target:'剧情 亚曼拉',conditions:{projectiles:2,seconds:25}}
  const result=run(battle,args)
  const lib=decode(read()),plan=lib.plans[lib.active]
  const c={...defaults,...preset('PerennialKing'),...args.conditions}
  const base=baseline(lib.items,plan,c,plan.skills.groups[2],2)
  assert.equal(result.rotation.dps,base.active.sim.total)
  assert.equal(result.target.level,31)
  assert.equal(result.skill.part,'投射物')
  const rows=run(gains,{...args,kind:'trial',amount:3,limit:3}).rows
  assert.ok(rows.length===3&&rows[0].delta>=rows[1].delta)
  assert.ok(run(gains,{...args,kind:'equipped'}).total>0)
  assert.throws(()=>run(battle,{file,target:'亚曼拉'}),/目标不唯一/)
  assert.throws(()=>run(battle,{file,skill:'战旗'}),/没有可计算/)
  assert.throws(()=>run(battle,{...args,part:10}),/找不到技能形态/)
  for(const conditions of [{seconds:0},{seconds:true},{grade:3},{armour:-1},{misspelled:true}])
    assert.throws(()=>run(battle,{file,conditions}),/战斗条件/)
})

test('辅助试算排除同组冲突，单独替换与原组对比',()=>{
  const args={file:example,skill:'电弧',query:'快速施法'}
  const add=run(links,args)
  assert.equal(add.total,0)
  assert.match(add.excluded.rows.find(s=>s.name==='快速施法 II').reason,/同组/)
  const next=run(links,{...args,replace:1,maxTier:4})
  assert.equal(next.replacing,'快速施法 I')
  assert.equal(next.rows[0].name,'快速施法 II')
  assert.equal(next.rows[0].delta,next.rows[0].dps-add.skill.dps)
  const {rating}=next.rows[0]
  assert.ok(rating.recommended&&rating.score>0)
  assert.ok(rating.scenes.mapping>0&&rating.scenes.boss>0)
  assert.equal(rating.boss.from,add.skill.dps)
  const defence=run(links,{...args,replace:1,weights:{dps:0,defence:100,travel:0}})
  assert.equal(defence.rows[0].rating.score,0)
  assert.equal(defence.rows[0].rating.recommended,false)
  assert.equal(defence.rows[0].dps,next.rows[0].dps)
  assert.throws(()=>run(links,{...args,replace:2}),/找不到/)
  assert.deepEqual(run(build,{file:example}).skills[0].supports,['快速施法 I'])
})

test('辅助查询可按方案综合分推荐，同时保留单技能输出排序',()=>{
  const args={file,skill:'沙暴斩',query:'范围',weights:{area:0}}
  const single=run(links,args),global=run(links,{...args,sort:'score'})
  assert.equal(single.rows[0].name,'范围集中')
  assert.equal(global.rows[0].name,'范围扩大 II')
  assert.ok(global.rows[0].rating.recommended)
  assert.deepEqual(global.rows.find(r=>r.name==='范围集中'),single.rows[0])
})

test('试穿原文逐槽重算，保留装备需求、评分、冲突与连带变化，不改库和存档',()=>{
  const original=read(),lib=decode(original),plan=lib.plans[lib.active]
  const {results}=run(swap,{file,raw:ring,skill:1,resistGoal:50})
  assert.deepEqual(results.map(t=>t.slot),['左戒','右戒'])
  assert.notEqual(results[0].damage.to,results[1].damage.to)
  assert.equal(results[0].affected[0].to,'候选')
  assert.equal(results[0].gaps.冰霜抗性,50-results[0].changes.find(r=>r.name==='冰霜抗性').to)
  const high=run(swap,{file,raw:ring+'\n需求: 等级 90\n需求: 力量 80'})
  assert.ok(high.results.every(r=>r.rating.verdict==='暂不可用'))
  assert.ok(high.results.every(r=>r.attributeGaps.力量===80-high.stats.力量))
  const two=run(swap,{file,raw:'物品类别: 双手剑\n稀有度: 普通\n测试\n--------\n物品等级: 1'})
  assert.equal(two.results[0].affected.find(r=>r.slot==='副手').to,null)
  assert.equal(two.results[0].damage.to,null)
  const worn=run(swap,{file,item:4,slot:'左戒',skill:1})
  const start=baseline(lib.items,plan,defaults,plan.skills.groups[0])
  const gear={...plan.gear,左戒:3}
  delete gear.右戒
  assert.equal(worn.results[0].damage.to,assessSwap(start,gear).damage.to)
  assert.throws(()=>run(swap,{file,raw:ring+'\n未鉴定'}),/未鉴定/)
  assert.throws(()=>run(swap,{file,raw:ring+'\n'+ring}),/完整/)
  assert.throws(()=>run(swap,{file,raw:ring,item:1}),/选择一项/)
  assert.throws(()=>run(swap,{file,item:4,slot:'主手'}),/槽位/)
  assert.equal(run(upgrades,{file,skill:1}).total,0) // This example has no spare items.
  assert.equal(read(),original)
})

test('pob_swap 无孔时为珠宝单独试算，pob_upgrades 不把假设空孔当作实际可用槽位',()=>{
  const raw='物品类别: 珠宝\n稀有度: 魔法\n生命红玉\n--------\n生命上限提高 10%\n击退距离提高 10%'
  const original=read()
  const {results:[trial]}=run(swap,{file,slot:'珠宝',raw})
  assert.equal(trial.action,'空孔试算')
  assert.equal(trial.hole,undefined)
  assert.equal(trial.affected[0].to,'候选')
  assert.deepEqual(trial.unknown,['击退距离提高 10%'])
  assert.ok(trial.rating.score>0&&trial.rating.defence>0)
  assert.equal(run(upgrades,{file,slot:'珠宝'}).total,0)
  assert.equal(read(),original)
})

test('规划按武器组、技能形态和本阶段预算筛选，目标支持目录原名、职业名及 ID',()=>{
  const original=read()
  const query={file,skill:'充能挥砍',part:'投射物',target:'剧情 亚曼拉'}
  const args={...query,points:1,allocation:'weapon2'}
  const plan=run(planning,{...args,nodes:['交错打击','固守战场']})
  assert.equal(plan.source.mode,2)
  assert.equal(plan.skill.group,3)
  assert.equal(plan.skill.dps,run(battle,{...query,mode:2}).rotation.dps)
  assert.equal(plan.routes.length,2)
  const [cross,defence]=plan.routes
  assert.deepEqual(cross.steps.map(s=>s.id),[4377,45488])
  assert.equal(cross.availableSteps,1)
  assert.equal(cross.shortfall,1)
  assert.equal(cross.stage.damage.from,plan.skill.dps)
  assert.equal(cross.stage.counts.second,1)
  assert.equal(cross.full.counts.second,2)
  assert.ok(!('route' in cross.full)&&!('route' in cross.stage))
  assert.equal(defence.name,'无法触及')
  for(const key of [56910,'passive:56910','Untouchable','无法触及'])
    assert.deepEqual(run(planning,{...args,nodes:[key]}).routes[0],defence)
  const full=run(planning,{...args,points:2,nodes:[45488]}).routes[0]
  assert.deepEqual(full.stage,cross.full)
  assert.equal(full.full,undefined)
  assert.equal(plan.goal,'weighted')
  assert.equal(plan.sort,'manual')
  assert.equal(cross.stage.cost,1)
  assert.equal(cross.full.cost,2)
  assert.equal(cross.full.perPoint,cross.full.score/2)
  assert.ok(!('scoring' in cross))
  const auto=run(planning,{file,points:2,limit:1,goal:'damage',skill:'浸血之刃'})
  assert.equal(auto.routes.length,1)
  assert.ok(auto.routes[0].stage.damage.percent>0)
  assert.throws(()=>run(planning,{...args,weights:{dps:-1}}))
  assert.throws(()=>run(planning,{...args,weights:{attackSkill:'不存在'}}),/位移组/)
  assert.throws(()=>run(planning,{...args,sort:'perStep'}))
  assert.throws(()=>run(planning,{...args,nodes:['攻击速度']}),/同名/)
  assert.throws(()=>run(planning,{...args,nodes:['固守战场',56910]}),/重复/)
  assert.throws(()=>run(planning,{...args,nodes:[999999]}),/无效天赋编号/)
  assert.throws(()=>run(planning,{...args,mode:1}),/相同武器组/)
  assert.throws(()=>run(planning,{...args,allocation:'ascendancy'}),/升华/)
  assert.throws(()=>run(planning,{...args,skill:'战旗',part:undefined}),/无法计算/)
  assert.equal(read(),original)
})

test('助手只查指定栏目，按中文条件、目标或方案名筛选，方案编号不重排',()=>{
  const saves=run(list,{sections:['saves'],query:'电弧 精准破坏'})
  assert.deepEqual(Object.keys(saves),['saves'])
  assert.equal(saves.saves.find(s=>s.file===example).plans[1].plan,2)
  const targets=run(list,{sections:['targets'],query:'剧情 亚曼拉'})
  assert.deepEqual(targets.targets.map(t=>t.key),['PerennialKing'])
  const found=run(list,{sections:['conditions'],query:'高度戒备'})
  assert.equal(found.conditions.highAlert,false)
  assert.match(found.passiveLabels.highAlert,/高度戒备/)
  assert.ok(!('ambush' in found.conditions))
  assert.throws(()=>run(list,{sections:['other']}))
})

test('方案对照复用两个战斗场景，固定跨文件目标，候选互不影响',()=>{
  const tool=compareTool()
  const args={file:example,plan:1,candidates:[2,{mode:2},{file},'电弧 · 护盾与精准破坏'],
    boss:{target:'剧情 亚曼拉'},mapping:{conditions:{targets:7}},weights:{mappingShare:70}}
  const {targets,base,rows}=run(tool,args)
  assert.equal(targets.boss.level,31)
  assert.equal(targets.mapping.level,14)
  assert.equal(targets.mapping.targets,7)
  assert.equal(base.source.mode,1)
  assert.deepEqual(rows[0],rows[3])
  assert.equal(rows[1].source.mode,2)
  assert.equal(rows[1].rating.score,0)
  assert.equal(rows[2].source.level,25)
  assert.equal(rows[2].mapping.dps,run(battle,{file,scene:'mapping',conditions:{level:14,targets:7}}).combo.dps)
  assert.equal(rows[2].boss.dps,run(battle,{file,scene:'boss',target:'剧情 亚曼拉'}).combo.dps)
  const {output,scenes}=rows[2].rating
  assert.ok(Math.abs(output-(scenes.boss*0.3+scenes.mapping*0.7))<1e-8)
  assert.throws(()=>run(tool,{...args,candidates:[2,{file:'../outside.json'}]}),/候选 2.*pob_list/)
  assert.throws(()=>run(tool,{...args,boss:{target:'普通怪物'}}),/场景不匹配/)
  assert.throws(()=>run(tool,{...args,candidates:[{}]}))
  assert.throws(()=>run(tool,{...args,candidates:[{mode:3}]}),/多面大师/)
})

test('无输出的方案保留生存与缺项，不能作为零秒伤参与排名',()=>{
  const tool=compareTool()
  const r=run(tool,{file:example,details:true,candidates:[{file:'Pob/examples/手套对比示例.json'}]})
  const [row]=r.rows
  assert.equal(row.boss.dps,null)
  assert.equal(row.rating.output,null)
  assert.equal(row.rating.missing,true)
  assert.ok(row.survival.limit>0)
  assert.ok(row.mapping.findings.some(f=>f.kind==='数据缺失'&&f.metric==='输出'))
  assert.equal(run(tool,{file}).base.mapping.findings,undefined)
})

test('真实 stdio 握手、发现、调用及错误恢复，结果与 CLI stdin 一致',async()=>{
  const client=new Client({name:'pob-query-tests',version:'1'})
  const args={file:example,plan:1,skill:'电弧'}
  const cmd=spawnSync(process.execPath,[script,'battle','-'],{input:JSON.stringify(args),encoding:'utf8',windowsHide:true})
  assert.equal(cmd.status,0,cmd.stderr)
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[script,'--mcp']}))
    const {tools}=await client.listTools()
    assert.equal(tools.length,20)
    assert.deepEqual(tools.filter(t=>!t.annotations.readOnlyHint).map(t=>t.name),['pob_save_plan','pob_save_weights','pob_restart_service'])
    const restart=tools.find(t=>t.name==='pob_restart_service')
    assert.equal(restart.annotations.idempotentHint,false)
    assert.deepEqual(restart.inputSchema.properties,{})
    assert.ok(tools.find(t=>t.name==='pob_simulate').inputSchema.properties.route2)
    assert.deepEqual(tools.filter(t=>t.annotations.openWorldHint).map(t=>t.name),['pob_trade'])
    const call=(name,args)=>client.callTool({name:'pob_'+name,arguments:args})
    const craft=await call('craft',{action:'materials',query:'完美增幅石'})
    assert.equal(craft.structuredContent.rows[0].min,70)
    assert.equal((await call('restart_service',{port:5173})).isError,true)
    const short=await call('context',{file,sections:[]})
    assert.equal(short.structuredContent.source.file,file)
    assert.ok(!('conditions' in short.structuredContent))
    const compareArgs={file:example,candidates:[2]}
    const report=await call('compare',compareArgs)
    const cli=spawnSync(process.execPath,[script,'compare','-'],{input:JSON.stringify(compareArgs),encoding:'utf8',windowsHide:true})
    assert.equal(cli.status,0,cli.stderr)
    assert.deepEqual(report.structuredContent,JSON.parse(cli.stdout))
    assert.ok(report.structuredContent.rows[0].rating.defence>0)
    const trade=await call('trade',{file,action:'preview',slot:'主手',scope:'quick',price:3,goal:'dps',floors:{pdps:18}})
    assert.equal(trade.structuredContent.rounds[0].query.filters.equipment_filters.filters.pdps.min,18)
    assert.equal(trade.structuredContent.perRound,10)
    assert.equal((await call('trade',{action:'connect'})).isError,true)
    assert.equal((await call('context',{file})).structuredContent.origin,'disk')
    const comparison=await call('simulate',{file,after:{skill:1}})
    assert.equal(comparison.structuredContent.after.skill.group,1)
    assert.equal(comparison.structuredContent.validation,null)
    const loot=await call('filter',{...args,watch:['黄玉戒指'],preview:true})
    assert.equal(loot.structuredContent.loot.minStack,5)
    assert.equal(loot.structuredContent.preview.find(d=>d.en==='Divine Orb').style.band,'S')
    assert.equal(loot.structuredContent.marketItems,0)
    assert.match(loot.structuredContent.text,/BaseType == "Topaz Ring"/)
    assert.equal(loot.structuredContent.preview.find(d=>d.en==='Topaz Ring').rule,'手动关注')
    assert.equal((await call('filter',{...args,watch:['未知基底']})).isError,true)
    const runes=await call('search',{category:'rune',first:'单手剑',query:'风暴符文',maxLevel:15,tag:'镶嵌效果'})
    assert.equal(runes.structuredContent.total,2)
    assert.deepEqual(runes.structuredContent.rows[0].effects.map(e=>e.text),['附加 1 - 20 闪电伤害'])
    const unique=await call('search',{category:'unique',query:'赤红短刃',first:'单手剑'})
    const info=await call('detail',{key:unique.structuredContent.rows[0].key})
    assert.deepEqual(info.structuredContent.entry.implicit,['获得技能: 招架'])
    assert.equal(info.structuredContent.entry.level,1)
    assert.ok((await call('list',{})).structuredContent.saves.some(s=>s.file===example))
    assert.equal((await call('battle',{...args,unknown:true})).isError,true)
    assert.equal((await call('build',{file:'../private.json'})).isError,true)
    const output=await call('battle',args)
    assert.deepEqual(output.structuredContent,JSON.parse(cmd.stdout))
    assert.equal(output.structuredContent.panel.panelDps.toFixed(2),'38.86')
    assert.equal((await call('build',{file,mode:2})).structuredContent.source.mode,2)
    assert.equal((await call('build',{file})).structuredContent.source.mode,1)
    const tree=await call('tree',{file,points:2,weights:{dps:0,defence:0,travel:100},sort:'total',skill:'浸血之刃'})
    assert.equal(tree.structuredContent.sort,'total')
    assert.equal(tree.structuredContent.weights.travel,100)
    assert.equal(tree.structuredContent.routes[0].score,tree.structuredContent.routes[0].stage.travel.walk)
    assert.equal(tree.structuredContent.routes[0].shortfall,0)
    assert.equal(tree.structuredContent.routes[0].name,'交错打击')
    const rankArgs={file,action:'rank',points:2,limit:2,goal:'defence'}
    const ranked=(await call('tree',rankArgs)).structuredContent
    assert.equal(ranked.sort,'branch')
    assert.ok(ranked.routes[0].branch.perPoint>=ranked.routes[1].branch.perPoint)
    assert.ok(ranked.total>256)
    assert.equal(ranked.routes.length,2)
    const second=(await call('tree',{...rankArgs,offset:1,limit:1})).structuredContent
    assert.deepEqual(second.routes[0],ranked.routes[1])
    assert.equal(second.hasMore,true)
    assert.equal((await call('tree',{...rankArgs,nodes:[56910]})).isError,true)
    const refundArgs={file,action:'refund',points:2,keep:['passive:28370'],skill:'浸血之刃'}
    const refund=(await call('tree',refundArgs)).structuredContent
    assert.deepEqual(refund.search,{bounded:false,compared:1})
    assert.deepEqual(refund.routes[0].steps.map(s=>s.id),[50273,47893])
    assert.ok(refund.routes[0].score<0)
    assert.ok(!('route' in refund.routes[0].stage))
    assert.equal((await call('tree',{...refundArgs,nodes:[56910]})).isError,true)
    assert.equal((await call('tree',{...refundArgs,keep:[56910]})).isError,true)
  }finally{await client.close()}
})
