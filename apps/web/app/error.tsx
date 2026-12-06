'use client'
import Link from 'next/link'
import {usePathname,useSearchParams} from 'next/navigation'
import {Suspense} from 'react'
function RecoveryLinks(){const path=usePathname(),params=useSearchParams(),org=params.get('org'),suffix=org&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)?'?'+new URLSearchParams({org}):'';return <div className="op-buttons">{path!=='/modules'&&<Link href={'/modules'+suffix}>Directorio de módulos</Link>}<Link href={'/'+suffix}>Volver al inicio</Link></div>}
export default function ErrorBoundary({reset}:{error:Error&{digest?:string};reset:()=>void}){return <main className="workspace"><section className="panel"><h1>No se pudo cargar esta pantalla</h1><p role="alert">No se confirmó la carga de la información. Si acabas de enviar una operación, consulta su estado antes de crear una nueva solicitud.</p><div className="op-buttons"><button type="button" onClick={reset}>Reintentar carga</button></div><Suspense fallback={<Link href="/">Volver al inicio</Link>}><RecoveryLinks/></Suspense></section></main>}
