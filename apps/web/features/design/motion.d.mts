export type NexusMotion='system'|'reduced'
export const NEXUS_MOTION_COOKIE:string
export function normalizeMotion(value:unknown):NexusMotion
export function motionReduced(preference:unknown,systemReduced:boolean):boolean
