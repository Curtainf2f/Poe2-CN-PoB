import {useContext,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Scenario} from './BattlePanel'
import {round} from './character'
import {attributes,node,profession,resolve,type Mode,type Passive,type Route} from './passives'
import type {Library} from './plans'
import {RatingSummary,useRating} from './GlobalRating'
import {TreeMap} from './TreeMap'
import {inRefundScope} from './treeRefund'
import {copyTreePlan,planTree,previewStep,treeGoals,type TreeCandidate,type TreeRequest,type TreeResult} from './treePlanning'
import './treeRoutes.css'

const goals={...treeGoals,manual:'指定节点'}
const groups=['共享','武器组 Ⅰ','武器组 Ⅱ']
const signed=(n:number)=> (n>0?'+':'')+round(n)
const pct=(n?:number|null)=>n==null?'—':signed(n)+'%'
const tone=(n?:number|null)=>!n?'':n>0?'gain':'loss'
const gaps=(values:Record<string,number>)=>attributes.filter(k=>values[k]).map(k=>k.slice(0,1)+values[k]).join(' ')||'无'
type Outcome=TreeCandidate['stage']
const gain=(n:number|null,goal:TreeResult['goal'])=>goal==='requirements'&&n!=null?signed(n):pct(n)
const stepName=(s:TreeCandidate['steps'][number])=>node(s.id).kind==='attribute'?attributes[s.choice]:s.name

