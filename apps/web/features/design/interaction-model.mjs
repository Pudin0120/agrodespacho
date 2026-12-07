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

export function tableScrollTarget(key,scrollLeft,clientWidth,scrollWidth){
 if(!['ArrowLeft','ArrowRight','Home','End'].includes(key)||![scrollLeft,clientWidth,scrollWidth].every(Number.isFinite)||clientWidth<0||scrollWidth<0)return null
 const max=Math.max(0,scrollWidth-clientWidth),left=Math.max(0,Math.min(max,scrollLeft)),step=Math.max(80,Math.round(clientWidth*.6))
 return key==='Home'?0:key==='End'?max:key==='ArrowLeft'?Math.max(0,left-step):Math.min(max,left+step)
}
