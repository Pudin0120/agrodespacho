export class BodyLimitError extends Error{status:number;constructor(status:number,message:string)}
export function boundedBody(request:Request,limit:number):Promise<ArrayBuffer>
export function boundedJson(request:Request,limit:number):Promise<Record<string,unknown>>
