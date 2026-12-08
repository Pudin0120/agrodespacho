import type {JointStressInput,JointStressResult} from './joint-stress.mjs'
export type AmbiguityWitness={weights_bps:number[];total_variation_bps:number}
export type ExpectationBounds={nominal:string;minimum:AmbiguityWitness&{expected:string;numerator_minor_bps:string};maximum:AmbiguityWitness&{expected:string;numerator_minor_bps:string};denominator_bps:10000}
export type RobustEventBounds={nominal_lower_bps:number;nominal_upper_bps:number;minimum:AmbiguityWitness&{probability_bps:number};maximum:AmbiguityWitness&{probability_bps:number}}
export type ProbabilityAmbiguity={schema_version:1;source:'finite_support_probability_ambiguity';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;assumption_sha256:string;analysis_sha256:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;radius_bps:number;states:{label:string;weight_bps:number;status:'calculated'|'invalid_assumption'}[];status:'complete'|'incomplete_support';invalid_mass:RobustEventBounds;expectations:Record<string,ExpectationBounds>|null;events:Record<string,RobustEventBounds>;rule_events:Record<string,RobustEventBounds>;months:{month_start:string;expectations:Record<string,ExpectationBounds>|null;risk_breach:RobustEventBounds;rules:Record<string,RobustEventBounds>}[];policies:Record<string,string|number>}
export function validateAmbiguityRadius(value:unknown):number
export function parseAmbiguityRadius(q:URLSearchParams):number
export function analyzeProbabilityAmbiguity(joint:JointStressResult,radius:number):ProbabilityAmbiguity
export function loadProbabilityAmbiguity(client:unknown,org:string,scenario:string,revision:string,input:JointStressInput,radius:number):Promise<ProbabilityAmbiguity|null>
