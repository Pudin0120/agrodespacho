import Link from 'next/link'
import {LinkFeedback} from '../design/link-feedback'
import type {ReactNode} from 'react'
import {NexusAreaIcon} from '../navigation/nexus-area-icon'
import {formatFinancialAmount,journalComparison} from './financial-model.mjs'
const labels:Record<string,string>={draft:'Borrador',approved:'Aprobado',rejected:'Rechazado',proposed:'Propuesto',authorized:'Autorizado',settlement_draft:'Liquidación por aprobar',settled:'Liquidación aprobada',cancelled:'Cancelado',posted:'Contabilizado',pending:'Pendiente',open:'Abierto',closed:'Cerrado',overdue:'Vencido'}
const tones:Record<string,string>={draft:'warning',proposed:'warning',pending:'warning',settlement_draft:'warning',overdue:'danger',rejected:'danger',cancelled:'danger',approved:'success',authorized:'success',settled:'success',posted:'success',closed:'neutral',open:'info',matched:'success',difference:'warning',unmapped:'warning',prepared:'info',awaiting_adapter:'warning',available:'success',exhausted:'warning',expired:'danger',future:'neutral'}
export function FinancialStatus({status,label}:{status:string;label?:string}){
 return <span className="nx-op-record-status" data-tone={tones[status]??'neutral'}><span className="nx-op-status-dot" aria-hidden="true"/>{label??labels[status]??status}</span>
}
export function FinancialHero({eyebrow,title,description,stats,steps,current,action}:{eyebrow:string;title:string;description:string;stats:{label:string;value:number|string|null;detail?:string}[];steps?:{id:string;label:string;href:string}[];current?:string;action?:{href:string;label:string}}){
 return <section className="nx-fin-hero" aria-label={title}><div><span className="nx-fin-kicker">AGRO / NEXUS · {eyebrow}</span><h2>{title}</h2><p>{description}</p>{action&&<Link className="nx-fin-hero-link" href={action.href}>{action.label} <span aria-hidden="true">→</span><LinkFeedback/></Link>}</div><div className="nx-fin-hero-stats">{stats.map(s=><div key={s.label}><span>{s.label}</span><strong>{s.value===null?'—':typeof s.value==='number'?new Intl.NumberFormat('es-CO').format(s.value):s.value}</strong>{s.detail&&<small>{s.detail}</small>}</div>)}</div><svg className="nx-fin-art" viewBox="0 0 400 220" fill="none" aria-hidden="true"><path d="M0 205 70 155 135 170 205 78 275 110 395 5M0 225 70 175 135 190 205 98 275 130 395 25M0 245 70 195 135 210 205 118 275 150 395 45"/><circle cx="205" cy="78" r="5"/></svg>{steps&&<nav className="nx-fin-steps" aria-label="Áreas financieras">{steps.map(s=><Link key={s.id} href={s.href} aria-current={current===s.id?'page':undefined}><span>{s.label}</span><LinkFeedback/></Link>)}</nav>}</section>
}
export function MoneyCards({currency,items}:{currency:string;items:{label:string;value:unknown;detail?:ReactNode;tone?:'primary'|'warning'|'neutral'}[]}){
 const format=(v:unknown)=>formatFinancialAmount(v,currency)
 return <div className="nx-fin-metrics">{items.map(s=><article className="nx-fin-metric" key={s.label} data-tone={s.tone??'neutral'}><span>{s.label}</span><strong>{format(s.value)}</strong><small>{currency}</small>{s.detail&&<p>{s.detail}</p>}</article>)}</div>
}
export function FinancialSummary({title,subtitle,status,statusLabel}:{title:string;subtitle?:string;status:string;statusLabel?:string}){
 return <summary className="nx-op-summary"><span className="nx-fin-record-icon"><NexusAreaIcon area="finance"/></span><span className="nx-op-record-copy"><strong>{title}</strong>{subtitle&&<span>{subtitle}</span>}</span><FinancialStatus status={status} label={statusLabel}/><span className="nx-op-chevron" aria-hidden="true">⌄</span></summary>
}
export function VoucherBalance({debit,credit,currency}:{debit:unknown;credit:unknown;currency:string}){
 const result=journalComparison(debit,credit)
 return <section className="nx-fin-voucher" aria-label="Totales del comprobante"><div className="nx-fin-section-head"><h3>Partida doble</h3><FinancialStatus status={result==='equal'?'approved':result==='different'?'pending':'unknown'} label={result==='equal'?'Totales iguales':result==='different'?'Totales diferentes':'Totales no verificables'}/></div><MoneyCards currency={currency} items={[{label:'Débitos registrados',value:debit},{label:'Créditos registrados',value:credit}]}/><p className="muted">Comparación informativa de los totales devueltos por el servidor. No certifica la validez del comprobante ni sustituye la aprobación independiente.</p></section>
}

export function ReviewNotice({title,detail,status}:{title:string;detail:string;status:string}){
 return <div className="nx-fin-review" data-status={status}><div className="nx-fin-section-head"><strong>{title}</strong><FinancialStatus status={status}/></div><p>{detail}</p></div>
}
