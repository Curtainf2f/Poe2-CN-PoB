import {useContext,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Scenario} from './BattlePanel'
import {round} from './character'
import {attributes,node,profession,resolve,type Mode,type Passive,type Route} from './passives'
import type {Library} from './plans'
import {RatingSummary,SceneGains,useRating} from './GlobalRating'
import {TreeMap} from './TreeMap'
import {clusterDefaults,maxTrials} from './treeClusters'
import {inRefundScope,maxCombinations} from './treeRefund'
import {useTreeCalculation} from './useGearCalculation'
import {routeLimit,maxRouteLimit,copyTreePlan,treeBudget,previewStep,treeGoals,type TreeCandidate,type TreeRequest,type TreeResult} from './treePlanning'
import './treeRoutes.css'

const goals={...treeGoals,manual:'指定节点'}
const groups=['共享','武器组 Ⅰ','武器组 Ⅱ','武器组 Ⅲ']
const signed=(n:number)=> (n>0?'+':'')+round(n)
const pct=(n?:number|null)=>n==null?'—':signed(n)+'%'
const tone=(n?:number|null)=>!n?'':n>0?'gain':'loss'
const gaps=(values:Record<string,number>)=>attributes.filter(k=>values[k]).map(k=>k.slice(0,1)+values[k]).join(' ')||'无'
type Outcome=TreeCandidate['stage']
const gain=(n:number|null,goal:TreeResult['goal'])=>goal==='requirements'&&n!=null?signed(n):pct(n)
const stepName=(s:TreeCandidate['steps'][number])=>node(s.id).kind==='attribute'?attributes[s.choice]:s.name
const clusterNames=(c:TreeCandidate)=>c.cluster!.milestones.map(m=>c.steps[m.step-1].name)

function Gains({result,view}:{result:TreeResult,view:Outcome}){
  const {rows,damage,defence,travel,bonuses,omitted,issues,notes}=view
  const {dpsLabel}=useContext(Scenario)
  const {goal,weights:w}=result
  const removing=result.action==='refund'
  const movement=[['步行',w.walk,travel.walk],['攻击位移',w.dash,travel.dash],['传送',w.blink,travel.blink]] as const
  return <div className="stepGains">
    <h4>{removing?'累计变化':'累计收益'} <small>{removing?'已退回':'已投入'} {view.cost} 点 · 相对原方案</small></h4>
    <div className="bonus">{goal==='requirements'?'属性缺口缩减':goals[goal]}
      <span className={tone(view.score)}>{gain(view.score,goal)}　每点 {gain(view.perPoint,goal)}</span></div>
    <SceneGains values={view.scenes}/>
    {view.output!=null&&<div className="bonus">综合输出收益<span className={tone(view.output)}>{pct(view.output)}</span></div>}
    {damage&&<div className="bonus">技能范围 · {w.area}%<span className={tone(damage.area.percent)}>{pct(damage.area.percent)}</span></div>}
    {damage&&<div className="bonus">{dpsLabel} · {100-w.area}%<span>{round(damage.from)} → {damage.to==null?'—':round(damage.to)}
      <span className={tone(damage.percent)}>　{pct(damage.percent)}</span></span></div>}
    <div className="bonus" title={'平均承伤 '+(100-w.oneShot)+'%，最弱一击线 '+w.oneShot+'%'}>综合生存
      <span className={tone(defence.gain)}>{pct(defence.gain)}</span></div>
    <small>平均承伤 {pct(defence.mean)} · 最弱一击线 {pct(defence.limit)}</small>
    <div className="bonus">跑图<span className={tone(travel.gain)}>{pct(travel.gain)}</span></div>
    <small>{movement.filter(([,weight])=>weight)
      .map(([name,weight,value])=>name+'（权重 '+weight+'）'+pct(value)).join(' · ')||'未分配跑图权重'}</small>
    {(Object.values(result.gaps).some(Boolean)||Object.values(view.gaps).some(Boolean))&&<div className="bonus">装备缺口<span>{gaps(result.gaps)} → {gaps(view.gaps)}</span></div>}
    {rows.map(r=><div key={r.name} className="bonus">{r.name}
      <span>{r.from}{r.unit} → {r.to}{r.unit}　<span className={tone(r.delta)}>{signed(r.delta)}{r.unit}</span></span></div>)}
    {!!Object.keys(bonuses).length&&<div className="addedStats">
      <small>{removing?'天赋加成变化':'新增天赋加成'}</small>
      {Object.entries(bonuses).map(([k,n])=><span key={k}>{k.replace(/%$/,'')} {signed(n)}{k.endsWith('%')?'%':''}</span>)}
    </div>}
    {issues.map((s,i)=><em key={i}>{s}</em>)}
    {!!omitted.length&&<div className="routeWarnings"><em>未计入效果 · {omitted.length}</em>
      {omitted.map((s,i)=><small key={i}>{s}</small>)}</div>}
    {!!notes.length&&<details><summary>计算说明 · {notes.length}</summary>
      {notes.map((s,i)=><small key={i}>{s}</small>)}</details>}
  </div>
}

