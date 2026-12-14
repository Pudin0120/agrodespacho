import {moneyToMinor,minorToMoney,taxonomy} from './foundation.mjs'
import {nextMonth} from './closed-ledger.mjs'
import {ProjectionError} from './projection-ledger.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const exact=(v,k)=>{try{return moneyToMinor(v)}catch{throw new ProjectionError('INVALID_INDICATOR_AMOUNT',k)}}
const fmt=minorToMoney
const abs=n=>n<0n?-n:n
const sum=(o,keys)=>keys.reduce((n,k)=>n+exact(o[k],k),0n)
const monthPattern=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const assets=Object.keys(taxonomy).filter(k=>taxonomy[k]==='asset')
const liabilities=Object.keys(taxonomy).filter(k=>taxonomy[k]==='liability')
const equity=Object.keys(taxonomy).filter(k=>taxonomy[k]==='equity')
const currentAssets=['cash','trade_receivables','producer_advances','inventory','tax_receivables','other_current_assets']
const currentLiabilities=['trade_payables','producer_payables','transport_payables','tax_payables','short_term_debt','other_current_liabilities']
const debt=['short_term_debt','long_term_debt']
const revenues=['agricultural_sales','commission_revenue','other_operating_revenue']
const directCosts=Object.keys(taxonomy).filter(k=>taxonomy[k]==='cost')
const operatingExpenses=['personnel_expense','administrative_expense','commercial_expense','depreciation_amortization','other_expense']
const metric=(value,unit,reason=null)=>({value,unit,reason})
const invalid=(unit,reason)=>metric(null,unit,reason)
// Ratios use rational arithmetic with signed half-up rounding to 4 decimal
// places for multiples, 2 for percentages and calendar days.
function scaled(n,d,places){
 const scale=10n**BigInt(places),negative=(n<0n)!==(d<0n),v=(abs(n)*scale+abs(d)/2n)/abs(d),whole=v/scale,fraction=String(v%scale).padStart(places,'0')
 return (negative&&v!==0n?'-':'')+String(whole)+'.'+fraction
}
function ratio(n,d,unit,{nonnegative=false,reason=null}={}){
 if(reason)return invalid(unit,reason)
 if(d<=0n)return invalid(unit,d===0n?'zero_denominator':'negative_denominator')
 if(nonnegative&&n<0n)return invalid(unit,'negative_numerator')
 return metric(scaled(unit==='percent'?n*100n:n,d,unit==='multiple'?4:2),unit)
}
function balance(s,official=false){
 check(s&&s.buckets,'INVALID_INDICATOR_BALANCE')
 const b=s.buckets,a=sum(b,assets),l=sum(b,liabilities),e=sum(b,equity)+(official?exact(s.cumulative_result,'cumulative_result'):0n),ca=sum(b,currentAssets),cl=sum(b,currentLiabilities)
 check(a===l+e&&exact(s.total_assets,'assets')===a&&exact(s.total_liabilities,'liabilities')===l&&exact(s.total_equity,'equity')===e&&exact(s.current_assets,'current assets')===ca&&exact(s.current_liabilities,'current liabilities')===cl&&exact(s.working_capital,'working capital')===ca-cl,'INDICATOR_BALANCE_RECONCILIATION_FAILED')
 for(const [key,value] of Object.entries({noncurrent_assets:a-ca,noncurrent_liabilities:l-cl,equation_difference:0n})){
  check(exact(s[key],key)===value,'INDICATOR_BALANCE_RECONCILIATION_FAILED',key)
 }
 if(official&&Object.hasOwn(s,'book_equity'))check(exact(s.book_equity,'book_equity')===sum(b,equity),'INDICATOR_BALANCE_RECONCILIATION_FAILED')
 return {b,a,l,e,ca,cl}
}
function income(s){
 check(s&&s.buckets,'INVALID_INDICATOR_INCOME')
 const b=s.buckets,rev=sum(b,revenues),cost=sum(b,directCosts),opex=sum(b,operatingExpenses),op=rev-cost-opex,ebitda=op+exact(b.depreciation_amortization,'depreciation'),totalIncome=sum(b,Object.keys(taxonomy).filter(k=>taxonomy[k]==='income')),expenses=sum(b,Object.keys(taxonomy).filter(k=>taxonomy[k]==='expense')),net=totalIncome-cost-expenses
 const tax=exact(b.income_tax_expense,'income_tax_expense')
 const extra={total_income:totalIncome,total_expenses:expenses,finance_net:exact(b.finance_income,'finance_income')-exact(b.finance_expense,'finance_expense'),other_income:exact(b.other_income,'other_income'),income_tax:tax}
 if(Object.hasOwn(s,'direct_costs'))extra.direct_costs=cost
 if(Object.hasOwn(s,'profit_before_income_tax'))extra.profit_before_income_tax=net+tax
 for(const [k,v] of Object.entries({...extra,operating_revenue:rev,total_costs:cost,direct_contribution:rev-cost,operating_expenses:opex,operating_profit:op,operating_profit_before_depreciation_amortization:ebitda,net_profit:net}))check(exact(s[k],k)===v,'INDICATOR_INCOME_RECONCILIATION_FAILED',k)
 return {b,rev,cost,opex,op,ebitda,net}
}
function daysInMonth(month){check(typeof month==='string'&&monthPattern.test(month),'INVALID_INDICATOR_MONTH');return BigInt((Date.parse(nextMonth(month)+'T00:00:00Z')-Date.parse(month+'T00:00:00Z'))/86400000)}
function compute(close,profit,open,days,flow){
 const cash=exact(close.b.cash,'cash'),ar=exact(close.b.trade_receivables,'receivables'),inv=exact(close.b.inventory,'inventory'),ap=sum(close.b,['trade_payables','producer_payables']),debtValue=sum(close.b,debt),interest=exact(profit.b.finance_expense,'finance_expense')
 const avg=(keys)=>open?sum(open.b,keys)+sum(close.b,keys):null
 const averageDays=(keys,denom)=>open?ratio(avg(keys)*days,denom*2n,'days',{nonnegative:true}):invalid('days','opening_balance_unavailable')
 const dso=averageDays(['trade_receivables'],profit.rev),dio=averageDays(['inventory'],profit.cost)
 // Purchases are not equivalent to cost of sales. DPO is intentionally a proxy.
 const dpo=averageDays(['trade_payables','producer_payables'],profit.cost)
 // Combine exact averages before rounding. Rounded components can move a risk boundary.
 const cycle=dso.value!==null&&dio.value!==null&&dpo.value!==null
  ?ratio(days*(avg(['trade_receivables'])*profit.cost+(avg(['inventory'])-avg(['trade_payables','producer_payables']))*profit.rev),2n*profit.rev*profit.cost,'days')
  :invalid('days','component_unavailable')
 const metrics={
  current_ratio:ratio(close.ca,close.cl,'multiple',{nonnegative:true}),
  quick_ratio:ratio(cash+ar,close.cl,'multiple',{nonnegative:true}),
  cash_ratio:ratio(cash,close.cl,'multiple',{nonnegative:true}),
  working_capital:metric(fmt(close.ca-close.cl),'money'),
  operating_working_capital:metric(fmt(ar+inv+exact(close.b.producer_advances,'advances')-ap-exact(close.b.transport_payables,'transport')),'money'),
  liabilities_to_assets:ratio(close.l,close.a,'percent',{nonnegative:true}),
  debt_to_equity:ratio(debtValue,close.e,'multiple',{nonnegative:true}),
  net_financial_debt:metric(fmt(debtValue-cash),'money'),
  equity_ratio:ratio(close.e,close.a,'percent'),
  direct_margin:ratio(profit.rev-profit.cost,profit.rev,'percent'),
  operating_margin:ratio(profit.op,profit.rev,'percent'),
  ebitda_margin:ratio(profit.ebitda,profit.rev,'percent'),
  net_margin:ratio(profit.net,profit.rev,'percent'),
  return_on_average_assets:open?ratio(profit.net*2n,open.a+close.a,'percent'):invalid('percent','opening_balance_unavailable'),
  return_on_average_equity:open?ratio(profit.net*2n,open.e+close.e,'percent',{reason:open.e<=0n||close.e<=0n?'nonpositive_equity':null}):invalid('percent','opening_balance_unavailable'),
  interest_coverage_proxy:ratio(profit.op,interest,'multiple'),
  receivable_days_proxy:dso,inventory_days_proxy:dio,payable_days_proxy:dpo,cash_conversion_cycle_proxy:cycle,
  operating_cash_to_revenue:flow?ratio(exact(flow.operating,'operating cash'),profit.rev,'percent'):invalid('percent','actual_cash_flow_unavailable'),
  operating_cash_to_current_liabilities:flow?ratio(exact(flow.operating,'operating cash'),close.cl,'multiple'):invalid('multiple','actual_cash_flow_unavailable')
 }
 return metrics
}
export const indicatorDefinitions=Object.freeze({
 current_ratio:['Liquidez corriente','Activos corrientes / pasivos corrientes'],
 quick_ratio:['Liquidez inmediata ampliada','(Efectivo + cartera comercial) / pasivos corrientes'],
 cash_ratio:['Razón de efectivo','Efectivo / pasivos corrientes'],
 working_capital:['Capital de trabajo','Activos corrientes − pasivos corrientes'],
 operating_working_capital:['Capital de trabajo operativo','Cartera + inventario + anticipos a productores − obligaciones comerciales, productores y transporte'],
 liabilities_to_assets:['Endeudamiento total','Pasivos / activos'],
 debt_to_equity:['Deuda financiera / patrimonio','Deuda financiera de corto y largo plazo / patrimonio'],
 net_financial_debt:['Deuda financiera neta','Deuda financiera − efectivo'],
 equity_ratio:['Participación patrimonial','Patrimonio / activos'],
 direct_margin:['Margen directo','(Ingresos operativos − costos directos) / ingresos operativos'],
 operating_margin:['Margen operativo','Resultado operacional / ingresos operativos'],
 ebitda_margin:['Margen EBITDA aproximado','Resultado operativo antes de depreciación y amortización / ingresos operativos'],
 net_margin:['Margen neto','Resultado neto / ingresos operativos'],
 return_on_average_assets:['ROA del período','Resultado neto / activos promedio; no anualizado'],
 return_on_average_equity:['ROE del período','Resultado neto / patrimonio promedio; no anualizado'],
 interest_coverage_proxy:['Cobertura financiera aproximada','Resultado operativo / gasto financiero total; no equivale a intereses puros'],
 receivable_days_proxy:['Días de cartera aproximados','Cartera promedio / ingresos operativos × días calendario; incluye ventas no crediticias'],
 inventory_days_proxy:['Días de inventario aproximados','Inventario promedio / costos directos × días calendario; no solo costo agrícola'],
 payable_days_proxy:['Días de pago aproximados','Obligaciones comerciales y productores promedio / costos directos × días calendario; no son compras'],
 cash_conversion_cycle_proxy:['Ciclo de caja aproximado','Días cartera + días inventario − días pago, con redondeo al final'],
 operating_cash_to_revenue:['Conversión operativa a efectivo','Flujo operativo / ingresos operativos'],
 operating_cash_to_current_liabilities:['Cobertura de pasivos corrientes con flujo operativo','Flujo operativo / pasivos corrientes']
})
function period(month,close,profit,open,flow){
 const days=daysInMonth(month)
 return {month_start:month,calendar_days:Number(days),metrics:compute(close,profit,open,days,flow)}
}
export function analyzeHistoricalIndicators(statement,previous=null){
 check(statement?.source==='approved_closed_ledger'&&statement.control?.reconciliation==='reconciled'&&statement.classification?.status==='approved','INDICATOR_APPROVED_BASE_REQUIRED')
 // Previous must be supplied by a continuity-verified caller, not merely a
 // neighboring classification.
 let opening=null
 if(previous!==null){
  check(previous?.source==='approved_closed_ledger'&&previous.control?.reconciliation==='reconciled'&&previous.classification?.status==='approved'&&previous.organization_id===statement.organization_id&&previous.currency_code===statement.currency_code&&nextMonth(previous.month_start)===statement.month_start,'INDICATOR_OPENING_SCOPE_MISMATCH')
  opening=balance(previous.balance_sheet,true)
 }
 return {schema_version:1,source:'approved_closed_ledger',organization_id:statement.organization_id,currency_code:statement.currency_code,classification_version_id:statement.classification.id,periods:[period(statement.month_start,balance(statement.balance_sheet,true),income(statement.income_statement),opening,null)]}
}
// Only the average-balance indicators need these opening stocks. The caller
// checks the adjacent approved versions and reconciles the six stock movements.
export function metricsWithOpening(statement,prior){
 const a=exact(prior.metrics.total_assets,'opening assets')
 const e=exact(prior.metrics.total_equity,'opening equity')
 check(a===e+exact(prior.metrics.total_liabilities,'opening liabilities'),'INDICATOR_BALANCE_RECONCILIATION_FAILED')
 const opening={a,e,b:prior.capital_cycle.closing}
 return period(statement.month_start,balance(statement.balance_sheet,true),income(statement.income_statement),opening,null).metrics
}

