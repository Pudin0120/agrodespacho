export function filterRecords<T extends {search:string;status:string;statusLabel:string}>(records:T[],query:string,status?:string):T[]