function Compare({result,active,choose,remove,offset,total,limit}:{
  offset:number,total:number,limit:number,
  result:TreeResult,active?:TreeCandidate,choose:(id:number,step?:number)=>void,remove?:(id:number)=>void
}){
  const clustering=result.action==='cluster'
  const [complete,show]=useState(clustering)
  const rankByNotables=clustering&&complete&&result.sort==='notables'
  const removing=result.action==='refund'
  const [expanded,expand]=useState(false)
  const count=result.routes.length
  const paged=total>limit
  const table=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const el=table.current
    const row=el?.querySelector<HTMLElement>('[data-route][aria-pressed=true]')
    if(!el||!row)return
    const top=row.getBoundingClientRect().top-el.getBoundingClientRect().top
    const header=el.firstElementChild?.getBoundingClientRect().height??0
    if(top<header)el.scrollTop+=top-header
    else if(top+row.offsetHeight>el.clientHeight)el.scrollTop+=top+row.offsetHeight-el.clientHeight
  },[active])
  return <section className={'pathComparison'+(expanded?' expanded':'')}>
    <div className="line"><h2>{removing?'退点对比':clustering?'大点组合':'路线对比'}{count>0&&` · ${paged?`${offset+1}–${offset+count} / `:''}${total} 条`}</h2>
      {paged&&<div className="segments">
        <button disabled={!offset} onClick={()=>choose(offset-limit+1)}>上一页</button>
        <button disabled={offset+count>=total} onClick={()=>choose(offset+count+1)}>下一页</button>
      </div>}{count>5&&<button className="expandRoutes" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'收起列表':'展开列表'}</button>}
      {removing?result.routes.length>0&&result.search&&result.search.compared>0&&<small>已比较 {result.search.compared} 种组合 · {result.search.bounded?'有限搜索':'全部组合'}</small>:<div className="segments">
        <button aria-pressed={!complete} onClick={()=>show(false)}>本阶段</button>
        <button aria-pressed={complete} onClick={()=>show(true)}>完整路线</button>
      </div>}
    </div>
    {result.routes.length?<div className="pathTable" ref={table}>
      <div className="pathRow"><span>{removing?'退回天赋':clustering?'大点顺序':'目标天赋'}</span><span title={removing?'实际退回点数':'本阶段投入 / 完整路线所需点数'}>点数</span>
        <span>{result.goal==='requirements'?'补缺':removing?'总变化':'总收益'}</span>
        <span title={rankByNotables?'各目标大点带来的评分增量之和 ÷ 总点数':undefined}>{rankByNotables?'大点效率':removing?'每点变化':'每点收益'}</span>
        <span>输出</span><span>生存</span><span>跑图</span><span>{clustering?'已达':'生命'}</span>
        <span>{clustering?rankByNotables?'每点收益':'全程效率':'装备缺口'}</span></div>
      {result.routes.map((candidate,index)=>{
        const {id,name,stage,full,steps,cost,shortfall,cluster}=candidate
        const data=complete?full:stage
        const life=data.rows.find(r=>r.name==='生命上限')?.delta??0
        const output=data.output,def=data.defence.gain
        const perPoint=rankByNotables?cluster!.efficiency:data.perPoint
        const key=removing||clustering?offset+index+1:id
        const names=cluster?clusterNames(candidate).join(' → '):removing?steps.map(s=>stepName(s)+' #'+s.id).join(' → '):name+' #'+id
        return <div className="pathEntry" key={key}>
          <button className="pathRow" data-route={key} aria-pressed={active===candidate} onClick={()=>choose(key,complete?steps.length:undefined)}
            title={names+' · '+candidate.reason}>
            <span>{cluster?<>{key} · {names}</>:removing?<>{key} · {steps.map(stepName).join('、')}</>:<>{name} <small>#{id}</small></>}</span>
            <span>{!complete&&shortfall?<em>{stage.cost}/{cost}</em>:cost||'免费'}</span>
            <span className={tone(data.score)}>{gain(data.score,result.goal)}</span>
            <span className={tone(perPoint)}>{gain(perPoint,result.goal)}</span>
            <span data-axis="输出" className={tone(output)}>{pct(output)}</span>
            <span data-axis="生存" className={tone(def)}>{pct(def)}</span>
            <span data-axis="跑图" className={tone(data.travel.gain)}>{pct(data.travel.gain)}</span>
            {cluster?<><span>{cluster.milestones.filter(m=>m.step<=data.cost).length}/{cluster.milestones.length}</span>
              <span title={rankByNotables?'全程每点收益':'完整路线的大点效率'}>{pct(rankByNotables?data.perPoint:cluster.efficiency)}</span></>:<>
              <span className={tone(life)}>{signed(life)}</span>
              <span>{result.checkGear?gaps(data.gaps):'—'}</span></>}
          </button>
          {remove&&<button aria-label={'移除路线 '+name} onClick={()=>remove(id)}>×</button>}
        </div>
      })}
    </div>:<div className="pathEmpty">{clustering?'没有符合条件的大点组合。':removing?'没有可比较的退点组合，请检查点数、范围和规划目标。':'点击左侧结果或图上的节点加入对比，也可在上方选择推荐目标。'}</div>}
  </section>
}

