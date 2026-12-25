// The minimum spacing applies to every network request, including each
// page of results. The service may wait longer for an upstream quota.
export const frequencies={
  slow:{label:'低频',ms:8000,background:60000},
  normal:{label:'标准',ms:4000,background:30000},
  fast:{label:'高频',ms:2200,background:5000},
  paused:{label:'暂停查询',ms:0,background:0}
} as const
export type Frequency=keyof typeof frequencies
export type Traffic={mode:Frequency,active:boolean,queued:number,wait:number}
