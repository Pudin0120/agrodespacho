import Link from 'next/link'
import {LinkFeedback} from '../design/link-feedback'
import {NexusAreaIcon} from '../navigation/nexus-area-icon'
import type {ReactNode} from 'react'
type Step={id:string;label:string;href:string}
type Stat={label:string;value:number|string;detail?:string}
export function OperationsHero({title,description,eyebrow='AGRO / NEXUS · OPERACIONES',steps,current,stats,action}:{title:string;description:string;eyebrow?:string;steps?:Step[];current?:string;stats?:Stat[];action?:{href:string;label:string}}){
 return <section className="nx-op-hero" aria-label={title}><div className="nx-op-hero-copy"><span className="nx-kicker">{eyebrow}</span><h2>{title}</h2><p>{description}</p>{action&&<Link className="nx-home-hero-link" href={action.href}>{action.label} <span aria-hidden="true">→</span><LinkFeedback/></Link>}</div><svg className="nx-op-art" aria-hidden="true" viewBox="0 0 300 200" fill="none"><path d="M-30 165 75 90l65 35 90-100 95 45M-30 185 75 110l65 35 90-100 95 45M-30 205 75 130l65 35 90-100 95 45"/><circle cx="75" cy="90" r="7"/><circle cx="140" cy="125" r="7"/><circle cx="230" cy="25" r="7"/></svg>{stats&&stats.length>0&&<div className="nx-op-stats">{stats.map(s=><div key={s.label}><span>{s.label}</span><strong>{typeof s.value==='number'?new Intl.NumberFormat('es-CO').format(s.value):s.value}</strong>{s.detail&&<small>{s.detail}</small>}</div>)}</div>}{steps&&steps.length>0&&<nav className="nx-op-steps" aria-label="Áreas operativas">{steps.map((s,i)=><Link key={s.id} href={s.href} aria-current={current===s.id?'page':undefined}><span className="nx-op-step-no">{String(i+1).padStart(2,'0')}</span><span>{s.label}</span><LinkFeedback/></Link>)}</nav>}</section>
}
const tone:Record<string,string>={open:'info',closed:'success',cancelled:'danger',reserved:'warning',in_transit:'info',delivered:'success',delivered_with_exceptions:'warning',active:'success',inactive:'neutral'}
export function RecordSummary({title,subtitle,status,statusLabel,area='business',children}:{title:string;subtitle?:string;status:string;statusLabel:string;area?:string;children?:ReactNode}){
 return <summary className="nx-op-summary"><span className="nx-op-record-icon"><NexusAreaIcon area={area}/></span><span className="nx-op-record-copy"><strong>{title}</strong>{subtitle&&<span>{subtitle}</span>}{children}</span><span className="nx-op-record-status" data-tone={tone[status]??'neutral'}><span aria-hidden="true" className="nx-op-status-dot"/>{statusLabel}</span><span className="nx-op-chevron" aria-hidden="true">⌄</span></summary>
}
export function OperationalEmpty({title,detail}:{title:string;detail:string}){
 return <div className="nx-op-empty"><NexusAreaIcon area="business"/><h3>{title}</h3><p>{detail}</p></div>
}
