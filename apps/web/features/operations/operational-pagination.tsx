import Link from 'next/link'

/** Server-side navigation for an already filtered and authorized query. */
export function OperationalPagination({page,size,count,loaded,href,maxPage=10000}:{page:number;size:number;count:number|null;loaded:number;href:(page:number)=>string;maxPage?:number}){
 const format=new Intl.NumberFormat('es-CO')
 const totalPages=count===null?null:Math.max(1,Math.ceil(count/size))
 const last=totalPages===null?null:Math.min(totalPages,maxPage)
 const outOfRange=last!==null&&page>last
 const start=loaded?(page-1)*size+1:0,end=loaded?(page-1)*size+loaded:0
 const next=page<maxPage&&(last===null?loaded===size:page<last)
 return <nav className="nx-op-pagination" aria-label="Paginación de resultados">
  <div><p>{loaded?format.format(start)+'–'+format.format(end):'Sin registros en esta página'}{count!==null?' · '+format.format(count)+' en total':' · Total no disponible'}</p><span>Página {format.format(page)}{last!==null?' de '+format.format(last):''}</span>{totalPages!==null&&totalPages>maxPage&&<p>Consulta acotada a {format.format(maxPage)} páginas; utiliza los filtros para reducir los resultados.</p>}{outOfRange&&<p>La página solicitada ya no contiene resultados. Regresa a una página disponible.</p>}</div>
  <div className="nx-op-page-links">{page>1&&<><Link href={href(1)}>Primera</Link><Link href={href(outOfRange&&last!==null?last:page-1)}>Anterior</Link></>}{next&&<Link href={href(page+1)}>Siguiente</Link>}{last!==null&&page<last-1&&<Link href={href(last)}>Última</Link>}</div>
 </nav>
}
