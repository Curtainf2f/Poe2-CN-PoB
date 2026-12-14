import {useContext,useState} from 'react'
import {NumberField,Scenario} from './BattlePanel'
import {ids} from './battleRules'
import {round} from './character'
import {skills,type Link} from './gems'
import {channel,defaultCombo,effects,makeStep,maxSteps,resolveStep,selectable,utility,type ComboStep} from './comboSteps'
import type {simulateCombo} from './combo'
import './combo.css'

type Result=ReturnType<typeof simulateCombo>
const display=(from:number,to?:number,unit='')=>round(from)+unit+(to==null?'':' → '+round(to)+unit)
const percent=(r:Result,i:number)=>r.rows[i].uptime*100/r.seconds

function Amount({label,value,change,min,max,step=1}:{label:string,value:number,change:(v:number)=>void,min:number,max:number,step?:number}){
  const [draft,edit]=useState<string>()
  return <label>{label}<input type="number" value={draft??value} step={step} min={min} max={max}
    onChange={e=>{
      const v=e.target.valueAsNumber
      edit(e.target.value)
      if(Number.isFinite(v)&&v>=min&&v<=max)change(step===1?Math.round(v):v)
    }} onBlur={()=>edit(undefined)}/></label>
}

export function OutputModes({onCombo}:{onCombo?:()=>void}){
  const {combo,setCombo}=useContext(Scenario)
  return <div className="ratingModes">
    <button aria-pressed={!combo.enabled} onClick={()=>setCombo({...combo,enabled:false})}>单技能</button>
    <button aria-pressed={combo.enabled} onClick={()=>{setCombo({...combo,enabled:true});onCombo?.()}}>技能连招</button>
  </div>
}

export function ComboEditor({groups}:{groups:Link[]}){
  const {combo,setCombo,c,change,comboSaved}=useContext(Scenario)
  const {steps}=combo
  const write=(steps:ComboStep[])=>setCombo({enabled:true,steps})
  const available=groups.filter(g=>selectable(g)&&(!c.simple||!utility(g.id)))
  const has=(id:string)=>steps.some(s=>s.enabled&&s.skill?.id===id)
  function pick(value:string){
    return makeStep(groups,effects.find(e=>e===value)??groups[Number(value)])
  }
  function choices(){
    return <>
      <optgroup label="已启用的技能组">{available.map(g=><option key={groups.indexOf(g)} value={groups.indexOf(g)}>
        第 {groups.indexOf(g)+1} 组 · {skills.get(g.id)?.name}</option>)}</optgroup>
      <optgroup label="自定义增减益">{effects.map(e=><option key={e} value={e}>{e}</option>)}</optgroup>
    </>
  }
  const preset=defaultCombo(groups)
  const visible=steps.flatMap((s,i)=>c.simple&&utility(s.skill?.id)?[]:[i])
  return <div className="comboEdit">
    <div className="comboOptions">
      <NumberField k="seconds" title="观察秒数" min={1} max={300}/>
      {!c.simple&&has(ids.banner)&&<NumberField k="glory" title="初始荣耀" min={0} max={100}/>}
      {has(ids.charged)&&<NumberField k="projectiles" title="主目标投射物" min={0} max={100}/>}
      <label>起始姿态<select value={c.stance} onChange={e=>change({...c,stance:+e.target.value})}>
        {['普通','就绪','血','沙'].map((s,i)=><option value={i} key={s}>{s}</option>)}</select></label>
    </div>
    {visible.map((i,n)=>{
      const s=steps[i],position=n+1
      const {group,error}=resolveStep(groups,s)
      const id=s.skill?.id
      const patch=(v:Partial<ComboStep>)=>write(steps.map((x,j)=>j===i?{...x,...v}:x))
      function move(to:number){
        write(steps.map((x,j)=>j===i?steps[to]:j===to?s:x))
      }
      return <div className={'comboStep'+(s.enabled?'':' mutedStep')} key={i+'-'+(id??s.effect)}>
        <div className="comboHead">
          <label><input type="checkbox" aria-label={'启用第 '+position+' 步'} checked={s.enabled}
            onChange={e=>patch({enabled:e.target.checked})}/>{position}</label>
          <select aria-label={'第 '+position+' 步技能或效果'} value={s.effect??(error?'':groups.indexOf(group!))}
            onChange={e=>write(steps.map((x,j)=>j===i?pick(e.target.value):x))}>
            {error&&<option value="" disabled>{skills.get(id??'')?.name} · {error}</option>}
            {choices()}
          </select>
          <button aria-label={'上移第 '+position+' 步'} disabled={!n} onClick={()=>move(visible[n-1])}>↑</button>
          <button aria-label={'下移第 '+position+' 步'} disabled={position===visible.length} onClick={()=>move(visible[n+1])}>↓</button>
          <button aria-label={'移除第 '+position+' 步'} onClick={()=>write(steps.filter((_,j)=>i!==j))}>移除</button>
        </div>
        <div className="comboOptions">
          {id&&!utility(id)&&<Amount label="连续次数" value={s.repeat} change={repeat=>patch({repeat})} min={1} max={20}/>}
          <Amount label="每几轮使用" value={s.every} change={every=>patch({every})} min={1} max={20}/>
          {channel(id)&&<>
            <label><input type="checkbox" checked={s.hold} onChange={e=>patch({hold:e.target.checked})}/>长按进入就绪</label>
            <label><input type="checkbox" checked={s.frenzy} onChange={e=>patch({frenzy:e.target.checked})}/>消耗狂怒球</label>
          </>}
          {s.effect&&<>
            {s.effect!=='护甲完全粉碎'&&<Amount label="幅度 %" value={s.amount} change={amount=>patch({amount})} min={-99} max={1000} step={0.1}/>}
            <Amount label="持续秒数" value={s.seconds} change={seconds=>patch({seconds})} min={0.1} max={300} step={0.1}/>
            <Amount label="施放秒数" value={s.cast} change={cast=>patch({cast})} min={0} max={10} step={0.1}/>
          </>}
          {id===ids.banner&&<small>荣耀满且光环结束后放置</small>}
          {id===ids.cry&&<small>冷却和魔力允许时使用，保留就绪</small>}
          {id===ids.charged&&<small>就绪时自动回旋并发射投射物</small>}
        </div>
      </div>
    })}
    <div className="comboAdd"><select aria-label="添加技能或增减益" value="" disabled={steps.length>=maxSteps}
      onChange={e=>write([...steps,pick(e.target.value)])}>
      <option value="" disabled>{steps.length>=maxSteps?'已达 16 步上限':'＋ 添加技能或增减益'}</option>
      {choices()}
    </select><button onClick={()=>write(preset.steps)}>{preset.enabled?'恢复沙暴斩连招':'恢复默认顺序'}</button></div>
    <small>从第 1 轮开始循环。每 2 轮使用表示第 1、3、5 轮尝试施放。同名自定义效果持续期间跳过，施放耗时大于 0 会打断就绪。</small>
    <small>顺序按方案保存。{c.simple?'战旗与威吓由「怪物」开关控制，已跳过这两类步骤。':'战旗与威吓按连招步骤施放。'}</small>
    {!comboSaved&&<em>本机保存失败，这次修改只在当前页面有效。</em>}
  </div>
}

