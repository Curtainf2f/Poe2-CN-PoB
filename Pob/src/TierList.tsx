import type bases from '../data/bases.json'
import {useState} from 'react'
import tiers from '../data/tiers.json'
import {describe,filterTiers,type Tier} from './catalogRules'

function Entry({tier,reasons}:{tier:Tier,reasons?:string[]}){
  return <div className={reasons?'catalogBlocked':'catalogMod'}>
    <small>{tier.type==='prefix'?'前缀':'后缀'} T{tier.tier}　{tier.name} · {tier.sampleVerified?'实物已核对':'社区推算'}</small>
    {tier.components.map((c,i)=><div key={i}>{describe(c)}</div>)}
    {reasons?<em>{reasons.join('、')}</em>:<small>物等 ≥ {tier.minLevel}　{tier.tags.join(' · ')}</small>}
  </div>
}

export function TierList({base}:{base:typeof bases[number]}){
  const [level,setLevel]=useState('5')
  const [group,setGroup]=useState('')
  const groups=new Map(tiers.map(t=>[t.group,t.components[0].label]))
  const options=tiers.filter(t=>!group||group===t.group)
    .sort((a,b)=>a.minLevel-b.minLevel||a.type.localeCompare(b.type))
  const {available,excluded}=filterTiers(options,base,Number(level))
  return <>
    <div className="catalogFilters">
      <label>物等 <input type="number" min="1" step="1" value={level} onChange={e=>setLevel(e.target.value)}/></label>
      <select aria-label="词缀组" value={group} onChange={e=>setGroup(e.target.value)}>
        <option value="">全部词缀组</option>
        {[...groups].map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </div>
    {(!Number.isSafeInteger(Number(level))||Number(level)<1)&&<em>请输入正整数物等</em>}
    <strong>可选 {available.length} / {options.length}</strong>
    <div className="tierScroll">{available.map(t=><Entry key={t.id} tier={t}/>)}</div>
    {!!excluded.length&&<details className="blockedTiers"><summary>查看排除项 · {excluded.length}</summary>
      <div className="tierScroll">{excluded.map(({tier,reasons})=><Entry key={tier.id} tier={tier} reasons={reasons}/>)}</div>
    </details>}
  </>
}
