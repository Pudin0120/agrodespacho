import Link from 'next/link'
import {NexusAreaIcon} from '../navigation/nexus-area-icon'
type Tool={path:string;label:string;description:string;scope:'organization'|'period'|'month';requirement:string}
const groups: {label:string;description:string;tools:Tool[]}[]=[
 {label:'01 / Base financiera',description:'Cierres, clasificaciones y análisis histórico.',tools:[
 {path:'/finance/ledger/closing',label:'Cierre contable',description:'Preparar el origen de los estados financieros.',scope:'organization',requirement:'Libro contable'},
 {path:'/finance/intelligence',label:'Estados históricos',description:'Situación financiera, resultados y clasificación aprobada.',scope:'period',requirement:'Cierre aprobado'},
 {path:'/finance/intelligence/benchmark',label:'Benchmark empresarial',description:'Comparar cierres internos y cambios de desempeño.',scope:'month',requirement:'Histórico comparable'},
 {path:'/finance/intelligence/working-capital/history',label:'Ciclo de caja histórico',description:'Cartera, inventario, obligaciones y variaciones de capital.',scope:'month',requirement:'Cierres consecutivos'}]},
 {label:'02 / Planificación y control',description:'Convertir las hipótesis agrícolas en estados prospectivos.',tools:[
 {path:'/finance/intelligence/scenarios',label:'Escenarios prospectivos',description:'Planes operativos, partida doble y revisiones fijadas.',scope:'period',requirement:'Apertura validada'},
 {path:'/finance/intelligence/budgets',label:'Presupuestos',description:'Aprobación, ejecución, desviaciones y previsión actualizada.',scope:'organization',requirement:'Escenario y aprobación'},
 {path:'/finance/intelligence/analysis',label:'Análisis de decisiones',description:'Comparaciones, sensibilidad, estrés y restricciones financieras.',scope:'organization',requirement:'Revisiones prospectivas'},
 {path:'/finance/intelligence/forecast',label:'Modelos predictivos',description:'Previsiones estadísticas con evaluación temporal separada.',scope:'month',requirement:'Histórico suficiente'}]},
 {label:'03 / Capital y financiación',description:'Evaluar liquidez y recursos sin comprometer el libro oficial.',tools:[
 {path:'/finance/intelligence/exposure',label:'Exposición financiera y recaudo',description:'Cartera vigente, concentración, vencimientos y estrés de cobros.',scope:'organization',requirement:'Obligaciones vigentes'},
 {path:'/finance/intelligence/working-capital',label:'Negociación de capital de trabajo',description:'Simular condiciones de cobro, compra y pago de gastos.',scope:'organization',requirement:'Plan operativo verificable'},
 {path:'/finance/intelligence/seasonal-financing',label:'Financiación estacional',description:'Comparar montos, plazos, fechas y servicio de deuda.',scope:'organization',requirement:'Revisión prospectiva'},
 {path:'/finance/intelligence/seasonal-financing/robust',label:'Financiación robusta',description:'Evaluar una oferta común en diferentes escenarios compatibles.',scope:'organization',requirement:'Dos a cinco revisiones'},
 {path:'/finance/intelligence/projects',label:'Proyectos productivos',description:'Valoración de inversiones agrícolas a largo plazo.',scope:'organization',requirement:'Hipótesis explícitas'}]},
 {label:'04 / Inteligencia y comunicación',description:'Contexto, observaciones explicables e informes de gestión.',tools:[
 {path:'/finance/intelligence/sector',label:'Benchmark sectorial',description:'Comparaciones con referencias sectoriales revisadas.',scope:'organization',requirement:'Cohorte disponible'},
 {path:'/finance/intelligence/macro/context',label:'Observatorio macroeconómico',description:'Series públicas de Colombia con cobertura y procedencia.',scope:'organization',requirement:'Fuente externa disponible'},
 {path:'/finance/intelligence/macro',label:'Transmisión macroeconómica',description:'Aplicar hipótesis económicas explícitas al plan operativo.',scope:'organization',requirement:'Plan operativo en COP'},
 {path:'/finance/intelligence/brief',label:'Asistente financiero',description:'Evidencia y observaciones de cierre, escenario y presupuesto.',scope:'period',requirement:'Clasificación aprobada'},
 {path:'/finance/intelligence/reports',label:'Informes gerenciales',description:'Consolidar y exportar información financiera con fuentes.',scope:'period',requirement:'Clasificación aprobada'},
 {path:'/analytics/comparison',label:'Desempeño operativo comparado',description:'Variaciones de contribución real conocida por dimensión y período.',scope:'organization',requirement:'Despachos terminados'},
 {path:'/analytics/concentration',label:'Concentración comercial',description:'Distribución de actividad por cliente, productor y otras dimensiones.',scope:'organization',requirement:'Despachos terminados'},
 {path:'/analytics/logistics-efficiency',label:'Economía logística unitaria',description:'Costos por kilogramo y presentación con partidas comparables.',scope:'organization',requirement:'Despachos terminados'},
 {path:'/analytics/logistics-efficiency/evidence',label:'Evidencia de economía logística',description:'Localización de partidas, observaciones y criterios de inclusión.',scope:'organization',requirement:'Despachos terminados'}]}
]
export function FinancialIntelligenceLauncher({org,period,month,version,projectionReady}:{org:string;period?:string;month?:string;version?:string;projectionReady:boolean}){
 function href(tool:Tool){
  const q=new URLSearchParams({org})
  if(tool.scope==='period'&&period&&version){q.set('period',period);q.set('version',version)}
  if(tool.scope==='month'&&month){q.set('end',month);if(version)q.set('version',version)}
  return tool.path+'?'+q
 }
 return <section className="panel fi-launcher" aria-label="Mapa de herramientas de Financial Intelligence 360"><div className="fi-launcher-head"><div><span className="nx-fin-kicker">NEXUS / FINANCE WORKSPACE</span><h2>Centro de herramientas financieras</h2><p>Accede a cada espacio desde una base explícita. Los requisitos indican la información necesaria, no una comprobación de despliegue.</p></div><div className="fi-launcher-source"><span>Base seleccionada</span><strong>{month?month.slice(0,7):'Sin cierre'}</strong><small>{version?projectionReady?'Apertura validada':'Clasificación aprobada · revisar apertura':'Sin clasificación aprobada seleccionada'}</small></div></div>
 <div className="fi-launcher-groups">{groups.map(g=><section className="fi-launcher-group" key={g.label}><h3>{g.label}</h3><p>{g.description}</p><div className="fi-launcher-tools">{g.tools.map(t=><Link key={t.path} href={href(t)} className="fi-launcher-tool"><span className="fi-launcher-icon"><NexusAreaIcon area="finance"/></span><span><strong>{t.label}</strong><small>{t.description}</small><span className="fi-launcher-req">{t.requirement}</span></span><span aria-hidden="true" className="fi-launcher-arrow">→</span></Link>)}</div></section>)}</div>
 </section>
}
