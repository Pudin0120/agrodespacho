import type {MonteCarloResult} from './monte-carlo.mjs'
export type SamplingBound={samples:number;known_event_count:number;unknown_count:number;empirical_lower_bps:number;empirical_upper_bps:number;sampling_lower_bps:number;sampling_upper_bps:number}
export type SamplingDiagnostics={schema_version:1;source:'conditional_simultaneous_hoeffding_bounds';confidence_bps:number;samples:number;event_family_size:number;margin_bps:number;events:Record<string,SamplingBound>;rule_events:Record<string,SamplingBound>;policies:Record<string,string|number>}
export function simultaneousSamplingMargin(samples:number,events:number,confidenceBps?:number):number
export function analyzeSamplingUncertainty(simulation:Omit<MonteCarloResult,'sampling_diagnostics'>,confidenceBps?:number):SamplingDiagnostics