function Gains({result,view}:{result:TreeResult,view:Outcome}){
  const {rows,damage,defence,travel,bonuses,omitted,issues,notes}=view
  const {goal,weights:w}=result
  const removing=result.action==='refund'
  const movement=[['步行',w.walk,travel.walk],['攻击位移',w.dash,travel.dash],['传送',w.blink,travel.blink]] as const
  return <div className="stepGains">
    <h4>{removing?'累计变化':'累计收益'} <small>{removing?'已退回':'已投入'} {view.cost} 点 · 相对原方案</small></h4>
    <div className="bonus">{goal==='requirements'?'属性缺口缩减':goals[goal]}
      <span className={tone(view.score)}>{gain(view.score,goal)}　每点 {gain(view.perPoint,goal)}</span></div>
    {damage&&<div className="bonus">输出收益<span className={tone(view.output)}>{pct(view.output)}</span></div>}
    {damage&&<div className="bonus">技能范围 · {w.area}%<span className={tone(damage.area.percent)}>{pct(damage.area.percent)}</span></div>}
    {damage&&<div className="bonus">首领秒伤 · {100-w.area}%<span>{round(damage.from)} → {damage.to==null?'—':round(damage.to)}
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

function Compare({result,active,choose,remove}:{
  result:TreeResult,active?:TreeCandidate,choose:(id:number,step?:number)=>void,remove?:(id:number)=>void
}){
  const [complete,show]=useState(false)
  const removing=result.action==='refund'
  return <section className="pathComparison">
    <div className="line"><h2>{removing?'退点对比':'路线对比'}</h2><small>相对原方案</small>
      {removing?result.search&&result.search.compared>0&&<small>已比较 {result.search.compared} 种组合 · {result.search.bounded?'有限搜索':'全部组合'}</small>:<div className="segments">
        <button aria-pressed={!complete} onClick={()=>show(false)}>本阶段</button>
        <button aria-pressed={complete} onClick={()=>show(true)}>完整路线</button>
      </div>}
    </div>
    {result.routes.length?<div className="pathTable">
      <div className="pathRow"><span>{removing?'退回天赋':'目标天赋'}</span><span title={removing?'实际退回点数':'本阶段投入 / 完整路线所需点数'}>点数</span>
        <span>{result.goal==='requirements'?'补缺':removing?'总变化':'总收益'}</span><span>{removing?'每点变化':'每点收益'}</span>
        <span>输出</span><span>生存</span><span>跑图</span><span>生命</span><span>装备缺口</span></div>
      {result.routes.map((candidate,index)=>{
        const {id,name,stage,full,steps,cost,shortfall}=candidate
        const data=complete?full:stage
        const life=data.rows.find(r=>r.name==='生命上限')?.delta??0
        const output=data.output,def=data.defence.gain
        const key=removing?index+1:id
        const names=removing?steps.map(s=>stepName(s)+' #'+s.id).join(' → '):name+' #'+id
        return <div className="pathEntry" key={key}>
          <button className="pathRow" data-route={key} aria-pressed={active===candidate} onClick={()=>choose(key,complete?steps.length:undefined)}
            title={names+' · '+candidate.reason}>
            <span>{removing?<>{index+1} · {steps.map(stepName).join('、')}</>:<>{name} <small>#{id}</small></>}</span>
            <span>{!complete&&shortfall?<em>{stage.cost}/{cost}</em>:cost||'免费'}</span>
            <span className={tone(data.score)}>{gain(data.score,result.goal)}</span>
            <span className={tone(data.perPoint)}>{gain(data.perPoint,result.goal)}</span>
            <span data-axis="输出" className={tone(output)}>{pct(output)}</span>
            <span data-axis="生存" className={tone(def)}>{pct(def)}</span>
            <span data-axis="跑图" className={tone(data.travel.gain)}>{pct(data.travel.gain)}</span>
            <span className={tone(life)}>{signed(life)}</span>
            <span>{result.checkGear?gaps(data.gaps):'—'}</span>
          </button>
          {remove&&<button aria-label={'移除路线 '+name} onClick={()=>remove(id)}>×</button>}
        </div>
      })}
    </div>:<div className="pathEmpty">{removing?'没有可比较的退点组合，请检查点数、范围和规划目标。':'点击左侧结果或图上的节点加入对比，也可在上方选择推荐目标。'}</div>}
  </section>
}

type Props={
  action:'add'|'refund',
  library:Library,r:Route,mode:Mode,setMode:(m:Mode)=>void,start:number,nodes:Passive[],
  distance:Map<number,number>,hits:Set<number>,initial?:number,attr:number,option?:number,
  finder:(focused:number,chooseNode:(id:number)=>void,keep?:number[])=>ReactNode,switcher:ReactNode,save:(next:Library)=>void
}
export function TreeRoutes({action,library,r,mode,setMode,start,nodes,distance,hits,initial,attr,option,finder,switcher,save}:Props){
  const scenario=useContext(Scenario)
  const {c,group,choice,combo}=scenario
  const {opts:weights}=useRating()
  const {role,asc}=profession(r),ascendancy=!!node(start).branch
  const removing=action==='refund'
  const [budget,edit]=useState(removing?'1':ascendancy?'2':'5')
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
  const min=removing?1:0
  const valid=budget!==''&&Number.isInteger(+budget)&&+budget>=min&&+budget<=999
  const outcome=useMemo(()=>planTree(library,c,{
    action,points:valid?+budget:min,goal:goal==='manual'?undefined:goal,mode,ascendancy,weights,combo,
    ...(removing?{keep}:{targets:goal==='manual'?targets:undefined,attr:attribute,choices,sort})
  },group,choice),[library,c,combo,action,valid,budget,min,removing,keep,targets,goal,mode,ascendancy,attribute,choices,group,choice,weights,sort])
  const result=valid?outcome:{...outcome,routes:[],notes:[],search:undefined}
  const {skill,routes,target}=result
  const used=result.budget.used
  const allocated=ascendancy?used.asc:[used.shared,used.first,used.second][mode]
  const pointLabel=removing?'退回点数':'新增点数'
  const current=(removing?routes[(picked??1)-1]:routes.find(x=>x.id===picked))??routes[0]
  const step=current?Math.min(position??current.availableSteps,current.steps.length):0
  const cursor=current?.steps[step-1]
  const view=current&&previewStep(library,c,current,step,mode,group,choice)
  const focus=useMemo(()=>({id:current?.id??0,fitTrail:true}),[current,mode])
  const messages=[warning,scenario.notice,...result.notes].filter(Boolean)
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
    if(removing){
      if(!r.ids.includes(id)||!inRefundScope(r,id,mode,ascendancy)){warn('只能保留当前退点范围内已点亮的节点。');return}
      setKeep(keep.includes(id)?keep.filter(k=>k!==id):[...keep,id])
      choose()
      return
    }
    if(r.ids.includes(id)){warn('已点亮的节点会保留，请选新目标。');return}
    if(!distance.has(id)||node(id).kind==='start'){warn('该节点不可分配，请核对武器组、升华和前置选项。');return}
    if(!targets.includes(id)){
      if(targets.length>=5){warn('已选 5 条路线，请先移除一条。');return}
      setTargets([...targets,id])
    }
    setGoal('manual');choose(id)
  }
  function remove(id:number){
    setTargets(targets.filter(k=>k!==id))
    choose(current?.id===id?undefined:current?.id)
  }
  function changeChoice(id:number,value:number){
    if(!manual){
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
    const title=removing?'退回 '+view.cost+' 点 · '+stepName(cursor):current.name+(step<current.steps.length?' · 第 '+step+' 步':'')
    save(copyTreePlan(library,view.route,mode,title))
  }
  return <>
    <section className="treeControls routeControls">
      {switcher}
      <label>{pointLabel}<input type="number" aria-label={pointLabel} min={min} max="999" value={budget} aria-invalid={!valid}
        onChange={e=>{edit(e.target.value);if(removing)choose();else seek(undefined)}}/></label>
      <label>规划目标<select aria-label="规划目标" value={goal} onChange={e=>{setGoal(e.target.value as keyof typeof goals);choose()}}>
        {Object.entries(removing?treeGoals:goals).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>
      <label>{removing?'退点范围':'分配给'}<select value={mode} disabled={ascendancy} onChange={e=>{setMode(+e.target.value as Mode);setKeep([]);choose()}}>
        {groups.map((name,i)=><option value={i} key={i}>{name}</option>)}
      </select></label>
      {removing?<button disabled={!keep.length} onClick={()=>{setKeep([]);choose()}}>清除保留 · {keep.length}</button>:
      <label>沿途属性<select value={attribute??'auto'} onChange={e=>{
        setAttr(e.target.value==='auto'?undefined:+e.target.value as TreeRequest['attr'])
        setChoices(Object.fromEntries(Object.entries(choices).filter(([k])=>node(+k).kind!=='attribute')))
      }}>
        <option value="auto">{goal==='requirements'?'优先补缺':'默认力量'}</option>
        {attributes.map((k,i)=><option key={k} value={i}>{k}</option>)}
      </select></label>}
      <small>{ascendancy?asc?.name:role.name} · {removing?'已分配':ascendancy?'升华剩余':'普通剩余'} <strong>{removing?allocated:result.budget.left}</strong> 点</small>
      {(!removing||result.goal==='weighted')&&<div className="routeScoring">
        {result.goal==='weighted'&&<RatingSummary/>}
        {!manual&&!removing&&<label>推荐排序<select aria-label="推荐排序" value={result.sort}
          onChange={e=>{setSort(e.target.value as TreeRequest['sort']);choose()}}>
          <option value="perPoint">每点收益优先</option><option value="total">总收益优先</option>
        </select></label>}
      </div>}
    </section>
    <div className={'planner routePlanner'+(removing?' refundPlanner':'')}>
      {finder(current?.id??start,add,keep)}
      <div className="routeCenter">
        <TreeMap route={r} mode={mode} nodes={nodes} start={start} selected={cursor?.id??current?.id??start}
          hits={hits} trail={current?.steps.map(s=>s.id)??[]} distance={distance} focus={focus}
          preview={current||removing?{step,available:current?.availableSteps??0,choices:current?.full.route.choices??r.choices,removing}:undefined}
          select={id=>{
            const i=current?.steps.findIndex(s=>s.id===id)??-1
            if(i>=0)seek(i+1)
            else add(id)
          }}/>
        <Compare result={result} active={current} choose={choose} remove={manual?remove:undefined}/>
      </div>
      <section className="inspector routeInspector" ref={inspector}>
        <div className="routeContext">
          <strong>{skill?(skill.index<0?'':'#'+(skill.index+1)+' ')+skill.name+' · '+skill.part:'仅比较属性'}</strong>
          <small>{groups[result.mode]} · {target.name} Lv.{target.level} · {result.seconds} 秒 · {c.distance} 米</small>
          <small>沿用「怪物」设置 · 范围 {weights.area}% · 首领秒伤 {100-weights.area}%</small>
          {manual&&targets.length>routes.length&&<button onClick={()=>{setTargets(routes.map(r=>r.id));choose()}}>移除不可达目标</button>}
          {!valid&&<em role="alert">请输入 {min} 到 999 的整数。</em>}
          {messages.map((s,i)=><small className="planMessage" role="status" key={i}>{s}</small>)}
        </div>
        {current?<div key={current.id} className="routeBody">
          <div className="routeHeading">
            <div className="line"><h2>{current.name}</h2><small>{removing?'共 '+current.steps.length+' 步':'#'+current.id+' · 共 '+current.cost+' 点'}</small></div>
            {!removing&&node(current.id).name!==current.name&&<small>原名 · {node(current.id).name}</small>}
            {current.shortfall?<em>{current.availableSteps?'本阶段到第 '+current.availableSteps+' 步':'本阶段无法新增'}，还差 {current.shortfall} 点</em>:
              <span className={removing?tone(current.score):'gain'}>{current.reason}</span>}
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
            {removing&&<small>已退回 {view.cost} 点 · {ascendancy?'额外普通点数减少 '+(used.granted-view.counts.granted):'普通总占用减少 '+(used.total-view.counts.total)} 点</small>}
            {step>current.availableSteps&&<em>超出本阶段预算，仅供预览</em>}
            <div className="line">
              {step!==current.availableSteps&&<button onClick={()=>seek(current.availableSteps)}>{removing?'回到最后一步':'回到本阶段'}</button>}
              <button className="primary" disabled={!valid||!step||step>current.availableSteps||removing&&!view.cost} onClick={saveStep}>另存为新方案</button>
            </div>
            <small>仅复制到第 {step} 步，保留原方案</small>
          </div>
          <Gains result={result} view={view}/>
        </div>:removing?<div className="routeHelp">
          <h2>怎么退点损失最少？</h2>
          <div>选择已有天赋的分组，输入要退回的点数。点击左侧节点可指定保留，再点一次取消。</div>
          <small>只比较恰好退回指定点数、其余天赋保持连通的方案。其他分组不会被连带退回。</small>
        </div>:<div className="routeHelp">
          <h2>接下来怎么加点？</h2>
          <div>在左侧搜索目标，或直接点选树上的节点。最多可同时比较 5 条路线。</div>
          <div>选择「综合收益」可调整输出、生存和跑图配比，也可以只看单项收益或装备属性需求。</div>
          <small>点数不足时仍可预览完整路线。需要调整总预算或职业时，请切回手动加点。</small>
        </div>}
      </section>
    </div>
    <details className="treeNotes"><summary>推荐依据与限制</summary>
      {removing?<div>只退所选范围的天赋，其他分组、指定保留和特殊费用节点不动。每一步都检查连通性，免费子选项先退、不计点。可在左侧点击节点切换保留，切换范围会清空保留。图上数字表示退点顺序。</div>:
        <div>保留已点亮天赋，每个目标只比较一条最短路线。自动推荐考察预算内最近的 256 个候选，跳过基石和特殊费用路径。手动指定可以查看更远的目标。</div>}
      <div>综合收益按输出、生存、跑图的相对增幅加权，无法计算的指标不参与。输出按技能范围与首领秒伤加权，生存看平均承伤和最弱一击线，跑图默认看移动速度。可在顶部「评分权重」调整配比、承伤条件和跑图方式。</div>
      {removing?<div>按退回指定点数后的总变化从高到低排序，负值表示损失。组合较多时仅继续比较部分路线，表头会标明有限搜索。属性需求和未计入效果请另行核对，零变化不保证没有损失。</div>:
        <div>每点收益按所选目标的总收益除以实际新增点数，包含沿途过路点。免费选项不计算比值。指定节点按选择顺序列出，本阶段只算预算内的投入和收益。</div>}
      <div>装备需求比较力量、敏捷和智慧的缺口缩减之和，每项取各槽位最大缺口，扣除装备自身的固定加成。</div>
      <div>未核对任务奖励、武器组资格、珠宝效果、特殊点数及部分装备和技能机制。选择分组时按该组比较，共享和升华按方案当前武器组比较。切换方案或离开页面会清除未另存的预览。</div>
    </details>
  </>
}
