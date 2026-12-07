// Presentation-only transformations: no totals are recalculated or fabricated.
export function finiteNumber(value) {
 if (typeof value !== 'number' && typeof value !== 'string') return null
 if (typeof value === 'string' && !value.trim()) return null
 const n = Number(value)
 return Number.isFinite(n) ? n : null
}
export function trendRows(daily, metric, limit=30) {
 const allowed = ['known_contribution','direct_sales','commissions']
 if (!allowed.includes(metric)) throw new Error('Unsupported report metric')
 const size = Number.isInteger(limit) ? Math.min(90,Math.max(1,limit)) : 30
 return [...daily].filter(d=>typeof d.completion_date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d.completion_date))
 .sort((a,b)=>a.completion_date.localeCompare(b.completion_date)).slice(-size)
 .map(d=>({date:d.completion_date,value:finiteNumber(d[metric])}))
}
export function signedScale(rows) {
 const values=rows.map(r=>r.value).filter(v=>v!==null&&Number.isFinite(v))
 return {negative:Math.max(0,...values.map(v=>-v)),positive:Math.max(0,...values)}
}
export function barGeometry(value,scale) {
 const negative=scale.negative,positive=scale.positive,max=Math.max(negative,positive,1)
 const left=negative/max,right=positive/max,total=left+right
 const zero=total?100*left/total:0
 if(value===null||!Number.isFinite(value)||!total)return {zero,start:zero,width:0}
 const width=Math.min(100,100*(Math.abs(value)/max)/total)
 return {zero,start:value<0?Math.max(0,zero-width):zero,width}
}
export function completionInfo(items,incomplete) {
 const total=finiteNumber(items),pending=finiteNumber(incomplete)
 if(total===null||pending===null||!Number.isSafeInteger(total)||!Number.isSafeInteger(pending)||total<=0||pending<0||pending>total)return null
 return {complete:total-pending,total,percent:100*(total-pending)/total}
}
