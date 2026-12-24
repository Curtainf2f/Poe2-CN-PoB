import {test} from 'node:test'
import assert from 'node:assert/strict'
import {allocate,emptyRoute,roles,tree,resolve,nodeText} from '../src/passives.ts'
import {emptyLoadout,grants,readLoadout,skills,link} from '../src/gems.ts'
import {grantedSkills,setWeaponLinks} from '../src/weaponSkills.ts'
import {character} from '../src/character.ts'
import {decode,encode} from '../src/plans.ts'
import {gemRequirements,defaults} from '../src/battleRules.ts'
import {secondaryMetrics} from '../src/passiveMechanics.ts'
import {calculate} from '../src/gearCalculations.ts'
import {ratingDefaults} from '../src/rating.ts'

const mastery='SupportPhysicalMasteryPlayer',clarity='SupportClarityPlayer'
function sample(){
  const route=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),30726,0,0,49529)
  const skills={...emptyLoadout(),level:91,spirit:10}
  const plan={name:'斗场',route,skills,gear:{}}
  const library={plans:[plan],items:[],active:0}
  return {library,plan,profile:()=>character(library)}
}

test('逐职业和选项核对全部授予技能，同一节点重复的授予只显示一次',()=>{
  const found=new Set(),nodes=new Set()
  for(const role of roles)for(const asc of role.asc){
    const r={...emptyRoute(role.id),asc:asc.id}
    for(const {id} of tree.values()){
      const n=resolve(r,id)
      if(n.branch&&n.branch!==asc.branch)continue
      for(const choice of n.options?.map(o=>o.id)??[undefined]){
        const names=new Set(nodeText(n,choice,true).filter(s=>s.startsWith('Grants Skill: ')).map(s=>s.slice(14)))
        if(!names.size)continue
        const rows=grantedSkills({...r,ids:[id],choices:{[id]:choice}},{...emptyLoadout(),level:91})
        assert.deepEqual(rows.map(w=>w.skill.en),[...names])
        for(const w of rows){
          assert.equal(w.level,20,w.skill.name)
          assert.ok(w.skill.name&&w.skill.types.length)
          nodes.add(w.node)
          found.add(w.id)
        }
      }
    }
  }
  assert.equal(nodes.size,73)
  assert.equal(found.size,91)
  assert.deepEqual(found,new Set(grants.keys()))
})

test('成长岁月的辅助跟随选项，跨组三次读取均只计一次，取消天赋不会丢失连接',()=>{
  const {library,plan,profile}=sample()
  const [w]=profile().grantedSkills
  assert.equal(w.skill.name,'斗场之血')
  assert.equal(w.limit,5)
  plan.skills=setWeaponLinks(plan.skills,w,[mastery,clarity])
  const saved=decode(encode(library))
  for(const m of [1,2,3]){
    const p=character(saved,0,m)
    assert.equal(p.loadout.groups.length,0)
    assert.equal(p.grantedSkills[0].effectiveLevel,21)
    assert.equal(p.colors.blue,2)
    assert.equal(p.spirit.used,10)
    assert.ok(p.skillStats.get('魔力再生率%')>0)
    assert.equal(secondaryMetrics(p).find(r=>r.name==='消耗失血时基础生命偷取').value,21)
  }
  plan.route.choices[30726]=52303
  assert.equal(profile().grantedSkills[0].skill.name,'沙丘之沙')
  assert.equal(profile().colors.blue,0)
  assert.equal(profile().spirit.used,0)
  plan.route.choices[30726]=49529
  assert.deepEqual(profile().grantedSkills[0].supports,[mastery,clarity])
  for(const [level,limit] of [[35,2],[36,3],[63,3],[64,4],[89,4],[90,5]]){
    plan.skills.level=level
    assert.equal(profile().grantedSkills[0].limit,limit)
  }
})

test('天赋辅助保存和试算会检查类型、重复、同族和额外精魂',()=>{
  const {library,plan,profile}=sample()
  const [w]=profile().grantedSkills
  const good={id:w.id,supports:[mastery]}
  for(const grantLinks of [[good,good],[{...good,id:'fake'}],[{...good,supports:[mastery,mastery]}],
    [{...good,supports:['SupportRapidAttacksPlayer']}],[{...good,supports:[clarity,'SupportClarityPlayerTwo']}]])
    assert.throws(()=>readLoadout({...plan.skills,grantLinks},true))
  const result=calculate('supports',{library,c:defaults,choice:0,combo:{enabled:false,steps:[]},
    opts:ratingDefaults,mode:1,index:0,weapon:w.key})
  assert.deepEqual(result.candidates.get(mastery).spirit,{from:10,to:10})
  assert.deepEqual(result.candidates.get(clarity).spirit,{from:10,to:0})
  assert.ok(result.candidates.get('SupportClarityPlayerTwo').issues.some(x=>x.includes('精魂不足')))
})

test('巨狼猛扑和凶蛮咆哮按原始等级显示需求，同时列出三个武器组的属性与减需',()=>{
  const {profile}=sample()
  const p=profile()
  p.alternate(3).skillStats.set('装备与技能宝石属性需求降低%',4)
  for(const id of ['WolfPouncePlayer','FerociousRoarMetaPlayer']){
    const g={...link(skills.get(id)),level:18,weaponSet:3}
    const req=gemRequirements(g,p)
    assert.equal(req.level,78)
    assert.deepEqual(req.base,[{name:'力量',value:75},{name:'智慧',value:75}])
    assert.deepEqual(req.sets.map(s=>s.attributes[1].value),[75,75,72])
    assert.equal(req.cast,3)
    assert.equal(gemRequirements({...g,level:16},p).base[1].value,64)
  }
})
