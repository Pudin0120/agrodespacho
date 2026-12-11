// Bounded URL filters; authorization stays in each server query.
export function filterText(value:unknown,max=120){return typeof value==='string'?value.replace(/[%_\\*]/g,'').trim().slice(0,max):''}
export function filterDate(value:unknown){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return ''
 const date=new Date(value+'T00:00:00Z')
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?value:''
}
export function filterChoice<T extends string>(value:unknown,allowed:readonly T[]):T|''{return typeof value==='string'&&allowed.includes(value as T)?value as T:''}
export function filterUUID(value:unknown){return typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value.toLowerCase():''}
export function filterRange(from:unknown,to:unknown){
 const start=filterDate(from),end=filterDate(to)
 return {start,end,valid:(!from||!!start)&&(!to||!!end)&&(!start||!end||start<=end)}
}

/** Inclusive civil-day bounds for timestamp fields when the UI explicitly uses Colombia time. */
export function bogotaDateBounds(range:ReturnType<typeof filterRange>){
 return {start:range.valid&&range.start?range.start+'T00:00:00-05:00':'',end:range.valid&&range.end?range.end+'T23:59:59.999999-05:00':''}
}
