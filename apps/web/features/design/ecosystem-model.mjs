// Display-only counts. Null is never interpreted as completed work.
export function reviewCoverage(approved,total,rejected){
 const count=v=>typeof v==='number'||typeof v==='string'&&/^\d+$/.test(v)?Number(v):NaN
 const a=count(approved),t=count(total),r=count(rejected)
 if(![a,t,r].every(n=>Number.isSafeInteger(n)&&n>=0)||t===0||a>t||r>t-a)return null
 return {approved:a,total:t,rejected:r,pending:t-a-r,percent:a/t*100,state:r>0?'rejected':a===t?'complete':'pending'}
}
