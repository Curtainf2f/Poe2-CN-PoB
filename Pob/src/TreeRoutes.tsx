import {useContext,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Scenario} from './BattlePanel'
import {round} from './character'
import {attributes,node,profession,resolve,type Mode,type Passive,type Route} from './passives'
import type {Library} from './plans'
import {RatingSummary,useRating} from './GlobalRating'
import {TreeMap} from './TreeMap'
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

function Gains({result,view}:{result:TreeResult,view:Outcome}){
  const {rows,damage,defence,travel,bonuses,omitted,issues,notes}=view
  const {goal,weights:w}=result
  const movement=[['步行',w.walk,travel.walk],['攻击位移',w.dash,travel.dash],['传送',w.blink,travel.blink]] as const
  return <div className="stepGains">
    <h4>累计收益 <small>已投入 {view.cost} 点 · 相对原方案</small></h4>
    <div className="bonus">{goal==='requirements'?'属性缺口缩减':goals[goal]}
      <span className={tone(view.score)}>{gain(view.score,goal)}　每点 {gain(view.perPoint,goal)}</span></div>
    {damage&&<div className="bonus">主目标秒伤<span>{round(damage.from)} → {damage.to==null?'—':round(damage.to)}
      <span className={tone(damage.percent)}>　{pct(damage.percent)}</span></span></div>}
    <div className="bonus" title={'平均承伤 '+(100-w.oneShot)+'%，最弱一击线 '+w.oneShot+'%'}>综合生存
      <span className={tone(defence.gain)}>{pct(defence.gain)}</span></div>
    <small>平均承伤 {pct(defence.mean)} · 最弱一击线 {pct(defence.limit)}</small>
    <div className="bonus">跑图<span className={tone(travel.gain)}>{pct(travel.gain)}</span></div>
    <small>{movement.filter(([,weight])=>weight)
      .map(([name,weight,value])=>name+'（权重 '+weight+'）'+pct(value)).join(' · ')||'未分配跑图权重'}</small>
    {!!Object.values(result.gaps).some(Boolean)&&<div className="bonus">装备缺口<span>{gaps(result.gaps)} → {gaps(view.gaps)}</span></div>}
    {rows.map(r=><div key={r.name} className="bonus">{r.name}
      <span>{r.from}{r.unit} → {r.to}{r.unit}　<span className={tone(r.delta)}>{signed(r.delta)}{r.unit}</span></span></div>)}
    {!!Object.keys(bonuses).length&&<div className="addedStats">
      <small>新增天赋加成</small>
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
  result:TreeResult,active?:number,choose:(id:number,step?:number)=>void,remove?:(id:number)=>void
}){
  const [complete,show]=useState(false)
  return <section className="pathComparison">
    <div className="line"><h2>路线对比</h2><small>相对原方案</small>
      <div className="segments">
        <button aria-pressed={!complete} onClick={()=>show(false)}>本阶段</button>
        <button aria-pressed={complete} onClick={()=>show(true)}>完整路线</button>
      </div>
    </div>
    {result.routes.length?<div className="pathTable">
      <div className="pathRow"><span>目标天赋</span><span title="本阶段投入 / 完整路线所需点数">点数</span>
        <span>{result.goal==='requirements'?'补缺':'总收益'}</span><span>每点收益</span>
        <span>秒伤</span><span>生存</span><span>跑图</span><span>生命</span><span>装备缺口</span></div>
      {result.routes.map(candidate=>{
        const {id,name,stage,full,steps,cost,shortfall}=candidate
        const data=complete?full:stage
        const life=data.rows.find(r=>r.name==='生命上限')?.delta??0
        const dps=data.damage?.percent,def=data.defence.gain
        return <div className="pathEntry" key={id}>
          <button className="pathRow" data-route={id} aria-pressed={active===id} onClick={()=>choose(id,complete?steps.length:undefined)}
            title={name+' #'+id+' · '+candidate.reason}>
            <span>{name} <small>#{id}</small></span>
            <span>{!complete&&shortfall?<em>{stage.cost}/{cost}</em>:cost||'免费'}</span>
            <span className={tone(data.score)}>{gain(data.score,result.goal)}</span>
            <span className={tone(data.perPoint)}>{gain(data.perPoint,result.goal)}</span>
            <span data-axis="秒伤" className={tone(dps)}>{pct(dps)}</span>
            <span data-axis="生存" className={tone(def)}>{pct(def)}</span>
            <span data-axis="跑图" className={tone(data.travel.gain)}>{pct(data.travel.gain)}</span>
            <span className={tone(life)}>{signed(life)}</span>
            <span>{result.checkGear?gaps(data.gaps):'—'}</span>
          </button>
          {remove&&<button aria-label={'移除路线 '+name} onClick={()=>remove(id)}>×</button>}
        </div>
      })}
    </div>:<div className="pathEmpty">点击左侧结果或图上的节点加入对比，也可在上方选择推荐目标。</div>}
  </section>
}

