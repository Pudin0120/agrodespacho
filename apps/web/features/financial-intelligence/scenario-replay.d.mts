import type {ProjectionEvent,ProjectionResult} from './projection-ledger.mjs'
import type {OperatingSource,VerifiedOperatingSource} from './operating-source.mjs'
export const SCENARIO_ENGINE_VERSION:1
export type ScenarioRevision={schema_version:1;status:'saved_inputs';organization_id:string;scenario_id:string;revision_id:string;revision:number;parent_revision_id:string|null;classification_version_id:string;period_id:string;created_by:string;created_at:string;title:string;note:string;months:number;engine_version:1;input_sha256:string;events:ProjectionEvent[];operating_source:OperatingSource|null}
export type ScenarioReplay={schema_version:1;engine_version:1;revision:ScenarioRevision;projection:ProjectionResult;operating_source:VerifiedOperatingSource|null}
export function readScenarioRevision(client:unknown,org:string,scenario:string,revision?:string|null):Promise<ScenarioRevision|null>
export function replayScenarioRevision(client:unknown,org:string,scenario:string,revision?:string|null):Promise<ScenarioReplay|null>
