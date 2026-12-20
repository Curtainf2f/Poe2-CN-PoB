import {useContext,useMemo,useState} from 'react'
import {Scenario} from './BattlePanel'
import {SceneGains,useRating} from './GlobalRating'
import {useGearCalculation} from './useGearCalculation'
import type {Input} from './gearCalculations'
import {round} from './character'
import {jewelTarget,type JewelScore} from './jewelRating'
import type {Item} from './equipment'
import {itemJewel,jewelIndex,jewelNote} from './jewelStats'
import {jewelPositions} from './jewels'
import type {Route} from './passives'
import './jewels.css'

function name(item:Item,i:number){
  return '#'+(i+1)+' '+[item.name,item.base].filter(Boolean).join(' · ')
}

export function socketLabel(route:Route,id:number,items:Item[]){
  const slot=route.jewels[id],i=jewelIndex(slot)
  return i!=null?name(items[i],i):route.ids.includes(id)?['空孔',jewelNote(slot)].filter(Boolean).join(' · '):''
}

function Effects({item}:{item:Item}){
  const {known,unknown}=itemJewel(item)
  return <div className="jewelEffects">
    {known.map((line,i)=><div key={i}>{line}</div>)}
    {!known.length&&<small>没有可计入的词条</small>}
    {!!unknown.length&&<em>未计入 · {unknown.join('、')}</em>}
  </div>
}

type Change=(id:number,item?:number)=>void
type Props={route:Route,items:Item[],change:Change}

function useInput(hole?:number,item?:Item){
  const {settings:library,c,group,choice,combo}=useContext(Scenario)
  const {opts}=useRating()
  return useMemo(()=>({library:library!,c,group,choice,combo,opts,hole,item}),[library,c,group,choice,combo,opts,hole,item])
}

function useScore(hole:number|undefined,item:Item|undefined,enabled=true){
  const input=useInput(hole,item)
  return useGearCalculation('jewel',input,enabled&&!!input.library)
}

function useJewelAction(route:Route,items:Item[],change:Change){
  const input=useInput()
  const [last,record]=useState<{hole:number,item?:number,input:Input<'jewel'>,score?:JewelScore}>()
  const applied=last&&jewelIndex(route.jewels[last.hole])===last.item?last:undefined
  // A click can beat the worker. Keep the previous build for the receipt,
  // while the other previews immediately start using the new build.
  const pending=useGearCalculation('jewel',applied?.input??input,!!applied&&!applied.score)
  function commit(hole:number,item?:number,score?:JewelScore){
    change(hole,item)
    record({hole,item,score,input:{...input,hole,item:item==null?undefined:items[item]}})
  }
  return {commit,last:applied&&(applied.score??pending?.value)}
}

function Delta({value}:{value:number|null}){
  if(value==null)return <>—</>
  const n=round(value)
  return <span className={n>0?'gain':n<0?'loss':''}>{n>0?'+':''}{n}%</span>
}

export function JewelDelta({score}:{score:JewelScore}){
  return <>{score.rating.score==null?'无法评分':<Delta value={score.rating.score}/>}
    {(score.rating.missing||score.unknown.length>0)&&score.rating.score!=null?' *':''}</>
}

export function AppliedJewel({score}:{score?:JewelScore}){
  return score&&<div className="appliedJewel" role="status">已{score.action} · 珠宝孔 #{score.hole}　综合评分 <JewelDelta score={score}/></div>
}

function Preview({score,error}:{score?:JewelScore,error?:string}){
  if(!score)return <small role="status">{error||'正在试算珠宝评分…'}</small>
  const {rating:r,action,unknown,issues,outputNotice}=score
  return <div className="jewelScore" aria-live="polite" data-action={action}>
    <div>{action}{score.hole!=null?'后':''} · 综合评分 <strong><JewelDelta score={score}/></strong></div>
    <div><span>输出 <Delta value={r.output}/></span><span>生存 <Delta value={r.defence}/></span><span>跑图 <Delta value={r.travel}/></span></div>
    <SceneGains values={r.scenes}/>
    {score.hole==null&&<small>假设有一个空孔，未扣开孔点数。</small>}
    {outputNotice&&<small className="loss">{outputNotice}</small>}
    {r.score==null?<small>没有可加权的指标，请核对权重和技能。</small>:
      (r.missing||!!unknown.length)&&<small title={unknown.join('、')}>* 部分评分，仅计已识别词条和可计算的分项</small>}
    {!!r.affixAdjustment&&<small>已应用词条修正</small>}
    {!!r.lethal.length&&<small className="loss">{r.lethal.map(l=>l.type).join('、')}新增一击风险</small>}
    {!!r.unavailable.length&&<small className="loss">{r.unavailable.join('、')}输出技能不可用</small>}
    {!!issues.length&&<details><summary>仅供规划 · {issues.length} 项需求缺口</summary>
      {issues.map((text,i)=><small className="loss" key={i}>{text}</small>)}</details>}
  </div>
}

