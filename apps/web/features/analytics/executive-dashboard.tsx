import Link from 'next/link'
import {LinkFeedback} from '../design/link-feedback'
import type {ReactNode} from 'react'
import type {Report,Money} from './types'
import {completionInfo,finiteNumber} from './dashboard-model.mjs'
import {NexusTrend} from './nexus-trend'
function Metric({label,value,detail,kind='neutral',children}:{label:string;value:string;detail:string;kind?:'neutral'|'positive'|'negative'|'warning'|'primary';children?:ReactNode}){
 return <article className="nx-bi-card nx-bi-metric" data-kind={kind}><span className="nx-bi-eyebrow">{label}</span><strong>{value}</strong><p>{detail}</p>{children}</article>
}
export function ExecutiveDashboard({report,href,currency}:{report:Report;href:(tab:string)=>string;currency:string}){
 const o=report.overview
 const money=(v:Money|undefined)=>finiteNumber(v)===null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency,maximumFractionDigits:2}).format(finiteNumber(v)!)
 const number=(v:unknown)=>finiteNumber(v)===null?'—':new Intl.NumberFormat('es-CO',{maximumFractionDigits:0}).format(finiteNumber(v)!)
 const contribution=finiteNumber(o.known_contribution),quality=completionInfo(o.items,o.incomplete_items)
 return <section className="nx-bi-dashboard" aria-labelledby="nx-bi-title">
  <div className="nx-bi-hero"><div><span className="nx-kicker">AGRO / NEXUS · BUSINESS INTELLIGENCE</span><h2 id="nx-bi-title">Inteligencia que mueve el campo.</h2><p>Datos del período {report.from} — {report.to} · {currency}</p></div><div className="nx-bi-hero-value"><span>CONTRIBUCIÓN PROVISIONAL</span><strong>{money(o.known_contribution)}</strong><small>No equivale a utilidad neta ni a efectivo.</small></div><svg aria-hidden="true" className="nx-bi-hero-art" viewBox="0 0 400 200" fill="none"><path d="M0 190 95 85l70 45 80-100 65 55 90-80M0 210 95 105l70 45 80-100 65 55 90-80M0 230 95 125l70 45 80-100 65 55 90-80"/><circle cx="245" cy="30" r="6"/></svg></div>
  <div className="nx-bi-grid">
   <Metric label="Venta de mercancía propia" value={money(o.direct_sales)} detail="Valor aceptado, no necesariamente cobrado" kind="primary"><Link href={href('profit')}>Examinar rentabilidad →<LinkFeedback/></Link></Metric>
   <Metric label="Despachos terminados" value={number(o.dispatches)} detail={number(o.items)+' partidas analizadas'}><Link href={href('delivery')}>Examinar entregas →<LinkFeedback/></Link></Metric>
   <Metric label="Comisiones conocidas" value={money(o.commissions)} detail="Ingresos de intermediación aprobados"/>
   <Metric label="Contribución provisional" value={money(o.known_contribution)} detail="Antes de gastos generales y efectos fiscales" kind={contribution===null?'neutral':contribution<0?'negative':contribution>0?'positive':'neutral'}/>
   <NexusTrend daily={report.daily} currency={currency}/>
   <section className="nx-bi-card nx-bi-quality" aria-labelledby="nx-quality-title"><span className="nx-bi-eyebrow">CALIDAD DEL INFORME</span><h2 id="nx-quality-title">Cobertura de datos</h2>{quality?<><strong>{new Intl.NumberFormat('es-CO',{maximumFractionDigits:1}).format(quality.percent)}%</strong><progress value={quality.complete} max={quality.total} aria-label="Partidas sin marca de datos incompletos"/><p>{number(quality.complete)} de {number(quality.total)} partidas sin marca de datos incompletos.</p></>:<p className="muted">No hay una base válida para calcular cobertura.</p>}<dl><div><dt>Partidas incompletas</dt><dd>{number(o.incomplete_items)}</dd></div><div><dt>Sin contribución calculable</dt><dd>{number(o.unvalued_items)}</dd></div><div><dt>Partidas en otra moneda excluidas</dt><dd>{number(report.other_currency_items)}</dd></div></dl><Link href={href('profit')}>Revisar partidas y dimensiones →<LinkFeedback/></Link></section>
   <Metric label="Mercancía de terceros" value={money(o.third_party_sales)} detail="No se suma a ingresos propios"/>
   <Metric label="Costo logístico conocido" value={money(o.approved_logistics_cost)} detail="Costos aprobados asociados al período"/>
   <Metric label="Peso despachado" value={finiteNumber(o.shipped_kg)===null?'—':new Intl.NumberFormat('es-CO',{maximumFractionDigits:3}).format(finiteNumber(o.shipped_kg)!)+' kg'} detail="Peso registrado de partidas analizadas"/>
   <Metric label="Caja y bancos registrados" value={money(report.cash.registered_balance)} detail={'Posición actual al '+report.today}><Link href={href('cash')}>Consultar cartera y liquidez →<LinkFeedback/></Link></Metric>
  </div>
  <p className="bi-note">Los importes conocidos pueden cambiar al completar costos, liquidaciones y diferencias. Se excluyen gastos generales, efectos fiscales y otros ajustes no asignados. Las posiciones de caja son actuales, no saldos históricos del filtro.</p>
 </section>
}
