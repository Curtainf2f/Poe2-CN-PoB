import {test} from 'node:test'
import assert from 'node:assert/strict'
import {baseline} from '../src/assessment.ts'
import {buffed,defaults,mod,rageStats,row,withPassives} from '../src/battleRules.ts'
import {emptyLoadout} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {appendPath,emptyRoute,paths,bonuses} from '../src/passives.ts'
import {deflectChance,measures,rate,ratingDefaults,survival,trials} from '../src/rating.ts'
import {tradeGains} from '../src/tradeGains.ts'
import {ranked,tradeQuery} from '../src/tradeSearch.ts'
import {planTree} from '../src/treePlanning.ts'

const chest=(...mods)=>parseItem(['物品类别: 护甲','稀有度: 普通','测试护甲','--------',
  '闪避值: 9993','护甲: 500','--------',...mods].join('\n'))
const plan={gear:{胸甲:0},name:'测试',skills:{...emptyLoadout(),level:47}}
const gain='获得相当于闪避值 12% 的偏转值'
const defence=p=>survival(p,undefined,47,ratingDefaults)

test('偏转几率按攻击者命中值取整并封顶，装备只改善平均承伤',()=>{
  assert.deepEqual([0,24,120,360,600,1200,1e6].map(d=>deflectChance(d,533)),[0,1,4,11,18,32,95])
  const items=[chest(),chest(gain,'阻挡+6%受到的偏转击中伤害')]
  const start=baseline(items,plan,defaults)
  const [{result}]=trials(start,1)
  const view=p=>measures(p,p.gear,items,47,ratingDefaults)
  const a=view(start.before),b=view(result.after)
  assert.equal(b.survival.evade,a.survival.evade)
  assert.equal(b.survival.deflection,1200)
  assert.equal(b.survival.deflectReduction,14.72)
  assert.ok(Math.abs(b.survival.mean/a.survival.mean-1/(1-0.1472))<1e-9)
  const rating=rate(a,b,result,ratingDefaults)
  assert.ok(rating.defence>0&&rating.score>0)
  assert.equal(rating.limit,0)
  const off=p=>survival(p,undefined,47,{...ratingDefaults,avoid:false}).mean
  assert.equal(off(start.before),off(result.after))
})

test('剧情、装备和条件按最终防御值叠加，切换条件不污染原值',()=>{
  const item=chest(gain,'获得相当于护甲 20% 的偏转值','偏转值提高 20%','偏转阻挡的伤害-10%','移动时偏转值提高 20%')
  const p=baseline([item],{...plan,campaign:{karui:2}},defaults).before
  assert.equal(defence(p).deflection,3000)
  assert.equal(defence(p).prevented,30)
  const moving=withPassives(p,{...defaults,playerMoving:true})
  assert.equal(defence(moving).deflection,3500)
  assert.equal(defence(withPassives(moving,defaults)).deflection,3000)
  const route={...emptyRoute(),ids:[19288]}
  const lucky=defence(baseline([item],{...plan,route},defaults).before)
  const chance=deflectChance(lucky.deflection,533)
  assert.equal(lucky.deflect,chance*(2-chance/100))
  assert.equal(bonuses({...route,ids:[50673]},1).totals.get('偏转阻挡%'),-5)
})

test('条件闪避会改变偏转基础，面板固定值只计一次',()=>{
  const item=chest(gain,'满血时闪避值提高 50%')
  item.panel.偏转值='100'
  const p=baseline([item],plan,defaults).before
  const full=withPassives(p,{...defaults,fullLife:true})
  assert.equal(defence(full).deflection,1900)
  assert.equal(defence(p).deflection,1300)
})

test('防御架势只在指定条件满足时保证偏转',()=>{
  const route={...emptyRoute(),ids:[57008],choices:{57008:25284}}
  const p=baseline([chest()],{...plan,route},defaults).before
  assert.equal(defence(p).deflect,0)
  assert.equal(defence(withPassives(p,{...defaults,notDeflected:true})).deflect,100)
})

const rageRoute={...emptyRoute(),asc:'Duelist1',ids:[57008,32932,52556,16347,52373,37276],choices:{57008:60964}}
const full={...defaults,rageEnabled:true,rage:44}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b)

