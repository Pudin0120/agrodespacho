import {moneyToMinor as money,minorToMoney as fmt} from './foundation.mjs'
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
