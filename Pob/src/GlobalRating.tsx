import {affixLabels,affixWeight,corrections} from './affixWeights'
import {speedId} from './tradeScoring'
import {createContext,useContext,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Scenario} from './BattlePanel'
import {baseline,outputChange} from './assessment'
import {elements} from './affixes'
import {emptyLoadout,type Loadout} from './gems'
import {combat} from './mechanics'
import {resolveMonster} from './monster'
import {combinedOutput,movementKey,movementSkills,preferences,ratingDefaults,type Preferences} from './rating'
import './globalRating.css'

import type {Weights} from './plans'

const key='pob.cn.rating.2'
const Rating=createContext({opts:ratingDefaults,open:()=>{},setArea:(_area:number)=>{},failed:false})
export const useRating=()=>useContext(Rating)

export function RatingProvider({children,loadout,home,weights,attackSkill='',update}:{
  children:ReactNode,home:boolean,loadout?:Loadout,weights:Weights,attackSkill?:string,update:(weights:Weights,attackSkill:string)=>void
}){
  const {planKey,c,scene,settings}=useContext(Scenario)
  const [failed,fail]=useState(false)
  const [editing,edit]=useState(false)
  const stored=useMemo(()=>({...weights,attackSkill:loadout?movementKey(loadout,attackSkill):attackSkill}),[weights,attackSkill,loadout])
  const opts=useMemo(()=>scene==='mapping'?{...stored,area:stored.mappingArea}:stored,[stored,scene])
  function apply(next:Preferences){
    const {attackSkill,...shared}=preferences(next)
    update(shared,attackSkill)
    if(home)try{
      let saved
      try{saved=JSON.parse(localStorage.getItem(key)??'null')}catch{}
      localStorage.setItem(key,JSON.stringify({...shared,attackSkills:{...saved?.attackSkills,[planKey]:attackSkill}}))
      fail(false)
    }catch{fail(true)}
    edit(false)
  }
  return <Rating.Provider value={{opts,failed,open:()=>edit(true),setArea:area=>apply({...stored,[scene==='mapping'?'mappingArea':'area']:area})}}>
    {children}
    {editing&&<Settings initial={stored} key={planKey} loadout={loadout??emptyLoadout()} apply={apply} close={()=>edit(false)}
      hit={combat.monsterDamage[resolveMonster(loadout?.level??1,settings?.conditions??c).level-1]}/>}
  </Rating.Provider>
}

const axes=[['dps','输出'],['defence','生存'],['travel','跑图']] as const
const weightHint='输出按两项的相对变化加权。缺少范围数据时，只采用有权重的秒伤。'
export function OutputWeight({value,change,mapping=false}:{value:number,change:(v:number)=>void,mapping?:boolean}){
  const label=mapping?'群体秒伤':'首领秒伤'
  return <div className="outputWeight">
    <div><span>技能范围 <b>{value}%</b></span><span>{label} <b>{100-value}%</b></span></div>
    <input type="range" dir="rtl" aria-label={label+'权重'} min="0" max="100" value={100-value}
      style={{backgroundImage:`linear-gradient(to right,var(--areaColor) ${value}%,var(--damageColor) ${value}%)`}}
      aria-valuetext={'范围 '+value+'%，'+label+' '+(100-value)+'%'} onChange={e=>change(100-Number(e.target.value))}/>
    <small>{weightHint}</small>
  </div>
}
function Ratio({o}:{o:Preferences}){
  return <span className="scoreRatio" aria-hidden="true">
    {axes.map(([k])=><span key={k} className={k} style={{flex:o[k]}}/>)}
  </span>
}

export function RatingButton(){
  const {opts,open,failed}=useRating()
  return <button className="ratingButton" aria-haspopup="dialog" onClick={open}
    title={failed?'本次修改未保存':axes.map(([k,name])=>name+' '+opts[k]).join(' · ')}>
    <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M2 5h4m4 0h8M2 15h8m4 0h4"/><circle cx="8" cy="5" r="2"/><circle cx="12" cy="15" r="2"/>
    </svg>评分权重{failed&&<em>未保存</em>}
  </button>
}

export function SceneGains({values}:{values?:{mapping:number|null,boss:number|null}}){
  const {opts}=useRating()
  if(!values)return null
  const fmt=(v:number|null)=>v==null?'—':(v>0?'+':'')+Number(v.toFixed(2))+'%'
  return <small className="sceneGains">
    <span>刷图输出（{opts.mappingShare}%） <b className={(values.mapping??0)<0?'loss':'gain'}>{fmt(values.mapping)}</b></span>
    <span>首领输出（{100-opts.mappingShare}%） <b className={(values.boss??0)<0?'loss':'gain'}>{fmt(values.boss)}</b></span>
  </small>
}

