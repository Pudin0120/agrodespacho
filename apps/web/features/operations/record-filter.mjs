const normalize=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
export function filterRecords(records,query,status='all'){
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean).slice(0,12)
 return records.filter(r=>(status==='all'||r.status===status)&&terms.every(t=>normalize(r.search+' '+r.statusLabel).includes(t)))
}

/** A linked or current record stays visible, independently of local filters. */
export function partitionRecords(records,query,status='all',pinnedIds=[]){
 const wanted=new Set(pinnedIds),pinned=records.filter(r=>wanted.has(r.id));
 const matches=filterRecords(records.filter(r=>!wanted.has(r.id)),query,status);
 return {pinned,matches};
}
