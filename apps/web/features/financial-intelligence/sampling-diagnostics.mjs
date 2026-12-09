import {ProjectionError} from './projection-ledger.mjs'
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
// Simultaneous two-sided Hoeffding protection for the reported family:
// each event has a lower indicator (known breach) and an upper indicator
// (known breach or unknown). One one-sided inequality per endpoint.
// Union bound across the family requires no independence between events.
export function simultaneousSamplingMargin(samples,events,confidenceBps=9500){
 check(Number.isSafeInteger(samples)&&samples>=16&&samples<=128&&Number.isSafeInteger(events)&&events>=1&&events<=15&&[9000,9500,9900].includes(confidenceBps),'INVALID_SAMPLING_DIAGNOSTICS_POLICY')
 const alpha=(10000-confidenceBps)/10000
 const raw=Math.sqrt(Math.log(2*events/alpha)/(2*samples))*10000
 // Outward rounding; a small upward guard avoids rounding an exact integer
 // down because of floating point log/sqrt arithmetic.
 return Math.min(10000,Math.ceil(raw+1e-8))
}
function validateExposure(e,samples){
 check(e&&e.samples===samples&&Number.isSafeInteger(e.known_event_count)&&Number.isSafeInteger(e.unknown_count)&&e.known_event_count>=0&&e.unknown_count>=0&&e.known_event_count+e.unknown_count<=samples&&e.lower_count===e.known_event_count&&e.upper_count===e.known_event_count+e.unknown_count&&e.exact_count===(e.unknown_count===0?e.known_event_count:null),'INVALID_SAMPLING_EXPOSURE')
}
function bound(e,samples,margin){
 validateExposure(e,samples)
 const lower=Math.floor(e.lower_count*10000/samples),upper=Math.ceil(e.upper_count*10000/samples)
 return {samples,known_event_count:e.known_event_count,unknown_count:e.unknown_count,empirical_lower_bps:lower,empirical_upper_bps:upper,sampling_lower_bps:Math.max(0,lower-margin),sampling_upper_bps:Math.min(10000,upper+margin)}
}
export function analyzeSamplingUncertainty(simulation,confidenceBps=9500){
 check(simulation?.source==='seeded_operating_monte_carlo'&&simulation.policies?.official_ledger_writes===0&&simulation.policy?.samples===simulation.coverage?.samples,'INVALID_SAMPLING_SOURCE')
 const n=simulation.coverage.samples,events=Object.entries(simulation.events??{}),rules=Object.entries(simulation.rule_events??{})
 check(events.length===4&&['net_loss','cash_shortfall','operational_review','any_risk_breach'].every(k=>Object.hasOwn(simulation.events,k))&&rules.length>=1&&rules.length<=11&&rules.length===Object.keys(simulation.policy.rules).length&&rules.every(([k])=>Object.hasOwn(simulation.policy.rules,k)),'INVALID_SAMPLING_EVENT_FAMILY')
 const familySize=events.length+rules.length,margin=simultaneousSamplingMargin(n,familySize,confidenceBps)
 return {schema_version:1,source:'conditional_simultaneous_hoeffding_bounds',confidence_bps:confidenceBps,samples:n,event_family_size:familySize,margin_bps:margin,events:Object.fromEntries(events.map(([k,v])=>[k,bound(v,n,margin)])),rule_events:Object.fromEntries(rules.map(([k,v])=>[k,bound(v,n,margin)])),policies:{assumptions:'independent_identically_distributed_ideal_draws_from_specified_model; pseudorandom_generator_is_deterministic_given_seed',scope:'simultaneous_horizon_event_family_only_not_monthly_or_monetary_quantiles',unknown:'lower_counts_known_breaches_upper_counts_breaches_plus_unknown',method:'one_sided_hoeffding_for_each_endpoint_bonferroni_union_bound',coverage:'conditional_model_sampling_uncertainty_only_not_market_calibration_or_model_uncertainty',rounding:'outward_basis_points_clipped_to_unit_interval',official_ledger_writes:0}}
}
