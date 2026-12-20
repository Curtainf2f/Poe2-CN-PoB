// Keep actionable problems next to the result. A repeated explanation of the
// same mechanic (including the second scene) only needs one line.
export function CalculationNotes({notes}:{notes:string[]}){
  const unique=new Set(notes)
  const warnings:string[]=[],info:string[]=[]
  for(const note of unique){
    const plain=note.replace(/^(刷图|首领战) · /,'')
    if(plain!==note&&unique.has(plain))continue
    const both=unique.has('刷图 · '+note)||unique.has('首领战 · '+note)
    const important=/失败|风险|不足|缺少|过期|无法|未生效|未放置|未启用|跳过剔骨|已跳过|试穿后 · |需调整|请重新选择|未设置|精魂总量/.test(note)
    const text=both?'两场景 · '+note:note
    if(important)warnings.push(text)
    else info.push(text)
  }
  return <>
    {warnings.map(note=><small className="swapNote" key={note}>{note}</small>)}
    {!!info.length&&<details className="calculationNotes">
      <summary>计算假设与未计入效果 · {info.length} 项</summary>
      {info.map(note=><small key={note}>{note}</small>)}
    </details>}
  </>
}
