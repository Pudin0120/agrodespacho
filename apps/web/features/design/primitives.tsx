import type {ButtonHTMLAttributes,InputHTMLAttributes,ReactNode,HTMLAttributes} from 'react'
type Variant='primary'|'secondary'|'ghost'|'danger'
type Tone='neutral'|'success'|'warning'|'danger'|'info'
const classes=(...values:(string|undefined|false)[])=>values.filter(Boolean).join(' ')
export function NexusButton({variant='primary',busy=false,disabled,type='button',className,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{variant?:Variant;busy?:boolean}){
 return <button {...props} type={type} disabled={disabled||busy} aria-busy={busy||undefined} className={classes('nx-button','nx-button--'+variant,className)}>{busy&&<span className="nx-spinner" aria-hidden="true"/>}{children}</button>
}
export function NexusField({id,label,hint,error,className,required,...props}:InputHTMLAttributes<HTMLInputElement>&{id:string;label:string;hint?:string;error?:string}){
 const describedBy=[props['aria-describedby'],hint?id+'-hint':undefined,error?id+'-error':undefined].filter(Boolean).join(' ')||undefined
 return <div className={classes('nx-field',className)}><label htmlFor={id}>{label}{required&&<span className="nx-required" aria-hidden="true"> *</span>}</label><input {...props} id={id} required={required} aria-invalid={error?true:props['aria-invalid']} aria-describedby={describedBy}/>{hint&&<span id={id+'-hint'} className="nx-field-hint">{hint}</span>}{error&&<span id={id+'-error'} className="nx-field-error">{error}</span>}</div>
}
const toneText:Record<Tone,string>={neutral:'Información',success:'Confirmado',warning:'Pendiente',danger:'Error',info:'Información'}
export function NexusStatus({tone='neutral',children,announce=false}:{tone?:Tone;children?:ReactNode;announce?:boolean}){
 return <span className={'nx-status nx-status--'+tone} role={announce?'status':undefined}><span className="nx-status-dot" aria-hidden="true"/>{children??toneText[tone]}</span>
}
export function NexusPanel({className,children,...props}:HTMLAttributes<HTMLElement>){
 return <section {...props} className={classes('nx-panel',className)}>{children}</section>
}
export function NexusMetric({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){
 return <article className="nx-panel nx-metric"><p className="nx-eyebrow">{label}</p><strong>{value}</strong>{detail&&<p className="nx-field-hint">{detail}</p>}</article>
}
export function NexusLoading({label='Cargando espacio de trabajo',detail='Consultando la información y los permisos de acceso.'}:{label?:string;detail?:string}){
 return <NexusPanel role="status" aria-live="polite"><h1>{label}</h1><p className="muted">{detail}</p><div className="nx-progress" aria-hidden="true"><span/></div></NexusPanel>
}
