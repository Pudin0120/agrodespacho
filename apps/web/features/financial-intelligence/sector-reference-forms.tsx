'use client'
import {useRouter} from 'next/navigation'
import {MutationForm} from '../../lib/mutation-form'
import {sectorMetrics,sectorSizes,validateSectorMetrics,type SectorMetricKey} from './sector-benchmark.mjs'
import {sectorReferenceOperation} from './sector-reference-actions'
const keys=Object.keys(sectorMetrics) as SectorMetricKey[]
const read=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export function SectorProposalForm({org,maxYear,today}:{org:string;maxYear:number;today:string}){
 const router=useRouter()
 return <MutationForm org={org} action="fi.sector.propose" execute={sectorReferenceOperation} label="Registrar referencia para revisión" onConfirmed={id=>router.push('/finance/intelligence/sector?'+new URLSearchParams({org,reference:id}))} build={f=>{
  const metrics=keys.flatMap(key=>{
   const median=read(f,key+'_median'),p25=read(f,key+'_p25'),p75=read(f,key+'_p75'),sample=read(f,key+'_sample')
   if(!median&&!p25&&!p75&&!sample)return []
   if(!/^[0-9]{1,9}$/.test(sample))throw Error('invalid sample')
   return [{key,median,p25:p25||null,p75:p75||null,sample_count:Number(sample)}]
  })
  return {reference_year:Number(read(f,'reference_year')),ciiu_code:read(f,'ciiu_code'),company_size:read(f,'company_size'),geography:read(f,'geography'),cohort_definition:read(f,'cohort_definition'),publisher:read(f,'publisher'),publication_title:read(f,'publication_title'),source_url:read(f,'source_url'),source_locator:read(f,'source_locator'),publication_date:read(f,'publication_date'),methodology:read(f,'methodology'),metrics:validateSectorMetrics(metrics)}
 }}>
 <div className="op-grid"><label>Año contable completo<input name="reference_year" type="number" min={2000} max={maxYear} step={1} defaultValue={maxYear} required/></label><label>Actividad CIIU de la cohorte<input name="ciiu_code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required/></label><label>Tamaño de empresa<select name="company_size" required defaultValue=""><option value="">Seleccionar</option>{Object.entries(sectorSizes).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Cobertura geográfica (Colombia)<input name="geography" minLength={2} maxLength={160} required/></label></div>
 <label>Definición de la cohorte<textarea name="cohort_definition" minLength={10} maxLength={1000} required placeholder="Actividad, población, criterio de tamaño, cobertura y exclusiones."/></label>
 <div className="op-grid"><label>Entidad que publica<input name="publisher" minLength={2} maxLength={180} required/></label><label>Fecha de publicación<input name="publication_date" type="date" max={today} required/></label><label>Título del informe<input name="publication_title" minLength={3} maxLength={240} required/></label><label>Página, tabla o sección exacta<input name="source_locator" minLength={2} maxLength={200} required/></label></div>
 <label>Enlace HTTPS de la fuente<input name="source_url" type="url" maxLength={1000} required/></label>
 <label>Metodología y equivalencia de definiciones<textarea name="methodology" minLength={10} maxLength={2000} required placeholder="Indica fórmula original, tipo de estados, estadística por empresa, tratamiento de denominadores y moneda."/></label>
 <p>Ingresa porcentajes de empresas individuales, agregados como mediana y, si están publicados, ambos cuartiles. No ingreses promedios ponderados ni ratios de balances sectoriales agregados como si fueran medianas. Deja completamente vacíos los indicadores que no estén disponibles.</p>
 {keys.map(key=><section className="nx-eco-card" key={key}><h3>{sectorMetrics[key].label}</h3><p>{sectorMetrics[key].definition}</p><div className="op-grid">{(['median','p25','p75'] as const).map(k=><label key={k}>{k==='median'?'Mediana (%)':k==='p25'?'Cuartil inferior P25 (%)':'Cuartil superior P75 (%)'}<input name={key+'_'+k} inputMode="decimal" pattern="[-]?[0-9]{1,8}([.][0-9]{1,4})?" maxLength={14} placeholder="Sin dato"/></label>)}<label>Número de empresas de este indicador<input name={key+'_sample'} type="number" min={5} max={999999999} step={1}/></label></div></section>)}
 <label className="confirm"><input type="checkbox" required/>Confirmo que transcribí datos publicados, sin crear cifras faltantes, y que sus definiciones deben ser revisadas antes de habilitar la comparación.</label>
 </MutationForm>
}
export function SectorDecisionForm({org,id,review,withdraw}:{org:string;id:string;review:boolean;withdraw:boolean}){
 return <MutationForm org={org} action="fi.sector.decide" execute={sectorReferenceOperation} label="Registrar decisión" disabled={!review&&!withdraw} build={f=>({id,decision:read(f,'decision'),note:read(f,'note')})}>
 <label>Decisión<select name="decision" defaultValue="" required><option value="">Seleccionar</option>{review&&<><option value="approved">Aprobar referencia</option><option value="rejected">Rechazar referencia</option></>}{withdraw&&<option value="withdrawn">Retirar mi propuesta</option>}</select></label>
 <label>Motivo y evidencia de revisión<textarea name="note" minLength={5} maxLength={1000} required/></label>
 <label className="confirm"><input type="checkbox" required/>He revisado la fuente, población, período, fórmulas y datos transcritos. La decisión queda registrada de forma permanente.</label>
 </MutationForm>
}
