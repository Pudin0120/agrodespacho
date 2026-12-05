export type Cell=string|number|null|undefined
export function xlsx(sheets:{name:string;rows:Cell[][]}[]):Uint8Array<ArrayBuffer>
export function pdf(report:{title:string;subtitle:string;lines:string[]}):Uint8Array<ArrayBuffer>
