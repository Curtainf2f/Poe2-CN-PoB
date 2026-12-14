import {useState} from 'react'
import {campaignBonus,rewards,stages,stagePenalty,type Campaign} from './campaign'

export function CampaignPage({selected={},update}:{selected?:Campaign,update:(next:Campaign)=>void}){
  const [query,search]=useState('')
  const [only,filter]=useState(false)
  const {net,notes,penalty}=campaignBonus(selected)
  const count=rewards.filter(r=>selected[r.id]).length
  const visible=rewards.filter(r=>(!only||selected[r.id])&&query.trim().split(/\s+/).every(word=>
    [r.act,r.name,...r.options.map(o=>o.label)].join(' ').includes(word)))
  function choose(id:string,value:number){
    const next={...selected}
    if(value)next[id]=value
    else delete next[id]
    update(next)
  }
  return <div className="campaign">
    <section>
    <nav><h2>主线惩罚</h2>
      <label>当前进度　<select aria-label="主线进度" value={selected.stage??0} onChange={e=>choose('stage',Number(e.target.value))}>
        {stages.map((name,i)=><option key={name} value={i}>{name} · {stagePenalty(i)}%</option>)}
      </select></label>
    </nav>
    <footer>火焰、冰霜、闪电抗性各 <b className={penalty?'loss':''}>{penalty}%</b>，混沌抗性不受影响。请按当前所在章节设置，未设置时不扣减。</footer>
    <nav><h2>剧情词条库 · 已选 {count} / {rewards.length}</h2>
      <input type="search" aria-label="搜索剧情词条" placeholder="搜索章节、奖励或属性" value={query} onChange={e=>search(e.target.value)}/>
      <label><input type="checkbox" checked={only} onChange={e=>filter(e.target.checked)}/> 只看已选</label>
    </nav>
    <footer>WeGame 和装备文本无法确认领奖进度。请按角色实际奖励手动选择，随当前方案保存。数据参考 <a href="https://poe2db.tw/cn/Quest" target="_blank" rel="noreferrer">PoE2DB</a>，以国服客户端为准。</footer>
    {!visible.length&&<footer>没有匹配的剧情奖励。</footer>}
    {[...new Set(visible.map(r=>r.act))].map(act=><div key={act}><h3>{act}</h3>
      {visible.filter(r=>r.act===act).map(r=><div className="quest" key={r.id}><b>{r.name}</b>
        <div>{r.options.map((o,i)=><button key={i} aria-pressed={selected[r.id]===i+1}
          onClick={()=>choose(r.id,selected[r.id]===i+1?0:i+1)}>{selected[r.id]===i+1?'✓ ':''}{o.label}{!Object.keys(o.mods).length&&<small> · 仅记录</small>}</button>)}</div>
      </div>)}</div>)}
    </section>
    <section><nav><h2>剧情净变化</h2></nav>
      {!count&&<footer>尚未设置剧情奖励</footer>}
      {Object.entries(net).map(([key,n])=><div className="stat" key={key}>{key.replace('%','')}<strong className={n<0?'loss':''}>{n>0?'+':''}{n}{key.endsWith('%')?'%':''}</strong></div>)}
      {notes.length>0&&<><h3>仅记录 · 未参与计算</h3>{notes.map(note=><p key={note}>{note}</p>)}</>}
      <footer>每行最多选一项，再次点击取消。精魂总量已填写时，以总量为准。合计已含主线惩罚，不含天赋点。</footer>
      <button disabled={!count} onClick={()=>confirm('清空当前方案的剧情奖励？')&&update(selected.stage?{stage:selected.stage}:{})}>清空剧情奖励</button>
    </section>
  </div>
}
