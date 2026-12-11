import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {FinancialReadError} from './closed-ledger.mjs'
import {parseBriefScope,buildFinancialBrief} from './financial-brief.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {loadHistoricalSeries,monthWindow} from './historical-series.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {loadFormalBudgetComparison} from './budget-governance.mjs'
import {parseActualPins,budgetMetrics} from './budget-comparison.mjs'
import {analyzeOperatingMaturities} from './operating-maturities.mjs'
import {analyzeAgriculturalPlanBridge} from './agricultural-plan-bridge.mjs'
import {analyzeRecordedDebt} from './seasonal-financing.mjs'
import {analyzeHistoricalIndicators,indicatorDefinitions} from './indicators.mjs'
const check=(ok,code)=>{if(!ok)throw new FinancialReadError(code)}
const fmt=minorToMoney,money=moneyToMinor
const flowLabels=Object.freeze({operating_revenue:'Ingresos operacionales',direct_costs:'Costos directos',direct_contribution:'Contribución directa',operating_expenses:'Gastos operativos',operating_profit:'Resultado operativo',operating_profit_before_depreciation_amortization:'Resultado antes de depreciación y amortización',finance_net:'Resultado financiero',other_income:'Otros ingresos',profit_before_income_tax:'Resultado antes de impuesto',income_tax:'Impuesto a la renta',net_profit:'Resultado neto',total_income:'Ingresos totales',total_costs:'Costos totales',total_expenses:'Gastos totales'})
const balanceLabels=Object.freeze({current_assets:'Activos corrientes',noncurrent_assets:'Activos no corrientes',total_assets:'Activos totales',current_liabilities:'Pasivos corrientes',noncurrent_liabilities:'Pasivos no corrientes',total_liabilities:'Pasivos totales',book_equity:'Patrimonio registrado',cumulative_result:'Resultado acumulado',total_equity:'Patrimonio total',working_capital:'Capital de trabajo',equation_difference:'Diferencia de ecuación contable'})
const historicalLabels=Object.freeze({...flowLabels,...balanceLabels,cash:'Efectivo',trade_receivables:'Cartera comercial',inventory:'Inventario',trade_payables:'Obligaciones comerciales',producer_payables:'Obligaciones con productores'})
const section=(id,title,description,columns,rows)=>({id,title,description,columns,rows})
const col=(key,label,unit='text')=>({key,label,unit})
const row=(id,values)=>({id,values})
const moneyColumn=col('value','Importe','money')
const statusLabels={approved:'Aprobado',no_close_snapshot:'Sin cierre',no_approved_classification:'Sin aprobación',not_comparable:'No comparable',comparable:'Comparable',attention:'Requiere atención',unavailable:'No disponible',observed:'Observación',favorable:'Favorable',unfavorable:'Desfavorable',on_target:'En presupuesto',not_rated:'Sin calificación'}
const label=v=>statusLabels[v]??v
const ordered=(o,defs)=>Object.keys(defs).map(k=>row(k,{metric:defs[k],value:o[k]}))
const allMoney=o=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.values(o).every(v=>{try{return typeof v==='string'&&fmt(money(v))===v}catch{return false}})
export function parseReportScope(q){
 const base=parseBriefScope(q),h=q.getAll('history')
 check(h.length<=1&&['0','3','6','12','24','36'].includes(h[0]??'12'),'INVALID_REPORT_HISTORY')
 const budget_pins=parseActualPins(q.getAll('actual_pin'))
 check(base.budget!==null||Object.keys(budget_pins).length===0,'INVALID_REPORT_BUDGET_PINS')
 return {...base,history_months:Number(h[0]??'12'),budget_pins}
}
export function buildFinancialReport(statement,{history=null,replay=null,budget=null,reserve='0.00'}={}){
 const brief=buildFinancialBrief(statement,{replay,budget,reserve}),a=brief.actual,org=brief.organization_id,currency=brief.currency_code,sections=[]
 const balance=statement.balance_sheet,income=statement.income_statement
 const historicalIndicators=analyzeHistoricalIndicators(statement).periods[0].metrics
 const columns=[col('metric','Indicador'),moneyColumn]
 sections.push(section('balance','Estado de situación financiera','Saldos a la fecha del cierre aprobado; no se acumulan entre meses.',columns,ordered(balance,balanceLabels)))
 sections.push(section('income','Estado de resultados','Ingresos, costos y gastos exclusivos del mes cerrado.',columns,ordered(income,flowLabels)))
 sections.push(section('balances_detail','Composición de saldos','Clasificación financiera aprobada. Los códigos corresponden a la taxonomía del motor.',[col('metric','Clasificación'),moneyColumn],Object.entries(balance.buckets).map(([k,v])=>row(k,{metric:k,value:v}))))
 sections.push(section('income_detail','Composición del resultado','Movimientos mensuales clasificados por naturaleza.',[col('metric','Clasificación'),moneyColumn],Object.entries(income.buckets).map(([k,v])=>row(k,{metric:k,value:v}))))
 sections.push(section('indicators','Indicadores del cierre','Los indicadores que requieren información no disponible conservan su valor nulo.',[col('metric','Indicador'),col('value','Valor'),col('unit','Unidad'),col('definition','Definición'),col('reason','Motivo de indisponibilidad')],Object.entries(historicalIndicators).map(([k,v])=>row(k,{metric:indicatorDefinitions[k][0],value:v.value,unit:v.unit,definition:indicatorDefinitions[k][1],reason:v.reason}))))
 let historySource=null
 if(history!==null){
  check(history.schema_version===1&&history.organization_id===org&&history.end_month===a.month_start&&Array.isArray(history.months)&&history.months.length===history.month_count&&history.months.at(-1)?.classification_version_id===a.classification_version_id&&history.months.at(-1)?.period_id===a.period_id&&history.months.at(-1)?.currency_code===currency,'REPORT_HISTORY_SCOPE_MISMATCH')
  const window=monthWindow(history.end_month,history.month_count)
  check(history.months.every((m,i)=>m.month_start===window[i]),'REPORT_HISTORY_SCOPE_MISMATCH')
  const keys=['operating_revenue','direct_costs','operating_profit','net_profit','total_assets','total_liabilities','total_equity','working_capital','cash']
  sections.push(section('history','Historia mensual','Importes en la moneda de cada mes; no se suman saldos de cierre. Las discontinuidades impiden publicar totales comparables.',[col('month','Mes'),col('status','Estado'),col('currency','Moneda'),...keys.map(k=>col(k,historicalLabels[k],'money')),col('version','Versión aprobada')],history.months.map(m=>row(m.month_start,{month:m.month_start,status:label(m.status),currency:m.currency_code,version:m.classification_version_id,...Object.fromEntries(keys.map(k=>[k,m.metrics?.[k]??null]))}))))
  if(history.months.some(m=>m.capital_cycle)){
   const capitalKeys=['trade_receivables','inventory','producer_advances','trade_payables','producer_payables','transport_payables']
   const capitalLabels={trade_receivables:'Cartera comercial',inventory:'Inventario',producer_advances:'Anticipos a productores',trade_payables:'Obligaciones comerciales',producer_payables:'Obligaciones con productores',transport_payables:'Obligaciones de transporte'}
   sections.push(section('capital_history','Capital de trabajo histórico','Saldos de cierre en la moneda de cada mes. Los cambios y ratios basados en promedios exigen apertura contable verificada; el primer mes del informe puede no tener apertura.',[col('month','Mes'),col('currency','Moneda'),col('opening','Apertura'),...capitalKeys.map(k=>col(k,capitalLabels[k],'money')),col('operating_working_capital','Capital de trabajo operativo','money'),col('movement','Variación capital operativo','money'),col('receivable_days_proxy','Días de cartera aprox.','days'),col('inventory_days_proxy','Días de inventario aprox.','days'),col('payable_days_proxy','Días de pago aprox.','days'),col('cash_conversion_cycle_proxy','Ciclo de caja aprox.','days'),col('opening_version','Clasificación de apertura')],history.months.map(m=>row(m.month_start,{month:m.month_start,currency:m.currency_code,opening:m.capital_cycle?.continuity==='verified'?'Verificada':'No disponible',...Object.fromEntries(capitalKeys.map(k=>[k,m.capital_cycle?.closing[k]??null])),operating_working_capital:m.capital_cycle?.metrics.operating_working_capital.value??null,movement:m.capital_cycle?.operating_capital_change??null,...Object.fromEntries(['receivable_days_proxy','inventory_days_proxy','payable_days_proxy','cash_conversion_cycle_proxy'].map(k=>[k,m.capital_cycle?.metrics[k].value??null])),opening_version:m.capital_cycle?.opening_version_id??null}))))
  }
  if(history.period_income_totals!==null){
   check(history.currency_code===currency&&history.comparability.blockers.length===0&&allMoney(history.period_income_totals),'REPORT_HISTORY_TOTALS_MISMATCH')
   sections.push(section('history_totals','Flujos acumulados del intervalo','Solo se publican cuando toda la ventana es comparable y tiene una moneda homogénea.',columns,Object.entries(history.period_income_totals).map(([k,v])=>row(k,{metric:historicalLabels[k]??k,value:v}))))
  }
  historySource={start_month:history.start_month,end_month:history.end_month,month_count:history.month_count,approved_months:history.approved_months,currency_code:history.currency_code,blockers:history.comparability.blockers,changes:history.comparability.changes,months:history.months.map(m=>({month_start:m.month_start,period_id:m.period_id,classification_version_id:m.classification_version_id,revision:m.revision,currency_code:m.currency_code,status:m.status}))}
 }
 if(replay!==null){
  const p=replay.projection,s=brief.projected
  const keys=['operating_revenue','direct_contribution','operating_profit','net_profit','operating','investing','financing','opening_cash','closing_cash','minimum_cash','funding_gap','working_capital']
  const defs={...historicalLabels,operating:'Flujo operativo',investing:'Flujo de inversión',financing:'Flujo de financiación',opening_cash:'Caja inicial',closing_cash:'Caja final',minimum_cash:'Caja mínima',funding_gap:'Déficit máximo'}
  sections.push(section('scenario','Estados prospectivos resumidos','Simulación de partida doble separada del libro oficial; no son resultados reales ni comprometidos.',[col('month','Mes'),...keys.map(k=>col(k,defs[k],'money'))],p.months.map(m=>row(m.month_start,{month:m.month_start,...Object.fromEntries(keys.map(k=>[k,m.income_statement[k]??m.cash_flow[k]??m.balance_sheet[k]]))}))))
  const recordedDebt=analyzeRecordedDebt(p,replay.operating_source)
  sections.push(section('scenario_debt','Deuda financiera prospectiva','Movimientos explícitos de deuda sobre la revisión fijada. Los movimientos no tipificados se mantienen separados y la cobertura no equivale a un DSCR contractual.',[col('month','Mes'),col('opening','Deuda inicial','money'),col('draws','Desembolsos','money'),col('principal','Principal pagado','money'),col('interest','Interés explícito','money'),col('other','Otros movimientos','money'),col('closing','Deuda final','money'),col('service','Servicio explícito','money'),col('operating_cash','Flujo operativo antes de interés explícito','money'),col('classification','Clasificación del servicio')],recordedDebt.months.map(m=>row(m.month_start,{month:m.month_start,opening:m.opening_debt,draws:m.draws,principal:m.principal_paid,interest:m.interest_paid,other:m.other_debt_movement,closing:m.closing_debt,service:m.explicit_service,operating_cash:m.operating_cash_before_explicit_interest,classification:m.classification==='incomplete'?'Incompleta':'Eventos explícitos'}))))
  if(recordedDebt.months.some(m=>m.uncertain.length))sections.push(section('scenario_debt_uncertain','Movimientos financieros por clasificar','Comprobantes que impiden determinar la cobertura completa del servicio explícito. No se presupone que sean pagos de deuda.',[col('month','Mes'),col('date','Fecha'),col('reason','Motivo'),col('event','Comprobante')],recordedDebt.months.flatMap(m=>m.uncertain.map(v=>row(v.id,{month:m.month_start,date:v.date,reason:({untyped_debt_movement:'Movimiento de deuda no tipificado',untyped_finance_expense:'Gasto financiero no tipificado',manual_voucher:'Comprobante manual',unallocated_liability_payment:'Pago de obligación sin asignación financiera'})[v.reason]??v.reason,event:v.id})))))
  const context=s.operating_context
  const contextLabel=k=>k==='verified'?'Conciliado':k==='requires_review'?'Requiere revisión':'No disponible'
  sections.push(section('scenario_source_coverage','Cobertura de la fuente operativa','Se distingue la ausencia de una fuente de la imposibilidad de conciliar su detalle. No se sustituyen datos desconocidos por cero.',[col('metric','Componente'),col('status','Estado')],[row('maturities',{metric:'Calendario de vencimientos generado',status:contextLabel(context.maturities)}),row('agricultural_bridge',{metric:'Puente de contribución, caja e inventario',status:contextLabel(context.agricultural_bridge)})]))
  if(context.maturities==='verified'){
   const m=analyzeOperatingMaturities(replay)
   const maturityColumns=[['opening_balance','Saldo inicial'],['opening_scheduled','Inicial programado'],['opening_unscheduled','Inicial sin fecha'],['new_scheduled','Nuevos vencimientos'],['settled_in_horizon','Liquidaciones simuladas'],['scheduled_after_horizon','Vencimientos posteriores'],['unscheduled_sales_tax','Impuesto de ventas sin fecha'],['source_closing_balance','Saldo final generado'],['manual_net_balance_effect','Efecto manual'],['projected_closing_balance','Saldo final proyectado']]
   sections.push(section('scenario_maturity_accounts','Conciliación de cuentas y vencimientos','Calendario de la fuente operativa generada. Los efectos manuales y los saldos sin fecha se mantienen separados.',[col('bucket','Cuenta'),col('direction','Dirección'),...maturityColumns.map(([k,l])=>col(k,l,'money'))],m.account_controls.map(a=>row(a.bucket,{bucket:a.bucket,direction:a.direction==='collection'?'Cobro':'Pago',...Object.fromEntries(maturityColumns.map(([k])=>[k,a[k]]))}))))
   sections.push(section('scenario_maturity_tail','Calendario generado posterior al horizonte','Vencimientos derivados de las hipótesis; no representa el saldo futuro de efectivo ni incluye todos los pagos posibles.',[col('date','Fecha'),col('driver','Hipótesis'),col('origin','Origen'),col('bucket','Cuenta'),col('direction','Dirección'),col('amount','Importe','money')],m.schedule.filter(i=>i.timing==='after_horizon').map((i,n)=>row(String(n)+':'+i.source_id,{date:i.due_date,driver:i.source_label,origin:i.origin==='opening'?'Saldo inicial':'Nueva hipótesis',bucket:i.bucket,direction:i.direction==='collection'?'Cobro':'Pago',amount:i.amount}))))
  }
  if(context.agricultural_bridge==='verified'){
   const b=analyzeAgriculturalPlanBridge(replay)
   const cashFields=[['opening','Caja inicial'],['sales_collections','Cobros nuevas ventas'],['purchase_payments','Pagos nuevas compras'],['expense_payments','Pagos nuevos gastos'],['opening_collections','Cobros iniciales'],['opening_payments','Pagos iniciales'],['generated_net','Flujo generado neto'],['manual_operating','Manual operativo'],['manual_investing','Manual inversión'],['manual_financing','Manual financiación'],['net_movement','Variación total'],['closing','Caja final']]
   const inventoryFields=[['opening','Inventario inicial'],['generated_purchases','Compras generadas'],['generated_cost_of_sale','Costo vendido'],['manual_net','Ajustes manuales'],['closing','Inventario final']]
   const bridgeRows=[...b.months,{month_start:'Horizonte completo',...b.summary}]
   sections.push(section('scenario_agricultural_cash','Puente de caja del plan agrícola','Pagos generados como magnitudes positivas; flujos manuales con signo. Las liquidaciones de apertura no se atribuyen a nuevas ventas o compras.',[col('month','Período'),...cashFields.map(([k,l])=>col(k,l,'money'))],bridgeRows.map(m=>row(m.month_start,{month:m.month_start,...Object.fromEntries(cashFields.map(([k])=>[k,m.cash[k]]))}))))
   sections.push(section('scenario_agricultural_inventory','Puente de inventario monetario','Saldo inicial más compras, menos costo de venta, más ajustes manuales. No corresponde a cantidades físicas.',[col('month','Período'),...inventoryFields.map(([k,l])=>col(k,l,'money'))],bridgeRows.map(m=>row(m.month_start,{month:m.month_start,...Object.fromEntries(inventoryFields.map(([k])=>[k,m.inventory[k]]))}))))
   sections.push(section('scenario_agricultural_costs','Costos directos y contribución','Se conservan los efectos manuales separados; no se asignan automáticamente a productos.',[col('month','Período'),col('bucket','Concepto'),col('generated','Generado','money'),col('manual','Manual','money'),col('total','Total','money')],bridgeRows.flatMap(m=>[...m.direct_costs.map(d=>row(m.month_start+':'+d.bucket,{month:m.month_start,bucket:d.bucket,generated:d.generated,manual:d.manual,total:d.total})),row(m.month_start+':contribution',{month:m.month_start,bucket:'Contribución directa',generated:m.contribution.generated,manual:m.contribution.manual,total:m.contribution.total})])))
   sections.push(section('scenario_agricultural_purchases','Compras prospectivas y vencimientos','Importes por hipótesis; no se agregan cantidades con unidades potencialmente distintas.',[col('date','Fecha'),col('driver','Hipótesis'),col('quantity','Cantidad'),col('unit_cost','Costo unitario','money'),col('bucket','Cuenta'),col('net','Compra neta','money'),col('tax','Impuesto recuperable','money'),col('gross','Obligación bruta','money'),col('paid','Pago dentro del horizonte','money'),col('tail','Pago posterior','money')],b.purchases.map(d=>row(d.source_id,{date:d.date,driver:d.label,quantity:d.quantity,unit_cost:d.unit_cost,bucket:d.payable_bucket,net:d.net,tax:d.recoverable_tax,gross:d.gross,paid:d.paid,tail:d.after_horizon}))))
  }
  sections.push(section('scenario_reserve','Control prospectivo de reserva','La reserva declarada se compara con la trayectoria simulada; no constituye financiación autorizada.',[col('month','Mes'),col('minimum_cash','Caja mínima','money'),col('closing_cash','Caja final','money'),col('funding_gap','Brecha frente a cero','money'),col('reserve_gap','Brecha frente a reserva','money')],s.months.map(m=>row(m.month_start,{month:m.month_start,minimum_cash:m.minimum_cash,closing_cash:m.closing_cash,funding_gap:m.funding_gap,reserve_gap:m.reserve_gap}))))
 }
 if(budget!==null){
  const c=budget.comparison,defs=budgetMetrics
  const cols=[col('month','Mes'),col('status','Estado'),col('metric','Indicador'),col('budget','Presupuesto','money'),col('actual','Ejecución','money'),col('variance','Variación','money'),col('variance_percent','Variación (%)','percent'),col('effect','Efecto')]
  sections.push(section('budget','Ejecución presupuestaria por mes','El presupuesto conserva su horizonte. La ejecución solo se presenta cuando la fuente y su comparación están disponibles.',cols,c.months.flatMap(m=>defs.map(d=>{const v=m.metrics[d.key];return row(m.month_start+':'+d.key,{month:m.month_start,status:label(m.status),metric:historicalLabels[d.key]??d.key,budget:v?.budget??null,actual:m.status==='comparable'?v?.actual??null:null,variance:m.status==='comparable'?v?.variance??null:null,variance_percent:m.status==='comparable'?v?.variance_percent??null:null,effect:label(m.status==='comparable'?v?.effect??'unavailable':'unavailable')})}))))
  const prefix=c.cumulative_comparable_prefix
  if(prefix)sections.push(section('budget_prefix','Ejecución acumulada comparable','Prefijo continuo verificado hasta '+prefix.through_month+'. Los saldos representan exclusivamente el último cierre comparable.',cols,defs.map(d=>{const v=(d.type==='income'?prefix.metrics:prefix.closing_balances)[d.key];return row(d.key,{month:prefix.through_month,status:'Comparable',metric:historicalLabels[d.key]??d.key,budget:v?.budget??null,actual:v?.actual??null,variance:v?.variance??null,variance_percent:v?.variance_percent??null,effect:label(v?.effect??'unavailable')})})))
 }
 sections.push(section('findings','Observaciones y evidencias','Reglas deterministas; no constituyen una auditoría ni recomendaciones autónomas.',[col('scope','Origen'),col('status','Estado'),col('title','Observación'),col('detail','Explicación'),col('fact','Evidencia'),col('value','Valor'),col('unit','Unidad')],brief.findings.flatMap(f=>(f.facts.length?f.facts:[{label:'',value:null,unit:'text'}]).map((v,i)=>row(f.key+':'+i,{scope:f.scope,status:label(f.status),title:f.title,detail:f.detail,fact:v.label,value:v.value,unit:v.unit})))))
 const sources={actual:a,history:historySource,scenario:brief.projected,budget:brief.budgeted}
 const controls={reconciliation:statement.control.reconciliation,account_count:statement.control.account_count,voucher_count:statement.control.voucher_count,clearing:statement.control.clearing,warnings:statement.control.warnings,projection_ready:statement.projection.ready,projection_blockers:statement.projection.blockers}
 const report={schema_version:1,source:'reconciled_financial_management_report',organization_id:org,currency_code:currency,sources,controls,sections,brief_fingerprint:brief.fingerprint,policies:{scope:'internal_management_report_not_statutory_financial_statement_or_audit',history:'monthly_sources_pinned_in_export; aggregates_blocked_for_discontinuous_sources',budget:'separate_horizon; unavailable_actuals_not_zero',simulation:'separate_prospective_scenario; no_ledger_writes',official_ledger_writes:0}}
 for(const s of sections){
  check(new Set(s.rows.map(r=>r.id)).size===s.rows.length,'REPORT_DUPLICATE_ROW')
  for(const r of s.rows)for(const c of s.columns){
   const v=r.values[c.key]
   check(v===null||typeof v==='string','REPORT_INVALID_CELL')
   if(v!==null&&['money','percent','days','multiple'].includes(c.unit))check((c.unit==='multiple'?/^-?\d{1,38}(?:\.\d{1,4})?$/:/^-?\d{1,38}(?:\.\d{1,2})?$/).test(v),'REPORT_INVALID_DECIMAL')
  }
 }
 const fingerprint=createHash('sha256').update(JSON.stringify(report),'utf8').digest('hex')
 return {...report,fingerprint}
}
export async function loadFinancialReport(client,scope){
 const statement=await loadApprovedStatements(client,scope.org,scope.period,scope.version)
 if(!statement)return null
 const [history,replay,budget]=await Promise.all([
  scope.history_months?loadHistoricalSeries(client,scope.org,statement.month_start,scope.history_months,statement.classification.id,{includeCapitalCycle:true}):null,
  scope.scenario?replayScenarioRevision(client,scope.org,scope.scenario,scope.revision):null,
  scope.budget?loadFormalBudgetComparison(client,scope.org,scope.budget,scope.budget_pins):null
 ])
 check(!scope.scenario||replay,'BRIEF_SCENARIO_NOT_FOUND')
 check(!scope.budget||budget,'BRIEF_BUDGET_NOT_FOUND')
 return buildFinancialReport(statement,{history,replay,budget,reserve:scope.reserve})
}
