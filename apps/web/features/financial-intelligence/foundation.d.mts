export type AccountClass='asset'|'liability'|'equity'|'income'|'expense'|'cost'
export const taxonomy:Readonly<Record<string,AccountClass>>
export function moneyToMinor(value:string):bigint
export function minorToMoney(value:bigint):string
export function reconcileClosedBaseline(snapshot:unknown,rows:unknown[],mappings:unknown[]):unknown