export function RatingSummary(){
  const {opts,open,failed}=useRating()
  return <div className="ratingSummary">
    <span>全局权重</span>
    {axes.map(([k,name])=><span className={k} key={k}>{name} {opts[k]}</span>)}
    <span>刷图 {opts.mappingShare}% · 首领战 {100-opts.mappingShare}%</span>
    {opts.attackSpeedAffix!==100&&<span>攻速词条 {opts.attackSpeedAffix}%</span>}
    {!!Object.keys(opts.affixWeights??{}).length&&<span>其他词条修正 {Object.keys(opts.affixWeights).length} 项</span>}
    <Ratio o={opts}/>
    <button aria-haspopup="dialog" onClick={open}>调整权重</button>
    {failed&&<em>存储不可用，设置仅在本次打开期间有效。</em>}
  </div>
}

function Settings({initial,hit,loadout,apply,close}:{initial:Preferences,hit:number,loadout:Loadout,apply:(o:Preferences)=>void,close:()=>void}){
  const [o,set]=useState(initial)
  const {settings,c,group,choice,combo}=useContext(Scenario)
  const reference=useMemo(()=>{
    if(!settings)return
    const start=baseline(settings.items,settings.plans[settings.active],c,group,choice,undefined,combo,'cycles',settings)
    return {damage:outputChange(start,start),dual:{mapping:c.scene==='mapping',alternate:outputChange(start.other,start.other)}}
  },[settings,c,group,choice,combo])
  const output=reference&&combinedOutput({...reference,dual:{...reference.dual,bossArea:o.area}},
    c.scene==='mapping'?{...o,area:o.mappingArea}:o)
  const unavailable=output?.scenes?[
    o.mappingShare>0&&output.scenes.mapping==null?'刷图':'',
    o.mappingShare<100&&output.scenes.boss==null?'首领战':''
  ].filter(Boolean):[]
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const el=dialog.current!
    if(el.showModal)el.showModal()
    else el.open=true
    return ()=>el.close?.()
  },[])
  function change(patch:Partial<Preferences>){set(current=>({...current,...patch}))}
  const choices=movementSkills(loadout)
  const modes=[['步行',100,0,0],['攻击位移',30,70,0],['冷却传送',30,0,70]] as const
  const total=o.dps+o.defence+o.travel,travel=o.walk+o.dash+o.blink
  function slider(key:'mappingShare'|'dps'|'defence'|'travel'|'oneShot'|'walk'|'dash'|'blink',label:string){
    const update=(n:number)=>change({[key]:Math.max(0,Math.min(100,Math.round(n)))})
    return <div key={key} className={'weightLine '+key}>
      <label htmlFor={'score-'+key}>{label}</label>
      <input id={'score-'+key} aria-label={label+'滑块'} type="range" min="0" max="100" value={o[key]}
        onChange={e=>update(+e.target.value)}/>
      <input aria-label={label+'权重'} type="number" min="0" max="100" value={o[key]}
        onFocus={e=>e.target.select()} onChange={e=>update(+e.target.value)}/>
    </div>
  }
  return <dialog ref={dialog} className="ratingDialog" aria-labelledby="ratingTitle" onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{if(e.target===dialog.current)close()}}>
    <form onSubmit={e=>{e.preventDefault();if(total&&(!o.travel||travel))apply(o)}}>
      <div className="weightHeading">
        <h2 id="ratingTitle">全局评分权重</h2>
        <button type="button" aria-label="关闭评分权重" onClick={close}>×</button>
      </div>
      <div className="weightBody">
        <small>「应用设置」会更新本库所有方案的权重。要写入存档文件，请再点顶部「保存」。攻击位移技能按方案单独记录。</small>
        <Ratio o={o}/>
        {axes.map(([k,name])=>slider(k,name))}
        {total?<small>按比例加权，无需凑足 100。无法计算的分项不参与评分。</small>:<em role="alert">请至少设置一项本方案能使用的正权重。</em>}
        {!!o.dps&&!!unavailable.length&&<em role="status">{unavailable.join('、')}缺少可评分的输出基准，请检查技能和范围权重。
          {output?.output==null&&!o.defence&&!o.travel&&'当前方案没有可用的评分项。'}</em>}
        <div className="sceneMix">
          <h3>综合输出</h3>
          {slider('mappingShare','刷图')}
          <small>刷图 {o.mappingShare}% · 首领战 {100-o.mappingShare}%　两套连招分别计算提升，再按占比合并。</small>
        </div>
        <div className="weightDetails sceneWeights">
          <div><h3>刷图 · 输出权重</h3>
            <OutputWeight mapping value={o.mappingArea} change={mappingArea=>change({mappingArea})}/></div>
          <div><h3>首领战 · 输出权重</h3>
            <OutputWeight value={o.area} change={area=>change({area})}/></div>
        </div>
        <small>{weightHint}</small>
        <AffixTable o={o} change={change}/>
        <div className="weightDetails">
          <div>
            <h3>生存条件 · 首领战</h3>
            {slider('oneShot','一击线')}
            <small>最低一击线 {o.oneShot}% · 平均承伤 {100-o.oneShot}%</small>
            <label>伤害类型<select value={o.element} onChange={e=>change({element:e.target.value as Preferences['element']})}>
              <option value="全部">五类等概率</option>{elements.map(el=><option key={el}>{el}</option>)}
            </select></label>
            <label>单击原伤<input type="number" min="1" max="1000000000" placeholder={'自动 '+hit} value={o.hit||''}
              onChange={e=>change({hit:+e.target.value})}/></label>
            <label><input type="checkbox" checked={o.avoid} onChange={e=>change({avoid:e.target.checked})}/>平均承伤计入闪避、格挡、偏转</label>
          </div>
          <div>
            <h3>跑图方式 · 刷图</h3>
            <div className="travelModes">{modes.map(([label,walk,dash,blink])=>
              <button type="button" key={label} aria-pressed={walk===o.walk&&dash===o.dash&&blink===o.blink}
                onClick={()=>change({walk,dash,blink})}>{label}</button>)}</div>
            {slider('walk','移动速度')}{slider('dash','攻击速度')}{slider('blink','冷却回复')}
            {!!o.travel&&!travel&&<em role="alert">请分配跑图方式的权重。</em>}
            {!!choices.length&&<label>位移技能（仅当前方案）<select value={o.attackSkill} onChange={e=>change({attackSkill:e.target.value})}>
              <option value="">通用攻速</option>
              {choices.map(s=><option key={s.key} value={s.key}>{s.name} · 第 {s.index+1} 组</option>)}
            </select></label>}
            {o.attackSkill&&!choices.some(s=>s.key===o.attackSkill)&&<em>原位移组已变更，暂按通用攻速估算。</em>}
          </div>
        </div>
      </div>
      <div className="weightActions">
        <button type="button" onClick={()=>set(ratingDefaults)}>恢复默认</button>
        <button type="button" onClick={close}>取消</button>
        <button className="primary" disabled={!total||!!o.travel&&!travel}>应用设置</button>
      </div>
    </form>
  </dialog>
}

