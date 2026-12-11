import {operationalDecimal,formatOperationalDecimal} from '../financial-intelligence/operational-targets.mjs'
const check=(ok,code)=>{if(!ok)throw Error(code)}
const delta=(a,b)=>a===null||b===null?null:formatOperationalDecimal(operationalDecimal(b)-operationalDecimal(a))
export function compareConcentration(reference,alternative){
 const a=reference,b=alternative
 check(a?.source==='operational_group_concentration'&&b?.source===a.source&&a.currency_code===b.currency_code&&a.as_of===b.as_of&&a.scope.dimension===b.scope.dimension&&a.scope.metric===b.scope.metric&&a.scope.to<b.scope.from&&Date.parse(a.scope.to)-Date.parse(a.scope.from)===Date.parse(b.scope.to)-Date.parse(b.scope.from),'CONCENTRATION_COMPARISON_SCOPE_MISMATCH')
 const comparable=a.status==='calculated'&&b.status==='calculated'
 const left=new Map(a.groups.map(g=>[g.key,g])),right=new Map(b.groups.map(g=>[g.key,g]))
 const keys=[...new Set([...left.keys(),...right.keys()])].sort()
 const groups=keys.map(key=>{
  const x=left.get(key),y=right.get(key)
  return {key,label:y?.label??x?.label??null,reference_amount:x?.amount??null,alternative_amount:y?.amount??null,reference_share:x?.share_percent??null,alternative_share:y?.share_percent??null,share_delta_pp:comparable&&x&&y?delta(x.share_percent,y.share_percent):null,amount_delta:x&&y?delta(x.amount,y.amount):null,reference_rank:x?.rank??null,alternative_rank:y?.rank??null,status:x&&y?'both':x?b.coverage.complete_groups?'not_present_alternative':'alternative_not_loaded':a.coverage.complete_groups?'not_present_reference':'reference_not_loaded'}
 })
 const metrics=['top_1_percent','top_3_percent','top_5_percent','hhi']
 return {schema_version:1,source:'operational_concentration_period_comparison',currency_code:a.currency_code,as_of:a.as_of,dimension:a.scope.dimension,metric:a.scope.metric,reference_scope:a.scope,alternative_scope:b.scope,reference_coverage:a.coverage,alternative_coverage:b.coverage,comparable,summary:Object.fromEntries(metrics.map(k=>[k,{reference:a.summary[k],alternative:b.summary[k],delta:comparable?delta(a.summary[k],b.summary[k]):null}])),groups,policies:{scope:'equal_length_disjoint_periods_same_dimension_and_measure',comparison:'only_complete_concentration_indices_compared; shares_in_percentage_points_and_hhi_in_index_points; differences_of_displayed_rounded_values',groups:'match_exact_group_keys; absent_groups_not_zero_filled; partial_amount_deltas_only_when_both_observed',causality:'no_attribution_to_contracts_or_counterparty_creditworthiness',official_ledger_writes:0}}
}
