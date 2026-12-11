import {moneyToMinor as money,minorToMoney as fmt} from './foundation.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {analyzeOperatingMaturities} from './operating-maturities.mjs'
const check=(ok,c)=>{if(!ok)throw Error(c)}
export {validateBudgetDecisionPolicy,evaluateBudgetDecisionPolicy} from './budget-decision-policy.mjs'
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
