// Search applies exclusively to rows explicitly supplied by the authorized server page.
export const normalizeTableText=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
export function filterTableRows(rows,query){
 const terms=normalizeTableText(String(query??'').slice(0,160)).trim().split(/\s+/).filter(Boolean)
 return terms.length?rows.filter(r=>terms.every(t=>normalizeTableText(r.search).includes(t))):rows
}
export function scrollState(scrollLeft,clientWidth,scrollWidth){
 const max=Math.max(0,scrollWidth-clientWidth),position=Math.max(0,Math.min(max,scrollLeft))
 return {overflow:max>2,back:position>2,forward:max-position>2}
}
