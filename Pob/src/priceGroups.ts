function quantile(sorted:number[],fraction:number){
  const index=(sorted.length-1)*fraction,low=Math.floor(index)
  return sorted[low]+(sorted[Math.ceil(index)]-sorted[low])*(index-low)
}

export function priceGroups(byCurrency:Map<string,{price:number,at:number}[]>){
  return [...byCurrency].map(([currency,rows])=>{
    const mid=quantile(rows.map(r=>r.price).sort((a,b)=>a-b),0.5)
    const used=rows.filter(r=>r.price>=mid/3&&r.price<=mid*3)
    const values=used.map(r=>r.price).sort((a,b)=>a-b)
    const count=values.length
    const noisy=count>=3&&quantile(values,0.75)>3*quantile(values,0.25)
    const estimate=count<3||noisy?null:{median:quantile(values,0.5),low:quantile(values,0.25),high:quantile(values,0.75)}
    return {currency,count,noisy,estimate,excluded:rows.length-count,at:count?Math.max(...used.map(r=>r.at)):0}
  })
}
