import Link from 'next/link'
import {LinkFeedback} from '../design/link-feedback'
import {NexusAreaIcon} from '../navigation/nexus-area-icon'
import {modulesForRole} from '../navigation/modules.mjs'
export function HomeOverview({org,role,products,branches}:{org:string;role:string;products:number|null;branches:number|null}){
 const groups=modulesForRole(role),total=groups.reduce((sum,g)=>sum+g.entries.length,0),canAnalytics=groups.some(g=>g.entries.some(e=>e.path==='/analytics'))
 const fmt=(value:number|null)=>value===null?'—':new Intl.NumberFormat('es-CO').format(value)
 return <section id="overview" className="nx-overview" aria-labelledby="nx-overview-title"><div className="nx-overview-heading"><div><span className="nx-bi-eyebrow">PANORAMA DE LA EMPRESA</span><h2 id="nx-overview-title">Tu operación en cifras</h2></div><Link href={'/modules?org='+org}>Directorio de módulos →<LinkFeedback/></Link></div><div className="nx-overview-grid">
  <article className="nx-bi-card nx-overview-lead"><span className="nx-bi-eyebrow">ESPACIO DE TRABAJO</span><strong>{fmt(total)}</strong><p>Accesos autorizados en {fmt(groups.length)} áreas de trabajo.</p><Link href={'/modules?org='+org}>Explorar herramientas →<LinkFeedback/></Link><div className="nx-overview-areas" aria-label="Áreas disponibles">{groups.map(g=><span key={g.id} title={g.label}><NexusAreaIcon area={g.id}/><span className="nx-visually-hidden">{g.label}</span></span>)}</div></article>
  <article className="nx-bi-card nx-overview-stat"><NexusAreaIcon area="business"/><span className="nx-bi-eyebrow">PRODUCTOS</span><strong>{fmt(products)}</strong><p>{products===null?'Catálogo no disponible':'Catálogo registrado'}</p><a href="#catalog">Consultar catálogo →</a></article>
  <article className="nx-bi-card nx-overview-stat"><NexusAreaIcon area="transport"/><span className="nx-bi-eyebrow">SUCURSALES</span><strong>{fmt(branches)}</strong><p>{branches===null?'Consulta no disponible':'Sedes registradas'}</p><a href="#branches">Consultar sucursales →</a></article>
  <article className="nx-bi-card nx-overview-stat"><NexusAreaIcon area={canAnalytics?'market':'admin'}/><span className="nx-bi-eyebrow">{canAnalytics?'INTELIGENCIA EMPRESARIAL':'CUENTA Y SEGURIDAD'}</span><h3>{canAnalytics?'Decisiones con evidencia':'Tu espacio protegido'}</h3><p>{canAnalytics?'Ventas, despachos, contribución y liquidez.':'Gestiona tus credenciales y sesiones.'}</p><Link href={canAnalytics?'/analytics?org='+org:'/account'}>{canAnalytics?'Abrir análisis':'Mi cuenta'} →<LinkFeedback/></Link></article>
 </div></section>
}
