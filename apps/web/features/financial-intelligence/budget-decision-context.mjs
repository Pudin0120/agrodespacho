import {moneyToMinor as money,minorToMoney as fmt} from './foundation.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {analyzeOperatingMaturities} from './operating-maturities.mjs'
const check=(ok,c)=>{if(!ok)throw Error(c)}
const max=(a,b)=>a>b?a:b
const signed=v=>{check(typeof v==='string'&&/^-?\d{1,22}(\.\d{1,2})?$/.test(v),'INVALID_BUDGET_POLICY_AMOUNT');return money(v)}
const own=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
export function validateBudgetDecisionPolicy(input){
 check(own(input,['reserve','minimum_net_profit','maximum_tail_payments','require_no_operational_issues','require_verified_operating_source'])&&typeof input.require_no_operational_issues==='boolean'&&typeof input.require_verified_operating_source==='boolean','INVALID_BUDGET_POLICY')
 const reserve=signed(input.reserve),profit=input.minimum_net_profit===null?null:signed(input.minimum_net_profit),tail=input.maximum_tail_payments===null?null:signed(input.maximum_tail_payments)
 check(reserve>=0n&&(tail===null||tail>=0n),'INVALID_BUDGET_POLICY_LIMIT')
 return {reserve:fmt(reserve),minimum_net_profit:profit===null?null:fmt(profit),maximum_tail_payments:tail===null?null:fmt(tail),require_no_operational_issues:input.require_no_operational_issues,require_verified_operating_source:input.require_verified_operating_source}
}
function scope(replay){
 const r=replay?.revision,p=replay?.projection
 check(r?.status==='saved_inputs'&&p?.source==='prospective_simulation_only'&&r.organization_id===p.organization_id&&r.scenario_id===p.scenario_id&&r.classification_version_id===p.classification_version_id&&r.period_id===p.source_period_id&&r.months===p.months.length&&p.summary.official_ledger_writes===0,'BUDGET_DECISION_REPLAY_REQUIRED')
 return {r,p}
}
export function buildBudgetDecisionContext(replay){
 const {r,p}=scope(replay),liq=analyzeProjectionLiquidity(p)
 let tail=null,sourceStatus='unavailable'
 if(replay.operating_source){
  const m=analyzeOperatingMaturities(replay)
  tail={collections:m.concentration.after_horizon.collection.total,payments:m.concentration.after_horizon.payment.total,unallocated_balance_accounts:m.summary.unallocated_balance_accounts,manual_events:m.summary.manual_events}
  sourceStatus='verified'
 }
 return {schema_version:1,source:'pinned_budget_decision_context',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,classification_version_id:r.classification_version_id,period_id:r.period_id,currency_code:p.currency_code,start_month:p.start_month,end_month_exclusive:p.end_month_exclusive,status:p.status,event_count:p.summary.event_count,operational_issues:p.summary.operational_issues,net_profit:p.summary.total_net_profit,opening_cash:liq.summary.opening_cash,closing_cash:liq.summary.closing_cash,minimum_cash:liq.summary.minimum_cash,minimum_date:liq.summary.minimum_date,funding_gap:liq.summary.maximum_funding_gap,source_status:sourceStatus,tail,policies:{scope:'fixed_replayed_revision_only',tail:'verified_generated_maturities_only; manual_and_unscheduled_balances_not_assigned_due_dates',authority:'advisory_decision_context_not_an_approval_rule_or_certificate',official_ledger_writes:0}}
}
export function evaluateBudgetDecisionPolicy(context,input){
 const policy=validateBudgetDecisionPolicy(input)
 check(context?.source==='pinned_budget_decision_context','INVALID_BUDGET_DECISION_CONTEXT')
 const reserve=money(policy.reserve),minimum=money(context.minimum_cash),checks=[]
 const add=(key,status,value,limit)=>checks.push({key,status,value,limit})
 const gap=max(0n,reserve-minimum)
 add('reserve',gap===0n?'met':'not_met',context.minimum_cash,policy.reserve)
 if(policy.minimum_net_profit!==null)add('net_profit',money(context.net_profit)>=money(policy.minimum_net_profit)?'met':'not_met',context.net_profit,policy.minimum_net_profit)
 if(policy.require_no_operational_issues)add('operational_issues',context.operational_issues===0?'met':'not_met',String(context.operational_issues),'0')
 if(policy.require_verified_operating_source)add('verified_source',context.source_status==='verified'?'met':'unknown',context.source_status,'verified')
 if(policy.maximum_tail_payments!==null){
  const t=context.tail
  // Missing due dates or independent manual adjustments preclude a claim that
  // the complete future payment exposure lies within the requested limit.
  const exceeded=t!==null&&money(t.payments)>money(policy.maximum_tail_payments)
  add('tail_payments',exceeded?'not_met':!t||t.unallocated_balance_accounts>0||t.manual_events>0?'unknown':'met',t?.payments??null,policy.maximum_tail_payments)
 }
 return {policy,checks,reserve_gap:fmt(gap),status:checks.some(c=>c.status==='not_met')?'not_met':checks.some(c=>c.status==='unknown')?'unknown':'met'}
}
export function compareBudgetReplacement(previous,next){
 const a=scope(previous),b=scope(next)
 check(a.r.organization_id===b.r.organization_id&&a.r.revision_id!==b.r.revision_id&&a.p.currency_code===b.p.currency_code&&a.p.start_month===b.p.start_month&&a.p.end_month_exclusive===b.p.end_month_exclusive&&a.p.months.length===b.p.months.length,'BUDGET_REPLACEMENT_SCOPE_MISMATCH')
 const delta=(x,y)=>({previous:x,proposed:y,change:fmt(money(y)-money(x))})
 const rows=a.p.months.map((m,i)=>{
  const n=b.p.months[i];check(m.month_start===n.month_start,'BUDGET_REPLACEMENT_MONTH_MISMATCH')
  return {month_start:m.month_start,revenue:delta(m.income_statement.operating_revenue,n.income_statement.operating_revenue),contribution:delta(m.income_statement.direct_contribution,n.income_statement.direct_contribution),net_profit:delta(m.income_statement.net_profit,n.income_statement.net_profit),operating_cash:delta(m.cash_flow.operating,n.cash_flow.operating),closing_cash:delta(m.cash_flow.closing_cash,n.cash_flow.closing_cash),minimum_cash:delta(m.cash_flow.minimum_cash,n.cash_flow.minimum_cash)}
 })
 const flow=(p,k)=>p.summary.cash_flow[k],sum=(rows,key)=>rows.reduce((n,r)=>n+money(r[key].change),0n)
 check(sum(rows,'net_profit')===money(b.p.summary.total_net_profit)-money(a.p.summary.total_net_profit)&&sum(rows,'operating_cash')===money(flow(b.p,'operating'))-money(flow(a.p,'operating')),'BUDGET_REPLACEMENT_SUM_MISMATCH')
 const opening=delta(flow(a.p,'opening_cash'),flow(b.p,'opening_cash')),operating=delta(flow(a.p,'operating'),flow(b.p,'operating')),investing=delta(flow(a.p,'investing'),flow(b.p,'investing')),financing=delta(flow(a.p,'financing'),flow(b.p,'financing')),closing=delta(flow(a.p,'closing_cash'),flow(b.p,'closing_cash'))
 check(money(opening.change)+money(operating.change)+money(investing.change)+money(financing.change)===money(closing.change),'BUDGET_REPLACEMENT_CASH_BRIDGE_MISMATCH')
 return {schema_version:1,source:'fixed_budget_replacement_comparison',organization_id:a.r.organization_id,currency_code:a.p.currency_code,start_month:a.p.start_month,end_month_exclusive:a.p.end_month_exclusive,previous:{scenario_id:a.r.scenario_id,revision_id:a.r.revision_id,input_sha256:a.r.input_sha256,classification_version_id:a.r.classification_version_id},proposed:{scenario_id:b.r.scenario_id,revision_id:b.r.revision_id,input_sha256:b.r.input_sha256,classification_version_id:b.r.classification_version_id},same_opening_version:a.r.classification_version_id===b.r.classification_version_id,summary:{net_profit:delta(a.p.summary.total_net_profit,b.p.summary.total_net_profit),opening_cash:opening,operating_cash:operating,investing_cash:investing,financing_cash:financing,closing_cash:closing,minimum_cash:delta(flow(a.p,'minimum_cash'),flow(b.p,'minimum_cash')),funding_gap:delta(flow(a.p,'maximum_funding_gap'),flow(b.p,'maximum_funding_gap'))},months:rows,policies:{scope:'same_organization_currency_and_horizon; may_have_different_opening_versions',interpretation:'difference_between_two_replayed_revisions_not_causal_driver_attribution',cash:'opening_difference_plus_three_flow_differences_equals_closing_difference',official_ledger_writes:0}}
}
