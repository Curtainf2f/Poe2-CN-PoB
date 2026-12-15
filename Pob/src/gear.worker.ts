import {calculate,type Job,type Input} from './gearCalculations.ts'

self.onmessage=({data}:{data:{job:Job,input:Input<Job>}})=>{
  try{
    self.postMessage({value:calculate(data.job,data.input)})
  }catch{
    self.postMessage({failed:true})
  }
}