type Props={
  action:NonNullable<TreeRequest['action']>,
  library:Library,r:Route,mode:Mode,start:number,nodes:Passive[],
  distance:Map<number,number>,hits:Set<number>,initial?:number,attr:number,option?:number,
  finder:(focused:number,chooseNode:(id:number)=>void,keep?:number[])=>ReactNode,switcher:ReactNode,save:(next:Library)=>void
}
export function TreeRoutes({action,library,r,mode,start,nodes,distance,hits,initial,attr,option,finder,switcher,save}:Props){
  const scenario=useContext(Scenario)
  const {c,group,choice,combo,dpsLabel}=scenario
  const {opts:weights}=useRating()
  const {role,asc}=profession(r),ascendancy=!!node(start).branch
  const removing=action==='refund',clustering=action==='cluster'
  const [limit,setLimit]=useState(routeLimit)
  const [disjoint,restrict]=useState(false)
  const [budget,edit]=useState(removing?'1':ascendancy?'2':'5')
  const [horizon,setHorizon]=useState(String(clusterDefaults.horizon))
  const [spacing,setSpacing]=useState(clusterDefaults.spacing)
  const [core,setCore]=useState<number>()
  const [pickCore,setPickCore]=useState(false)
  const [preferCore,setPreferCore]=useState(false)
  const [keep,setKeep]=useState<number[]>([])
  const [goal,setGoal]=useState<keyof typeof goals>(initial?'manual':'weighted')
  const [sort,setSort]=useState<TreeRequest['sort']>()
  const [targets,setTargets]=useState(initial?[initial]:[])
  const [attribute,setAttr]=useState<TreeRequest['attr']>(attr?attr as 1|2:undefined)
  const [choices,setChoices]=useState<Record<number,number>>(initial&&option!=null?{[initial]:option}:{})
  const [picked,pick]=useState(initial)
  const [position,seek]=useState<number>()
  const [warning,warn]=useState('')
  const manual=goal==='manual'
  const allowCore=!manual&&!removing&&!ascendancy
  const min=removing?1:0
  const validHorizon=!clustering||Number.isInteger(+horizon)&&+horizon>=1&&+horizon<=999
  const validBudget=budget!==''&&Number.isInteger(+budget)&&+budget>=min&&+budget<=999
  const valid=validBudget&&validHorizon
  // Changing this stage's allowance only moves the cut along the ranked paths.
  const points=clustering?(validHorizon?+horizon:1):valid?+budget:min
  const request=useMemo(()=>({library,c,group,choice,options:{
    action,points,core:allowCore?core:undefined,preferCore,goal:goal==='manual'?undefined:goal,mode,ascendancy,weights,combo,
    limit:removing?maxCombinations:clustering?maxTrials:routeLimit,...(clustering?{horizon:points,spacing,disjoint}:{}),
    ...(removing?{keep}:{targets:goal==='manual'?targets:undefined,attr:attribute,choices,sort})
  }}),[library,c,combo,action,points,removing,clustering,spacing,keep,targets,goal,mode,ascendancy,attribute,choices,group,choice,weights,sort,disjoint,allowCore,core,preferCore])
  const job=useTreeCalculation(request,valid)
  const outcome=job.value
  const total=outcome?.routes.length??0
  const offset=(removing||clustering)&&picked&&picked<=total?Math.floor((picked-1)/limit)*limit:0
  const result=useMemo(()=>{
    if(!outcome)return
    if(outcome.action==='add')return outcome
    if(outcome.action==='refund')return {...outcome,routes:outcome.routes.slice(offset,offset+limit)}
    const page=outcome.routes.slice(offset,offset+limit)
    const available=+budget
    // Many clusters have the same first few steps. Score each distinct
    // prefix once and only for the displayed page.
    const previews=new Map<string,Outcome>()
    const routes=page.map(candidate=>{
      if(candidate.cost<=available)return candidate
      const prefix=candidate.steps.slice(0,available).map(s=>s.id).join(',')
      if(!previews.has(prefix))previews.set(prefix,previewStep(library,c,candidate,available,mode,group,choice))
      const stage=previews.get(prefix)!
      return {...candidate,stage,availableSteps:available,shortfall:candidate.cost-available,score:stage.score,perPoint:stage.perPoint}
    })
    return {...outcome,available,routes}
  },[outcome,offset,limit,budget,library,c,mode,group,choice])
  const routes=result?.routes??[],skill=result?.skill,target=result?.target
  const scan=result?.action==='cluster'?result.search:undefined
  const allocation=result?.budget??treeBudget(r,mode,ascendancy)
  const used=allocation.used
  const allocated=ascendancy?used.asc:[used.shared,used.first,used.second][mode]
  const pointLabel=removing?'退回点数':'新增点数'
  const current=(removing||clustering?routes[(picked??1)-1-offset]:routes.find(x=>x.id===picked))??routes[0]
  const step=current?Math.min(position??current.availableSteps,current.steps.length):0
  const cursor=current?.steps[step-1]
  const view=current&&previewStep(library,c,current,step,mode,group,choice)
  const focus=useMemo(()=>({id:current?.id??0,fitTrail:true}),[current,mode])
  const messages=[warning,scenario.notice,...result?.notes??[]].filter(Boolean)
  if(total>0&&total<routeLimit){
    if(removing)messages.push('当前找到 '+routes.length+' 种可退组合。可调整退回点数或减少保留节点。')
    if(clustering)messages.push('当前找到 '+routes.length+' 组。可'+(disjoint?'取消目标不重复、':'')+'放宽间距或提高远期上限。')
  }
  const list=useRef<HTMLDivElement>(null)
  const inspector=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    if(inspector.current)inspector.current.scrollTop=0
  },[current])
  useLayoutEffect(()=>{
    const el=list.current
    const item=el?.querySelector<HTMLElement>('[aria-pressed=true]')
    if(!el||!item)return
    const top=item.getBoundingClientRect().top-el.getBoundingClientRect().top
    if(top<0||top+item.offsetHeight>el.clientHeight)el.scrollTop+=top-(el.clientHeight-item.offsetHeight)/2
  },[step,current])
  function choose(id?:number,step?:number){
    pick(id);seek(step);warn('')
  }
  function add(id:number){
    if(allowCore&&pickCore){
      if(node(id).kind!=='notable'||node(id).branch||r.ids.includes(id)){warn('请选择尚未点亮的普通大点。');return}
      setCore(id);setPickCore(false);choose()
      return
    }
    if(clustering){
      const all=outcome?.routes??[]
      const route=all.find(v=>v.cluster?.milestones.some(m=>m.id===id))??all.find(v=>v.steps.some(s=>s.id===id))
      if(route)choose(all.indexOf(route)+1,route.steps.findIndex(s=>s.id===id)+1)
      else warn('当前推荐未经过该节点。可切换到「路线规划」指定目标。')
      return
    }
    if(removing){
      if(!r.ids.includes(id)||!inRefundScope(r,id,mode,ascendancy)){warn('只能保留当前退点范围内已点亮的节点。');return}
      setKeep(keep.includes(id)?keep.filter(k=>k!==id):[...keep,id])
      choose()
      return
    }
    if(r.ids.includes(id)){warn('已点亮的节点会保留，请选新目标。');return}
    if(!distance.has(id)||node(id).kind==='start'){warn('该节点不可分配，请核对武器组、升华和前置选项。');return}
    if(!targets.includes(id)){
      if(targets.length>=routeLimit){warn('已选 '+routeLimit+' 条路线，请先移除一条。');return}
      setTargets([...targets,id])
    }
    setGoal('manual');choose(id)
  }
  function remove(id:number){
    setTargets(targets.filter(k=>k!==id))
    choose(current?.id===id?undefined:current?.id)
  }
  function changeChoice(id:number,value:number){
    if(!manual&&!clustering){
      setTargets(routes.map(r=>r.id))
      setGoal('manual')
      pick(current.id)
      const preserved=routes.flatMap(r=>r.steps.filter(s=>s.choice!=null).map(s=>[s.id,s.choice]))
      setChoices({...choices,...Object.fromEntries(preserved),[id]:value})
      return
    }
    setChoices({...choices,[id]:value})
  }
  function saveStep(){
    if(!valid||!cursor||step>current.availableSteps||removing&&!view.cost)return
    const title=removing?'退回 '+view.cost+' 点 · '+stepName(cursor):
      (current.cluster?clusterNames(current)[0]+'等 '+current.cluster.milestones.length+' 个大点':current.name)+(step<current.steps.length?' · 第 '+step+' 步':'')
    save(copyTreePlan(library,view.route,mode,title))
  }
  return <>
    <section className={'treeControls routeControls'+(clustering?' clusterControls':'')}>
      {switcher}
      {allowCore&&<>
        <button aria-pressed={pickCore} onClick={()=>{setPickCore(!pickCore);warn('')}}>{pickCore?'点选大点 · 取消':core==null?'设置核心需求':resolve(r,core).name}</button>
        {core!=null&&<>
          <select aria-label="核心需求" value={preferCore?'prefer':'require'} onChange={e=>{setPreferCore(e.target.value==='prefer');choose()}}>
            <option value="require">必须拥有</option><option value="prefer">优先考虑</option>
          </select>
          <button onClick={()=>{setCore(undefined);setPickCore(false);choose()}}>清除核心</button>
        </>}
      </>}
      <label>{pointLabel}<input type="number" aria-label={pointLabel} min={min} max="999" value={budget} aria-invalid={!validBudget}
        onChange={e=>{edit(e.target.value);if(removing)choose();else seek(undefined)}}/></label>
      {clustering&&<>
        <label title="从当前方案出发，全程最多追加的点数，包含本阶段">远期上限<input type="number" aria-label="远期上限" min="1" max="999"
          value={horizon} aria-invalid={!validHorizon} onChange={e=>{setHorizon(e.target.value);choose()}}/></label>
        <label title="每个后续大点到组内任一已有大点的最短连线步数上限">大点间距<select aria-label="大点间距" value={spacing}
          onChange={e=>{setSpacing(+e.target.value);choose()}}>
          {Array.from({length:10},(_,i)=><option key={i} value={i+1}>≤ {i+1} 步</option>)}
        </select></label>
      </>}
      {clustering&&<label title="开启后，每个目标大点只保留排名最高的入选组合"><input type="checkbox" checked={disjoint} onChange={e=>{restrict(e.target.checked);choose()}}/>目标不重复</label>}
      {(clustering||removing)&&<label>每页显示<select aria-label="每页显示" value={limit} onChange={e=>setLimit(+e.target.value)}>
        {[routeLimit,routeLimit*2,maxRouteLimit].map(n=><option key={n} value={n}>{n} 条</option>)}
      </select></label>}
      <label>规划目标<select aria-label="规划目标" value={goal} onChange={e=>{setGoal(e.target.value as keyof typeof goals);choose()}}>
        {Object.entries(removing||clustering?treeGoals:goals).filter(([key])=>!clustering||key!=='requirements').map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>
      <strong>{ascendancy?'共享升华':groups[result?.mode??library.plans[library.active].skills?.mode??1]+' 天赋树'}</strong>
      {removing?<button disabled={!keep.length} onClick={()=>{setKeep([]);choose()}}>清除保留 · {keep.length}</button>:
      <label>沿途属性<select value={attribute??'auto'} onChange={e=>{
        setAttr(e.target.value==='auto'?undefined:+e.target.value as TreeRequest['attr'])
        setChoices(Object.fromEntries(Object.entries(choices).filter(([k])=>node(+k).kind!=='attribute')))
      }}>
        <option value="auto">{goal==='requirements'?'优先补缺':'默认力量'}</option>
        {attributes.map((k,i)=><option key={k} value={i}>{k}</option>)}
      </select></label>}
      {!clustering&&<small>{ascendancy?asc?.name:role.name} · {removing?'已分配':ascendancy?'升华剩余':'按新增点数规划'} {(removing||ascendancy)&&<strong>{removing?allocated:allocation.left} 点</strong>}</small>}
      {(!removing||goal==='weighted')&&<div className="routeScoring">
        {goal==='weighted'&&<RatingSummary/>}
        {scan&&<small>筛查 {scan.scanned} 个核心 · {scan.linked} 个可成组 · 试算 {scan.compared} 组</small>}
        {!manual&&!removing&&<label>推荐排序<select aria-label="推荐排序" value={sort??(clustering?'notables':goal==='requirements'?'total':'perPoint')}
          onChange={e=>{setSort(e.target.value as TreeRequest['sort']);choose()}}>
          {clustering&&<option value="notables">大点效率优先</option>}
          <option value="perPoint">每点收益优先</option><option value="total">总收益优先</option>
        </select></label>}
      </div>}
    </section>
    {!result?<section className="planningState" role="status">
      {!valid?<em role="alert">{validHorizon?'请输入 '+min+' 到 999 的整数。':'远期上限应为 1 到 999 的整数。'}</em>:
        job.cancelled||job.error?<>{job.error||'已取消规划'}<button onClick={job.restart}>重新计算</button></>:
        <>正在计算{clustering?'大点组合':removing?'退点方案':'可用路线'}…<button onClick={job.cancel}>取消计算</button></>}
    </section>:<div className={'planner routePlanner'+(removing?' refundPlanner':'')}>
      {finder(current?.id??start,add,keep)}
      <div className="routeCenter">
        <TreeMap route={r} mode={mode} nodes={nodes} start={start} selected={cursor?.id??current?.id??start}
          hits={hits} trail={current?.steps.map(s=>s.id)??[]} distance={distance} focus={focus}
          preview={current||removing?{step,available:current?.availableSteps??0,choices:current?.full.route.choices??r.choices,
            milestones:current?.cluster?.milestones.map(m=>m.id),removing}:undefined}
          select={id=>{
            const i=current?.steps.findIndex(s=>s.id===id)??-1
            if(i>=0&&!(pickCore&&allowCore))seek(i+1)
            else add(id)
          }}/>
        <Compare offset={offset} total={total} limit={limit} result={result} active={current} choose={choose} remove={manual?remove:undefined}/>
      </div>
      <section className="inspector routeInspector" ref={inspector}>
        <div className="routeContext">
          <strong>{skill?(skill.index<0?'':'#'+(skill.index+1)+' ')+skill.name+' · '+skill.part:'仅比较属性'}</strong>
          <small>{groups[result?.mode??library.plans[library.active].skills?.mode??1]} · {result.target.name} Lv.{result.target.level} · {round(result.seconds)} 秒 · {c.distance} 米</small>
          <small>沿用「战斗设置」 · 范围 {weights.area}% · {dpsLabel} {100-weights.area}%</small>
          {manual&&targets.length>routes.length&&<button onClick={()=>{setTargets(routes.map(r=>r.id));choose()}}>移除不可达目标</button>}
          {messages.map((s,i)=><small className="planMessage" role="status" key={i}>{s}</small>)}
        </div>
        {current?<div key={current.id} className="routeBody">
          <div className="routeHeading">
            <div className="line"><h2>{current.cluster?current.cluster.milestones.length+' 个大点 · 均摊 '+round(current.cost/current.cluster.milestones.length)+' 点':current.name}</h2><small>{removing?'共 '+current.steps.length+' 步':
              (clustering?'':'#'+current.id+' · ')+'共 '+current.cost+' 点'}</small></div>
            {!removing&&!clustering&&node(current.id).name!==current.name&&<small>原名 · {node(current.id).name}</small>}
            {current.cluster&&<div className="clusterTargets">
              <small>大点效率 {pct(current.cluster.efficiency)} · 全程{treeGoals[result.goal]} {pct(current.full.score)}</small>
              <div className="clusterRow"><span>投入</span><span>目标大点</span><span>贡献（百分点）</span></div>
              {current.cluster.milestones.map(m=><button key={m.id} className="clusterRow" data-milestone={m.id} aria-pressed={step===m.step}
                title={'#'+m.id+' · '+current.steps[m.step-1].effects.join('，')} onClick={()=>seek(m.step)}>
                <span className={m.step<=current.availableSteps?'gain':'future'}>{m.step} 点</span>
                <span>{current.steps[m.step-1].name}</span><strong className="gain">{signed(m.gain)}</strong>
              </button>)}
              {!!current.full.omitted.length&&<small>全程有 {current.full.omitted.length} 项效果未计入，点最后一个大点查看。</small>}
            </div>}
            {current.shortfall?<em>{current.availableSteps?'本阶段到第 '+current.availableSteps+' 步':'本阶段无法新增'}，还差 {current.shortfall} 点</em>:
              <span className={removing?tone(current.score):'gain'}>{clustering?'本阶段可拿齐全部目标大点':current.reason}</span>}
            {removing&&!!current.stage.issues.length&&<em>退点后有未满足的需求，请核对下方详情。</em>}
            {removing&&!!current.stage.omitted.length&&<em>有 {current.stage.omitted.length} 项效果未计入损失。</em>}
          </div>
          <div className="stepper">
            <button disabled={!step} onClick={()=>seek(step-1)}>上一步</button>
            <strong aria-live="polite">第 {step} / {current.steps.length} 步</strong>
            <button disabled={step===current.steps.length} onClick={()=>seek(step+1)}>下一步</button>
          </div>
          <div className="routeSteps" ref={list}>
            {current.steps.map((s,i)=>{
              const n=resolve(r,s.id)
              return <div key={s.id} className={i>=current.availableSteps?'beyond':''}>
                <button data-step={i+1} aria-pressed={i+1===step} onClick={()=>seek(i+1)} title={'#'+s.id+' · '+s.effects.join('，')}>
                  <span>{i+1}</span><span>{s.name}{n.kind==='attribute'?' · '+attributes[s.choice]:''}</span>
                  <small>{s.cost===0?'免费 · ':''}累计 {s.spent} 点</small>
                </button>
              </div>
            })}
          </div>
          {cursor&&<div className="stepEffects">
            <strong>{removing?'退回 · ':''}{cursor.name} · #{cursor.id}</strong>
            {cursor.effects.map((s,i)=><div key={i}>{s}</div>)}
            {!removing&&cursor.choice!=null&&<label>第 {step} 步选择<select value={cursor.choice}
              onChange={e=>changeChoice(cursor.id,+e.target.value)}>
              {node(cursor.id).kind==='attribute'?attributes.map((key,i)=><option key={i} value={i}>{key}</option>):
                resolve(r,cursor.id).options?.map(o=><option key={o.id} value={o.id}>{o.stats.join('，')}</option>)}
            </select></label>}
          </div>}
          <div className="stepSave">
            <small>共享 {view.counts.shared} · Ⅰ {view.counts.first} · Ⅱ {view.counts.second} · 普通 {view.counts.total}/{r.budget+view.counts.granted} · 升华 {view.counts.asc}/8</small>
            {!removing&&view.counts.total>used.total&&view.counts.total>r.budget+view.counts.granted&&
              <small>另存时新方案的普通预算将提高到 {view.counts.total-view.counts.granted} 点。</small>}
            {removing&&<small>已退回 {view.cost} 点 · {ascendancy?'额外普通点数减少 '+(used.granted-view.counts.granted):'普通总占用减少 '+(used.total-view.counts.total)} 点</small>}
            {step>current.availableSteps&&<em>超出本阶段预算，仅供预览</em>}
            <div className="line">
              {step!==current.availableSteps&&<button onClick={()=>seek(current.availableSteps)}>{removing?'回到最后一步':'回到本阶段'}</button>}
              <button className="primary" disabled={!valid||!step||step>current.availableSteps||removing&&!view.cost} onClick={saveStep}>另存为新方案</button>
            </div>
            <small>仅复制到第 {step} 步，保留原方案</small>
          </div>
          <Gains result={result} view={view}/>
        </div>:clustering?<div className="routeHelp">
          <h2>怎样筛选大点？</h2>
          <div>至少两个能提升当前评分的核心天赋相邻，计入赶路后平均每个最多花 8 点。没有合适的组合时，可以放宽间距或提高远期上限。</div>
          <small>本阶段的新增点数只决定预览和另存的范围。</small>
        </div>:removing?<div className="routeHelp">
          <h2>怎么退点损失最少？</h2>
          <div>选择已有天赋的分组，输入要退回的点数。点击左侧节点可指定保留，再点一次取消。</div>
          <small>只比较恰好退回指定点数、其余天赋保持连通的方案。其他分组不会被连带退回。</small>
        </div>:<div className="routeHelp">
          <h2>接下来怎么加点？</h2>
          <div>在左侧搜索目标，或直接点选树上的节点。最多可同时比较 {routeLimit} 条路线。</div>
          <div>选择「综合收益」可调整输出、生存和跑图配比，也可以只看单项收益或装备属性需求。</div>
          <small>普通路线只按新增点数规划。点数不足时仍可预览完整路线。</small>
        </div>}
      </section>
    </div>}
    <details className="treeNotes"><summary>推荐依据与限制</summary>
      {clustering?<div>按远期上限筛查普通树中能单独提高当前评分的大点。指定核心可不满足单点收益和贡献占比要求，必须拥有按完整路线判断。跳过基石与特殊费用路径。每组 2 至 5 个目标，沿未点亮的连线逐个接入，间距限制每个新目标到组内任一目标的步数。全程平均每个目标最多花 8 点。采用有限搜索，相同目标组合只显示一次，勾选「目标不重复」可排除共用目标的组合。</div>:
        removing?<div>只退所选范围的天赋，其他分组、指定保留和特殊费用节点不动。每一步都检查连通性，免费子选项先退、不计点。可在左侧点击节点切换保留，切换范围会清空保留。图上数字表示退点顺序。</div>:
        <div>保留已点亮天赋，每个目标只比较一条最短路线。普通路线只按新增点数规划，升华最多共 8 点。自动推荐考察本阶段最近的 256 个候选，跳过基石和特殊费用路径。手动指定可以查看更远的目标。</div>}
      <div>综合收益按输出、生存和跑图的相对增幅加权，无法计算的指标不参与。输出按刷图与首领战各自的范围和秒伤提升加权，生存看平均承伤和最弱一击线，跑图默认看移动速度。可在顶部「评分权重」调整配比、承伤条件和跑图方式。</div>
      {clustering?<div>贡献是点亮目标这一步相对上一步的评分增量，非指定核心至少达到本组最强大点的 10%。大点效率为这些增量之和除以全程点数。总收益和每点收益计入全部过路点，按整套方案重算。新增点数控制本阶段能走的步数，不改变远期排名。点大点名称可跳到该步。</div>:
        removing?<div>按退回指定点数后的总变化从高到低排序，负值表示损失。组合较多时仅继续比较部分路线，表头会标明有限搜索。属性需求和未计入效果请另行核对，零变化不保证没有损失。</div>:
        <div>每点收益按所选目标的总收益除以实际新增点数，包含沿途过路点。免费选项不计算比值。指定节点按选择顺序列出，本阶段只算预算内的投入和收益。</div>}
      <div>装备需求比较力量、敏捷和智慧的缺口缩减之和，每项取各槽位最大缺口，扣除装备自身的固定加成。</div>
      <div>未核对任务奖励、武器组资格、珠宝效果、特殊点数及部分装备和技能机制。普通天赋只改当前武器组，升华由两组共用。切换方案或离开页面会清除未另存的预览。</div>
    </details>
  </>
}
