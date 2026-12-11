import Link from 'next/link'
import {supabase} from '../../lib/supabase'
import {LinkFeedback} from '../design/link-feedback'
import {NexusTrend} from './nexus-trend'
import {finiteNumber,completionInfo} from './dashboard-model.mjs'
import type {Report} from './types'

const allowed=new Set(['owner','admin','accountant'])
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function validDate(v:unknown):v is string{
 return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
}
function reportValid(v:unknown,from:string,to:string,currency:string):v is Report{
 if(!v||typeof v!=='object'||Array.isArray(v))return false
 const r=v as Record<string,unknown>
 if(r.from!==from||r.to!==to||r.currency!==currency||!validDate(r.today)||!r.overview||typeof r.overview!=='object'||!r.cash||typeof r.cash!=='object'||!Array.isArray(r.daily))return false
 const o=r.overview as Record<string,unknown>
 return ['items','dispatches','incomplete_items','unvalued_items'].every(k=>{const n=finiteNumber(o[k]);return n!==null&&Number.isSafeInteger(n)&&n>=0})&&r.daily.every(d=>d&&validDate(d.completion_date)&&d.completion_date>=from&&d.completion_date<=to)
}
function dateInZone(timezone:string){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
 return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value).join('-')
}
export async function HomeBusinessPulse({org,role}:{org:string;role:string}){
 if(!allowed.has(role)||!uuid.test(org))return null
 let report:Report|null=null,from='',to='',currency=''
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return null
  const membership=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(membership.error||!membership.data||!allowed.has(membership.data.role))return null
  const company=await client.from('organizations').select('timezone,currency_code').eq('id',org).single()
  if(company.error||!company.data)throw Error('company unavailable')
  currency=company.data.currency_code
  if(typeof currency!=='string'||! /^[A-Z]{3}$/.test(currency))throw Error('currency unavailable')
  to=dateInZone(company.data.timezone);from=to.slice(0,7)+'-01'
  if(!validDate(from)||!validDate(to))throw Error('date unavailable')
  const q=await client.rpc('bi_report',{org,from_day:from,to_day:to,dimension:'product',horizon:30})
  if(q.error||!reportValid(q.data,from,to,currency))throw Error('report unavailable')
  report=q.data
 }catch{/* A report outage must not prevent the operating workspace from loading. */}
 const href=(tab:string)=>'/analytics?'+new URLSearchParams({org,tab,...(from&&to?{from,to}:{})})
 const cashHref='/finance/treasury?'+new URLSearchParams({org})
 const fiHref='/finance/intelligence?'+new URLSearchParams({org})
 const money=(v:unknown)=>{const n=finiteNumber(v);return n===null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency,maximumFractionDigits:2}).format(n)}
 const number=(v:unknown)=>{const n=finiteNumber(v);return n===null?'—':new Intl.NumberFormat('es-CO',{maximumFractionDigits:0}).format(n)}
 const o=report?.overview,quality=o?completionInfo(o.items,o.incomplete_items):null
 return <section className="nx-home-pulse" aria-labelledby="nx-home-pulse-title">
  <div className="nx-overview-heading"><div><span className="nx-bi-eyebrow">NEXUS / DIRECCIÓN EMPRESARIAL</span><h2 id="nx-home-pulse-title">Pulso ejecutivo</h2><p className="muted">{from&&to?'Mes en curso · '+from+' — '+to:'Indicadores del mes en curso'}</p></div><Link href={href('overview')}>Abrir inteligencia empresarial →<LinkFeedback/></Link></div>
  {!report||!o?<div className="nx-bi-card nx-home-pulse-empty" role="status"><h3>Indicadores no disponibles</h3><p>No se pudo confirmar el informe. Las operaciones y el catálogo continúan disponibles.</p><Link href={href('overview')}>Consultar informe completo →</Link></div>:<>
  <div className="nx-home-pulse-grid">
   <article className="nx-bi-card nx-bi-metric" data-kind="primary"><span className="nx-bi-eyebrow">VENTA PROPIA</span><strong>{money(o.direct_sales)}</strong><p>Mercancía propia aceptada; no necesariamente cobrada.</p><Link href={href('profit')}>Rentabilidad →</Link></article>
   <article className="nx-bi-card nx-bi-metric" data-kind={finiteNumber(o.known_contribution)!<0?'negative':'neutral'}><span className="nx-bi-eyebrow">CONTRIBUCIÓN CONOCIDA</span><strong>{money(o.known_contribution)}</strong><p>Provisional, antes de gastos generales y efectos fiscales.</p><Link href={href('profit')}>Revisar contribución →</Link></article>
   <article className="nx-bi-card nx-bi-metric"><span className="nx-bi-eyebrow">DESPACHOS TERMINADOS</span><strong>{number(o.dispatches)}</strong><p>{number(o.items)} partidas analizadas.</p><Link href={href('delivery')}>Ver entregas →</Link></article>
   <article className="nx-bi-card nx-bi-metric"><span className="nx-bi-eyebrow">CAJA Y BANCOS</span><strong>{money(report.cash.registered_balance)}</strong><p>Posición registrada al {report.today}.</p><Link href={cashHref}>Tesorería →</Link></article>
   <NexusTrend daily={report.daily} currency={currency}/>
   <article className="nx-bi-card nx-bi-quality nx-home-pulse-quality"><span className="nx-bi-eyebrow">CONFIABILIDAD DEL INFORME</span><h3>Cobertura operativa</h3>{quality?<><strong>{new Intl.NumberFormat('es-CO',{maximumFractionDigits:1}).format(quality.percent)}%</strong><progress value={quality.complete} max={quality.total} aria-label="Partidas sin marca de datos incompletos"/><p>{number(quality.complete)} de {number(quality.total)} partidas sin marca de datos incompletos.</p></>:<p>No hay partidas suficientes para estimar cobertura.</p>}<dl><div><dt>Incompletas</dt><dd>{number(o.incomplete_items)}</dd></div><div><dt>Sin contribución calculable</dt><dd>{number(o.unvalued_items)}</dd></div><div><dt>Comisiones aprobadas</dt><dd>{money(o.commissions)}</dd></div></dl><Link href={href('profit')}>Examinar calidad →</Link></article>
  </div>
  {Number(o.items)===0&&<p className="nx-eco-boundary" role="status">Sin partidas terminadas en el período. Los indicadores no representan una estimación de ventas futuras.</p>}
  </>}
  <div className="nx-home-pulse-links"><Link href={href('stock')}>Inventario y existencias →</Link><Link href={href('prices')}>Precios y mercados →</Link><Link href={fiHref}>Financial Intelligence 360 →</Link></div>
 </section>
}
