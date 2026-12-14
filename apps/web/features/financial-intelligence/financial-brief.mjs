import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {FinancialReadError} from './closed-ledger.mjs'
import {closingMetrics,loadHistoricalSeries} from './historical-series.mjs'
import {analyzeProjectedIndicators,indicatorDefinitions} from './indicators.mjs'
import {analyzeOperatingMaturities} from './operating-maturities.mjs'
import {analyzeAgriculturalPlanBridge} from './agricultural-plan-bridge.mjs'
import {analyzeRecordedDebt} from './seasonal-financing.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {loadFormalBudgetComparison} from './budget-governance.mjs'
import {createHash} from 'node:crypto'
const check=(ok,code)=>{if(!ok)throw new FinancialReadError(code)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id=v=>typeof v==='string'&&uuid.test(v),money=moneyToMinor,fmt=minorToMoney
const evidence=(label,value,unit='money')=>({label,value,unit})
const block=(key,scope,status,title,detail,action,facts)=>({key,scope,status,title,detail,action,facts})
export function parseBriefScope(q){
 const one=k=>{const v=q.getAll(k);check(v.length<=1,'INVALID_BRIEF_SCOPE');return v[0]||null}
 const org=one('org'),period=one('period'),version=one('version'),scenario=one('scenario'),revision=one('revision'),budget=one('budget'),reserve=one('reserve')??'0.00'
 check(id(org)&&id(period)&&(version===null||id(version))&&((scenario===null&&revision===null)||(id(scenario)&&id(revision)))&&(budget===null||id(budget))&&/^\d{1,22}(?:\.\d{1,2})?$/.test(reserve),'INVALID_BRIEF_SCOPE')
 return {org,period,version,scenario,revision,budget,reserve:fmt(money(reserve))}
}
export function buildFinancialBrief(statement,{history=null,replay=null,budget=null,reserve='0.00'}={}){
 check(statement?.source==='approved_closed_ledger'&&statement.control?.reconciliation==='reconciled'&&statement.classification?.status==='approved'&&id(statement.organization_id)&&id(statement.period_id)&&id(statement.classification.id),'BRIEF_APPROVED_SOURCE_REQUIRED')
 check(typeof reserve==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(reserve),'INVALID_BRIEF_RESERVE')
 const m=closingMetrics(statement,history),b=statement.balance_sheet,p=statement.income_statement,findings=[]
 const actual=(k,status,title,detail,action,facts)=>findings.push(block(k,'actual',status,title,detail,action,facts))
 const signed=(key,value,negativeTitle,nonnegativeTitle,detail,action)=>actual(key,money(value)<0n?'attention':'observed',money(value)<0n?negativeTitle:nonnegativeTitle,detail,action,[evidence(nonnegativeTitle,value)])
 signed('actual_cash',b.buckets.cash,'Efectivo contable negativo','Efectivo al cierre','Saldo contable en el mes aprobado; no equivale a saldo bancario disponible en tiempo real.','treasury')
 signed('actual_working_capital',b.working_capital,'Capital de trabajo negativo','Capital de trabajo','Diferencia entre activos y pasivos corrientes. No determina por sí sola insolvencia ni disponibilidad inmediata.','liquidity')
 signed('actual_net_profit',p.net_profit,'Pérdida neta en el período','Resultado neto del período','Resultado del mes cerrado; no equivale a efectivo generado ni predice el siguiente período.','statements')
 signed('actual_direct_contribution',p.direct_contribution,'Contribución directa negativa','Contribución directa','Ingresos operacionales menos costos directos; no incluye todos los gastos ni efectos financieros.','statements')
 actual('actual_equity',money(b.total_equity)<=0n?'attention':'observed',money(b.total_equity)<=0n?'Patrimonio contable no positivo':'Patrimonio contable positivo','No es una valoración de mercado ni una conclusión jurídica sobre solvencia.','statements',[evidence('Patrimonio',b.total_equity),evidence('Activos',b.total_assets),evidence('Pasivos',b.total_liabilities)])
 if(statement.control.warnings.length||!statement.projection.ready)actual('actual_opening_control','attention','Apertura prospectiva requiere revisión','La clasificación aprobada no garantiza que todos los saldos estén disponibles para proyectar. Consulta los controles y bloqueos originales.','statements',[evidence('Advertencias',String(statement.control.warnings.length),'count'),evidence('Bloqueos',String(statement.projection.blockers.length),'count')])
 else actual('actual_opening_control','observed','Apertura disponible para escenarios','La base aprobada cumple los controles de apertura del motor. Esto no verifica supuestos futuros.','scenarios',[])
 for(const key of ['current_ratio','quick_ratio','net_margin','interest_coverage_proxy','cash_conversion_cycle_proxy','operating_cash_to_revenue']){
  const v=m[key]
  if(v.value===null)actual('actual_unavailable_'+key,'unavailable','Indicador no calculable: '+indicatorDefinitions[key][0],'El motor no dispone de un denominador válido o de la fuente requerida. No se sustituye por cero.','statements',[evidence('Motivo',v.reason??'metric_unavailable','text')])
 }
 let projected=null,budgeted=null
 if(replay!==null){
  const r=replay.revision,q=replay.projection
  check(r?.status==='saved_inputs'&&r.organization_id===statement.organization_id&&r.period_id===statement.period_id&&r.classification_version_id===statement.classification.id&&q?.currency_code===statement.currency_code&&q.organization_id===statement.organization_id&&q.scenario_id===r.scenario_id&&q.classification_version_id===r.classification_version_id,'BRIEF_SCENARIO_SCOPE_MISMATCH')
  const liq=analyzeProjectionLiquidity(q,reserve),ind=analyzeProjectedIndicators(q),s=liq.summary
  const future=(k,status,title,detail,action,facts)=>findings.push(block(k,'scenario',status,title,detail,action,facts))
  future('scenario_cash_gap',money(s.maximum_funding_gap)>0n?'attention':'observed',money(s.maximum_funding_gap)>0n?'Déficit de caja en la trayectoria simulada':'Sin déficit frente a cero en la simulación','El déficit se calcula desde los movimientos prospectivos ordenados; no es una predicción probabilística ni una línea de crédito aprobada.','scenario_liquidity',[evidence('Déficit máximo',s.maximum_funding_gap),evidence('Efectivo mínimo',s.minimum_cash),evidence('Fecha del mínimo',s.minimum_date,'date'),evidence('Días con mínimo negativo',String(s.negative_intraday.days),'count')])
  future('scenario_reserve',money(s.maximum_reserve_gap)>0n?'attention':'observed',money(s.maximum_reserve_gap)>0n?'Reserva declarada insuficiente en la trayectoria':'Reserva declarada cubierta en la trayectoria','Umbral explícito del usuario, no un nivel sectorial ni regulatorio. No se crea financiación automática.','scenario_liquidity',[evidence('Reserva mínima declarada',liq.minimum_reserve),evidence('Brecha máxima de reserva',s.maximum_reserve_gap),evidence('Días bajo reserva al cierre',String(s.below_reserve_close.days),'count')])
  future('scenario_operational',q.summary.operational_issues>0?'attention':'observed',q.summary.operational_issues>0?'Saldos operativos requieren revisión':'Sin observaciones operativas del motor','El control corresponde a la revisión simulada y sus movimientos. No valida la ejecución de las operaciones reales.','scenarios',[evidence('Observaciones',String(q.summary.operational_issues),'count')])
  future('scenario_profit',money(q.summary.total_net_profit)<0n?'attention':'observed',money(q.summary.total_net_profit)<0n?'Pérdida acumulada simulada':'Resultado acumulado simulado','Suma de resultados mensuales del escenario, bajo las hipótesis de la revisión.','scenarios',[evidence('Resultado neto',q.summary.total_net_profit),evidence('Flujo operativo',s.operating),evidence('Flujo de inversión',s.investing),evidence('Flujo de financiación',s.financing)])
  const debt=analyzeRecordedDebt(q,replay.operating_source).summary
  future('scenario_debt',debt.months_with_uncertain_classification>0?'unavailable':'observed',debt.months_with_uncertain_classification>0?'Servicio de deuda con clasificación incompleta':'Servicio de deuda explícito en la revisión','Se concilian el principal inicial, desembolsos, amortizaciones y otros movimientos. El servicio explícito no representa una garantía de cobertura ni una reconstrucción de cuotas no registradas.','seasonal_financing',[evidence('Deuda inicial',debt.opening_debt),evidence('Deuda final',debt.closing_debt),evidence('Servicio explícito',debt.explicit_service),evidence('Meses con clasificación incompleta',String(debt.months_with_uncertain_classification),'count')])
  const negative=ind.periods.filter(x=>money(x.metrics.working_capital.value)<0n)
  future('scenario_working_capital',negative.length?'attention':'observed',negative.length?'Capital de trabajo negativo en meses simulados':'Capital de trabajo no negativo en los cierres simulados','Se consideran saldos de cierre mensuales, no disponibilidad intradía.','scenario_liquidity',[evidence('Meses afectados',String(negative.length),'count'),evidence('Primer mes afectado',negative[0]?.month_start??null,'date')])
  let maturityStatus='unavailable',bridgeStatus='unavailable',maturity=null,bridge=null
  if(replay.operating_source){
   try{maturity=analyzeOperatingMaturities(replay);maturityStatus='verified'}catch{maturityStatus='requires_review'}
   try{bridge=analyzeAgriculturalPlanBridge(replay);bridgeStatus='verified'}catch{bridgeStatus='requires_review'}
  }
  if(maturity){
   const receipts=maturity.concentration.after_horizon.collection.total,payments=maturity.concentration.after_horizon.payment.total
   future('scenario_maturities','observed','Vencimientos generados posteriores al horizonte','Importes fechados de la fuente verificada. No son cobros o pagos realizados ni una predicción del efectivo posterior. Los movimientos independientes y los saldos sin fecha no se incluyen en ese calendario.','scenarios',[evidence('Cobros posteriores',receipts),evidence('Pagos posteriores',payments),evidence('Cuentas con saldos no calendarizados o ajustes',String(maturity.summary.unallocated_balance_accounts),'count')])
   if(maturity.summary.unallocated_balance_accounts>0||maturity.summary.manual_events>0)future('scenario_maturity_coverage','attention','El calendario generado no representa todas las obligaciones','Revisa los saldos de apertura sin programar, impuestos y efectos manuales. No se atribuye una fecha de pago a un saldo que no la tiene.','scenarios',[evidence('Cuentas afectadas',String(maturity.summary.unallocated_balance_accounts),'count'),evidence('Movimientos independientes',String(maturity.summary.manual_events),'count')])
  }else future('scenario_maturities','unavailable','Calendario operativo complementario no disponible',maturityStatus==='requires_review'?'No se pudo conciliar el calendario generado de la revisión. No se publican importes parciales.':'La revisión no incluye una fuente operativa verificada. No se presupone que los vencimientos posteriores sean cero.','scenarios',[])
  if(bridge){
   const v=bridge.summary,contribution=money(v.contribution.total),generated=money(v.cash.generated_net)
   future('scenario_agricultural_contribution',contribution<0n?'attention':'observed',contribution<0n?'Contribución directa proyectada negativa':'Contribución directa del plan agrícola','La contribución incluye los costos directos manuales de la revisión; no equivale al resultado neto ni atribuye costos independientes a productos específicos.','scenarios',[evidence('Contribución generada',v.contribution.generated),evidence('Efecto manual',v.contribution.manual),evidence('Contribución total',v.contribution.total),evidence('Resultado operativo',v.contribution.operating_profit)])
   future('scenario_agricultural_cash',generated<0n?'attention':'observed',generated<0n?'Flujo generado por las hipótesis negativo':'Flujo generado por las hipótesis','Incluye liquidaciones de saldos iniciales y separa los movimientos manuales. No es exclusivamente flujo de ventas nuevas ni equivale al resultado contable.','scenario_liquidity',[evidence('Cobros de ventas nuevas',v.cash.sales_collections),evidence('Pagos de compras nuevas',v.cash.purchase_payments),evidence('Flujo generado neto',v.cash.generated_net),evidence('Flujo manual neto',v.cash.manual_net)])
   future('scenario_agricultural_inventory',money(v.inventory.closing)<0n?'attention':'observed','Inventario monetario proyectado','El puente concilia compras y costo vendido con los ajustes independientes. No determina existencias físicas, mermas por cantidad ni disponibilidad por lote.','scenarios',[evidence('Inventario inicial',v.inventory.opening),evidence('Compras generadas',v.inventory.generated_purchases),evidence('Costo vendido generado',v.inventory.generated_cost_of_sale),evidence('Ajuste manual neto',v.inventory.manual_net),evidence('Inventario final',v.inventory.closing)])
  }else future('scenario_agricultural_bridge','unavailable','Puente agrícola complementario no disponible',bridgeStatus==='requires_review'?'No se pudo conciliar el detalle complementario. Los estados prospectivos permanecen separados; no se publican cifras parciales del puente.':'No hay fuente operativa verificada para separar las hipótesis de los ajustes manuales.','scenarios',[])
  projected={operating_context:{maturities:maturityStatus,agricultural_bridge:bridgeStatus},scenario_id:r.scenario_id,revision_id:r.revision_id,revision:r.revision,title:r.title,input_sha256:r.input_sha256,start_month:q.start_month,end_month_exclusive:q.end_month_exclusive,status:q.status,reserve:liq.minimum_reserve,minimum_cash:s.minimum_cash,maximum_funding_gap:s.maximum_funding_gap,closing_cash:s.closing_cash,total_net_profit:q.summary.total_net_profit,months:liq.months.map(x=>({month_start:x.month_start,closing_cash:x.closing_cash,minimum_cash:x.minimum_cash,funding_gap:x.funding_gap,reserve_gap:x.reserve_gap}))}
 }
 if(budget!==null){
  const record=budget.budget,c=budget.comparison
  check(budget.source==='formal_budget_vs_approved_closed_ledger'&&record?.organization_id===statement.organization_id&&c?.organization_id===statement.organization_id&&record.currency_code===statement.currency_code&&c.currency_code===statement.currency_code&&record.scenario_revision_id===c.scenario_revision_id&&['approved','superseded'].includes(record.status),'BRIEF_BUDGET_SCOPE_MISMATCH')
  const budgetFinding=(k,status,title,detail,facts)=>findings.push(block(k,'budget',status,title,detail,'budgets',facts))
  budgetFinding('budget_coverage',c.coverage.full_horizon_comparable?'observed':'unavailable',c.coverage.full_horizon_comparable?'Horizonte presupuestario comparable':'Cobertura presupuestaria incompleta','Los meses sin cierre, aprobación o continuidad no se tratan como ejecución cero. Solo se acumula el prefijo continuo comparable.',[evidence('Meses del horizonte',String(c.coverage.horizon_months),'count'),evidence('Meses comparables',String(c.coverage.comparable_months),'count'),evidence('Prefijo continuo',String(c.coverage.continuous_prefix_months),'count')])
  const prefix=c.cumulative_comparable_prefix
  if(prefix)for(const [key,label] of [['operating_revenue','Ingresos operacionales'],['direct_costs','Costos directos'],['operating_expenses','Gastos operativos'],['net_profit','Resultado neto']]){
   const v=prefix.metrics[key];if(!v||v.actual===null||v.variance===null)continue
   budgetFinding('budget_'+key,v.effect==='unfavorable'?'attention':'observed',label+' · '+(v.effect==='unfavorable'?'desviación desfavorable':v.effect==='favorable'?'desviación favorable':v.effect==='on_target'?'en presupuesto':'variación sin calificación'),'Comparación acumulada del prefijo continuo de este presupuesto; no se combina con el resultado de un mes aislado de la base histórica.',[evidence('Presupuesto',v.budget),evidence('Ejecución',v.actual),evidence('Diferencia',v.variance),evidence('Hasta el mes',prefix.through_month,'date')])
  }
  budgeted={id:record.id,title:record.title,status:record.status,scenario_id:record.scenario_id,scenario_revision_id:record.scenario_revision_id,input_sha256:record.scenario_input_sha256,start_month:record.start_month,end_month_exclusive:record.end_month_exclusive,coverage:c.coverage,actual_sources:c.months.map(x=>({month_start:x.month_start,period_id:x.period_id,classification_version_id:x.classification_version_id,status:x.status}))}
 }
 const order={attention:0,unavailable:1,observed:2}
 findings.sort((a,b)=>order[a.status]-order[b.status])
 const source={period_id:statement.period_id,month_start:statement.month_start,classification_version_id:statement.classification.id,classification_revision:statement.classification.revision,currency_code:statement.currency_code}
 const fingerprint=createHash('sha256').update(JSON.stringify({version:1,organization_id:statement.organization_id,source,projected,budgeted,findings}),'utf8').digest('hex')
 return {schema_version:1,source:'deterministic_financial_decision_brief',organization_id:statement.organization_id,currency_code:statement.currency_code,actual:source,projected,budgeted,findings,counts:{attention:findings.filter(x=>x.status==='attention').length,unavailable:findings.filter(x=>x.status==='unavailable').length,observed:findings.filter(x=>x.status==='observed').length},fingerprint,policies:{method:'deterministic_explicit_rules_not_llm_or_financial_rating',scope:'approved_month_separate_from_simulated_horizon_and_budget_comparable_prefix',thresholds:'zero_boundaries_and_user_reserve_only_no_external_benchmarks',missing:'unknown_not_zero_or_pass',decisions:'human_review_no_autonomous_actions_or_accounting',official_ledger_writes:0}}
}
export async function loadFinancialBrief(client,scope){
 const statement=await loadApprovedStatements(client,scope.org,scope.period,scope.version)
 if(!statement)return null
 const [history,replay,budget]=await Promise.all([
  statement.month_start==='0001-01-01'?null:loadHistoricalSeries(client,scope.org,statement.month_start,2,statement.classification.id,{includeCapitalCycle:true}),
  scope.scenario?replayScenarioRevision(client,scope.org,scope.scenario,scope.revision):null,scope.budget?loadFormalBudgetComparison(client,scope.org,scope.budget):null])
 check(!scope.scenario||replay,'BRIEF_SCENARIO_NOT_FOUND')
 check(!scope.budget||budget,'BRIEF_BUDGET_NOT_FOUND')
 return buildFinancialBrief(statement,{history,replay,budget,reserve:scope.reserve})
}
