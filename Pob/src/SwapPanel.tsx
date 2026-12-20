import {CalculationNotes} from './CalculationNotes'
import {comparisons} from './comparison'
import {useContext,useMemo} from 'react'
import {Scenario} from './BattlePanel'
import {assessSwap,baseline,type Assessment} from './assessment'
import type {AttributeShift} from './attributePoints'
import type {Plan} from './plans'
import {round} from './character'
import {areaText} from './output'
import {combinedOutput} from './rating'
import {SceneGains,useRating} from './GlobalRating'
import {display,labels} from './totals'
import {weaponLabel,type Item,type Gear} from './equipment'

function describe(items:Item[],id?:number){
  if(id===undefined) return '空'
  const item=items[id]
  const damage=item.physicalDamage
  return ['#'+(id+1),item.base||item.name,damage && ('物伤 '+damage.min+'–'+damage.max),...item.skills].filter(Boolean).join(' ')
}

const signed=(n:number)=>(round(n)>0?'+':'')+round(n)
function CharacterChanges({result:r}:{result:Assessment}){
  const {dpsLabel}=useContext(Scenario)
  const d=r.damage
  const {opts}=useRating()
  const {output,scenes}=combinedOutput(r,opts)
  return <div className="swapResult">
    <div className="swapTitle">角色试穿 <small>武器组 {weaponLabel(r.mode)} · 主副手仅改本组</small></div>
    {r.issues.length>0&&<div className="swapWarning"><strong>当前条件未满足 · 仅供规划</strong>
      {r.issues.map((s,i)=><small key={i}>{s}</small>)}</div>}
    {d?<><small>{d.name}{d.index>=0&&' · 第 '+(d.index+1)+' 组'}{d.part&&' · '+d.part} · {r.target.name} Lv.{r.target.level} · {r.rotation?'完整循环均值':r.seconds+' 秒'}</small>
      <div className="swapDps">{dpsLabel} <span>{d.from.toFixed(2)} → {d.to==null?'无法计算':d.to.toFixed(2)}</span>
        {d.to!=null&&<strong className={d.to>d.from?'gain':d.to<d.from?'loss':''}>
          {d.percent==null?signed(d.to-d.from):signed(d.percent)+'%'}</strong>}</div>
      {d.minions&&<small>其中召唤物秒伤 {d.minions.from.toFixed(2)} → {d.minions.to?.toFixed(2)??'无法计算'}</small>}
      {d.area.from!=null&&<div className="swapDps">技能范围 <span>{areaText(d.area.from)} → {areaText(d.area.to)}</span>
        </div>}</>:
      <small>没有可计算的已启用输出技能，仅预览角色属性。</small>}
    {output!=null&&<div className="swapDps">综合输出 <strong className={output>0?'gain':output<0?'loss':''}>{signed(output)}%</strong></div>}
    <SceneGains values={scenes}/>
    {!!r.rows.length&&<table aria-label="角色试穿差值"><thead>
      <tr><th>角色属性</th><th>当前</th><th>试穿</th><th>变化</th></tr></thead>
      <tbody>{r.rows.map(({name,from,to,unit,delta})=><tr key={name} data-character={name}>
        <th>{name}</th><td>{from}{unit}</td><td>{to}{unit}</td>
        <td className={delta>0?'gain':'loss'}>{signed(delta)}{unit}</td>
      </tr>)}</tbody></table>}
    <CalculationNotes notes={r.notes}/>
  </div>
}

export function Comparison({items,gear,id,apply,draft=false,original=false,plan}:{
  items:Item[],gear:Gear,id:number,apply?:(next:Gear,shift?:AttributeShift)=>void,draft?:boolean,original?:boolean,plan?:Plan
}){
  const {c,group,choice,notice,combo,settings}=useContext(Scenario)
  const start=useMemo(()=>plan?baseline(items,plan,c,group,choice,undefined,combo,'cycles',settings):null,[settings,items,plan,c,group,choice,combo])
  const choices=useMemo(()=>comparisons(items,gear,id,start?.before.equipment.bonded,start?.before.giant).filter((_,i)=>!original||i===0).map(option=>({
    ...option,result:start&&!option.blocked?assessSwap(start,option.next):null
  })),[items,gear,id,original,start])
  if(!choices.length) return <div className="choice"><em>尚未适配此类别</em></div>
  return <div className="compare">
    <nav><h2>换装对比</h2><small>{draft?'预览不会改变当前方案':apply?combo.enabled?'在战斗设置页调整连招':'在战斗设置页选择技能与目标':'点击装备库中的物品固定预览'}</small></nav>
    {notice&&plan&&!combo.enabled&&<em>{notice}</em>}
    {choices.map(({slot,action,next,blocked,result,changes,excluded,affected,panel})=>
      <div className="choice" key={slot} data-slot={slot}>
        <div className="line"><strong>{original?'原件 → 目标草稿':apply ? slot : action+" · "+slot}</strong>
          {apply && <button className={action==='卸下'?'':'primary'} disabled={!!blocked} title={blocked}
            onClick={()=>apply(next,result?.attributeShift)}>{action!=='卸下'&&!!result?.issues.length?'规划'+action:action}{result?.attributeShift&&'并调点'} · {slot}</button>}
        </div>
        {blocked?<em role="status">{blocked}</em>:<>
        {!original&&affected.map(s=><small key={s}>{s}　{describe(items,gear[s])} → {draft&&next[s]===id?'目标草稿':describe(items,next[s])}</small>)}
        {result&&<CharacterChanges result={result}/>}
        {changes.length||panel.length ? <details className="itemChanges" open={original||!result||undefined}>
          <summary>单件属性变化 · {changes.length+panel.length} 项</summary><table aria-label={slot+'属性变化'}>
          <thead><tr><th>装备属性</th><th>{original?'原件':'当前'}</th><th>{original?'草稿':'换装后'}</th><th>变化</th></tr></thead>
          <tbody>{changes.map(({key,from,to,delta})=><tr key={key} data-change={key}>
            <th>{labels[key]}</th><td>{display(key,from).replace(/^\+/,'')}</td>
            <td>{display(key,to).replace(/^\+/,'')}</td>
            <td className={delta>0?'gain':'loss'}>{display(key,delta)}</td>
          </tr>)}</tbody>
          {!!panel.length&&<tbody>
            <tr><th colSpan={4}><small>单件面板与词缀 · 不计入角色合计</small></th></tr>
            {panel.map(({label,from,to,unit,delta})=><tr key={label}>
              <th>{label}</th><td>{from}{unit}</td><td>{to}{unit}</td>
              <td className={delta>0?'gain':'loss'}>{delta>0?'+':''}{delta}{unit}</td>
            </tr>)}
          </tbody>}
        </table></details> : <div className="unchanged">已统计的装备属性无变化</div>}
        {!!excluded.length && <details><summary>未计入属性合计 · {excluded.length} 条</summary>
          {excluded.map((e,i)=><small key={i}>{e.slot}　{e.raw}（{e.reason}）</small>)}
        </details>}
        </>}
      </div>)}
  </div>
}