export function analyzeProjectedIndicators(p){
 check(p?.schema_version===1&&p.source==='prospective_simulation_only'&&p.summary?.official_ledger_writes===0&&Array.isArray(p.months)&&p.months.length>=1&&p.months.length<=36,'INVALID_INDICATOR_PROJECTION')
 let cursor=p.start_month,prior=balance(p.summary.opening_balance_sheet),profit=0n
 const periods=p.months.map(m=>{
  check(m.month_start===cursor&&m.control?.reconciled===true,'INVALID_INDICATOR_MONTH',cursor)
  const open=balance(m.opening_balance_sheet),close=balance(m.balance_sheet),i=income(m.income_statement)
  for(const k of [...assets,...liabilities,...equity])check(exact(open.b[k],k)===exact(prior.b[k],k),'INDICATOR_OPENING_CONTINUITY_FAILED',k)
  check(exact(m.cash_flow.opening_cash,'opening cash')===exact(open.b.cash,'cash')&&exact(m.cash_flow.closing_cash,'closing cash')===exact(close.b.cash,'cash')&&sum(m.cash_flow,['operating','investing','financing'])===exact(close.b.cash,'cash')-exact(open.b.cash,'cash'),'INDICATOR_CASH_RECONCILIATION_FAILED')
  const row=period(cursor,close,i,open,m.cash_flow)
  cursor=nextMonth(cursor);prior=close;profit+=i.net
  return row
 })
 check(cursor===p.end_month_exclusive&&profit===exact(p.summary.total_net_profit,'net profit'),'INDICATOR_HORIZON_RECONCILIATION_FAILED')
 const last=balance(p.summary.closing_balance_sheet)
 for(const k of [...assets,...liabilities,...equity])check(exact(last.b[k],k)===exact(prior.b[k],k),'INDICATOR_HORIZON_RECONCILIATION_FAILED',k)
 return {schema_version:1,source:'prospective_simulation_only',organization_id:p.organization_id,currency_code:p.currency_code,classification_version_id:p.classification_version_id,periods}
}
