import Link from 'next/link'
import {ControlStatus} from '../design/nexus-ecosystem'
import {LinkFeedback} from '../design/link-feedback'
type Capacity={label:string;value:number;limit:number;href:string}
type Alert={key:string;label:string;value:unknown;href:string}
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const nf=new Intl.NumberFormat('es-CO')
export function GovernanceCapacity({items}:{items:Capacity[]}){
 return <section className="panel"><h2>Capacidad del entorno</h2><div className="nx-governance-grid">{items.map(m=>{const known=valid(m.value)&&valid(m.limit)&&m.limit>0,full=known&&m.value>=m.limit;return <article className="nx-governance-card" key={m.label}><h3>{m.label}</h3><ControlStatus label={!known?'Sin confirmar':full?'Límite alcanzado':m.value/m.limit>=.8?'Próximo al límite':'Capacidad disponible'} tone={!known?'neutral':full?'danger':m.value/m.limit>=.8?'warning':'success'}/><strong>{valid(m.value)?nf.format(m.value):'—'} / {valid(m.limit)?nf.format(m.limit):'—'}</strong>{known&&<><progress max={m.limit} value={Math.min(m.value,m.limit)} aria-label={m.label+': '+m.value+' de '+m.limit}/><p>{nf.format(Math.max(0,m.limit-m.value))} espacios disponibles según el límite interno.</p></>}<Link href={m.href}>Consultar registros <LinkFeedback/></Link></article>})}</div><p className="muted">Los límites internos no representan un plan comercial contratado.</p></section>
}
export function GovernanceAlerts({title,description,items}:{title:string;description:string;items:Alert[]}){
 const sorted=[...items].sort((a,b)=>Number(valid(b.value)&&b.value>0)-Number(valid(a.value)&&a.value>0)||Number(valid(a.value))-Number(valid(b.value)))
 return <section className="panel"><h2>{title}</h2><p className="muted">{description}</p><div className="nx-governance-grid">{sorted.map(r=><article className="nx-governance-card" key={r.key} data-state={!valid(r.value)?'unknown':r.value>0?'attention':'clear'}><ControlStatus label={!valid(r.value)?'No confirmado':r.value>0?'Requiere consulta':'Sin pendientes informados'} tone={valid(r.value)&&r.value>0?'warning':'neutral'}/><strong>{valid(r.value)?nf.format(r.value):'—'}</strong><p>{r.label}</p><Link href={r.href}>Consultar módulo de origen <LinkFeedback/></Link></article>)}</div><p className="muted">Los indicadores se presentan por separado; sus recuentos no se suman.</p></section>
}
export function SetupChecklist({title,items}:{title:string;items:{key:string;label:string;ready:unknown;href:string}[]}){
 const done=items.filter(r=>r.ready===true).length,unknown=items.filter(r=>typeof r.ready!=='boolean').length
 return <section className="panel"><h2>{title}</h2><div className="nx-governance-progress"><strong>{done} / {items.length}</strong><progress value={done} max={items.length} aria-label={title+': '+done+' requisitos disponibles'}/><span>{items.length-done-unknown} pendientes · {unknown} sin informar</span></div><div className="nx-eco-checklist">{[...items].sort((a,b)=>Number(a.ready===true)-Number(b.ready===true)).map(r=><article key={r.key} className="nx-eco-check"><div><strong>{r.label}</strong><ControlStatus label={r.ready===true?'Disponible':r.ready===false?'Pendiente':'No informado'} tone={r.ready===true?'success':'warning'}/></div><Link href={r.href}>Configurar o consultar →<LinkFeedback/></Link></article>)}</div></section>
}
