import {useOption,useCalculationLibrary} from './usePreferences'
import {useContext,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Scenario} from './BattlePanel'
import {round} from './character'
import {attributes,node,profession,resolve,sharedOnly,sharedRule,type Mode,type Passive,type Route} from './passives'
import type {Library} from './plans'
import {RatingSummary,SceneGains,useRating} from './GlobalRating'
import {TreeMap} from './TreeMap'
import {editShared,editTree,exclusiveRule,occupied,passiveBudget,pointWarnings,type CombinedTree} from './weaponTrees'
import {weaponLabel} from './equipment'
import {inRefundScope,maxCombinations} from './treeRefund'
import {useTreeCalculation} from './useGearCalculation'
import {routeLimit,maxRouteLimit,copyTreePlan,treeBudget,previewStep,treeGoals,type TreeCandidate,type TreeRequest,type TreeResult} from './treePlanning'
import {compareRanks,rankLabels,rankMarks,type RankMetric,type RankMark,type CrossingValue} from './treeRanks'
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
const stateNames={allocated:'已点亮',locked:'未解锁',available:'可点亮'}

function CrossingInfo({link}:{link:CrossingValue}){
  const {path,spur,bypass,ids,perPoint,score,bypassScore,pickupScore,vsBypass}=link
  const saved=bypass?bypass.length-2-ids.length:null
  return <div className="crossingInfo">
    <strong>↔ 两侧连通 · #{path[0]} 至 #{path.at(-1)}</strong>
    <div>穿行 {path.length-2} 点 · {spur.length===1?'途经本点':'顺取本点 +'+(spur.length-1)+' 点'}</div>
    {pickupScore!=null&&<div>顺取额外贡献 {signed(pickupScore)} 个百分点</div>}
    <div>合计 {ids.length} 点 · 收益 {pct(score)} · 每点 {pct(perPoint)}</div>
    {saved!=null&&bypass?<div>纯属性 {bypass.length-2} 点 · 收益 {pct(bypassScore)} · {saved===0?'同成本':saved>0?'可省 '+saved+' 点':'需多花 '+(-saved)+' 点'}</div>:
      <small>两端没有纯属性通路</small>}
    {vsBypass!=null&&<div>相比纯属性 <strong className={tone(vsBypass)}>{signed(vsBypass)} 个百分点</strong></div>}
    <small>两端属性点不计费。仅当计划接通两端时参考。</small>
  </div>
}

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
function Compare({result,active,choose,remove,offset,total,limit,ranks}:{
  offset:number,total:number,limit:number,ranks?:Map<number,RankMark>,
  result:TreeResult,active?:TreeCandidate,choose:(id:number,step?:number)=>void,remove?:(id:number)=>void
}){
  const ranking=result.action==='rank'
  const metric=result.sort==='total'?'perPoint':result.sort
  const local=ranking&&metric!=='perPoint'
  const segment=metric==='branch'||metric==='crossing'
  const [complete,show]=useState(ranking)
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
    <div className="line"><h2>{removing?'退点对比':ranking?'核心与基石':'路线对比'}{count>0&&` · ${paged?`${offset+1}–${offset+count} / `:''}${total} 条`}</h2>
      {paged&&<div className="segments">
        <button disabled={!offset} onClick={()=>choose(offset-limit+1)}>上一页</button>
        <button disabled={offset+count>=total} onClick={()=>choose(offset+count+1)}>下一页</button>
      </div>}{count>5&&<button className="expandRoutes" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'收起列表':'展开列表'}</button>}
      {ranking?<small>{rankLabels[metric]} ↓</small>:removing?result.routes.length>0&&result.search&&result.search.compared>0&&<small>已比较 {result.search.compared} 种组合 · {result.search.bounded?'有限搜索':'全部组合'}</small>:<div className="segments">
        <button aria-pressed={!complete} onClick={()=>show(false)}>本阶段</button>
        <button aria-pressed={complete} onClick={()=>show(true)}>完整路线</button>
      </div>}
    </div>
    {result.routes.length?<div className="pathTable" ref={table}>
      <div className="pathRow"><span>{removing?'退回天赋':ranking?'排名 · 天赋':'目标天赋'}</span><span>{segment?'计点':'点数'}</span>
        <span>{segment?'每点收益':local?'单点价值':result.goal==='requirements'?'补缺':removing?'总变化':'总收益'}</span>
        <span>{segment?'总收益':removing?'每点变化':local?'全程每点':'每点收益'}</span>
        <span>输出</span><span>生存</span><span>跑图</span><span>{local?'状态':'生命'}</span>
        <span>{segment?'单点价值':local?'全程收益':'装备缺口'}</span></div>
      {result.routes.map((candidate,index)=>{
        const {id,name,stage,full,steps,cost,shortfall}=candidate
        const data=complete?full:stage
        const life=data.rows.find(r=>r.name==='生命上限')?.delta??0
        const single=local?candidate.single:undefined,mark=ranks?.get(id)
        const section=segment?candidate[metric]:undefined
        const value=section??single
        const score=mark?mark.value:data.score
        const output=value?value.output:data.output,def=value?value.defence:data.defence.gain
        const travel=value?value.travel:data.travel.gain
        const perPoint=section?section.score:data.perPoint
        const key=removing||ranking?offset+index+1:id
        const names=removing?steps.map(s=>stepName(s)+' #'+s.id).join(' → '):name+' #'+id
        return <div className="pathEntry" key={key}>
          <button className="pathRow" data-route={key} aria-pressed={active===candidate} onClick={()=>choose(key,complete?steps.length:undefined)}
            title={names+' · '+candidate.reason+(mark?.omitted?' · 部分效果未计入':'')}>
            <span>{mark?<><i className="rankDot" style={{borderColor:mark.color,borderStyle:mark.locked?'dashed':'solid'}}/>{mark.rank} · {candidate.crossing&&'↔ '}{node(id).kind==='key'?'基石 · ':''}{name}{mark.omitted?' *':''}</>:removing?<>{key} · {steps.map(stepName).join('、')}</>:<>{name} <small>#{id}</small></>}</span>
            <span>{section?section.ids.length:single&&!cost?stateNames[single.state]:!complete&&shortfall?<em>{stage.cost}/{cost}</em>:cost||'免费'}</span>
            <span className={tone(score)}>{gain(score,result.goal)}</span>
            <span className={tone(perPoint)}>{gain(perPoint,result.goal)}</span>
            <span data-axis="输出" className={tone(output)}>{pct(output)}</span>
            <span data-axis="生存" className={tone(def)}>{pct(def)}</span>
            <span data-axis="跑图" className={tone(travel)}>{pct(travel)}</span>
            <span className={single?'':tone(life)}>{single?stateNames[single.state]:signed(life)}</span>
            <span>{section?pct(single?.score):single?cost?pct(full.score):'—':result.checkGear?gaps(data.gaps):'—'}</span>
          </button>
          {remove&&<button aria-label={'移除路线 '+name} onClick={()=>remove(id)}>×</button>}
        </div>
      })}
    </div>:<div className="pathEmpty">{ranking?'当前筛选下没有目标。':removing?'没有可比较的退点组合，请检查点数、范围和规划目标。':'点击左侧结果或图上的节点加入对比，也可在上方选择推荐目标。'}</div>}
  </section>
}
type Props={
  combined:CombinedTree,shared:boolean,
  action:NonNullable<TreeRequest['action']>,
  library:Library,r:Route,mode:Mode,start:number,nodes:Passive[],
  distance:Map<number,number>,hits:Set<number>,initial?:number,attr:number,option?:number,
  finder:(focused:number,chooseNode:(id:number)=>void,keep?:number[])=>ReactNode,switcher:ReactNode,save:(next:Library)=>void
}
export function TreeRoutes({action,library,r,mode,start,nodes,distance,hits,initial,attr,option,finder,switcher,save,combined,shared}:Props){
  const scenario=useContext(Scenario)
  const {c,group,choice,combo,dpsLabel}=scenario
  const {opts:weights}=useRating()
  const {role,asc}=profession(r),ascendancy=!!node(start).branch
  const removing=action==='refund',ranking=action==='rank'
  const [limit,setLimit]=useOption('tree','limit',routeLimit)
  const [kind,setKind]=useOption('tree','kind','all')
  const [state,setState]=useOption('tree','state','all')
  const [metric,setMetric]=useOption<RankMetric>('tree','metric','branch')
  const [overlay,setOverlay]=useState<RankMetric>()
  const source=library.plans[library.active],selected=source.skills?.mode??1
  const baseBudget=useMemo(()=>treeBudget(source,shared?0:selected,ascendancy),[source,shared,selected,ascendancy])
  const [override,edit]=useOption<string|undefined>('tree','override')
  const budget=override??(removing?'1':!source.skills&&!ascendancy&&!baseBudget.story.total?'5':String(baseBudget.left))
  const [core,setCore]=useOption<number|undefined>('tree','core')
  const [pickCore,setPickCore]=useState(false)
  const [preferCore,setPreferCore]=useOption('tree','preferCore',false)
  const [keep,setKeep]=useOption<number[]>('tree','keep',[])
  const [goal,setGoal]=useOption<keyof typeof goals>('tree','goal',initial?'manual':'weighted',!!initial)
  const [sort,setSort]=useOption<TreeRequest['sort']|undefined>('tree','sort')
  const [targets,setTargets]=useOption('tree','targets',initial?[initial]:[],!!initial)
  const [attribute,setAttr]=useOption<TreeRequest['attr']>('tree','attribute',attr?attr as 1|2:undefined)
  const [choices,setChoices]=useOption<Record<number,number>>('tree','choices',initial&&option!=null?{[initial]:option}:{},!!initial)
  const [picked,pick]=useState(initial)
  const [position,seek]=useState<number>()
  const [warning,warn]=useState('')
  const manual=goal==='manual'
  const allowCore=!ranking&&!manual&&!removing&&!ascendancy
  const min=removing?1:0
  const valid=budget!==''&&Number.isInteger(+budget)&&+budget>=min&&+budget<=999
  // Changing this stage's allowance only moves the cut along the ranked paths.
  const points=ranking?999:valid?+budget:min
  const calculation=useCalculationLibrary(library)
  const request=useMemo(()=>({library:calculation,c,group,choice,options:{
    action,points,core:allowCore?core:undefined,preferCore,goal:goal==='manual'?undefined:goal,mode,ascendancy,shared,weights,combo,
    limit:removing?maxCombinations:routeLimit,
    ...(removing?{keep}:{targets:goal==='manual'?targets:undefined,attr:attribute,choices,sort})
  }}),[calculation,c,combo,action,points,removing,keep,targets,goal,mode,ascendancy,shared,attribute,choices,group,choice,weights,sort,allowCore,core,preferCore])
  const job=useTreeCalculation(request,valid)
  const outcome=useMemo(()=>{
    const all=job.value
    if(all?.action!=='rank')return all
    const routes=all.routes.filter(v=>(kind==='all'||node(v.id).kind===kind)&&
      (metric!=='crossing'||v.crossing)&&(metric==='perPoint'?v.cost>0:state==='all'||state===v.single?.state))
    if(metric!==all.sort)routes.sort((a,b)=>compareRanks(a,b,metric))
    return {...all,sort:metric,routes}
  },[job.value,kind,state,metric])
  const ranks=useMemo(()=>ranking&&outcome?rankMarks(outcome.routes,metric):undefined,[ranking,outcome,metric])
  const total=outcome?.routes.length??0
  const offset=(removing||ranking)&&picked&&picked<=total?Math.floor((picked-1)/limit)*limit:0
  const result=useMemo(()=>{
    if(!outcome)return
    if(outcome.action==='add')return outcome
    if(outcome.action==='refund')return {...outcome,routes:outcome.routes.slice(offset,offset+limit)}
    const page=outcome.routes.slice(offset,offset+limit)
    const available=+budget
    // Many routes have the same first few steps. Score each distinct
    // prefix once and only for the displayed page.
    const previews=new Map<string,Outcome>()
    const routes=page.map(candidate=>{
      if(candidate.cost<=available)return candidate
      const prefix=candidate.steps.slice(0,available).map(s=>s.id).join(',')
      if(!previews.has(prefix))previews.set(prefix,previewStep(calculation,c,candidate,available,mode,group,choice))
      const stage=previews.get(prefix)!
      return {...candidate,stage,availableSteps:available,shortfall:candidate.cost-available,score:stage.score,perPoint:stage.perPoint}
    })
    return {...outcome,available,routes}
  },[outcome,offset,limit,budget,calculation,c,mode,group,choice])
  const routes=result?.routes??[],skill=result?.skill,target=result?.target
  const allocation=result?.budget??baseBudget
  const used=allocation.used
  const allocated=ascendancy?used.asc:shared?used.shared:allocation.sets[selected-1].total
  const pointLabel=removing?'退回点数':'新增点数'
  const current=ranking&&!picked?undefined:(removing||ranking?routes[(picked??1)-1-offset]:routes.find(x=>x.id===picked))??routes[0]
  const mark=current&&ranks?.get(current.id)
  const display=overlay??metric
  const local=display==='crossing'?mark?.crossing:display==='branch'?mark?.branch:undefined
  const step=current?Math.min(position??(ranking?current.steps.length:current.availableSteps),current.steps.length):0
  const cursor=current?.steps[step-1]
  const view=useMemo(()=>current&&previewStep(calculation,c,current,step,mode,group,choice),
    [calculation,c,current,step,mode,group,choice])
  const projected=view?passiveBudget({...source,...(shared?editShared(combined,view.route):editTree(source,selected,view.route))}):allocation
  const focus=useMemo(()=>({id:current?.id??0,fitTrail:true}),[current?.id,mode,display])
  const messages=[warning,scenario.notice,...result?.notes??[]].filter(Boolean)
  if(total>0&&total<routeLimit){
    if(removing)messages.push('当前找到 '+routes.length+' 种可退组合。可调整退回点数或减少保留节点。')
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
    pick(id);seek(step);setOverlay(undefined);warn('')
  }
  function previewRoute(step:number){setOverlay('perPoint');seek(step)}
  function add(id:number){
    if(!shared&&sharedOnly(node(id))){warn(sharedRule);return}
    if(!shared&&occupied(combined,selected,id)){warn(exclusiveRule);return}
    if(allowCore&&pickCore){
      if(node(id).kind!=='notable'||node(id).branch||r.ids.includes(id)){warn('请选择尚未点亮的普通大点。');return}
      setCore(id);setPickCore(false);choose()
      return
    }
    if(ranking){
      const mark=ranks?.get(id)
      if(mark)choose(mark.position)
      else warn('请选择当前榜单中带描边的核心或基石。')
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
    if(!manual&&!ranking){
      setTargets(routes.map(r=>r.id))
      setGoal('manual')
      pick(current?.id)
      const preserved=routes.flatMap(r=>r.steps.filter(s=>s.choice!=null).map(s=>[s.id,s.choice]))
      setChoices({...choices,...Object.fromEntries(preserved),[id]:value})
      return
    }
    setChoices({...choices,[id]:value})
  }
  function saveStep(){
    if(!valid||!current||!cursor||!view||step>current.availableSteps||removing&&!view.cost)return
    if(projected.conflicts.length){warn(pointWarnings(projected).join('，'));return}
    const title=removing?'退回 '+view.cost+' 点 · '+stepName(cursor):
      current.name+(step<current.steps.length?' · 第 '+step+' 步':'')
    save(copyTreePlan(library,view.route,mode,title,shared))
  }
  return <>
    <section className="treeControls routeControls">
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
      {ranking&&<div className="segments" aria-label="排名依据">
        {(Object.keys(rankLabels) as RankMetric[]).map(key=><button key={key} aria-pressed={metric===key}
          onClick={()=>{setMetric(key);choose()}}>{rankLabels[key]}</button>)}
      </div>}
      <label>{pointLabel}<input type="number" aria-label={pointLabel} min={min} max="999" value={budget} aria-invalid={!valid}
        onChange={e=>{edit(e.target.value);if(removing)choose();else seek(undefined)}}/></label>
      {ranking&&shared&&<label>节点类型<select aria-label="节点类型" value={kind} onChange={e=>{setKind(e.target.value);choose()}}>
        <option value="all">核心与基石</option><option value="notable">仅核心</option><option value="key">仅基石</option>
      </select></label>}
      {ranking&&metric!=='perPoint'&&<label>状态<select aria-label="节点状态" value={state} onChange={e=>{setState(e.target.value);choose()}}>
        <option value="all">全部状态</option>
        {Object.entries(stateNames).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>}
      {(ranking||removing)&&<label>每页显示<select aria-label="每页显示" value={limit} onChange={e=>setLimit(+e.target.value)}>
        {[routeLimit,routeLimit*2,maxRouteLimit].map(n=><option key={n} value={n}>{n} 条</option>)}
      </select></label>}
      <label>规划目标<select aria-label="规划目标" value={goal} onChange={e=>{setGoal(e.target.value as keyof typeof goals);choose()}}>
        {Object.entries(removing||ranking?treeGoals:goals).filter(([key])=>!ranking||key!=='requirements').map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>
      <strong>{ascendancy?'共享升华':shared?'共享天赋':groups[selected]+' 天赋'}</strong>
      {removing?<button disabled={!keep.length} onClick={()=>{setKeep([]);choose()}}>清除保留 · {keep.length}</button>:
      <label>沿途属性<select value={attribute??'auto'} onChange={e=>{
        setAttr(e.target.value==='auto'?undefined:+e.target.value as TreeRequest['attr'])
        setChoices(Object.fromEntries(Object.entries(choices).filter(([k])=>node(+k).kind!=='attribute')))
      }}>
        <option value="auto">{goal==='requirements'?'优先补缺':'默认力量'}</option>
        {attributes.map((k,i)=><option key={k} value={i}>{k}</option>)}
      </select></label>}
      <small>{ascendancy?asc?.name:role.name} · {removing?'已分配':'当前可用'} <strong>{removing?allocated:allocation.left} 点</strong></small>
      {(!removing||goal==='weighted')&&<div className="routeScoring">
        {goal==='weighted'&&<RatingSummary/>}
        {ranking&&<small>{metric==='branch'?'从最近的属性主干到目标，按沿途总收益 ÷ 支路点数排名。':
          metric==='crossing'?'比较连接两端并拿到目标的每点收益，两端属性点不计费。':
          metric==='single'?'已点亮看单独移除的损失，未点亮看单独增加的收益。':'从当前方案出发，按全程收益 ÷ 新增点数排序。'}↔ 可连通两侧，* 有未计入效果。</small>}
        {!ranking&&!manual&&!removing&&<label>推荐排序<select aria-label="推荐排序" value={sort??(goal==='requirements'?'total':'perPoint')}
          onChange={e=>{setSort(e.target.value as TreeRequest['sort']);choose()}}>
          <option value="perPoint">每点收益优先</option><option value="total">总收益优先</option>
        </select></label>}
      </div>}
    </section>
    {!result?<section className="planningState" role="status">
      {!valid?<em role="alert">{'请输入 '+min+' 到 999 的整数。'}</em>:
        job.cancelled||job.error?<>{job.error||'已取消规划'}<button onClick={job.restart}>重新计算</button></>:
        <>正在计算{ranking?'核心与基石':removing?'退点方案':'可用路线'}…<button onClick={job.cancel}>取消计算</button></>}
    </section>:<div className={'planner routePlanner'+(removing?' refundPlanner':ranking?' rankPlanner':'')}>
      {finder(current?.id??start,add,keep)}
      <div className="routeCenter">
        <TreeMap items={library.items} combined={combined} shared={shared} ranks={ranks} metric={metric} segment={local} route={r} mode={mode} nodes={nodes} start={start} selected={local?current!.id:cursor?.id??current?.id??start}
          hits={hits} trail={local?[]:current?.steps.map(s=>s.id)??[]} distance={distance} focus={focus}
          preview={!local&&(current||removing)?{step,available:current?.availableSteps??0,choices:current?.full.route.choices??r.choices,
            removing}:undefined}
          select={id=>{
            const i=current?.steps.findIndex(s=>s.id===id)??-1
            if(ranks?.has(id))add(id)
            else if(i>=0&&!(pickCore&&allowCore))previewRoute(i+1)
            else add(id)
          }}/>
        <Compare offset={offset} total={total} limit={limit} ranks={ranks} result={result} active={current} choose={choose} remove={manual?remove:undefined}/>
      </div>
      <section className="inspector routeInspector" ref={inspector}>
        <div className="routeContext">
          <strong>{skill?(skill.index<0?'':'#'+(skill.index+1)+' ')+skill.name+' · '+skill.part:'仅比较属性'}</strong>
          <small>{groups[result?.mode??library.plans[library.active].skills?.mode??1]} · {result.target.name} Lv.{result.target.level} · {round(result.seconds)} 秒 · {c.distance} 米</small>
          <small>沿用「战斗设置」 · 范围 {weights.area}% · {dpsLabel} {100-weights.area}%</small>
          {manual&&targets.length>routes.length&&<button onClick={()=>{setTargets(routes.map(r=>r.id));choose()}}>移除不可达目标</button>}
          {messages.map((s,i)=><small className="planMessage" role="status" key={i}>{s}</small>)}
        </div>
        {current&&view?<div key={current.id} className="routeBody">
          <div className="routeHeading">
            <div className="line"><h2>{ranking&&node(current.id).kind==='key'&&'基石 · '}{current.name}</h2><small>{removing?'共 '+current.steps.length+' 步':
              '#'+current.id+' · '+(current.single&&!current.cost?stateNames[current.single.state]:'共 '+current.cost+' 点')}</small></div>
            {!removing&&node(current.id).name!==current.name&&<small>原名 · {node(current.id).name}</small>}
            {mark&&current.single&&<>
              <strong>第 {mark.rank} 名 · {rankLabels[metric]} <b className={tone(mark.value)}>{pct(mark.value)}</b></strong>
              {current.branch&&<div className="branchInfo">从属性 #{current.branch.entry} 出发 · {current.branch.ids.length} 点
                <div>支路总收益 {pct(current.branch.score)} · 每点 {pct(current.branch.perPoint)}</div>
                <small>{current.branch.ids.map(id=>resolve(r,id).name).join(' → ')}</small>
              </div>}
              {current.crossing&&<CrossingInfo link={current.crossing}/>}
              <div className="segments localPreview">
                {current.branch&&<button aria-pressed={local===current.branch} onClick={()=>setOverlay('branch')}>看支路</button>}
                {current.crossing&&<button aria-pressed={local===current.crossing} onClick={()=>setOverlay('crossing')}>看连通</button>}
                {!!current.cost&&<button aria-pressed={!local} onClick={()=>setOverlay('perPoint')}>实际路线</button>}
              </div>
              <small>单点价值 {pct(current.single.score)}</small>
              <small>单点输出 {pct(current.single.output)} · 生存 {pct(current.single.defence)} · 跑图 {pct(current.single.travel)}</small>
              {current.cost>0&&<small>全程每点 {pct(current.full.perPoint)} · 总收益 {pct(current.full.score)}</small>}
              {[...new Set((local??current.single).omitted)].map((s,i)=><em key={i}>未计入 · {s}</em>)}
              {(local??current.single).issues.map((s,i)=><em key={i}>试算 · {s}</em>)}
              {!!current.full.omitted.length&&<em>完整路线有 {current.full.omitted.length} 项效果未计入，请核对终点详情。</em>}
            </>}
            {current.single&&!current.cost?<small>{current.single.state==='allocated'?
              '已点亮。仅模拟移除本点并保留其他天赋，正值表示移除会损失收益。':
              '前置条件尚未满足。仅估算该点本身，当前无法铺路。'}</small>:current.shortfall?<em>{current.availableSteps?'本阶段到第 '+current.availableSteps+' 步':'本阶段无法新增'}，还差 {current.shortfall} 点</em>:
              <span className={tone(current.score)}>{ranking?'本阶段可到达':current.reason}</span>}
            {removing&&!!current.stage.issues.length&&<em>退点后有未满足的需求，请核对下方详情。</em>}
            {removing&&!!current.stage.omitted.length&&<em>有 {current.stage.omitted.length} 项效果未计入损失。</em>}
          </div>
          {current.single&&!current.cost?<div className="stepEffects">
            <strong>节点效果</strong>
            {current.single.effects.map((line,i)=><div key={i}>{line}</div>)}
          </div>:<>
          {ranking&&<div className="actualRoute">实际加点路线 · 从当前方案出发</div>}
          <div className="stepper">
            <button disabled={!step} onClick={()=>previewRoute(step-1)}>上一步</button>
            <strong aria-live="polite">第 {step} / {current.steps.length} 步</strong>
            <button disabled={step===current.steps.length} onClick={()=>previewRoute(step+1)}>下一步</button>
          </div>
          <div className="routeSteps" ref={list}>
            {current.steps.map((s,i)=>{
              const n=resolve(r,s.id)
              return <div key={s.id} className={i>=current.availableSteps?'beyond':''}>
                <button data-step={i+1} aria-pressed={i+1===step} onClick={()=>previewRoute(i+1)} title={'#'+s.id+' · '+s.effects.join('，')}>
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
            <small>共享 {projected.shared} · {projected.sets.map(s=>weaponLabel(s.mode)+' '+s.used).join(' · ')} · 普通 {projected.total}/{projected.ordinary} · 升华 {projected.asc}/8</small>
            {(projected.over||projected.conflicts.length>0)&&<em>{pointWarnings(projected).join('，')}</em>}
            {removing&&<small>已退回 {view.cost} 点 · {ascendancy?'额外普通点数减少 '+(used.granted-projected.granted):'普通总占用减少 '+(used.total-projected.total)} 点</small>}
            {step>current.availableSteps&&<em>超出本阶段预算，仅供预览</em>}
            <div className="line">
              {step!==current.availableSteps&&<button onClick={()=>previewRoute(current.availableSteps)}>{removing?'回到最后一步':'回到本阶段'}</button>}
              <button className="primary" disabled={!valid||!step||step>current.availableSteps||removing&&!view.cost} onClick={saveStep}>另存为新方案</button>
            </div>
            <small>仅复制到第 {step} 步，保留原方案</small>
          </div>
          <Gains result={result} view={view}/>
          </>}
        </div>:ranking?<div className="routeHelp">
          <h2>{total?'从热区找目标':'当前筛选下没有目标'}</h2>
          {total?<><div>红色光晕标出正收益排名前 20% 的节点，光晕重叠处值得放大查看。虚线节点还未解锁，不产生光晕。</div>
            <div>点击目标查看支路。带 ↔ 的节点还能看两侧连通时，顺取目标比只穿过这片区域多花几点。</div>
            <div>「铺路效率」按当前方案还要投入的点数比较可达目标。</div>
            <small>每个目标都从当前方案独立试算，多个目标的收益不能直接相加。</small></>:<div>可切换节点类型或武器组。</div>}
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
      {ranking&&<>
        <div>支路从最近的属性点出发，入口不计费，等长时取收益较高的路径。已点亮与未点亮的节点都计入支路长度。支路收益按补齐缺少节点的增幅加上移除已有节点的损失计算，均以当前方案为基准。</div>
        <div>两侧连通先找属性入口之间不经过其他属性点的最短通路，优先选顺取点数少、穿行距离短的路线。只列出途经目标或从通路顺取比单侧更近的目标。两端不计费，绕行只走属性点。着色按穿行与顺取的合计收益除以合计点数计算。实际另存采用从当前方案出发的加点路线。</div>
      </>}
      {ranking?<div>单点价值以当前方案为基准，只改变一个节点。已点亮看移除损失，保留其他节点的效果，即使移除会使分支断开。未点亮看单独加入的收益，未解锁节点仅供参考。基石的特殊机制可能未计入。</div>:
        removing?<div>只退所选范围的天赋，其他分组、指定保留和特殊费用节点不动。每一步都检查连通性，免费子选项先退、不计点。可在左侧点击节点切换保留，切换范围会清空保留。图上数字表示退点顺序。</div>:
        <div>保留已点亮天赋，每个目标只比较一条最短路线。普通路线只按新增点数规划，升华最多共 8 点。自动推荐考察本阶段最近的 256 个候选，跳过基石和特殊费用路径。手动指定可以查看更远的目标。</div>}
      <div>综合收益按输出、生存和跑图的相对增幅加权，无法计算的指标不参与。输出按刷图与首领战各自的范围和秒伤提升加权，生存看平均承伤和最弱一击线，跑图默认看移动速度。可在顶部「评分权重」调整配比、承伤条件和跑图方式。</div>
      {ranking?<div>铺路效率按一条最短路线的完整收益除以新增点数，跳过特殊费用节点。新增点数限制另存范围。按当前筛选结果统一着色，同分同色，无法评分的排在末尾。</div>:
        removing?<div>按退回指定点数后的总变化从高到低排序，负值表示损失。组合较多时仅继续比较部分路线，表头会标明有限搜索。属性需求和未计入效果请另行核对，零变化不保证没有损失。</div>:
        <div>每点收益按所选目标的总收益除以实际新增点数，包含沿途过路点。免费选项不计算比值。指定节点按选择顺序列出，本阶段只算预算内的投入和收益。</div>}
      <div>装备需求比较力量、敏捷和智慧的缺口缩减之和，每项取各槽位最大缺口，扣除装备自身的固定加成。</div>
      <div>{sharedRule}武器组可沿已点亮的共享路线继续加点。未识别的珠宝效果、特殊点数及部分装备和技能机制未计入。切换方案或离开页面会清除未另存的预览。</div>
    </details>
  </>
}
