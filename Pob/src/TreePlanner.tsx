import {useMemo,useState} from 'react'
import {SectionLinks} from './SectionLinks'
import {NodeScore,NodeScores} from './NodeScore'
import {campaignBonus} from './campaign'
import {attributePoints} from './attributePoints'
import {ingredients,recipeForPassive} from './anointments'
import {attributeColors,NodeOwners,TreeMap,treeColors} from './TreeMap'
import {TreeRoutes} from './TreeRoutes'
import {passiveLabels} from './passiveConditions'
import {secondaryMetrics} from './passiveMechanics'
import {evaluateTrials,trialLabels} from './passiveTrials'
import {inRefundScope} from './treeRefund'
import {active,attributes,bonuses,changeAsc,changeRole,chooseEffect,counts,kinds,
  node,nodeText,paths,profession,prune,readRoute,refund,resolve,roles,sharedOnly,sharedRule,tree,treeVersion,
  type Mode,type Passive,type Route} from './passives'
import {sceneConditions,type Library} from './plans'
import {withPassives} from './battleRules'
import {weaponLabel,type WeaponSet} from './equipment'
import {combinedTree,editShared,exclusiveRule,occupied,ownerLabel,passiveBudget,pointWarnings,weaponMastery,weaponProblem,projectTree,treeFor,type Trees,type PassiveBudget} from './weaponTrees'
import {aspectOfTheSistersNode} from './passiveRules'
import {character} from './character'
import {jewelNote,jewelIndex,legacyJewel,writeSlot} from './jewelStats'
import {changeJewel,jewelPositions} from './jewels'
import {TreeSocket,socketLabel} from './JewelSockets'
import './tree.css'

const modes=['共享','武器组 Ⅰ','武器组 Ⅱ','武器组 Ⅲ']
const filters=['全部','核心','基石','珠宝','已点亮']
const normalize=(s:string)=>s.toLowerCase().replace(/\s+/g,'')

function PointPanel({points:b,scope,ascView,canAscend,select}:{
  points:PassiveBudget,scope:Mode,ascView:boolean,canAscend:boolean,select:(scope:Mode,asc:boolean)=>void
}){
  function rows(asc:boolean){
    return b.sets.map(s=>{
      const n=s.mode,remaining=asc?b.mastery-s.mastery:s.remaining
      return <button key={n} aria-pressed={ascView===asc&&scope===n} style={{color:treeColors[n]}}
        aria-label={modes[n]+(asc?' 武器专精':' 天赋树')} onClick={()=>select(n,asc)}
        title={asc?'每组免费选择一项武器专精':modes[n]+' 当前可加 '+s.left+' 点，受总点数和武器组额度共同限制'}>
        <b>{weaponLabel(n)}</b>武器组
        <small>已用 {asc?s.mastery:s.used} 点</small>
        <strong>{remaining} <span>({asc?b.mastery:b.weapon})</span></strong>
      </button>
    })
  }
  return <div className="treePoints" aria-label="天赋点分配">
    <button className="pointHeader" aria-pressed={!ascView&&!scope} onClick={()=>select(0,false)}>
      天赋点数 <small>共享 {b.shared} · 已用 {b.total}/{b.ordinary}</small>
      <strong className={b.excess?'loss':''}>{b.ordinary-b.total}</strong>
    </button>
    {rows(false)}
    <button className="pointHeader" disabled={!canAscend} title={canAscend?'查看升华天赋':'请先在顶部选择升华'}
      aria-pressed={ascView&&(!scope||!b.mastery)} onClick={()=>select(0,true)}>
      升华点数 <small>已用 {b.asc}/8</small><strong className={b.asc>8?'loss':''}>{8-b.asc}</strong>
    </button>
    {!!b.mastery&&rows(true)}
  </div>
}