export function TreeSocket({route,items,id,change,add}:Props&{id:number,add:()=>void}){
  const current=jewelIndex(route.jewels[id])
  const used=jewelPositions(route)
  const options=items.flatMap((item,i)=>item.category==='珠宝'&&i!==current?[i]:[])
  const [picked,pick]=useState<number>()
  const {last,commit}=useJewelAction(route,items,change)
  const selected=picked!=null&&!used.has(picked)?picked:current==null?options.find(i=>!used.has(i)):undefined
  const free=options.some(i=>!used.has(i))
  const removal=useScore(id,undefined,current!=null)
  const trial=useScore(id,selected!=null?items[selected]:undefined,selected!=null)
  function apply(i?:number){
    commit(id,i,i==null?removal?.value:trial?.value)
    pick(undefined)
  }
  return <div className="jewelBox">
    <AppliedJewel score={last}/>
    <div className="line"><b>{current==null?'空孔':'已镶嵌'}</b><small>所有武器组共享</small></div>
    {current!=null&&<>
      <strong>{name(items[current],current)}</strong>
      <Effects item={items[current]}/>
      <Preview score={removal?.value} error={removal?.error}/>
      <button onClick={()=>apply()}>拆卸珠宝</button>
      <small>保留天赋点，拆下的珠宝可再次镶嵌。</small>
    </>}
    {!!options.length&&<label>装备库珠宝
      <select aria-label="装备库珠宝" value={selected??''} onChange={e=>pick(+e.target.value)}>
        <option disabled value="">{free?'选择新珠宝':'其余珠宝已镶嵌'}</option>
        {options.map(i=><option key={i} value={i} disabled={used.has(i)}>
          {name(items[i],i)}{used.has(i)?' · 已在孔 #'+used.get(i):''}
        </option>)}
      </select>
    </label>}
    {selected!=null&&<><Effects item={items[selected]}/><Preview score={trial?.value} error={trial?.error}/></>}
    {!free&&current==null&&<small>{options.length?'请先从其他孔拆卸，或添加新珠宝。':'装备库里还没有珠宝。'}</small>}
    <div className="line">
      {free&&<button className="primary" disabled={selected==null} onClick={()=>apply(selected)}>{current==null?'镶嵌珠宝':'替换珠宝'}</button>}
      <button onClick={add}>去装备库粘贴</button>
    </div>
  </div>
}

export function LibraryJewel({route,items,index,change,locate,evaluate,readOnly,removal,removalError}:Props&{
  evaluate:(id?:number)=>void
  index:number,locate:(id?:number)=>void,readOnly:boolean,removal?:JewelScore,removalError?:string
}){
  const [picked,pick]=useState<number>()
  const {last,commit}=useJewelAction(route,items,change)
  const {id,current,sockets,item}=jewelTarget(route,index,picked)
  const trial=useScore(id,item!=null?items[item]:undefined,current==null)
  const score=current!=null?removal:trial?.value
  const replace=id!=null&&jewelIndex(route.jewels[id])!=null
  return <div className="jewelBox">
    <AppliedJewel score={last}/>
    <div className="line"><b>{current!=null?'已镶嵌 · 珠宝孔 #'+current:'未镶嵌'}</b><small>所有武器组共享</small></div>
    <Effects item={items[index]}/>
    {id==null?<small>请先在天赋树点亮共享珠宝孔。</small>:current!=null?
      <small>拆卸后保留珠宝孔和库内编号。</small>:<>
        <label>目标珠宝孔
          <select aria-label="目标珠宝孔" value={id} onChange={e=>pick(+e.target.value)}>
            {sockets.map(k=><option key={k} value={k}>#{k} · {socketLabel(route,k,items)}</option>)}
          </select>
        </label>
        {replace&&<small>替换后，原珠宝仍保留在装备库。</small>}
      </>}
    <Preview score={score} error={current!=null?removalError:trial?.error}/>
    {!readOnly&&<div className="line">
      {id!=null&&<button className={current==null?'primary':''} onClick={()=>{
        commit(id,item,score);pick(id)
      }}>{current!=null?'拆卸珠宝':replace?'替换珠宝':'镶嵌珠宝'}</button>}
      <button onClick={()=>evaluate(id)}>装备评分</button>
      <button onClick={()=>locate(id)}>{id==null?'去天赋树找珠宝孔':'定位珠宝孔'}</button>
    </div>}
  </div>
}
