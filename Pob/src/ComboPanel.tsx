import {useContext,useState} from 'react'
import {NumberField,Scenario} from './BattlePanel'
import {ids} from './battleRules'
import {weaponLabel,type WeaponSet} from './equipment'
import {round} from './character'
import {skills,type Link} from './gems'
import {availablePresets,channel,cooldownTargets,dagger,defaultCombo,effects,ferociousRoar,makeStep,maxSteps,resolveStep,selectable,supportStep,utility,type ComboStep} from './comboSteps'
import type {simulateCombo} from './combo'
import {CalculationNotes} from './CalculationNotes'
import './combo.css'

type Result=ReturnType<typeof simulateCombo>
const display=(from:number,to?:number,unit='')=>round(from)+unit+(to==null?'':' → '+round(to)+unit)
const percent=(r:Result,i:number)=>r.seconds?r.rows[i].uptime*100/r.seconds:0

function Amount({label,value,change,min,max,step=1}:{label:string,value:number,change:(v:number)=>void,min:number,max:number,step?:number}){
  const [draft,edit]=useState<string>()
  return <label>{label}<input type="number" value={draft??value} step={step} min={min} max={max}
    onChange={e=>{
      const v=e.target.valueAsNumber
      edit(e.target.value)
      if(Number.isFinite(v)&&v>=min&&v<=max)change(step===1?Math.round(v):v)
    }} onBlur={()=>edit(undefined)}/></label>
}

export function OutputModes(){
  const {combo,setCombo,automatic}=useContext(Scenario)
  return <div className="ratingModes">
    <button aria-pressed={!combo.enabled} onClick={()=>setCombo({...combo,enabled:false})}>单技能</button>
    <button aria-pressed={combo.enabled} onClick={()=>setCombo({...combo,enabled:true})}>技能连招</button>
    <small>{automatic?combo.enabled?'自动预设':'自动选择':'手动设置'}</small>
    {!automatic&&<button title="根据当前启用的技能重新匹配预设" onClick={()=>setCombo()}>恢复自动</button>}
  </div>
}