function Results({route,mode,library,locate}:{route:Route,mode:Mode,library:Library,locate:(id:number)=>void}){
  const profile=character(library,library.active,mode||undefined)
  const {totals,extra,inactive,conditional,scaling}=bonuses(profile.effectRoute,mode,profile.hands,profile.colors,library.items)
  const [sample,setSample]=useState('100')
  const projections=evaluateTrials(profile.trials,Math.max(0,Math.min(1e9,Number(sample)||0)),profile)
  const {role}=profession(route)
  const gear=profile.equipment.totals
  const {mods}=campaignBonus(library.plans[library.active].campaign)
  const stats=[gear.strength,gear.dexterity,gear.intelligence]
  const points=attributePoints(route,mode)
  return <div className="nodeSummary">
    <div className="line"><h2>属性小计</h2><small>{modes[mode]}</small></div>
    <div className="triad">{attributes.map((key,i)=>{
      const base=role.attributes[i],bonus=totals.get(key)??0,story=mods[key]??0
      return <div key={key} title={'基础 '+base+'，装备 '+stats[i]+'，天赋 '+bonus+'，剧情 '+story}>
        <small>{key}</small><strong>{base+stats[i]+bonus+story}</strong>
        <small>{base} + {stats[i]} + {bonus} + {story}</small>
      </div>
    })}</div>
    <small>基础 + 装备 + 固定天赋，未套用倍率</small>
    {!!profile.anointments.length&&<div className="otherEffects">
      <h4>装备涂油 · 不消耗天赋点</h4>
      {profile.anointments.map(({slot,id,name,duplicate},i)=>
        <button key={i} disabled={!tree.has(id)} onClick={()=>locate(id)}>
          {slot} · {name}
          <small>{duplicate==='tree'?'本组已点亮，不叠加':duplicate?'重复涂油，不叠加':tree.has(id)?'定位天赋':resolve(route,id).stats.join('，')}</small>
        </button>)}
    </div>}
    {!!points.length&&<small>可切换过路属性点 {points.length} 个 · {attributes.map((name,i)=>name+' '+points.filter(id=>route.choices[id]===i).length).join(' / ')}。市集试穿会按需调整。</small>}
    <details className="otherEffects">
      <summary>武器组 {weaponLabel(profile.loadout.mode)} · 阈值、时长与单次效果</summary>
      <small>含装备、剧情、本组天赋与所选场景的条件。施放惩罚按技能原有惩罚的比例显示，授予的保留技能仅预览。</small>
      {secondaryMetrics(withPassives(profile,sceneConditions(library))).filter(m=>m.value!==0||/保留比例|充能$/.test(m.name))
        .map(m=><div key={m.name} className="bonus">{m.name}<strong>{m.value}{m.unit}</strong></div>)}
    </details>
    {!!inactive.length&&<details className="otherEffects">
      <summary>当前武器不满足条件 · {inactive.length} 条</summary>
      {inactive.map((e,i)=><button key={i} disabled={!tree.has(e.id)} onClick={()=>locate(e.id)}>{resolve(route,e.id).name}<small>{e.line}</small></button>)}
    </details>}
    {!!projections.length&&<details className="otherEffects">
      <summary>武器组 {weaponLabel(profile.loadout.mode)} · 独立试算 {projections.length} 项</summary>
      <small>按词条条件全部满足试算，同名同条件合并。按各项提示输入原始属性、耗时、等级或事件次数。试算值不会直接加入评分。已接入战斗的效果由实际条件另算。</small>
      <label>试算基数 <input type="number" min="0" max="1000000000" value={sample} onChange={e=>setSample(e.target.value)}/></label>
      {projections.map(row=><div key={row.key}>
        {row.entries.map((t,i)=><button key={i} disabled={!tree.has(t.id)} onClick={()=>locate(t.id)}>{resolve(profile.route,t.id).name}<small>{t.line}</small></button>)}
        <small>{trialLabels[row.kind]} · {row.summary}</small>
      </div>)}
    </details>}
    <h4>天赋加成</h4>
    {!totals.size&&<small>暂无可直接相加的属性</small>}
    {[...totals].map(([key,n])=><div className="bonus" key={key}>
      {key.replace(/%$/,'')}<strong>{n>0?'+':''}{n}{key.endsWith('%')?'%':''}</strong>
    </div>)}
    {scaling.map((e,i)=><small key={i}>{e.stat.replace(/%$/,'')} · 每 {e.step} 点{e.source}提高 {e.value}%{e.cap?'，上限 '+e.cap+'%':''}，见角色面板</small>)}
    {!!conditional.length&&<details className="otherEffects">
      <summary>战斗设置中的天赋条件 · {conditional.length} 条</summary>
      {conditional.map((e,i)=><button key={i} disabled={!tree.has(e.id)} onClick={()=>locate(e.id)}>{e.name}
        <small>{passiveLabels[e.key]} · {e.stat}</small></button>)}
    </details>}
    {!!extra.length&&<details className="otherEffects">
      <summary>含未计入效果的节点 · {extra.length}</summary>
      {extra.map(e=><button key={e.id} disabled={!tree.has(e.id)} onClick={()=>locate(e.id)}>{resolve(route,e.id).name}
        <small>{e.lines.join('，')}</small></button>)}
    </details>}
  </div>
}

