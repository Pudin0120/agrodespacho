export function normalizeTableText(value:unknown):string
export function filterTableRows<T extends {search:string}>(rows:T[],query:unknown):T[]
export function scrollState(scrollLeft:number,clientWidth:number,scrollWidth:number):{overflow:boolean;back:boolean;forward:boolean}

export function tableScrollTarget(key:string,scrollLeft:number,clientWidth:number,scrollWidth:number):number|null

export function createTableSearch<T extends {search:string}>(rows:T[]):(query:unknown)=>T[]