export function ComboEditor({groups,sets}:{groups:Link[],sets:readonly WeaponSet[]}){
  const {combo,setCombo,c,change,scene,automatic}=useContext(Scenario)
  const {steps}=combo
  const write=(steps:ComboStep[])=>setCombo({enabled:true,steps})
  const available=groups.filter(g=>selectable(g)&&(!c.simple||!utility(g.id)))
  const has=(id:string)=>steps.some(s=>s.enabled&&s.skill?.id===id&&!resolveStep(groups,s).error)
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
  const presets=availablePresets(groups)
  const preset=defaultCombo(groups)
  const visible=steps.flatMap((s,i)=>c.simple&&utility(s.skill?.id)?[]:[i])
  return <div className="comboEdit">
    {!!presets.length&&<div className="line presetOptions">
      <small>{automatic?'已自动匹配 '+presets[0].name+'，每个必需技能均只启用一组。':'套用预设会替换当前步骤。'}</small>
      {presets.map(p=><button key={p.name} onClick={()=>write(p.steps)}>套用 {p.name}</button>)}
    </div>}
    <div className="comboOptions">
      <div className="gainTabs" role="group" aria-label="连招统计方式">
        <button aria-pressed={c.rounds===1} onClick={()=>change({...c,rounds:1})}>单轮</button>
        <button aria-pressed={c.rounds>1} onClick={()=>change({...c,rounds:c.rounds===1?10:c.rounds})}>多轮</button>
      </div>
      {c.rounds>1&&<NumberField key="rounds" k="rounds" title="循环次数" min={2} max={300} initial={10}/>}
      {visible.some(i=>steps[i].enabled&&resolveStep(groups,steps[i]).mode)&&<NumberField k="swapSeconds" title="每次切换武器组（秒）" min={0} max={10} step={0.01}/>}
      {!c.simple&&has(ids.banner)&&<NumberField k="glory" title="初始荣耀" min={0} max={100}/>}
      {has(ids.charged)&&<NumberField k="projectiles" title="主目标投射物" min={0} max={100}/>}
      {has(dagger.knives)&&<NumberField k="hits:EtherealKnivesPlayer" title="每次命中主目标的匕首数" min={1} max={100} step={0.1}/>}
    </div>
    <small>{c.rounds===1?'完整施放一次，不预热。收招后自动结算延迟击中、点燃、流血和中毒，余伤时间计入总用时。':
      '连续施放，跨轮保留冷却、魔力与持续伤害。换装和市集另预热 2 轮。'}</small>
    {visible.map((i,n)=>{
      const s=steps[i],position=n+1
      const {group,error}=resolveStep(groups,s)
      const id=s.skill?.id
      const targets=cooldownTargets(steps,i,c.simple,c.rounds===1)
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
          {id&&<label>{group?.weaponSet?'技能限定':'武器组'}<select aria-label={'第 '+position+' 步武器组'} disabled={!!group?.weaponSet} value={group?.weaponSet??s.mode??(s.followCurrent?'current':'')}
            onChange={e=>patch({followCurrent:e.target.value==='current',mode:Number(e.target.value) as WeaponSet||undefined})}>
            <option value="current">沿用当前组</option><option value="">回到起手组</option>{sets.map(n=><option key={n} value={n}>固定 {weaponLabel(n)}</option>)}
            {s.mode===3&&!sets.includes(3)&&<option value={3} disabled>Ⅲ 未解锁</option>}
          </select></label>}
          {(targets.size>0||s.untilReady)&&<label>重复方式
            <select aria-label={'第 '+position+' 步重复方式'} value={s.untilReady??''}
              onChange={e=>patch({untilReady:e.target.value||undefined})}>
              <option value="">固定次数</option>
              {s.untilReady&&!targets.has(s.untilReady)&&<option disabled value={s.untilReady}>
                {skills.get(s.untilReady)?.name??'冷却技能'} · 请重新选择</option>}
              {[...targets].map(target=><option key={target} value={target}>直到{skills.get(target)?.name}可用</option>)}
            </select>
          </label>}
          {id&&!supportStep(id)&&!s.untilReady&&<Amount label="连续次数" value={s.repeat} change={repeat=>patch({repeat})} min={1} max={20}/>}
          {c.rounds>1&&<Amount label="每几轮使用" value={s.every} change={every=>patch({every})} min={1} max={20}/>}
          {id===dagger.shroud&&<label><input type="checkbox" checked={!!s.resetOnKill}
            onChange={e=>patch({resetOnKill:e.target.checked})}/>脱离潜行后击杀重置冷却</label>}
          {id===dagger.assault&&<Amount label="冲刺命中上限（0 为全部）" value={s.shadeHits??0}
            change={shadeHits=>patch({shadeHits})} min={0} max={20}/>}
          {s.untilReady&&<small>至少施放一次。指定技能恢复可用后，完成当前动作再继续下一步。</small>}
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
          {id===ids.cry&&<small>冷却结束后尝试使用，保留就绪</small>}
          {id===ferociousRoar&&<small>需要魔符，冷却中跳过。开启动态怒火时按范围内敌人威力回怒。</small>}
          {id===ids.charged&&<small>就绪时自动回旋并发射投射物</small>}
        </div>
      </div>
    })}
    <div className="comboAdd"><select aria-label="添加技能或增减益" value="" disabled={steps.length>=maxSteps}
      onChange={e=>write([...steps,pick(e.target.value)])}>
      <option value="" disabled>{steps.length>=maxSteps?'已达 16 步上限':'＋ 添加技能或增减益'}</option>
      {choices()}
    </select><button onClick={()=>write(preset.steps)}>恢复默认顺序</button></div>
    <details className="comboHelp"><summary>重复、换组与保存规则</summary>
    <small>按顺序执行一遍启用的步骤算一轮，连续次数在轮内完成。{c.rounds>1&&'每 2 轮使用表示第 1、3、5 轮尝试施放。'}同名自定义效果持续期间跳过，施放耗时大于 0 会打断就绪。</small>
    <small>限定武器组的技能会自动切组，优先于步骤设置。未限定的技能默认沿用上一步实际使用的武器组，可在「面板」选择起手组。切换耗时默认 0，可按实测填写。</small>
    <small>{scene==='mapping'?'刷图':'首领战'}顺序随方案独立保存。{groups.some(g=>g.enabled&&utility(g.id))&&(c.simple?'战旗与威吓由「战斗设置」开关控制，已跳过这两类步骤。':'战旗与威吓按连招步骤施放。')}</small>
    </details>
  </div>
}

