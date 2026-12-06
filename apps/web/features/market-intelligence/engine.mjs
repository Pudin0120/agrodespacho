// Descriptive statistics and honest retrospective next-observation validation.
// No filling missing dates, no trading/ordering automation, no external data.
const DAY=86400000
function dateValue(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('Invalid date');const t=Date.parse(s+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw Error('Invalid date');return t}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length
const median=a=>{const s=[...a].sort((x,y)=>x-y),i=Math.floor(s.length/2);return s.length%2?s[i]:(s[i-1]+s[i])/2}
const sd=a=>a.length<2?null:Math.sqrt(a.reduce((s,v)=>s+(v-mean(a))**2,0)/(a.length-1))
const avgErr=a=>a.length?mean(a):null
const pct=(a,b)=>(a/b-1)*100
const next=(a,method)=>method==='naive'?a.at(-1):method==='mean7'?mean(a.slice(-7)):median(a.slice(-7))
export function analyzeSeries(rows){
 if(!Array.isArray(rows)||rows.length>366)throw Error('Series exceeds limit')
 const series=rows.map(r=>{const day=dateValue(r.date),price=Number(r.price);if(typeof r.price!=='string'||!/^\d{1,10}(\.\d{1,40})?$/.test(r.price)||!Number.isFinite(price)||price<=0||price>1e9)throw Error('Invalid reference value');return{date:r.date,day,price}}).sort((a,b)=>a.day-b.day)
 if(series.some((v,i)=>i&&v.day===series[i-1].day))throw Error('Duplicate observation date')
 const n=series.length,values=series.map(r=>r.price),gaps=series.slice(1).map((r,i)=>(r.day-series[i].day)/DAY)
 const points=series.map((r,i)=>{
  const prev=values.slice(Math.max(0,i-7),i),window=values.slice(Math.max(0,i-6),i+1)
  const gap=i?(r.day-series[i-1].day)/DAY:null
  let anomaly=null,score=null
  // Robust z-score from prior observations only; undefined MAD is not treated as zero volatility.
  if(prev.length===7){const mid=median(prev),mad=median(prev.map(v=>Math.abs(v-mid)));if(mad>0){score=0.67448975*(r.price-mid)/mad;anomaly=Math.abs(score)>=3.5}}
  return {date:r.date,price:r.price,ma7:window.length===7?mean(window):null,changePct:i?pct(r.price,values[i-1]):null,gapDays:gap,anomaly,score}
 })
 const dailyReturns=points.filter(p=>p.gapDays===1).map(p=>Math.log1p(p.changePct/100))
 const summary={count:n,start:series[0]?.date??null,end:series.at(-1)?.date??null,latest:values.at(-1)??null,changePct:n>1?pct(values.at(-1),values[0]):null,minimum:n?Math.min(...values):null,maximum:n?Math.max(...values):null,mean:n?mean(values):null,median:n?median(values):null,dayCoverage:n?n/((series.at(-1).day-series[0].day)/DAY+1):null,maxGap:gaps.length?Math.max(...gaps):null,dailyVolatilityPct:dailyReturns.length>=7?sd(dailyReturns)*100:null,dailyReturnCount:dailyReturns.length,flagged:points.filter(p=>p.anomaly===true).length,anomalyEvaluable:points.filter(p=>p.anomaly!==null).length}
 // Evaluation uses prior seven values and only scores next-calendar-day observations.
 // Compare fixed methods on a shared chronological test set; no test-set model selection.
 const methods=['naive','mean7','median7']
 const errors=Object.fromEntries(methods.map(m=>[m,[]]))
 const predictions=[]
 for(let i=7;i<n;i++){
  // Only contiguous seven observations and target at one-day spacing.
  if(gaps.slice(i-7,i).some(d=>d!==1))continue
  const a=values.slice(i-7,i),actual=values[i],preds=Object.fromEntries(methods.map(m=>[m,next(a,m)]))
  for(const m of methods)errors[m].push({absolute:Math.abs(preds[m]-actual),squared:(preds[m]-actual)**2,percentage:Math.abs(preds[m]-actual)/actual*100})
  predictions.push({date:series[i].date,actual,...preds})
 }
 const metrics=methods.map(method=>({method,count:errors[method].length,mae:avgErr(errors[method].map(e=>e.absolute)),rmse:errors[method].length?Math.sqrt(mean(errors[method].map(e=>e.squared))):null,mape:avgErr(errors[method].map(e=>e.percentage))}))
 const enough=predictions.length>=14&&n>=21&&gaps.slice(-6).length===6&&gaps.slice(-6).every(d=>d===1)
 const forecast=enough?{date:new Date(series.at(-1).day+DAY).toISOString().slice(0,10),...Object.fromEntries(methods.map(m=>[m,next(values.slice(-7),m)]))}:null
 return{points,summary,metrics,predictions,forecast}
}
// Integer-rational scenario model. All monetary outputs are decimal strings rounded to cents;
// break-even price is rounded UP to 4 decimal places per accepted kg.
function fixed(v,scale,max,field){
 if(typeof v!=='string'||!new RegExp('^\\d{1,12}(\\.\\d{1,'+scale+'})?$').test(v))throw Error('Valor inválido: '+field)
 const [a,b='']=v.split('.'),n=BigInt(a)*10n**BigInt(scale)+BigInt(b.padEnd(scale,'0'))
 if(n>max)throw Error('Valor fuera de rango: '+field)
 return n
}
const ceil=(n,d)=>(n+d-1n)/d
function decimal(n,scale){const sign=n<0n?'-':'';const s=(n<0n?-n:n).toString().padStart(scale+1,'0');return sign+s.slice(0,-scale)+'.'+s.slice(-scale)}
function round(n,d){return n<0n?-round(-n,d):(n+d/2n)/d}
export function scenario(p){
 // quantities: kg to 3 decimals; prices: COP/kg to 4 decimals; costs: COP to cents.
 const loaded=fixed(p.loadedKg,3,1000000000n,'peso comprado'),sold=fixed(p.soldKg,3,1000000000n,'peso vendido')
 const buy=fixed(p.buyPrice,4,10000000000000n,'precio compra'),sell=fixed(p.sellPrice,4,10000000000000n,'precio venta')
 const freight=fixed(p.freight,2,100000000000000n,'flete'),unloading=fixed(p.unloading,2,100000000000000n,'descargue'),other=fixed(p.other,2,100000000000000n,'otros costos')
 const fee=fixed(p.salesFeePct,2,9999n,'comisión porcentual')
 if(loaded===0n||sold>loaded||buy===0n)throw Error('El peso comprado y precio de compra deben ser positivos; lo vendido no puede superar lo comprado.')
 // Exact common units: 10^-11 COP, after multiplying a 10^-7 COP product by 10^4.
 const costs=(loaded*buy)*10000n+(freight+unloading+other)*1000000000n
 const gross=sold*sell*10000n,commission=sold*sell*fee,net=gross-commission-costs
 const asMoney=n=>decimal(round(n,1000000000n),2)
 const breakeven=sold>0n?decimal(ceil(costs,sold*(10000n-fee)),4):null
 return {purchase:asMoney(loaded*buy*10000n),gross:asMoney(gross),commission:asMoney(commission),totalCost:asMoney(costs),net:asMoney(net),breakEven:breakeven,lossKg:decimal(loaded-sold,3),marginPct:gross>0n?decimal(round(net*10000n,gross),2):null}
}
