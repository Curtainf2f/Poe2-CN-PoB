import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {storageKey,decode} from '../src/plans.ts'
import {bases,mods,validate,pool,tierOf} from '../src/craft.ts'
import {skills,supports} from '../src/gems.ts'
import {catalogue,craftTier,fresh,searchEntries,compatible,variants,parts,unweighted,supportValues,effects} from '../src/reference.ts'
const entries=catalogue()
const search=(category,query='',filters={},stars=[])=>searchEntries({...fresh(category),query,...filters},new Set(stars))
test('词条库的分类、引用与宝石说明完整，搜索支持中英文、编号、标签和多个关键词',()=>{
  assert.deepEqual(search('passive').counts,{mod:346,special:5742,base:43,passive:4928,skill:290,support:484})
  assert.equal(entries.length,new Set(entries.map(e=>e.key)).size)
  assert.ok(entries.every(e=>e.name&&e.search))
  assert.equal(Object.keys(parts).length,59)
  assert.deepEqual(unweighted,['Life_Flasks','Mana_Flasks','Charms'])
  for(const id of [...skills.keys(),...supports.keys()])assert.ok(effects[id]?.length)
  assert.equal(search('passive','32349').rows[0].name,'巨人之血')
  assert.ok(search('passive','', {second:'泰坦'}).rows.every(r=>r.item.branch==='Warrior1'))
  const replacement=entries.find(e=>e.kind==='passive'&&variants(e.item.id).length)
  const changed=variants(replacement.item.id)[0]
  assert.ok(search('passive',changed.value.name).rows.includes(replacement))
  assert.equal(search('base','rope cuffs').rows[0].name,'绳索袖带')
  const arc=search('skill','Arc').rows[0]
  assert.equal(arc.name,'电弧')
  assert.ok(search('skill','闪电 法术 连锁').rows.includes(arc))
  assert.ok(search('skill','',{stars:true}).rows.length===0)
  assert.deepEqual(search('skill','',{stars:true},[arc.key]).rows,[arc])
  const casting=search('support','rapid casting i').rows[0]
  assert.equal(casting.name,'快速施法 I')
  assert.ok(compatible(arc.item).includes(casting.item))
  assert.ok(compatible(casting.item).includes(arc.item))
  assert.ok(!compatible(arc.item).includes(supports.get('SupportRapidAttacksPlayer')))
  assert.deepEqual(supportValues.SupportRapidAttacksPlayer,['攻击速度 +15%'])
  assert.ok(search('support','攻击速度 +15%').rows.some(e=>e.name==='快速攻击 I'))
})
test('装备词条按具体部位和物等筛选，全部可试做记录都能创建合法草稿',()=>{
  const life=search('mod','生命上限',{first:'手套',pool:'Gloves_str_int',editor:true,level:'5',second:'前缀'}).rows[0]
  assert.equal(life.item.group,'IncreasedLife')
  assert.equal(search('mod','',{editor:true}).rows.length,21)
  assert.equal(search('mod','',{first:'弓类',editor:true}).rows.length,0)
  assert.ok(search('mod','',{first:'弓类'}).rows.length>0)
  assert.ok(search('mod','',{first:'项链',second:'后缀'}).rows.every(e=>e.item.type==='suffix'))
  let count=0
  const editable=new Set()
  for(const {item} of entries.filter(e=>e.kind==='mod'))for(const t of item.tables){
    for(const id of t.pools){
      assert.ok(parts[id])
      const base=bases.find(b=>b.pool===id)
      for(const r of t.rows){
        count++
        assert.ok(r.name&&r.text&&Number.isInteger(r.level))
        if(!r.editor)continue
        const mod=mods.get(r.editor)
        assert.ok(!editable.has(id+':'+r.editor))
        editable.add(id+':'+r.editor)
        const draft=craftTier(base,r,0)
        assert.equal(draft.rolls[0].tier,tierOf(base,r.editor))
        assert.equal(r.name,mod.name)
        assert.equal(r.level,mod.minLevel)
        assert.deepEqual(validate(draft).errors,[])
      }
    }
  }
  assert.equal(count,8190)
  assert.equal(editable.size,600)
  for(const base of bases)for(const mod of pool(base))assert.ok(editable.has(base.pool+':'+mod.id))
})

test('离线词条库浏览和收藏不修改存档，从关联宝石返回后可按选中等级加入技能',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://offline.test',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,wait=(n=85)=>new Promise(r=>setTimeout(r,n))
  async function click(label){
    const b=[...d.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent.trim()===label)
    assert.ok(b&&!b.disabled,label)
    b.click()
    await wait()
  }
  const value=async(el,text)=>{
    const p=el.tagName==='SELECT'?w.HTMLSelectElement.prototype:w.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(p,'value').set.call(el,text)
    el.dispatchEvent(new w.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))
    await wait()
  }
  const current=()=>w.localStorage.getItem(storageKey)
  w.eval(d.querySelector('script').textContent)
  await wait(250)
  const before=current()
  await click('词条库')
  await click('主动宝石库')
  await value(d.querySelector('[aria-label=搜索词条库]'),'Arc')
  await click('收藏词条')
  await value(d.querySelector('[aria-label=查阅宝石等级]'),'20')
  await value(d.querySelector('[aria-label=筛选兼容宝石]'),'快速施法')
  await click('快速施法 I')
  assert.match(d.querySelector('.refBody').textContent,/施法速度提高 15%/)
  await click('返回')
  assert.equal(current(),before)
  assert.equal(d.querySelector('[aria-label=查阅宝石等级]').value,'20')
  await click('添加到当前方案')
  assert.equal(decode(current()).plans[0].skills.groups[0].level,20)
  await click('词条库')
  assert.ok(d.querySelector('[aria-label=取消收藏]'))
  await click('辅助宝石库')
  await value(d.querySelector('[aria-label=搜索词条库]'),'快速施法 I')
  await click('连接此辅助')
  assert.deepEqual(decode(current()).plans[0].skills.groups[0].supports,['SupportRapidCastingPlayer'])
})