test('防御流派按实际怒火层数延后扣血，护盾和平均承伤不放大',()=>{
  const item=parseItem(['物品类别: 护甲','稀有度: 普通','测试护甲','--------','能量护盾: 500'].join('\n'))
  const p=baseline([item],{...plan,skills:{...plan.skills,level:90},route:rageRoute},full).before
  assert.deepEqual(p.extra,[])
  const view=(profile,hit=1500)=>survival(profile,undefined,47,{...ratingDefaults,hit})
  const a=view(p),off=view(withPassives(p,defaults))
  assert.equal(a.shield,500)
  assert.equal(a.delayedLifePercent,22)
  assert.equal(a.mean,off.mean)
  const phys=a.lines.find(l=>l.type==='物理'),chaos=a.lines.find(l=>l.type==='混沌')
  near(phys.limit,500+a.life/0.78)
  near(chaos.limit,250+a.life/0.78)
  assert.deepEqual([phys.instantLife,phys.delayedLife,phys.delayedPerSecond],[780,220,55])
  assert.equal(chaos.delayedLife,275)
  assert.ok(view(p,200).lines.every(l=>!l.instantLife&&!l.delayedLife))
  assert.equal(off.delayedLifePercent,0)
  assert.equal(view(withPassives(p,{...full,rage:0})).delayedLifePercent,0)
  const low=withPassives(p,{...full,rage:30})
  assert.equal(view(low).delayedLifePercent,15)
  assert.equal(view(withPassives(low,full)).delayedLifePercent,22)
  assert.equal(view(p).delayedLifePercent,22)
})

test('切组后按各自上限截取怒火，效果总降与效果提高相乘，其他防御选项互斥',()=>{
  const route2={...rageRoute,ids:[57008,32932]}
  const p=baseline([],{...plan,gear:{},route:rageRoute,route2},full).before
  const other=withPassives(p.alternate(2),full)
  near(rageStats(p,full).attackMore,30.8)
  assert.equal(rageStats(other,full).attackMore,21)
  assert.equal(defence(other).delayedLifePercent,15)
  p.skillStats.set('怒火效果%',50).set('火焰伤害%',100)
  const active=buffed(p,full)
  near(mod(active,'攻击伤害总增%'),46.2)
  near(mod(active,'火焰伤害%'),146.2)
  assert.equal(mod(p,'火焰伤害%'),100)
  assert.equal(defence(active).delayedLifePercent,22)
  for(const choice of [14514,25284]){
    const route={...rageRoute,choices:{57008:choice}}
    const alt=baseline([],{...plan,gear:{},route},full).before
    assert.equal(defence(alt).delayedLifePercent,0)
    assert.equal(rageStats(alt,full).attackMore,44)
  }
})

test('无怒火效果取消攻击与狱火增伤，按层数计算的延后比例仍封顶 50%',()=>{
  const route={...rageRoute,ids:[...rageRoute.ids,37484,45422]}
  const c={...full,rage:110}
  const p=baseline([],{...plan,gear:{},route},c).before
  const stats=rageStats(p,c)
  assert.equal(stats.stacks,110)
  assert.equal(stats.attackMore,0)
  assert.equal(stats.fireIncreased,0)
  assert.equal(defence(p).delayedLifePercent,50)
})

test('仅提供偏转的天赋在生存路线中有收益',()=>{
  const r=emptyRoute(),path=paths(r,0).to(43431)
  assert.equal(path.at(-1),43431)
  const route=appendPath(r,path.slice(0,-1),0,0)
  const library={items:[chest()],plans:[{...plan,route}],active:0}
  const [step]=planTree(library,defaults,{points:1,targets:[43431],goal:'defence'}).routes
  assert.ok(step.score>0)
})

test('国服市集试算偏转词缀权重，跨过单点取整断档',()=>{
  const item=chest()
  item.defences.闪避值=197
  const library={items:[item],plans:[plan],active:0}
  const {rows,start,category}=tradeGains(library,'胸甲')
  const query=tradeQuery({category,status:'any'},ranked(rows,'defence',new Set()))
  assert.equal(row(start.before,'闪避值'),204)
  for(const id of ['explicit.stat_3033371881','rune.stat_3033371881']){
    const entry=rows.find(s=>s.id===id)
    assert.ok(entry.defence>0&&entry.score>0)
    assert.ok(query.stats[0].filters.some(f=>f.id===id&&f.value.weight>0))
  }
})