function AffixTable({o,change}:{o:Preferences,change:(patch:Partial<Preferences>)=>void}){
  const [query,search]=useState('')
  const [only,filter]=useState(false)
  const count=corrections(o).length
  const rows=[...affixLabels].filter(([id,label])=>
    (!only||affixWeight(o,id)!==100)&&(id===speedId?'攻击速度'+label:label).includes(query.trim()))
  function update(id:string,value:number){
    const n=Math.max(0,Math.min(200,Math.round(value)))
    if(id===speedId)return change({attackSpeedAffix:n})
    const affixWeights={...o.affixWeights}
    if(n===100)delete affixWeights[id]
    else affixWeights[id]=n
    change({affixWeights})
  }
  return <section className="affixWeight">
    <div className="affixTools">
      <strong>词条修正</strong>
      <input type="search" aria-label="搜索词条" placeholder="搜索词条" value={query} onChange={e=>search(e.target.value)}/>
      <label><input type="checkbox" checked={only} onChange={e=>filter(e.target.checked)}/>只看已改（{count}）</label>
      <button type="button" disabled={!count} onClick={()=>{change({attackSpeedAffix:100,affixWeights:{}});filter(false)}}>全部还原 100%</button>
    </div>
    <div className="affixScroll">
      <table aria-label="装备词条修正">
        <thead><tr><th>装备词条</th><th>贡献比例</th><th>快捷设置</th></tr></thead>
        <tbody>{rows.map(([id,label])=>{
          const n=affixWeight(o,id)
          return <tr key={id} className={n===100?'':'changed'}>
            <td>{label}</td>
            <td><div className="affixInputs">
              <input type="range" aria-label={label+'滑块'} min="0" max="200" value={n} onChange={e=>update(id,+e.target.value)}/>
              <input type="number" aria-label={label+'权重'} min="0" max="200" value={n}
                onFocus={e=>e.target.select()} onChange={e=>update(id,+e.target.value)}/>%
            </div></td>
            <td>{[0,50,100,150,200].map(v=><button key={v} type="button" aria-pressed={v===n}
              onClick={()=>update(id,v)}>{v===0?'忽略':v+'%'}</button>)}</td>
          </tr>
        })}</tbody>
      </table>
      {!rows.length&&<small>{query?'没有匹配的词条':'所有词条均为默认值'}</small>}
    </div>
    <small>100% 保留原评分，200% 将该词条的综合评分贡献加倍。0% 时市集加权和排名也忽略该词条。实际秒伤和穿戴要求不变，未参与计算的词条没有评分贡献。</small>
  </section>
}
