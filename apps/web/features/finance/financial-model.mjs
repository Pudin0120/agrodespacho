// Finance display helpers only. Do not derive accounting decisions from chart geometry.
export function amountValue(v){
 if(typeof v!=='number'&&typeof v!=='string'||typeof v==='string'&&!v.trim())return null
 const n=Number(v)
 return Number.isFinite(n)?n:null
}
export function forecastRows(days,key){
 if(!['projected_balance','inflow','outflow'].includes(key))throw Error('Unsupported forecast metric')
 return days.filter(d=>typeof d.day_value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d.day_value))
 .map(d=>({date:d.day_value,value:amountValue(d[key])})).sort((a,b)=>a.date.localeCompare(b.date))
}
export function chartSegments(rows){
 const valid=rows.filter(r=>r.value!==null&&Number.isFinite(r.value))
 const low=Math.min(0,...valid.map(r=>r.value)),high=Math.max(0,...valid.map(r=>r.value)),scale=Math.max(Math.abs(low),Math.abs(high),1)
 const span=high/scale-low/scale||1
 const y=v=>100*(high/scale-v/scale)/span
 const points=rows.map((r,i)=>({date:r.date,value:r.value,x:rows.length>1?100*i/(rows.length-1):50,y:r.value===null||!Number.isFinite(r.value)?null:y(r.value)}))
 const segments=[];let segment=[]
 for(const p of points){if(p.y===null){if(segment.length)segments.push(segment);segment=[]}else segment.push(p)}
 if(segment.length)segments.push(segment)
 return {low,high,zero:y(0),points,segments}
}
export function decimalCents(value){
 if(typeof value!=='string'&&typeof value!=='number')return null
 if(typeof value==='number'&&!Number.isFinite(value))return null
 const raw=String(value).trim(),match=/^(-?)(\d{1,18})(?:\.(\d{1,2}))?$/.exec(raw)
 if(!match)return null
 const cents=BigInt(match[2])*100n+BigInt((match[3]??'').padEnd(2,'0'))
 if(typeof value==='number'&&cents>BigInt(Number.MAX_SAFE_INTEGER))return null
 return match[1]? -cents:cents
}
export function journalComparison(debit,credit){
 const d=decimalCents(debit),c=decimalCents(credit)
 if(d===null||c===null||d<0n||c<0n)return 'unknown'
 return d===c?'equal':'different'
}

// Preserve exact decimal strings from the database in the presentation layer.
export function formatFinancialAmount(value,currency,locale='es-CO'){
 const cents=decimalCents(value)
 if(cents===null)return '—'
 const negative=cents<0n,absolute=negative?-cents:cents
 const whole=absolute/100n,fraction=String(absolute%100n).padStart(2,'0')
 const formatter=new Intl.NumberFormat(locale,{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2})
 const parts=formatter.formatToParts(negative?(whole===0n?-0:-whole):whole)
 return parts.map(p=>p.type==='fraction'?fraction:p.value).join('')
}
