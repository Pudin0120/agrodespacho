export const NEXUS_THEME_COOKIE='agro_nexus_theme'
export const NEXUS_THEMES=['system','light','dark'] as const
export type NexusTheme=typeof NEXUS_THEMES[number]
export function normalizeTheme(value:unknown):NexusTheme {
 return value==='light'||value==='dark'?value:'system'
}
