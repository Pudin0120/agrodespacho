'use client'
import {useRef,useState,type ChangeEvent,type FormEvent} from 'react'
import {compareProductiveProjects,validateProjectPolicy,type ProductiveProjectComparison,type ProjectPolicy} from './productive-project.mjs'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
const amountPattern='[0-9]{1,22}([.][0-9]{1,2})?'
const labels:Record<string,string>={initial_funding_limit:'Financiación inicial superior al límite',annual_deficit_limit:'Déficit anual superior al límite',negative_stressed_npv:'VPN bajo perturbaciones negativo'}
export function ProjectComparisonWorkspace({currency}:{currency:string}){
 const [projects,setProjects]=useState<{key:string;policy:ProjectPolicy}[]>([]),[initial,setInitial]=useState(''),[deficit,setDeficit]=useState(''),[requirePositive,setRequirePositive]=useState(false),[ack,setAck]=useState(false),[result,setResult]=useState<ProductiveProjectComparison|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const input=useRef<HTMLInputElement>(null),locked=useRef(false)
 function reset(){setResult(null);setError('');setAck(false)}
 async function load(e:ChangeEvent<HTMLInputElement>){
  if(locked.current)return
  const files=Array.from(e.target.files??[]);if(!files.length)return
  reset();locked.current=true;setBusy(true)
  try{
   if(files.length+projects.length>6)throw Error('limit')
   const next=[]
   for(const file of files){
    if(file.size>1000000)throw Error('size')
    const json=JSON.parse(await file.text()),p=validateProjectPolicy(json?.source==='explicit_long_horizon_productive_project'?json.policy:json)
    if(p.currency_code!==currency)throw Error('currency')
    next.push({key:JSON.stringify(p),policy:p})
   }
   const combined=[...projects,...next]
   if(new Set(combined.map(x=>x.key)).size!==combined.length)throw Error('duplicate')
   setProjects(combined)
  }catch{setError('Importa hasta seis proyectos distintos, válidos, de la moneda activa. No se agregó ningún archivo de esta selección.')}
  finally{locked.current=false;setBusy(false);if(input.current)input.current.value=''}
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');setResult(null)
  try{if(!ack||locked.current)throw Error('invalid');setResult(compareProductiveProjects(projects.map(x=>x.policy),{maximum_initial_funding:initial||null,maximum_annual_deficit:deficit||null,require_stressed_nonnegative:requirePositive}))}
  catch{setError('Las alternativas deben compartir horizonte, moneda, base de precios y tasa anual de descuento. Revisa también los límites de recursos.')}
 }
 const fmt=(v:string)=>formatFinancialAmount(v,currency)
 const title=(id:string)=>result?.rows.find(r=>r.id===id)?.title??id
 const common=projects[0]?.policy
 const comparable=!!common&&projects.every(x=>x.policy.currency_code===common.currency_code&&x.policy.price_basis===common.price_basis&&x.policy.annual_discount_bps===common.annual_discount_bps&&x.policy.years.length===common.years.length)
 return <section className="panel"><h2>Comparador de proyectos productivos</h2><p>Importa las hipótesis exportadas desde el evaluador. Las alternativas deben excluirse mutuamente y compartir el mismo horizonte, moneda, base de precios y tasa anual. No se presupone repetición ni combinación de proyectos. La referencia sin inversión representa un flujo incremental cero.</p>
 <label>Agregar archivos de hipótesis JSON<input ref={input} type="file" multiple accept=".json,application/json" disabled={busy||projects.length>=6} onChange={load}/></label>
 {projects.length>0&&<NexusDataTable label="Proyectos seleccionados" columns={[{label:'Proyecto'},{label:'Horizonte'},{label:'Base'},{label:'Tasa anual'},{label:'Acción'}]} rows={projects.map((r,i)=>({id:String(i),search:r.policy.title,cells:[r.policy.title,r.policy.years.length+' años',r.policy.price_basis==='real'?'Real':'Nominal',(r.policy.annual_discount_bps/100).toFixed(2)+' %',<button type="button" className="secondary" disabled={busy} onClick={()=>{setProjects(p=>p.filter((_,j)=>j!==i));reset()}}>Quitar</button>]}))}/>}
 {projects.length>1&&!comparable&&<p role="alert">Los proyectos tienen alcances diferentes. Modifica y exporta las hipótesis con un alcance común antes de compararlos.</p>}
 <form method="post" className="operation-form" onSubmit={submit}><div className="op-grid"><label>Recursos iniciales máximos ({currency})<input value={initial} inputMode="decimal" pattern={amountPattern} maxLength={25} placeholder="Sin límite" onChange={e=>{setInitial(e.target.value);reset()}}/></label><label>Déficit acumulado anual máximo<input value={deficit} inputMode="decimal" pattern={amountPattern} maxLength={25} placeholder="Sin límite" onChange={e=>{setDeficit(e.target.value);reset()}}/></label><label>VPN bajo perturbaciones<select value={requirePositive?'1':'0'} onChange={e=>{setRequirePositive(e.target.value==='1');reset()}}><option value="0">Sin restricción adicional</option><option value="1">Exigir VPN no negativo</option></select></label></div><p>Los límites usan el peor resultado entre el caso base y las perturbaciones propias de cada proyecto. Estas perturbaciones pueden ser diferentes, por lo que no representan un escenario de riesgo común ni probabilidades comparables.</p><label className="confirm"><input type="checkbox" required checked={ack} onChange={e=>{setAck(e.target.checked);setResult(null)}}/>Confirmo que las alternativas tienen un alcance económico comparable y que sus perturbaciones están explícitamente definidas.</label><button type="submit" disabled={busy||projects.length<2||!comparable}>Comparar proyectos</button></form>
 {error&&<p role="alert">{error}</p>}
 {result&&<><h3>Valor económico y restricciones</h3><p>Máximo VPN base entre alternativas factibles: <strong>{result.best_base_ids.map(title).join(' / ')}</strong>. Máximo VPN bajo perturbaciones declaradas: <strong>{result.best_stressed_ids.map(title).join(' / ')}</strong>. Los empates se conservan antes de redondear.</p>
 <NexusDataTable label="Comparación exacta de proyectos" columns={[{label:'Alternativa'},{label:'VPN base',numeric:true},{label:'VPN perturbado',numeric:true},{label:'Recursos iniciales máximos',numeric:true},{label:'Déficit anual máximo',numeric:true},{label:'Restricciones'},{label:'Frontera eficiente'}]} rows={result.rows.map(r=>({id:r.id,search:r.title,cells:[r.title,fmt(r.base_npv),fmt(r.stressed_npv),fmt(r.maximum_initial_funding),fmt(r.maximum_annual_deficit),r.feasible?'Cumple':r.blockers.map(k=>labels[k]??k).join(' · '),!r.feasible?'Fuera de alcance':r.dominated_by?.length?'Dominada por '+r.dominated_by.map(title).join(' / '):'No dominada']}))}/>
 <p>La frontera eficiente maximiza los dos VPN y minimiza los recursos iniciales y déficit máximo. No genera una recomendación automática ni una autorización de gasto. Los déficits anuales no garantizan la liquidez mensual.</p><details><summary>Detalle de recursos por caso</summary><NexusDataTable label="Recursos y déficit por hipótesis" columns={[{label:'Alternativa'},{label:'Recursos base',numeric:true},{label:'Recursos perturbados',numeric:true},{label:'Déficit base',numeric:true},{label:'Déficit perturbado',numeric:true}]} rows={result.rows.map(r=>({id:r.id,search:r.title,cells:[r.title,fmt(r.base_initial_funding),fmt(r.stressed_initial_funding),fmt(r.base_annual_deficit),fmt(r.stressed_annual_deficit)]}))}/></details></>}
 </section>
}