export function TreePlanner({library:original,update,initialNode,saveCopy,switchSet,query,setQuery,addJewel}:{
  addJewel:()=>void,
  query:string,setQuery:(value:string)=>void,
  library:Library,update:(trees:Trees)=>void,initialNode?:number,saveCopy:(next:Library)=>void,switchSet:(mode:WeaponSet)=>void
}){
  const source=original.plans[original.active],selectedSet=source.skills?.mode??1
  // Saving a ranking filter changes plan.preferences. Rebuilding the split
  // routes here would invalidate every cached score on legacy single trees.
  const combined=useMemo(()=>combinedTree(source),[source.route,source.route2,source.route3])
  const {trees,sets}=combined
  const points=passiveBudget(source,combined)
  const [shared,setShared]=useState(true)
  const library=useMemo(()=>({...original,plans:original.plans.map((p,i)=>i===original.active?{...p,...trees}:p)}),[original,trees])
  const currentSet=treeFor(trees,selectedSet)
  const {role,asc}=profession(currentSet)
  const [branch,setBranch]=useState(!!(initialNode&&node(initialNode).branch===asc?.branch&&asc))
  const ascView=branch&&!!asc
  const common=shared&&!ascView
  const weapon=!shared&&!ascView
  const r=common?combined.shared:currentSet
  const start=ascView?asc.start:role.start
  const mode:Mode=0
  const [filter,setFilter]=useState('全部')
  const [limit,more]=useState(40)
  const [picked,pick]=useState<number|undefined>(initialNode)
  const [attr,attribute]=useState(0)
  const [option,setOption]=useState<number>()
  const [focus,center]=useState({id:initialNode??0})
  const [past,undo]=useState<Trees[]>([])
  const [future,redo]=useState<Trees[]>([])
  const [warning,warn]=useState('')
  const [panel,tab]=useState<'detail'|'summary'>('detail')
  const [planning,planRoutes]=useState<''|'add'|'rank'|'refund'>('')
  const removing=planning==='refund'
  const amount=counts(currentSet)
  const selected=new Set(r.ids)
  const map=useMemo(()=>paths(r,mode,ascView,weapon?n=>!occupied(combined,selectedSet,n.id):undefined,weapon),
    [r,mode,ascView,weapon,combined,selectedSet])
  const nodes=useMemo(()=>[...tree.values()].filter(n=>
    n.branch===(ascView?asc.branch:undefined)&&(!n.variant||r.choices[n.variant[0]]===n.variant[1])
  ).map(n=>resolve(r,n.id)),[r,ascView,asc])
  const search=normalize(query)
  const results=useMemo(()=>{
    const list=nodes.filter(n=>{
      if(n.kind==='start') return false
      if(removing&&(!r.ids.includes(n.id)||!inRefundScope(r,n.id,ascView?0:mode,ascView)))return false
      if(filter==='已点亮'&&!combined.owners.has(n.id)) return false
      if(filter!=='全部'&&filter!=='已点亮'&&filter!==kinds[n.kind])return false
      if(!search) return removing||filter!=='全部'||n.kind==='notable'||n.kind==='key'
      return normalize([n.name,n.en,node(n.id).name,node(n.id).en,recipeForPassive.get(n.id)?.name,...n.stats,...n.englishStats??[],kinds[n.kind],jewelNote(r.jewels[n.id]),
        n.kind==='socket'?library.items[jewelIndex(r.jewels[n.id])!]?.raw??'':'',
        ...(n.options??[]).flatMap(o=>o.stats),String(n.id)].join(' ')).includes(search)
    })
    const rank=(n:Passive)=>search?([String(n.id),n.name,n.en,node(n.id).name,node(n.id).en].some(s=>normalize(s)===search)?0:normalize(n.name).includes(search)?1:2):0
    const priority=(n:Passive)=>filter==='珠宝'&&jewelIndex(r.jewels[n.id])!=null?0:1
    return list.sort((a,b)=>rank(a)-rank(b)||priority(a)-priority(b)||(map.distance.get(a.id)??9999)-(map.distance.get(b.id)??9999)||a.id-b.id)
  },[nodes,filter,search,map,r,removing,mode,ascView,combined,library.items])
  const hits=useMemo(()=>new Set(search||filter!=='全部'&&filter!=='已点亮'?results.map(n=>n.id):[]),[results,filter,search])
  const current=nodes.find(n=>n.id===picked)??resolve(r,start)
  const id=current.id,lit=selected.has(id),trail=map.to(id)
  const recipe=recipeForPassive.get(id)
  const note=jewelNote(r.jewels[id]),jewel=jewelIndex(r.jewels[id])
  const promote=common&&!lit&&combined.owners.has(id)
  const isRoot=current.kind==='start'
  const cost=map.distance.get(id)
  const afterRefund=lit?refund(r,id):null
  const blocked=weapon&&(sharedOnly(current)?sharedRule:occupied(combined,selectedSet,id)?
    ownerLabel(combined,id)+' 已点亮。'+exclusiveRule:
    afterRefund&&weaponProblem(projectTree(trees,selectedSet,afterRefund),combined,selectedSet)?.message)
  const removed=afterRefund?r.ids.filter(i=>!afterRefund.ids.includes(i)):[]
  const listed=trail.length?trail:lit?removed:r.ids.filter(k=>!!node(k).branch===ascView)
  const intermediate=trail.filter(i=>resolve(r,i).options&&i!==id)
  const attributeCount=trail.filter(i=>node(i).kind==='attribute').length
  function scope(value:Mode,toAsc:boolean){
    if(toAsc&&!asc)return
    warn('')
    setShared(!value)
    if(value)switchSet(value)
    setOption(undefined)
    if(ascView!==toAsc)resetUI(toAsc)
  }
  function select(id:number,move=false){
    warn('');pick(id);setOption(undefined);tab('detail')
    if(move)center({id})
  }
  function locate(id:number){
    if(node(id).branch&&!asc)return
    setBranch(!!node(id).branch);select(id,true)
  }
  function resetUI(asc=false){
    warn('')
    pick(undefined);center({id:0});setQuery('');setFilter('全部');setOption(undefined)
    more(40);setBranch(asc);tab('detail')
  }
  function commit(next:Route,global=false){
    const result=common&&!global?editShared(combined,next):projectTree(trees,selectedSet,next)
    const error=weaponProblem(result,combined,weapon?selectedSet:undefined)
    if(error){warn(error.message);return}
    warn('')
    if(common&&!global&&next.ids.length<r.ids.length){
      const dropped=sets.reduce((sum,n)=>sum+treeFor(trees,n).ids.filter(k=>
        combined.owners.get(k)?.[0]!==0&&!treeFor(result,n).ids.includes(k)).length,0)
      if(dropped&&!window.confirm('退回共享路线还会使各组共 '+dropped+' 个专属节点断开并退回，继续吗？'))return
    }
    applyTrees(result)
    return true
  }
  function applyTrees(result:Trees){
    undo([...past.slice(-49),trees]);redo([]);update(result)
  }
  function history(back:boolean){
    const from=back?past:future
    if(!from.length)return
    const next=from.at(-1)!
    undo(back?past.slice(0,-1):[...past,trees])
    redo(back?[...future,trees]:future.slice(0,-1))
    // Plan updates merge fields. Explicitly clear a tree created by the undone edit.
    update({...next,route3:next.route3});resetUI(ascView&&!!next.route?.asc)
  }
  function changeClass(value:string){
    if(sets.some(n=>treeFor(trees,n).ids.length)&&!window.confirm('切换职业会清空各组天赋树，保留装备。可撤销。'))return
    if(commit(changeRole(currentSet,value),true))resetUI()
  }
  function ascend(value:string){
    const next=changeAsc(currentSet,value)
    if(next.ids.length<currentSet.ids.length&&!window.confirm('切换升华将移除 '+(currentSet.ids.length-next.ids.length)+' 个相关节点。可撤销。'))return
    if(commit(next,true))resetUI(!!value)
  }
  function choose(value:number){
    if(!lit){setOption(value);return}
    const next=chooseEffect(r,id,value)
    if(next.ids.length<r.ids.length&&!window.confirm('更换选项会移除依赖原选项的节点，继续吗？'))return
    commit(next)
  }
  function toggle(){
    if(blocked)return
    if(afterRefund)commit(afterRefund)
    else if(trail.length)commit(map.extend(id,attr,option))
  }
  function clear(){
    const kept=prune({...r,ids:r.ids.filter(k=>!!node(k).branch!==ascView||!ascView&&!common&&combined.owners.get(k)?.[0]===0)})
    if(window.confirm('清空'+(ascView?'各组共用的升华':common?'共享天赋':modes[selectedSet]+' 的专属天赋')+'路线？将移除 '+(r.ids.length-kept.ids.length)+' 个节点，可撤销。')){
      if(commit(kept))resetUI(ascView)
    }
  }
  const need=current.requires?.filter(k=>!selected.has(k)||!active(r,k,mode))??[]
  const locked=need.length?'需先点亮 '+need.map(k=>resolve(r,k).name).join('、'):
    current.parent?'同一组选项只能选择一个，请先退回其他选项。':'当前路径受前置节点或武器组限制。'
  const finder=(focused:number,chooseNode:(id:number)=>void,keep:number[]=[])=>(
      <section className="finder">
        <div className="finderTop">
          <div className="segments">
            <button aria-pressed={!ascView} onClick={()=>resetUI()}>普通天赋</button>
            <button disabled={!asc||planning==='rank'} title={planning==='rank'?'核心点规划仅比较普通天赋':asc?'查看当前升华':'先在顶部选择升华'} aria-pressed={ascView} onClick={()=>resetUI(true)}>升华天赋</button>
          </div>
          <input type="search" aria-label="搜索天赋" placeholder="名称、效果、英文或编号" value={query}
            onChange={e=>{setQuery(e.target.value);more(40)}}
            onKeyDown={e=>{if(e.key==='Enter'&&results.length)chooseNode(results[0].id)}}/>
          <div className="kindFilter">{filters.filter(f=>!removing||f!=='已点亮').map(f=><button key={f} aria-pressed={filter===f}
            onClick={()=>{setFilter(f);more(40)}}>{f}</button>)}</div>
          {removing?<div className="line"><small>已点亮 · {results.length}</small><small>点击切换保留</small></div>:
            <div className="line"><small>{!search&&filter==='全部'?'附近核心与基石':'匹配节点'} · {results.length}</small><small>评分变化 · 点数</small></div>}
        </div>
        <div className="treeResults" key={filter+query+start}>
          {results.slice(0,limit).map(n=><button key={n.id} data-node={n.id} aria-pressed={removing?keep.includes(n.id):n.id===focused} onClick={()=>chooseNode(n.id)}>
            <i className={'marker '+n.kind}/>
            <div>{n.name}{(removing||n.kind==='socket')&&' #'+n.id}{search&&node(n.id).name!==n.name&&normalize(node(n.id).name).includes(search)&&<small>原名 · {node(n.id).name}</small>}<small className="nodeText">{n.kind==='socket'?socketLabel(r,n.id,library.items)||'未点亮':nodeText(n,r.choices[n.id]).join(' · ')||kinds[n.kind]}</small><NodeScore id={n.id} compact/></div>
            {combined.owners.has(n.id)&&!removing?<span title={ownerLabel(combined,n.id)}>{combined.owners.get(n.id)!.map(m=>
              <b key={m} style={{color:treeColors[m]}}>{m?weaponLabel(m):'✓'}</b>)}</span>:
              <span>{removing?(keep.includes(n.id)?'已保留':'保留'):map.distance.has(n.id)?'+'+map.distance.get(n.id):'锁'}</span>}
          </button>)}
          {results.length>limit&&<button className="more" onClick={()=>more(limit+60)}>显示更多</button>}
          {!results.length&&<div className="quiet">当前树与筛选条件下没有匹配节点</div>}
        </div>
      </section>
  )
  function switchPlan(next:typeof planning){
    if(next==='refund'||removing){setQuery('');setFilter('全部');more(40)}
    if(next==='rank'&&ascView)resetUI()
    planRoutes(next)
  }
  const switcher=<div className="segments treeSwitch">
    <button aria-pressed={!planning} onClick={()=>switchPlan('')}>手动加点</button>
    <button aria-pressed={planning==='add'} onClick={()=>switchPlan('add')}>路线规划</button>
    <button aria-pressed={planning==='rank'} onClick={()=>switchPlan('rank')}>核心点规划</button>
    <button aria-pressed={removing} onClick={()=>switchPlan('refund')}>退点规划</button>
  </div>
  if(planning)return <NodeScores library={library} combined={combined} shared={common} attr={attr} picked={picked} option={option}><TreeRoutes key={r.role+'-'+r.asc+'-'+start+planning} action={planning} library={library} r={r} mode={ascView?0:mode} combined={combined} shared={common}
    start={start} nodes={nodes} distance={map.distance} hits={hits} finder={finder}
    switcher={switcher} initial={planning==='add'&&trail.length?id:undefined} attr={attr} option={option}
    save={next=>saveCopy({...next,plans:[...original.plans,next.plans[next.active]]})}/></NodeScores>
  return <NodeScores library={library} combined={combined} shared={common} attr={attr} picked={picked} option={option}>
    <section className="treeControls">
      {switcher}
      <label>职业<select value={r.role} onChange={e=>changeClass(e.target.value)}>
        {roles.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <label>升华<select value={r.asc} onChange={e=>ascend(e.target.value)}>
        <option value="">未选择</option>
        {role.asc.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
      <div className="pointScale">
        <label>普通已用 <strong className={points.excess?'loss':''}>{points.total} / {points.ordinary}</strong></label>
        <small>{source.skills?'升级 '+points.levelPoints:'等级未设'} + <a href="#campaign">剧情奖励 {points.story.total}</a> + 升华 {points.granted}</small>
        <label title="已镶嵌 / 已点亮">珠宝孔 <strong>{jewelPositions(currentSet).size} / {amount.sockets}</strong></label>
      </div>
      <div className="history">
        <button disabled={!past.length} onClick={()=>history(true)}>撤销</button>
        <button disabled={!future.length} onClick={()=>history(false)}>重做</button>
        <button disabled={!r.ids.some(i=>!!node(i).branch===ascView&&(ascView||common||combined.owners.get(i)?.[0]!==0))} onClick={clear}>清空{ascView?'升华':common?'共享':'专属'}</button>
      </div>
    </section>
    <SectionLinks sections={[['查找天赋','.finder'],['天赋图','.treeMap'],['节点详情','.inspector']]}/>
    <div className="planner">
      {finder(id,locate)}
      <TreeMap combined={combined} shared={common} route={r} items={library.items} mode={mode} nodes={nodes} start={start} selected={id} hits={hits} trail={trail}
        focus={focus} distance={map.distance} trailAttribute={attr} select={i=>select(i)}/>
      <section className="inspector">
        <div className="allocation">
          <PointPanel points={points} scope={shared?0:selectedSet} ascView={ascView} canAscend={!!asc} select={scope}/>
          <small>{ascView?'升华共用'+(points.mastery?' · '+modes[selectedSet]+' 专精':''):common?'正在分配共享天赋':('正在为'+modes[selectedSet]+' 加点')} · 剩余（上限）</small>
          {(points.over||points.conflicts.length>0)&&<em>{pointWarnings(points).join('，')}
            {points.over&&<> · <a href="#campaign">核对剧情奖励</a></>}</em>}
          {warning&&<em role="alert">{warning}</em>}
          {sets.length===3&&source.route2&&!source.route3&&<small>Ⅲ 组未单独保存，仅继承共享路线。</small>}
          <input className="mapSearch" type="search" aria-label="展开地图搜索天赋" value={query}
            placeholder="搜索天赋，按回车定位" onChange={e=>{setFilter('全部');setQuery(e.target.value)}}
            onKeyDown={e=>{if(e.key==='Enter'&&results.length)locate(results[0].id)}}/>
          {!ascView&&!common&&sets.filter(n=>n!==selectedSet).map(otherSet=><button key={otherSet} onClick={()=>{
            const other=treeFor(trees,otherSet)
            if(other.ids.some(k=>occupied(combined,selectedSet,k))){warn(exclusiveRule);return}
            if(amount.total&&!window.confirm('用'+modes[otherSet]+' 的普通天赋覆盖'+modes[selectedSet]+'？可撤销。'))return
            const ids=[...other.ids.filter(k=>!weaponMastery(k)),...r.ids.filter(weaponMastery)]
            if(commit(readRoute({...other,ids})))resetUI()
          }}>从{modes[otherSet]}复制天赋</button>)}
        </div>
        <div className="inspectorTabs">
          <button aria-pressed={panel==='detail'} onClick={()=>tab('detail')}>节点详情</button>
          <button aria-pressed={panel==='summary'} onClick={()=>tab('summary')}>属性汇总</button>
        </div>
        {panel==='summary'?<Results route={currentSet} mode={selectedSet} library={library} locate={locate}/>:<>
          <div className="nodeTitle">
            <small>{kinds[current.kind]}　#{id}</small>
            <NodeOwners map={combined} id={id}/>
            <h3>{current.name}</h3><small>{current.en}</small>
          </div>
          <div className="nodeActions">
            {isRoot?<div className="guide">
              {id===start?'从搜索结果或图中选择一个节点，预览新增路线。':'其他职业的起点不能作为途经节点。'}
              <small>拖动画布平移，滚轮缩放。「路线」可以查看整条规划路径。</small>
            </div>:<>
              {nodeText(current,r.choices[id]??option??current.options?.[0].id).map((text,i)=><div className="effect" key={i}>{text}</div>)}
              {recipe&&<small>涂油{recipe.name!==current.name?'「'+recipe.name+'」':''} · {ingredients(recipe.id)}</small>}
              {current.options&&<label>节点选项
                <select aria-label="节点选项" value={r.choices[id]??option??current.options[0].id} onChange={e=>choose(+e.target.value)}>
                  {current.options.map((o,i)=><option key={o.id} value={o.id}>{i+1} · {o.stats.join('，')}</option>)}
                </select></label>}
              {current.kind==='socket'&&(lit?<><TreeSocket key={id} id={id} route={r} items={library.items} add={addJewel}
                change={(hole,item)=>{warn('');applyTrees(changeJewel(trees,library.items,hole,item))}}/>
                {common&&<label>珠宝备注 · 不计入属性
                  <input key={id+':'+note} aria-label="珠宝备注" maxLength={120} defaultValue={note} placeholder="填写计划词缀"
                    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{
                      const text=e.currentTarget.value.trim()
                      if(text===note)return
                      if(legacyJewel(text)){warn('请在装备库粘贴「计入珠宝」原文，再选择孔位镶嵌。');return}
                      const jewels={...r.jewels}
                      writeSlot(jewels,id,jewel,text)
                      commit({...r,jewels})
                    }}/></label>}
              </>:<small>点亮共享珠宝孔后，可从装备库镶嵌珠宝。</small>)}
              {(!!attributeCount||lit&&current.kind==='attribute')&&<>
                <small>{lit?'此节点的属性':'沿途 '+attributeCount+' 个属性节点，每个 +5'}</small>
                <div className="segments">{attributes.map((key,i)=><button key={key} aria-pressed={(lit?r.choices[id]:attr)===i}
                  onClick={()=>lit?choose(i):attribute(i)}><i className="attrDot" style={{background:attributeColors[i]}}/>{key}</button>)}</div>
              </>}
              {weaponMastery(id)&&<em>多面大师让每个武器组免费选择一项武器专精，不消耗升华点。</em>}
              {id===aspectOfTheSistersNode&&<small>先点齐三个元素大点，再点姐妹之相。保留一个入口和三个大点后，可退回另两边的过路点。</small>}
              {current.specialCost&&<em>此节点的特殊点数规则待核对，暂按 1 点计。</em>}
              {!!intermediate.length&&<small>沿途的多选节点默认采用第一项，点亮后可逐个调整。</small>}
              <NodeScore id={id} detail/>
              {blocked?<><em>{blocked}</em>
                <button className="nodeApply" onClick={()=>scope(0,false)}>切换到共享天赋</button></>:
              !lit&&cost===undefined?<em>{locked}</em>:<>
                {lit&&removed.length>1&&<em>将一并退回 {removed.length-1} 个依赖节点</em>}
                <button className={lit?'nodeApply loss':'nodeApply primary'} onClick={toggle}>
                  {lit?'退回 '+removed.length+' 个节点':(promote?'转为共享 · 路线共 ':'点亮路线 · +')+cost+' 点'}</button>
              {!!trail.length&&<button className="nodeApply" onClick={()=>switchPlan('add')}>规划此路线</button>}
              </>}
              <small className="nodeOrigin">{current.kind==='socket'||current.kind==='attribute'?'通用节点':current.cn?'PoE2DB 简中':current.fallback?'英文参考译文 · 待核对':'繁中转简 · 译名待核对'}</small>
              {!!current.englishStats?.length&&<details key={id} className="originalEffects"><summary>英文效果</summary>
                {nodeText(current,r.choices[id]??option??current.options?.[0].id,true).map((s,i)=><div key={i}>{s}</div>)}
              </details>}
              {need.map(k=><button className="prereq" key={k} onClick={()=>locate(k)}>定位 · {resolve(r,k).name}</button>)}
            </>}
          </div>
          <div className="routeList">
            <h4>{trail.length?'预览路线':lit?'将退回':'本树已点亮'} · {listed.length}</h4>
            {listed.map((k,i)=><button key={k} onClick={()=>locate(k)}>
              <span>{i+1}</span>{resolve(r,k).name}{node(k).kind==='attribute'?' · '+attributes[r.choices[k]??attr]:''}
              <small>{node(k).branch?'升华':kinds[node(k).kind]}</small>
            </button>)}
            {!r.ids.length&&!trail.length&&<small>天赋路线将跟随当前方案保存。</small>}
          </div>
        </>}
      </section>
    </div>
    <details className="treeNotes"><summary>数据范围与点数说明 · 天赋树 {treeVersion} · {tree.size.toLocaleString()} 个节点（含起点）</summary>
      <div>普通点数为角色等级减一，加剧情已领点数和升华赠点。武器组上限含升华转换的 {points.converted} 点。总占用为共享点加专属点最多的一组。超额只提示，未设等级按 1 级估算。</div>
      <div>点击「天赋点数」编辑金色共享路线。选择武器组只改该组，各组都点了相同选项且从共享路线可达时会自动合并。括号前为该组剩余额度，实际加点还受普通点数限制。升华按 8 点上限规划，免费专精独立计算。</div>
      <div>{sharedRule}属性点可按组分配。共享视图中已点亮的专属节点按所属武器组显示退回后的评分变化。</div>
      <div>节点与职业差异取自社区 PoB 和 PoE2DB 的 1.0 数据。特殊费用以国服为准。已镶嵌珠宝的已识别词条由各武器组共享，退回珠宝孔后珠宝保留在装备库。汇总按当前武器组显示。</div>
      <a href="https://poe2db.tw/cn/passive-skill-tree/" target="_blank" rel="noreferrer">天赋数据</a>
      <a href="https://poe2db.tw/cn/Ascendancy_class" target="_blank" rel="noreferrer">升华数据</a>
    </details>
  </NodeScores>
}
