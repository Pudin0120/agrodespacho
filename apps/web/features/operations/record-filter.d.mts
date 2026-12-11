export function filterRecords<T extends {search:string;status:string;statusLabel:string}>(records:T[],query:string,status?:string):T[]

export function partitionRecords<T extends {id:string;search:string;status:string;statusLabel:string}>(records:T[],query:string,status?:string,pinnedIds?:readonly string[]):{pinned:T[];matches:T[]}
