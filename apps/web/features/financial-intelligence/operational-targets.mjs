const check=(ok,code)=>{if(!ok)throw Error(code)}
const scale=100000000n
export function operationalDecimal(v){
 if(v===null)return null
 check(typeof v==='string'||typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e12,'INVALID_OPERATING_DECIMAL')
 const s=String(v)
 check(/^-?\d{1,22}(?:\.\d{1,8})?$/.test(s),'INVALID_OPERATING_DECIMAL')
 const [w,f='']=s.replace(/^-/,'').split('.'),n=BigInt(w)*scale+BigInt(f.padEnd(8,'0'))
 return s.startsWith('-')?-n:n
}
export const formatOperationalDecimal=n=>n===null?null:(n<0n?'-':'')+String((n<0n?-n:n)/scale)+'.'+String((n<0n?-n:n)%scale).padStart(8,'0').replace(/0{1,6}$/,'')
export const operationalTargets=Object.freeze({dispatches:{label:'Despachos terminados',unit:'count',direction:'higher'},items:{label:'Partidas terminadas',unit:'count',direction:'higher'},shipped_kg:{label:'Peso despachado (kg)',unit:'kg',direction:'higher'},complete_inputs_percent:{label:'Partidas sin marca de incompletitud (%)',unit:'percent',direction:'higher'},known_contribution:{label:'Contribución operativa conocida',unit:'money',direction:'higher'},approved_logistics_cost:{label:'Costo logístico aprobado',unit:'money',direction:'neutral'}})
export function evaluateOperationalTargets(context,targets){
 check(context?.source==='formal_budget_with_operational_context'&&Array.isArray(targets)&&targets.length<=context.rows.length*Object.keys(operationalTargets).length,'INVALID_OPERATIONAL_TARGETS')
 const seen=new Set()
 return targets.map(t=>{
  check(t&&Object.keys(t).length===3&&typeof t.target==='string'&&Object.hasOwn(operationalTargets,t.metric),'INVALID_OPERATIONAL_TARGET')
  const row=context.rows.find(r=>r.month_start===t.month_start),def=operationalTargets[t.metric],key=t.month_start+':'+t.metric
  check(row&&!seen.has(key),'INVALID_OPERATIONAL_TARGET_SCOPE');seen.add(key)
  const value=operationalDecimal(t.target)
  check(value!==null&&(def.unit==='money'&&t.metric==='known_contribution'||value>=0n)&&(def.unit!=='count'||value%scale===0n)&&(def.unit!=='percent'||value<=100n*scale),'INVALID_OPERATIONAL_TARGET_VALUE')
  const op=row.operation,actual=op?operationalDecimal(op[t.metric]):null
  let reason=null
  if(row.status!=='elapsed')reason='month_not_complete_or_unavailable'
  else if(!op)reason='metric_unavailable'
  else if(op.other_currency_items>0)reason='other_currency_items_excluded'
  else if(actual===null)reason='metric_unavailable'
  else if(['known_contribution','approved_logistics_cost'].includes(t.metric)&&(op.incomplete_items>0||op.unvalued_items>0))reason='incomplete_operational_inputs'
  const delta=reason?null:actual-value
  return {month_start:t.month_start,metric:t.metric,target:formatOperationalDecimal(value),actual:formatOperationalDecimal(actual),delta:formatOperationalDecimal(delta),status:reason?'unrated':delta===0n?'on_target':def.direction==='neutral'?'observed':delta>0n?'above_target':'below_target',reason}
 })
}
