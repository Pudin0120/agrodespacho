import Link from 'next/link'
import type {ReactNode} from 'react'
import {LinkFeedback} from './link-feedback'
import {NexusAreaIcon} from '../navigation/nexus-area-icon'
import {reviewCoverage} from './ecosystem-model.mjs'
type Area='market'|'inventory'|'transport'|'admin'|'integration'|'fiscal'
type Tone='neutral'|'success'|'warning'|'danger'|'info'
export function ControlStatus({label,tone='neutral'}:{label:string;tone?:Tone}){
 return <span className="nx-eco-status" data-tone={tone}><span aria-hidden="true"/>{label}</span>
}
export function EcosystemHero({area,eyebrow,title,description,metrics,action}:{area:Area;eyebrow:string;title:string;description:string;metrics?:{label:string;value:ReactNode;detail?:string}[];action?:{href:string;label:string}}){
 return <section className="nx-eco-hero" data-ecosystem={area} aria-label={title}><div className="nx-eco-copy"><div className="nx-eco-lockup"><NexusAreaIcon area={area==='inventory'?'business':area}/><span>AGRO / NEXUS · {eyebrow}</span></div><h2>{title}</h2><p>{description}</p>{action&&<Link href={action.href} className="nx-eco-action">{action.label}<span aria-hidden="true">→</span><LinkFeedback/></Link>}</div>{metrics&&<div className="nx-eco-metrics">{metrics.map(m=><div key={m.label}><span>{m.label}</span><strong>{m.value??'—'}</strong>{m.detail&&<small>{m.detail}</small>}</div>)}</div>}<svg viewBox="0 0 400 230" className="nx-eco-art" aria-hidden="true" fill="none"><path d="M-30 205 75 138 150 175 270 50 430 120M-30 230 75 163 150 200 270 75 430 145M-30 255 75 188 150 225 270 100 430 170"/><circle cx="75" cy="138" r="5"/><circle cx="270" cy="50" r="5"/></svg></section>
}
export function InspectionFacts({items}:{items:{label:string;value:ReactNode;detail?:string}[]}){
 return <dl className="nx-eco-facts">{items.map(m=><div key={m.label}><dt>{m.label}</dt><dd>{m.value??'—'}</dd>{m.detail&&<dd className="nx-eco-fact-detail">{m.detail}</dd>}</div>)}</dl>
}
export function ReviewCoverage({approved,total,rejected}:{approved:unknown;total:unknown;rejected:unknown}){
 const v=reviewCoverage(approved,total,rejected)
 return <div className="nx-eco-coverage"><div className="nx-eco-head"><strong>Revisión de partes</strong><ControlStatus label={!v?'No verificable':v.state==='rejected'?'Con rechazo':v.state==='complete'?'Todas aprobadas':'Pendiente'} tone={!v?'neutral':v.state==='rejected'?'danger':v.state==='complete'?'success':'warning'}/></div>{v?<><progress value={v.approved} max={v.total} aria-label={v.approved+' de '+v.total+' partes aprobadas'}/><p>{v.approved} aprobadas · {v.rejected} rechazadas · {v.pending} restantes de {v.total}</p></>:<p>No se puede determinar la cobertura de revisión.</p>}</div>
}
