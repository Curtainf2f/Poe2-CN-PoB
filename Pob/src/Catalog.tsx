import bases from '../data/bases.json'
import {TierList} from './TierList'
import info from '../data/manifest.json' with {type:'json'}
import report from '../data/report.json'
import baseRaw from '../data/source/gloves.lua?raw'
import modsRaw from '../data/source/ModItem.lua?raw'
import sample from './gloves.txt?raw'
import {bases as catalogue} from './craft'

export function Catalog(){
  return <details className="catalog">
    <summary>基底目录 · {catalogue.length} 种</summary>
    <small>新建目标装备可选以下基底。仅收录部分常规词缀，国服版本待核对。</small>
    {[...new Set(catalogue.map(b=>b.category))].map(c=><div className="baseList" key={c}><strong>{c}</strong>
      {catalogue.filter(b=>b.category===c).map(b=>b.name).join('、')}</div>)}
    <h4>国服样本核对 · 首批四组词缀</h4>
    {bases.map(b=><div key={b.id}>
      <strong>{b.name}</strong>　{b.category} · {b.english}
      <p>护甲 {b.defences.Armour.min}　能量护盾 {b.defences.EnergyShield.min}<br/>
      需求等级 {b.requirements.level}　力量 {b.requirements.str}　智慧 {b.requirements.int}</p>
      <small>样本核对 · 匹配 {report.matched} 条</small>
      <TierList base={b}/>
      {report.unmatched.map((issue,i)=><em key={i}>{String(issue)}</em>)}
      <details><summary>数据来源与原文</summary>
        {info.snapshot} · 国服客户端版本未知<br/>
        <a href={info.base} target="_blank" rel="noreferrer">PoE2DB 基底</a> · <a href={info.db} target="_blank" rel="noreferrer">词缀</a><br/>
        <a href={info.upstream} target="_blank" rel="noreferrer">社区 PoB · {info.commit.slice(0,10)}</a>
        <pre>{sample}</pre><pre>{baseRaw}</pre><pre>{modsRaw}</pre><pre>{info.license}</pre>
      </details>
    </div>)}
  </details>
}
