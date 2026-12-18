import {useState} from 'react'
import {campaignBonus,pointQuests,pointRewards,rewards,stages,stagePenalty,type Campaign} from './campaign'
import {passiveBudget} from './weaponTrees'
import type {Plan} from './plans'

export function CampaignPage({plan,update}:{plan:Plan,update:(next:Campaign)=>void}){
  const selected=plan.campaign??{}
  const [query,search]=useState('')
  const [only,filter]=useState(false)
  const {net,notes,penalty}=campaignBonus(selected)
  const points=passiveBudget(plan)
  const count=[...rewards,...pointRewards].filter(r=>selected[r.id]).length
  const visiblePoints=pointRewards.filter(r=>(!only||selected[r.id])&&query.trim().split(/\s+/).every(word=>
    [r.act,r.name,r.weapon?'武器组天赋点':'普通天赋点'].join(' ').includes(word)))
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
    <nav><h2>剧情词条库 · 已选 {count} / {rewards.length+pointRewards.length}</h2>
      <input type="search" aria-label="搜索剧情词条" placeholder="搜索章节、奖励或属性" value={query} onChange={e=>search(e.target.value)}/>
      <label><input type="checkbox" checked={only} onChange={e=>filter(e.target.checked)}/> 只看已选</label>
    </nav>
    <footer>WeGame 自动导入能确认的剧情奖励。主线进度和未返回的分支请手动核对。数据参考 <a href="https://poe2db.tw/cn/Quest" target="_blank" rel="noreferrer">PoE2DB</a>，以国服客户端为准。</footer>
    {!!visiblePoints.length&&<>
      <nav><h2>天赋点奖励 · 剧情 {points.story.quests} / 24 点</h2>
        <button disabled={points.story.quests===24} onClick={()=>update({...selected,...Object.fromEntries(pointQuests.map(r=>[r.id,1]))})}>勾选全部剧情天赋</button>
      </nav>
      <footer>领到并使用奖励后再勾选，章节进度不代替领奖。探险和赛季奖励单独勾选。</footer>
      <div className="questPoints">{visiblePoints.map(r=>
        <label key={r.id} className={selected[r.id]?'claimed':''}>
          <input type="checkbox" checked={!!selected[r.id]} onChange={e=>choose(r.id,e.target.checked?1:0)}/>
          <small>{r.act}</small><b>{r.name}</b><span>+{r.points} {r.weapon?'武器组':'普通'}</span>
        </label>)}</div>
    </>}
    {!visible.length&&!visiblePoints.length&&<footer>没有匹配的剧情奖励。</footer>}
    {[...new Set(visible.map(r=>r.act))].map(act=><div key={act}><h3>{act}</h3>
      {visible.filter(r=>r.act===act).map(r=><div className="quest" key={r.id}><b>{r.name}</b>
        <div>{r.options.map((o,i)=><button key={i} aria-pressed={selected[r.id]===i+1}
          onClick={()=>choose(r.id,selected[r.id]===i+1?0:i+1)}>{selected[r.id]===i+1?'✓ ':''}{o.label}{!Object.keys(o.mods).length&&<small> · 仅记录</small>}</button>)}</div>
      </div>)}</div>)}
    </section>
    <section>
      <nav><h2>普通天赋 · 已用 {points.total} / {points.ordinary}</h2><a href="#tree">天赋树</a></nav>
      <div className="stat">{plan.skills?plan.skills.level+' 级':'等级未设，按 1 级'}<strong>+{points.levelPoints}</strong></div>
      <div className="stat">剧情及额外奖励<strong>+{points.story.total}</strong></div>
      <div className="stat">升华赠点<strong>+{points.granted}</strong></div>
      <div className="stat">其中可分配给武器组<strong>{points.weapon} 点</strong></div>
      <footer>武器组天赋点也能用于共享路线。升华转换的 {points.converted} 点已计入武器组额度。</footer>
      <nav><h2>剧情净变化</h2></nav>
      {!count&&<footer>尚未设置剧情奖励</footer>}
      {Object.entries(net).map(([key,n])=><div className="stat" key={key}>{key.replace('%','')}<strong className={n<0?'loss':''}>{n>0?'+':''}{n}{key.endsWith('%')?'%':''}</strong></div>)}
      {notes.length>0&&<><h3>仅记录 · 未参与计算</h3>{notes.map(note=><p key={note}>{note}</p>)}</>}
      <footer>每行最多选一项，再次点击取消。精魂总量已填写时，以总量为准。合计已含主线惩罚。</footer>
      <button disabled={!count} onClick={()=>confirm('清空当前方案的剧情奖励？')&&update(selected.stage?{stage:selected.stage}:{})}>清空剧情奖励</button>
    </section>
  </div>
}
