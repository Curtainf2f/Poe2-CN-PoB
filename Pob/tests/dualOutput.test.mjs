import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {assessSwap,baseline} from '../src/assessment.ts'
import {defaults,mappingDefaults} from '../src/battleRules.ts'
import {defaultCombo,makeStep} from '../src/comboSteps.ts'
import {parseItem} from '../src/parser.ts'
import {decode,encode,readWeights,sceneConditions} from '../src/plans.ts'
import {combinedOutput,measures,rateSwap,scenePreferences} from '../src/rating.ts'
import {tradeTrials} from '../src/tradeWeapons.ts'
import {planTree} from '../src/treePlanning.ts'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
const damage=(percent,area)=>({percent,to:1,area:{percent:area}})
test('综合输出先算各场景相对提升，再处理两端、缺项和技能失效',()=>{
  const opts=scenePreferences()
  const change={damage:damage(-5,15),dual:{mapping:false,alternate:damage(0,20)}}
  const score=(mappingShare)=>combinedOutput(change,{...opts,mappingShare})
  near(score(0).output,-3)
  near(score(100).output,12)
  near(combinedOutput(change,opts).output,6)
  change.dual.alternate=damage(8,null)
  near(score(100).output,8)
  change.dual.alternate={to:null,percent:null,area:{percent:null}}
  near(score(100).output,-100)
  delete change.dual.alternate
  near(score(60).output,-3)
  assert.ok(score(60).partial)
  assert.equal(score(100).output,null)
})

test('刷图单招、首领双招使用独立目标与增益，切换页面不改变装备、市集和天赋的综合输出',()=>{
  const source=decode(readFileSync('examples/双持测试.json','utf8'))
  const groups=source.plans[0].skills.groups
  source.plans[0].combat={boss:{combo:defaultCombo(groups)},mapping:{combo:{enabled:true,steps:[makeStep(groups,groups[5])]}}}
  source.conditions={...defaults,model:'map',banner:2}
  source.mappingConditions={...mappingDefaults,targets:9,intimidate:true}
  source.weights=readWeights({area:20,mappingArea:80,mappingShare:65,dps:100,defence:0,travel:0})
  const lib=decode(encode(source)),plan=lib.plans[0]
  const item=parseItem('物品类别: 手套\n稀有度: 稀有\n测试\n--------\n{ 显式词缀 }\n攻击技能的效果区域提高 15%\n效果区域提高 10%')
  const gear={...plan.gear,手套:lib.items.push(item)-1}
  const outcomes=['boss','mapping'].map(scene=>{
    const c=sceneConditions(lib,scene),o=scenePreferences(lib.weights,scene),combo=plan.combat[scene].combo
    const start=baseline(lib.items,plan,c,undefined,0,undefined,combo,'cycles',lib)
    const result=assessSwap(start,gear)
    const view=p=>measures(p,p.gear,lib.items,start,o)
    const r=rateSwap(start,gear,view(start.before),view(result.after),result,o)
    near(r.scenes.mapping,20)
    near(r.scenes.boss,5)
    near(r.output,14.75)
    near(r.score,r.output)
    const market=tradeTrials(start,'手套',[{item}],o)[0]
    near(market.rating.output,r.output)
    const route=planTree(lib,c,{points:10,targets:[5920],goal:'damage',weights:o,combo}).routes[0]
    near(route.score,route.stage.scenes.mapping*.65+route.stage.scenes.boss*.35)
    return {start,route}
  })
  const [boss,map]=outcomes
  near(boss.start.other.dps,map.start.dps)
  near(map.start.other.dps,boss.start.dps)
  near(map.route.score,boss.route.score)
})
