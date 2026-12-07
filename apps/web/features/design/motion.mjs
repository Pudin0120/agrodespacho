// Presentation preference only. System reduced motion always takes precedence.
export const NEXUS_MOTION_COOKIE='agro_nexus_motion';
export function normalizeMotion(value){return value==='reduced'?'reduced':'system'}
export function motionReduced(preference,systemReduced){return normalizeMotion(preference)==='reduced'||systemReduced===true}