function Timeline({result:r}:{result:Result}){
  const {c}=useContext(Scenario)
  return <div className="comboLog">
    <div><span>轮次</span><span>完成时间</span><span>动作</span><span>魔力</span>{!c.simple&&<span>荣耀</span>}</div>
    {r.timeline.map((e,i)=><div key={i}><span>{e.round}</span><span>{round(e.end)} 秒</span>
      <span>{e.label}</span><span>{round(e.mana)}</span>{!c.simple&&<span>{round(e.glory)}</span>}</div>)}
    {r.timeline.length<r.actions&&<small>仅显示前 {r.timeline.length} 步。</small>}
    {r.unfinished&&<small>观察结束时「{r.unfinished}」尚未完成，已计消耗，未计伤害。</small>}
  </div>
}

export function ComboPanel({groups,before,after}:{groups:Link[],before?:Result,after?:Result}){
  const {combo,c}=useContext(Scenario)
  const [editing,edit]=useState(false)
  const [trial,showTrial]=useState(false)
  const usable=after?.error?undefined:after
  const notes=[...(before?.notes??[]).map(s=>after&&!after.notes.includes(s)?'当前 · '+s:s),
    ...(after?.notes??[]).filter(s=>!before?.notes.includes(s)).map(s=>'试穿后 · '+s)]
  return <section className="comboPanel">
    <nav><h2>输出循环</h2>
      <OutputModes onCombo={()=>edit(true)}/>
      {combo.enabled&&<button aria-expanded={editing} onClick={()=>edit(!editing)}>{editing?'收起设置':'编辑连招'}</button>}
    </nav>
    {before&&<>
      <div className="comboStrip">
        {before.rows.map((r,i)=>{
          if(!r.enabled)return null
          const next=usable?.rows[i],s=combo.steps[i]
          const support=!!s.effect||utility(s.skill?.id)
          return <div key={i} className={support?'comboSupport':''}>
            <b>{r.name}{channel(s.skill?.id)&&s.hold?' · 长按':''}</b>
            <div>{display(r.casts,next?.casts,' 次')}</div>
            <small>{support?'覆盖 '+display(percent(before,i),usable&&percent(usable,i),'%'):
              s.skill?.id===ids.charged?'回旋 '+display(r.spins,next?.spins,' 次'):
              '用时 '+display(r.elapsed,next?.elapsed,' 秒')}</small>
          </div>
        })}
      </div>
      {editing&&<ComboEditor groups={groups}/>}
      {!before.error&&<div className="comboFoot">
        <small>总伤害 {display(before.damage,usable?.damage)}　剩余魔力 {display(before.mana,usable?.mana)}　等待 {display(before.wait,usable?.wait,' 秒')}</small>
        {notes.map(s=><small key={s}>{s}</small>)}
      </div>}
      <details>
        <summary>伤害占比与施放顺序{usable?' · 当前 → 试穿':''}</summary>
        {before.rows.map((r,i)=>r.enabled&&(r.damage>0||!!usable?.rows[i].damage)&&
          <div key={i} className="comboShare"><span>{r.name}{combo.steps[i].skill?.id===ids.cry?'震波':''}</span>
          <span>{display(r.damage,usable?.rows[i].damage)}</span>
          <span>{display(100*r.damage/(before.damage||1),usable&&100*usable.rows[i].damage/(usable.damage||1),'%')}</span></div>)}
        {usable&&<div className="ratingModes"><button aria-pressed={!trial} onClick={()=>showTrial(false)}>当前顺序</button>
          <button aria-pressed={trial} onClick={()=>showTrial(true)}>试穿后顺序</button></div>}
        <Timeline result={trial&&usable?usable:before}/>
        <small>按动作开始时的攻速和增益估算，完成时结算击中。{c.simple?'战旗和威吓在「怪物」中设置。':'荣耀按期望值计算。'}沙盘按间隔结算。观察期末未完成的动作不计伤害。</small>
      </details>
    </>}
  </section>
}