type Props={
  library:Library,r:Route,mode:Mode,setMode:(m:Mode)=>void,start:number,nodes:Passive[],
  distance:Map<number,number>,hits:Set<number>,initial?:number,attr:number,option?:number,
  finder:(focused:number,chooseNode:(id:number)=>void)=>ReactNode,switcher:ReactNode,save:(next:Library)=>void
}
export function TreeRoutes({library,r,mode,setMode,start,nodes,distance,hits,initial,attr,option,finder,switcher,save}:Props){
  const scenario=useContext(Scenario)
  const {c,group,choice}=scenario
  const {opts:weights}=useRating()
  const {role,asc}=profession(r),ascendancy=!!node(start).branch
  const [budget,edit]=useState(ascendancy?'2':'5')
  const [goal,setGoal]=useState<keyof typeof goals>(initial?'manual':'weighted')
  const [sort,setSort]=useState<TreeRequest['sort']>()
  const [targets,setTargets]=useState(initial?[initial]:[])
  const [attribute,setAttr]=useState<TreeRequest['attr']>(attr?attr as 1|2:undefined)
  const [choices,setChoices]=useState<Record<number,number>>(initial&&option!=null?{[initial]:option}:{})
  const [picked,pick]=useState(initial)
  const [position,seek]=useState<number>()
  const [warning,warn]=useState('')
  const manual=goal==='manual'
  const valid=budget!==''&&Number.isInteger(+budget)&&+budget>=0&&+budget<=999
  const result=useMemo(()=>planTree(library,c,{
    points:valid?+budget:0,targets:goal==='manual'?targets:undefined,goal:goal==='manual'?undefined:goal,
    mode,ascendancy,attr:attribute,choices,weights,sort
  },group,choice),[library,c,valid,budget,targets,goal,mode,ascendancy,attribute,choices,group,choice,weights,sort])
  const {skill,routes,target}=result
  const current=routes.find(x=>x.id===picked)??routes[0]
  const step=current?Math.min(position??current.availableSteps,current.steps.length):0
  const cursor=current?.steps[step-1]
  const view=current&&previewStep(library,c,current,step,mode,group,choice)
  const focus=useMemo(()=>({id:current?.id??0,fitTrail:true}),[current?.id,mode])
  const messages=[warning,scenario.notice,...result.notes].filter(Boolean)
  const list=useRef<HTMLDivElement>(null)
  const inspector=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    if(inspector.current)inspector.current.scrollTop=0
  },[current?.id])
  useLayoutEffect(()=>{
    const el=list.current
    const item=el?.querySelector<HTMLElement>('[aria-pressed=true]')
    if(!el||!item)return
    const top=item.getBoundingClientRect().top-el.getBoundingClientRect().top
    if(top<0||top+item.offsetHeight>el.clientHeight)el.scrollTop+=top-(el.clientHeight-item.offsetHeight)/2
  },[step,current?.id])
  function choose(id?:number,step?:number){
    pick(id);seek(step);warn('')
  }
  function add(id:number){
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
    if(!valid||!cursor||step>current.availableSteps)return
    const title=current.name+(step<current.steps.length?' · 第 '+step+' 步':'')
    save(copyTreePlan(library,view.route,mode,title))
  }
  return <>
    <section className="treeControls routeControls">
      {switcher}
      <label>新增点数<input type="number" aria-label="新增点数" min="0" max="999" value={budget} aria-invalid={!valid}
        onChange={e=>{edit(e.target.value);seek(undefined)}}/></label>
      <label>规划目标<select value={goal} onChange={e=>{setGoal(e.target.value as keyof typeof goals);choose()}}>
        {Object.entries(goals).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>
      <label>分配给<select value={mode} disabled={ascendancy} onChange={e=>{setMode(+e.target.value as Mode);choose()}}>
        {groups.map((name,i)=><option value={i} key={i}>{name}</option>)}
      </select></label>
      <label>沿途属性<select value={attribute??'auto'} onChange={e=>{
        setAttr(e.target.value==='auto'?undefined:+e.target.value as TreeRequest['attr'])
        setChoices(Object.fromEntries(Object.entries(choices).filter(([k])=>node(+k).kind!=='attribute')))
      }}>
        <option value="auto">{goal==='requirements'?'优先补缺':'默认力量'}</option>
        {attributes.map((k,i)=><option key={k} value={i}>{k}</option>)}
      </select></label>
      <small>{ascendancy?asc?.name:role.name} · {ascendancy?'升华':'普通'}剩余 <strong>{result.budget.left}</strong> 点</small>
      <div className="routeScoring">
        {result.goal==='weighted'&&<RatingSummary/>}
        {!manual&&<label>推荐排序<select aria-label="推荐排序" value={result.sort}
          onChange={e=>{setSort(e.target.value as TreeRequest['sort']);choose()}}>
          <option value="perPoint">每点收益优先</option><option value="total">总收益优先</option>
        </select></label>}
      </div>
    </section>
    <div className="planner routePlanner">
      {finder(current?.id??start,add)}
      <div className="routeCenter">
        <TreeMap route={r} mode={mode} nodes={nodes} start={start} selected={cursor?.id??current?.id??start}
          hits={hits} trail={current?.steps.map(s=>s.id)??[]} distance={distance} focus={focus}
          preview={current&&{step,available:current.availableSteps,choices:current.full.route.choices}}
          select={id=>{
            const i=current?.steps.findIndex(s=>s.id===id)??-1
            if(i>=0)seek(i+1)
            else add(id)
          }}/>
        <Compare result={result} active={current?.id} choose={choose} remove={manual?remove:undefined}/>
      </div>
      <section className="inspector routeInspector" ref={inspector}>
        <div className="routeContext">
          <strong>{skill?'#'+(skill.index+1)+' '+skill.name+' · '+skill.part:'仅比较属性'}</strong>
          <small>{groups[result.mode]} · {target.name} Lv.{target.level} · {result.seconds} 秒 · {c.distance} 米</small>
          <small>沿用「怪物」战斗条件 · 模型估算</small>
          {manual&&targets.length>routes.length&&<button onClick={()=>{setTargets(routes.map(r=>r.id));choose()}}>移除不可达目标</button>}
          {!valid&&<em role="alert">请输入 0 到 999 的整数。</em>}
          {messages.map((s,i)=><small className="planMessage" role="status" key={i}>{s}</small>)}
        </div>
        {current?<div key={current.id} className="routeBody">
          <div className="routeHeading">
            <div className="line"><h2>{current.name}</h2><small>#{current.id} · 共 {current.cost} 点</small></div>
            {node(current.id).name!==current.name&&<small>原名 · {node(current.id).name}</small>}
            {current.shortfall?<em>{current.availableSteps?'本阶段到第 '+current.availableSteps+' 步':'本阶段无法新增'}，还差 {current.shortfall} 点</em>:
              <span className="gain">{current.reason}</span>}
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
            <strong>{cursor.name} · #{cursor.id}</strong>
            {cursor.effects.map((s,i)=><div key={i}>{s}</div>)}
            {cursor.choice!=null&&<label>第 {step} 步选择<select value={cursor.choice}
              onChange={e=>changeChoice(cursor.id,+e.target.value)}>
              {node(cursor.id).kind==='attribute'?attributes.map((key,i)=><option key={i} value={i}>{key}</option>):
                resolve(r,cursor.id).options?.map(o=><option key={o.id} value={o.id}>{o.stats.join('，')}</option>)}
            </select></label>}
          </div>}
          <div className="stepSave">
            <small>共享 {view.counts.shared} · Ⅰ {view.counts.first} · Ⅱ {view.counts.second} · 普通 {view.counts.total}/{r.budget+view.counts.granted} · 升华 {view.counts.asc}/8</small>
            {step>current.availableSteps&&<em>超出本阶段预算，仅供预览</em>}
            <div className="line">
              {step!==current.availableSteps&&<button onClick={()=>seek(current.availableSteps)}>回到本阶段</button>}
              <button className="primary" disabled={!valid||!step||step>current.availableSteps} onClick={saveStep}>另存为新方案</button>
            </div>
            <small>仅复制到第 {step} 步，保留原方案</small>
          </div>
          <Gains result={result} view={view}/>
        </div>:<div className="routeHelp">
          <h2>接下来怎么加点？</h2>
          <div>在左侧搜索目标，或直接点选树上的节点。最多可同时比较 5 条路线。</div>
          <div>选择「综合收益」可调整输出、生存和跑图配比，也可以只看单项收益或装备属性需求。</div>
          <small>点数不足时仍可预览完整路线。需要调整总预算或职业时，请切回手动加点。</small>
        </div>}
      </section>
    </div>
    <details className="treeNotes"><summary>推荐依据与限制</summary>
      <div>保留已点亮天赋，每个目标只比较一条最短路线。自动推荐考察预算内最近的 256 个候选，跳过基石和特殊费用路径。手动指定可以查看更远的目标。</div>
      <div>综合收益按输出、生存、跑图的相对增幅加权，无法计算的指标不参与。输出采用主目标秒伤，生存看平均承伤和最弱一击线，跑图默认看移动速度。可在顶部「评分权重」调整配比、承伤条件和跑图方式。</div>
      <div>每点收益按所选目标的总收益除以实际新增点数，包含沿途过路点。免费选项不计算比值。指定节点按选择顺序列出，本阶段只算预算内的投入和收益。</div>
      <div>装备需求比较力量、敏捷和智慧的缺口缩减之和，每项取各槽位最大缺口，扣除装备自身的固定加成。</div>
      <div>未核对任务奖励、武器组资格、珠宝效果、特殊点数及部分装备和技能机制。选择分组时按该组比较，共享和升华按方案当前武器组比较。切换方案或离开页面会清除未另存的预览。</div>
    </details>
  </>
}