function Timeline({result:r}:{result:Result}){
  const {c}=useContext(Scenario)
  return <div className="comboLog">
    <div><span>轮次</span><span>完成时间</span><span>动作</span><span>魔力</span>{!c.simple&&<span>荣耀</span>}</div>
    {r.timeline.map((e,i)=><div key={i}><span>{e.round}</span><span>{round(e.end)} 秒</span>
      <span>{weaponLabel(e.mode)} · {e.label}</span><span>{round(e.mana)}</span>{!c.simple&&<span>{round(e.glory)}</span>}</div>)}
    {r.timeline.length<r.actions&&<small>仅显示前 {r.timeline.length} 步。</small>}
    {r.unfinished&&<small>观察结束时「{r.unfinished}」尚未完成，已计消耗，未计伤害。</small>}
  </div>
}

export function ComboPanel({before,after,compact=false}:{before?:Result,after?:Result,compact?:boolean}){
  const {combo,c}=useContext(Scenario)
  const [trial,showTrial]=useState(false)
  const usable=after?.error?undefined:after
  const notes=[...(before?.notes??[]).map(s=>after&&!after.notes.includes(s)?'当前 · '+s:s),
    ...(after?.notes??[]).filter(s=>!before?.notes.includes(s)).map(s=>'试穿后 · '+s)]
  return <section className="comboPanel">
    {!compact&&<nav><h2>输出循环</h2><small>{before?.cycle?.rounds===1?'单轮 · 不预热':before?.cycle?'预热 '+before.cycle.warmup+' 轮 · 统计 '+before.cycle.rounds+' 个完整循环':
      combo.enabled?'技能连招 · '+c.rounds+' 轮':'单技能 · '+c.seconds+' 秒'}</small></nav>}
    {before&&<>
      {!compact&&<div className="comboStrip">
        {before.rows.map((r,i)=>{
          if(!r.enabled)return null
          const next=usable?.rows[i],s=combo.steps[i]
          const support=!!s.effect||utility(s.skill?.id)
          return <div key={i} className={support?'comboSupport':''}>
            <b>{r.mixed?'多组 · ':r.mode&&weaponLabel(r.mode)+' · '}{r.name}{channel(s.skill?.id)&&s.hold?' · 长按':''}</b>
            <div>{display(r.casts,next?.casts,' 次')}</div>
            <small>{support?'覆盖 '+display(percent(before,i),usable&&percent(usable,i),'%'):
              s.skill?.id===ids.charged?'回旋 '+display(r.spins,next?.spins,' 次'):
              '用时 '+display(r.elapsed,next?.elapsed,' 秒')}</small>
            {r.cooldown>0&&<small>冷却 {display(r.cooldown,next?.cooldown,' 秒')}{(r.cooldownWait>0||!!next?.cooldownWait)&&<> · 等待 {display(r.cooldownWait,next?.cooldownWait,' 秒')}</>}</small>}
            {r.reloadSeconds>0&&<small>含装填 {display(r.reloads,next?.reloads,' 次')} · {display(r.reloadSeconds,next?.reloadSeconds,' 秒')}</small>}
            {r.heated>0&&<small>消耗热度 {display(r.heated,next?.heated,' 次')}</small>}
          </div>
        })}
      </div>}
      {!before.error&&<div className="comboFoot">
        {before.rage&&<small>攻击起手平均怒火 {display(before.rage.average,usable?.rage?.average)}　结束时 {display(before.rage.end,usable?.rage?.end)}　预计回怒 {display(before.rage.gains,usable?.rage?.gains)} 次</small>}
        {before.ignite>0&&<small>点燃秒伤 {display(before.ignite,usable?.ignite)}　覆盖 {display(before.igniteUptime*100,usable&&usable.igniteUptime*100,'%')}
          {before.oilDps>0&&<>　其中油面附加 {display(before.oilDps,usable?.oilDps)} 秒伤</>}</small>}
        {before.oilBurn.connectedFirstIgnite.uptime>0&&<small>只踩相连油面（首火锁定假设，抗性前，不计入总伤）　
          来源点燃 {display(before.oilBurn.connectedFirstIgnite.sourceRawDps,usable?.oilBurn.connectedFirstIgnite.sourceRawDps)}　
          油面附伤 {display(before.oilBurn.connectedFirstIgnite.bonusRawDps,usable?.oilBurn.connectedFirstIgnite.bonusRawDps)}　
          合计 {display(before.oilBurn.connectedFirstIgnite.totalRawDps,usable?.oilBurn.connectedFirstIgnite.totalRawDps)} 秒伤</small>}
        {!compact&&before.cycle&&<>
          <small>每轮平均伤害 {display(before.cycle.averageDamage,usable?.cycle?.averageDamage)}　平均耗时 {display(before.cycle.averageSeconds,usable?.cycle?.averageSeconds,' 秒')}</small>
          {before.cycle.afterSeconds!=null&&<small>其中收招后自动结算 {display(before.cycle.afterSeconds,usable?.cycle?.afterSeconds,' 秒')}</small>}
          <small>总耗时 {display(before.seconds,usable?.seconds,' 秒')}（含冷却、回蓝和换组）</small>
        </>}
        <small>总伤害 {display(before.damage,usable?.damage)}　{c.manaLimited?'剩余魔力':'魔力充足模式 · 模拟余量'} {display(before.mana,usable?.mana)}　等待 {display(before.wait,usable?.wait,' 秒')}</small>
        <CalculationNotes notes={notes}/>
      </div>}
        {!!before.minions.length&&<div className="minionSummary">
          <strong>召唤物 {display(before.minionDamage/before.seconds,usable&&usable.minionDamage/usable.seconds)} 秒伤</strong>
          {before.minions.map(s=><small key={s.mode+'-'+s.group}>武器组 {weaponLabel(s.mode)} · {s.name} × {s.count}　{round(s.dps)} 秒伤 {s.reason}</small>)}
          <small>按各武器组实际停留时间折算常规直击，不占用连招动作。</small>
        </div>}
        <details>
        <summary>伤害占比与施放顺序{usable?' · 当前 → 试穿':''}</summary>
          {!!before.minions.length&&<div className="comboShare"><span>召唤物合计</span>
            <span>{display(before.minionDamage,usable?.minionDamage)}</span>
            <span>{display(100*before.minionDamage/(before.damage||1),usable&&100*usable.minionDamage/(usable.damage||1),'%')}</span></div>}
        {before.rows.map((r,i)=>r.enabled&&(r.damage>0||!!usable?.rows[i].damage)&&
          <div key={i} className="comboShare"><span>{r.mixed?'多组 · ':r.mode&&weaponLabel(r.mode)+' · '}{r.name}{combo.steps[i].skill?.id===ids.cry?'震波':''}{compact?' ×'+r.casts:''}</span>
          <span>{display(r.damage,usable?.rows[i].damage)}</span>
          <span>{display(100*r.damage/(before.damage||1),usable&&100*usable.rows[i].damage/(usable.damage||1),'%')}</span></div>)}
        {usable&&<div className="ratingModes"><button aria-pressed={!trial} onClick={()=>showTrial(false)}>当前顺序</button>
          <button aria-pressed={trial} onClick={()=>showTrial(true)}>试穿后顺序</button></div>}
        <Timeline result={trial&&usable?usable:before}/>
        <small>按动作开始时的攻速和增益估算，完成时结算击中。{c.simple?'战旗和威吓在「战斗设置」中设置。':'荣耀按期望值计算。'}沙盘按间隔结算。{before.cycle?.warmup?'时间从预热结束起算，保留预热积累的状态。':before.cycle?.rounds===1?'收招后自动结算余伤。':'统计到最后一轮动作结束，之后的持续伤害不计入。'}</small>
      </details>
    </>}
  </section>
}
