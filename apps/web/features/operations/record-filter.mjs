const normalize=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
export function filterRecords(records,query,status='all'){
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean).slice(0,12)
 return records.filter(r=>(status==='all'||r.status===status)&&terms.every(t=>normalize(r.search+' '+r.statusLabel).includes(t)))
}
