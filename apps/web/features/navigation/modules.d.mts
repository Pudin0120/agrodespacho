export type ModuleEntry={path:string;label:string;description:string;roles:string[];keywords:string}
export type ModuleGroup={id:string;label:string;description:string;entries:ModuleEntry[]}
export const groups:ModuleGroup[]
export const roleLabels:Record<string,string>
export function modulesForRole(role:string):ModuleGroup[]
export function searchModules(groups:ModuleGroup[],query:string):ModuleGroup[]
export function moduleHref(path:string,org:string):string
