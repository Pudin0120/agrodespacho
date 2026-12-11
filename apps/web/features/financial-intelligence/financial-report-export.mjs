// Long-form CSV keeps each section, row, unit, currency and source identity.
// Text cells are protected against spreadsheet formula interpretation;
// validated decimal cells remain numeric strings, including negatives.
const decimal=/^-?\d{1,38}(?:\.\d{1,4})?$/
function quoted(v,numeric=false){
 if(v===null||v===undefined)return '""'
 let s=String(v)
 if(numeric){if(!decimal.test(s))throw Error('INVALID_REPORT_EXPORT_DECIMAL')}
 else if(/^[\s\uFEFF\u200B-\u200F]*[=+@\-\t\r\n]/u.test(s))s="'"+s
 return '"'+s.replaceAll('"','""')+'"'
}
export function serializeFinancialReportCsv(report){
 if(report?.source!=='reconciled_financial_management_report'||!Array.isArray(report.sections)||! /^[a-f0-9]{64}$/.test(report.fingerprint))throw Error('INVALID_REPORT_EXPORT')
 const lines=[['huella','seccion','fila','campo','etiqueta','unidad','moneda','valor','disponibilidad'].map(s=>quoted(s)).join(';')]
 const add=(section,row,field,label,unit,currency,value)=>{
  const numeric=['money','percent','multiple','days','count'].includes(unit)&&value!==null
  lines.push([report.fingerprint,section,row,field,label,unit,currency].map(s=>quoted(s)).concat(quoted(value,numeric),quoted(value===null?'no_disponible':'disponible')).join(';'))
 }
 const metadata=(key,value)=>add('fuentes','informe',key,key,'text',null,value)
 metadata('organizacion',report.organization_id)
 metadata('periodo',report.sources.actual.period_id)
 metadata('mes',report.sources.actual.month_start)
 metadata('clasificacion',report.sources.actual.classification_version_id)
 metadata('moneda',report.currency_code)
 metadata('huella_sintesis',report.brief_fingerprint)
 metadata('conciliacion',report.controls.reconciliation)
 add('controles','cierre','cuentas','Cuentas clasificadas','count',null,String(report.controls.account_count))
 add('controles','cierre','comprobantes','Comprobantes','count',null,report.controls.voucher_count)
 for(const [key,value] of Object.entries(report.controls.clearing))add('controles','compensacion',key,key,'money',report.currency_code,value)
 metadata('apertura_prospectiva',report.controls.projection_ready?'disponible':'bloqueada')
 for(const [i,code] of report.controls.projection_blockers.entries())add('controles','bloqueo_'+i,'codigo','Bloqueo','text',null,code)
 for(const [i,w] of report.controls.warnings.entries()){
  add('controles','advertencia_'+i,'codigo','Advertencia','text',null,w.code)
  add('controles','advertencia_'+i,'clasificacion','Clasificación','text',null,w.bucket)
  add('controles','advertencia_'+i,'importe','Importe','money',report.currency_code,w.amount)
 }
 for(const [key,value] of Object.entries(report.policies))add('politicas','informe',key,key,'text',null,value)
 if(report.sources.scenario){metadata('escenario',report.sources.scenario.scenario_id);metadata('revision_escenario',report.sources.scenario.revision_id);metadata('huella_escenario',report.sources.scenario.input_sha256)}
 if(report.sources.budget){metadata('presupuesto',report.sources.budget.id);metadata('revision_presupuesto',report.sources.budget.scenario_revision_id);metadata('estado_presupuesto',report.sources.budget.status)}
 for(const m of report.sources.history?.months??[]){
  for(const [key,value] of Object.entries(m))add('fuentes_historicas',m.month_start,key,key,key==='revision'?'count':'text',null,value)
 }
 for(const m of report.sources.budget?.actual_sources??[]){
  for(const [key,value] of Object.entries(m))add('fuentes_presupuesto',m.month_start,key,key,'text',null,value)
 }
 for(const s of report.sections)for(const r of s.rows)for(const c of s.columns){
  const unit=c.key==='value'&&['indicators','findings'].includes(s.id)?r.values.unit:c.unit
  const effectiveUnit=['money','percent','multiple','days','count','date','text'].includes(unit)?unit:'text'
  const currency=effectiveUnit==='money'?(['history','capital_history'].includes(s.id)?r.values.currency:report.currency_code):null
  add(s.id,r.id,c.key,c.label,effectiveUnit,currency,r.values[c.key])
 }
 return '\uFEFF'+lines.join('\r\n')+'\r\n'
}
export function serializeFinancialReportJson(report){
 if(report?.source!=='reconciled_financial_management_report'||! /^[a-f0-9]{64}$/.test(report.fingerprint))throw Error('INVALID_REPORT_EXPORT')
 return JSON.stringify(report,null,2)
}
