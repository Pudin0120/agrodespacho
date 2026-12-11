import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {LineComparisonWorkspace} from '../../../../features/financial-intelligence/line-comparison-workspace'
import {analyzeSourceEconomics,type SourceEconomics} from '../../../../features/financial-intelligence/source-economics.mjs'
import {loadScenarioComparison,compareScenarioRevisions,parseRevisionRefs,comparisonMetrics,type ScenarioComparison} from '../../../../features/financial-intelligence/scenario-comparison.mjs'
import {loadOperatingSensitivity,parseStressParams,stressDefinitions,zeroStress,type SensitivityResult,type StressInput} from '../../../../features/financial-intelligence/operating-sensitivity.mjs'
import {replayScenarioRevision,type ScenarioReplay} from '../../../../features/financial-intelligence/scenario-replay.mjs'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import {RiskPolicyPanel} from '../../../../features/financial-intelligence/risk-policy-panel'
import {WeightedScenariosPanel} from '../../../../features/financial-intelligence/weighted-scenarios-panel'
import {loadWeightedScenarios,parseWeightedScenarioParams,type WeightedScenarios} from '../../../../features/financial-intelligence/weighted-scenarios.mjs'
import {ConstrainedFrontierPanel} from '../../../../features/financial-intelligence/constrained-frontier-panel'
import {loadConstrainedFrontier,type ConstrainedFrontier} from '../../../../features/financial-intelligence/constrained-frontier.mjs'
import {DecisionFrontierPanel} from '../../../../features/financial-intelligence/decision-frontier-panel'
import {analyzeDecisionFrontier,type FrontierResult} from '../../../../features/financial-intelligence/decision-frontier.mjs'
import {CommonFacilityPanel} from '../../../../features/financial-intelligence/common-facility-panel'
import {loadCommonFacility,type CommonFacility} from '../../../../features/financial-intelligence/common-facility.mjs'
import {parseFacilityParams} from '../../../../features/financial-intelligence/liquidity-facility.mjs'
import {RiskComparisonPanel} from '../../../../features/financial-intelligence/risk-comparison-panel'
import {loadRiskComparison,type MultiRiskResult} from '../../../../features/financial-intelligence/risk-comparison.mjs'
import {parseRiskParams} from '../../../../features/financial-intelligence/risk-policy.mjs'
import {CashVariancePanel} from '../../../../features/financial-intelligence/cash-variance-panel'
import {loadCashVariance,parseCashVarianceReserve,type CashVariance} from '../../../../features/financial-intelligence/cash-variance.mjs'
import {OperatingVariancePanel} from '../../../../features/financial-intelligence/operating-variance-panel'
import {loadOperatingVariance,type OperatingVariance} from '../../../../features/financial-intelligence/operating-variance.mjs'
import {CashBridgePanel} from '../../../../features/financial-intelligence/cash-bridge-panel'
import {SourceEconomicsPanel} from '../../../../features/financial-intelligence/source-economics-panel'
import {OperatingMaturityPanel} from '../../../../features/financial-intelligence/operating-maturity-panel'
import {MonteCarloFacilityPanel} from '../../../../features/financial-intelligence/monte-carlo-facility-panel'
import {loadMonteCarloFacility,parseMonteCarloFacilityParams,type MonteCarloFacilityResult} from '../../../../features/financial-intelligence/monte-carlo-facility.mjs'
import {MonteCarloPanel} from '../../../../features/financial-intelligence/monte-carlo-panel'
import {loadMonteCarlo,parseMonteCarloParams,type MonteCarloResult,type MonteCarloPolicy} from '../../../../features/financial-intelligence/monte-carlo.mjs'
import {ProbabilityAmbiguityPanel} from '../../../../features/financial-intelligence/probability-ambiguity-panel'
import {analyzeProbabilityAmbiguity,parseAmbiguityRadius,type ProbabilityAmbiguity} from '../../../../features/financial-intelligence/probability-ambiguity.mjs'
import {JointStressPanel} from '../../../../features/financial-intelligence/joint-stress-panel'
import {loadJointStress,parseJointStressParams,type JointStressResult} from '../../../../features/financial-intelligence/joint-stress.mjs'
import {WeightedGridPanel} from '../../../../features/financial-intelligence/weighted-grid-panel'
import {loadWeightedGrid,parseWeightedGridParams,type WeightedGrid} from '../../../../features/financial-intelligence/weighted-grid.mjs'
import {StressGridPanel} from '../../../../features/financial-intelligence/stress-grid-panel'
import {loadStressGrid,parseStressGridParams,type StressGrid} from '../../../../features/financial-intelligence/stress-grid.mjs'
import {BreakEvenPanel} from '../../../../features/financial-intelligence/break-even-panel'
import {loadPriceThreshold,parsePriceThresholdParams,type PriceThreshold} from '../../../../features/financial-intelligence/price-threshold.mjs'
import {TermLoanPanel} from '../../../../features/financial-intelligence/term-loan-panel'
import {CapitalAlternativesPanel} from '../../../../features/financial-intelligence/capital-alternatives-panel'
import {InvestmentPanel} from '../../../../features/financial-intelligence/investment-panel'
import {FacilityPanel} from '../../../../features/financial-intelligence/facility-panel'
import {FinancialHero} from '../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {ProjectionError} from '../../../../features/financial-intelligence/projection-ledger.mjs'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
type Head={scenario_id:string;revision_id:string;revision:number;title:string;months:number}
const messages:Record<string,string>={COMPARISON_SCOPE_MISMATCH:'Selecciona revisiones con la misma base aprobada, moneda y horizonte.',COMPARISON_OPENING_MISMATCH:'Las aperturas no son idénticas.',INVALID_COMPARISON_REFS:'Selecciona entre dos y cinco revisiones distintas.',COMPARISON_REVISION_NOT_FOUND:'No se pudo consultar una revisión seleccionada.',STRESS_MANUAL_EVENTS_UNSUPPORTED:'La sensibilidad automática no puede modificar escenarios con movimientos manuales. Utiliza una revisión compuesta exclusivamente por hipótesis operativas.',STRESS_OPERATING_SOURCE_REQUIRED:'La revisión no conserva una fuente operativa verificada.',INVALID_STRESS_VALUE:'Comprueba los límites de las perturbaciones.'}
const stressLabels:Record<string,string>={combined:'Impacto combinado',...stressDefinitions}
export default async function Analysis({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,one=(k:string)=>typeof raw[k]==='string'?raw[k]:undefined,p=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)p.append(k,item);else if(typeof v==='string')p.append(k,v)}
 const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
 if(authError||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron comprobar los permisos.</p></main>
 const requested=one('org'),member=members.data?.find(x=>x.organization_id===requested)||(!requested&&p.getAll('org').length===0?members.data?.[0]:undefined)
 if(!member)return <main className="workspace"><h1>Acceso financiero restringido</h1><p role="alert">No tienes autorización para consultar esta empresa o módulo.</p></main>
 const org=member.organization_id,href=(query:Record<string,string>={})=>'/finance/intelligence/analysis?'+new URLSearchParams({org,...query}),scenarioHref=(scenario:string,revision:string)=>'/finance/intelligence/scenarios?'+new URLSearchParams({org,scenario,revision})
 const query=await client.from('fi_scenario_heads').select('scenario_id,revision_id,revision,title,months',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('scenario_id').limit(100)
 const options=(query.data??[]) as Head[]
 let selected:ScenarioReplay|null=null,comparison:ScenarioComparison|null=null,sensitivity:SensitivityResult|null=null,error:string|null=null,input:StressInput={...zeroStress}
 let lineSources:SourceEconomics[]|null=null,lineError=false
 const scenario=one('scenario'),revision=one('revision'),refs=p.getAll('ref').filter(Boolean)
 try{
  if(query.error)throw Error('registry unavailable')
  if(scenario||revision){if(!scenario||!revision||!uuid.test(scenario)||!uuid.test(revision))throw Error('invalid scope');selected=await replayScenarioRevision(client,org,scenario,revision);if(!selected)throw Error('missing revision')}
  if(one('mode')==='line-comparison'){
   const parsed=parseRevisionRefs(refs),replays=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
   const verified=replays.filter((r):r is ScenarioReplay=>r!==null)
   if(verified.length!==parsed.length)throw new ProjectionError('COMPARISON_REVISION_NOT_FOUND')
   comparison=compareScenarioRevisions(org,verified)
   try{if(verified.some(r=>!r.operating_source))throw Error('source');lineSources=verified.map(analyzeSourceEconomics)}catch{lineError=true}
  }else if(['compare','investment','frontier','capital'].includes(one('mode')??'')){
   comparison=await loadScenarioComparison(client,org,parseRevisionRefs(refs))
  }else if(one('mode')==='stress'){
   if(!selected)throw Error('missing revision')
   input=parseStressParams(p)
   sensitivity=await loadOperatingSensitivity(client,org,selected.revision.scenario_id,selected.revision.revision_id,input)
  }
 }catch(e){error=e instanceof ProjectionError?messages[e.code]??'No se pudo verificar el análisis. Revisa los datos y la revisión seleccionada.':'No se pudo verificar el análisis.'}
 let price:PriceThreshold|null=null,priceError=false
 if(one('mode')==='price-threshold'&&selected){try{price=await loadPriceThreshold(client,org,selected.revision.scenario_id,selected.revision.revision_id,parsePriceThresholdParams(p));if(!price)priceError=true}catch{priceError=true}}
 let grid:StressGrid|null=null,gridError=false
 if(one('mode')==='stress-grid'&&selected){try{grid=await loadStressGrid(client,org,selected.revision.scenario_id,selected.revision.revision_id,parseStressGridParams(p));if(!grid)gridError=true}catch{gridError=true}}
 let variance:OperatingVariance|null=null,varianceError:string|null=null
 if(one('mode')==='variance')try{variance=await loadOperatingVariance(client,org,parseRevisionRefs(refs))}catch(e){varianceError=e instanceof ProjectionError&&e.code==='VARIANCE_VERIFIED_SOURCES_REQUIRED'?'Ambas revisiones deben conservar hipótesis operativas verificadas.':e instanceof ProjectionError?messages[e.code]??'No se pudo conciliar la descomposición de dos revisiones.':'No se pudo conciliar la descomposición.'}
 let cashVariance:CashVariance|null=null,cashVarianceError:string|null=null
 if(one('mode')==='cash-variance')try{if(p.getAll('reserve').length!==1)throw Error('duplicate reserve');cashVariance=await loadCashVariance(client,org,parseRevisionRefs(refs),parseCashVarianceReserve(p.get('reserve')))}catch(e){cashVarianceError=e instanceof ProjectionError?messages[e.code]??'No se pudo conciliar la comparación de liquidez. Revisa las revisiones y la reserva.':'No se pudo verificar la reserva o la comparación.'}
 let riskComparison:MultiRiskResult|null=null,riskComparisonError:string|null=null
 if(one('mode')==='risk-comparison')try{riskComparison=await loadRiskComparison(client,org,parseRevisionRefs(refs),parseRiskParams(p))}catch(e){riskComparisonError=e instanceof ProjectionError?messages[e.code]??'No se pudo verificar la política común de riesgo. Comprueba los límites y las revisiones.':'No se pudo conciliar la exposición comparada.'}
 let commonFacility:CommonFacility|null=null,commonFacilityError:string|null=null
 if(one('mode')==='common-facility')try{commonFacility=await loadCommonFacility(client,org,parseRevisionRefs(refs),parseFacilityParams(p))}catch(e){commonFacilityError=e instanceof ProjectionError?messages[e.code]??'No se pudo verificar el límite común. Comprueba la reserva, el techo, la tasa y las revisiones.':'No se pudo conciliar el dimensionamiento.'}
 let frontier:FrontierResult|null=null,frontierError:string|null=null
 if(one('mode')==='frontier')try{if(!comparison)throw Error('missing comparison');frontier=analyzeDecisionFrontier(comparison,p.getAll('metric'))}catch{frontierError='Selecciona al menos dos criterios distintos y revisiones compatibles.'}
 let constrained:ConstrainedFrontier|null=null,constrainedError:string|null=null
 if(one('mode')==='constrained-frontier')try{constrained=await loadConstrainedFrontier(client,org,parseRevisionRefs(refs),p.getAll('metric'),parseRiskParams(p))}catch(e){constrainedError=e instanceof ProjectionError?messages[e.code]??'Comprueba las revisiones, los criterios y los límites financieros.':'No se pudo verificar la frontera restringida.'}
 let weightedGrid:WeightedGrid|null=null,weightedGridError=false
 if(one('mode')==='weighted-grid'&&selected){try{weightedGrid=await loadWeightedGrid(client,org,selected.revision.scenario_id,selected.revision.revision_id,parseWeightedGridParams(p));if(!weightedGrid)weightedGridError=true}catch{weightedGridError=true}}
 let weightedScenarios:WeightedScenarios|null=null,weightedScenariosError:string|null=null
 if(one('mode')==='weighted-scenarios')try{weightedScenarios=await loadWeightedScenarios(client,org,parseWeightedScenarioParams(p))}catch(e){weightedScenariosError=e instanceof ProjectionError?messages[e.code]??'Comprueba los pesos, límites y revisiones seleccionadas.':'No se pudo verificar la distribución de escenarios.'}
 let jointStress:JointStressResult|null=null,jointStressError=false
 if(['joint-stress','joint-ambiguity'].includes(one('mode')??'')&&selected){try{jointStress=await loadJointStress(client,org,selected.revision.scenario_id,selected.revision.revision_id,parseJointStressParams(p));if(!jointStress)jointStressError=true}catch{jointStressError=true}}
 let ambiguity:ProbabilityAmbiguity|null=null,ambiguityError=false
 if(one('mode')==='joint-ambiguity'&&jointStress)try{ambiguity=analyzeProbabilityAmbiguity(jointStress,parseAmbiguityRadius(p))}catch{ambiguityError=true}
 let monteCarlo:MonteCarloResult|null=null,monteCarloError:string|null=null
 if(one('mode')==='monte-carlo'&&selected)try{monteCarlo=await loadMonteCarlo(client,org,selected.revision.scenario_id,selected.revision.revision_id,parseMonteCarloParams(p));if(!monteCarlo)monteCarloError='Revisión no disponible.'}catch(e){monteCarloError=e instanceof ProjectionError&&e.code==='MONTE_CARLO_WORK_LIMIT'?'La combinación supera el límite de trabajo. Reduce el número de trayectorias o el tamaño del horizonte.':'No se pudo verificar la simulación. Comprueba los rangos, límites y revisión.'}
 let mcFacility:MonteCarloFacilityResult|null=null,mcFacilityError:string|null=null,mcFacilityPolicy:MonteCarloPolicy|null=monteCarlo?.policy??null
 if(one('mode')==='monte-carlo-facility'&&selected)try{mcFacilityPolicy=parseMonteCarloParams(p);mcFacility=await loadMonteCarloFacility(client,org,selected.revision.scenario_id,selected.revision.revision_id,parseMonteCarloFacilityParams(p));if(!mcFacility)mcFacilityError='Revisión no disponible.'}catch(e){mcFacilityError=e instanceof ProjectionError&&e.code==='MONTE_CARLO_WORK_LIMIT'?'La financiación requiere más trabajo por trayectoria. Reduce las muestras o el horizonte.':'No se pudo verificar la cobertura crediticia. Comprueba los parámetros y la revisión.'}
 const selectedRef=selected?selected.revision.scenario_id+':'+selected.revision.revision_id:null
 // Preserve every requested historical pin, even when its scenario has since
 // advanced or fallen outside the bounded head registry. Only tenant-scoped
 // metadata is fetched; a mismatched scenario/revision pair is never added.
 const choicesById=new Map(options.map(o=>[o.revision_id,o]))
 if(selected){const r=selected.revision;choicesById.set(r.revision_id,{scenario_id:r.scenario_id,revision_id:r.revision_id,revision:r.revision,title:r.title,months:r.months})}
 let registryWarning=false
 const requestedPins=refs.length<=5?refs.map(v=>v.split(':')).filter(a=>a.length===2&&a.every(s=>uuid.test(s))):[]
 const historyScenario=one('historyScenario')??selected?.revision.scenario_id
 const revisionColumns='id,scenario_id,revision,title,months'
 type HistoricalChoice=Omit<Head,'revision_id'>&{id:string}
 const addChoice=(row:HistoricalChoice)=>{const {id,...rest}=row;choicesById.set(id,{...rest,revision_id:id})}
 if(requestedPins.length){
  const pinned=await client.from('fi_scenario_revisions').select(revisionColumns).eq('organization_id',org).in('id',[...new Set(requestedPins.map(a=>a[1]))])
  if(pinned.error)registryWarning=true
  else for(const row of (pinned.data??[]) as HistoricalChoice[])if(requestedPins.some(a=>a[0]===row.scenario_id&&a[1]===row.id))addChoice(row)
 }
 let historicalCount:number|null=null
 if(historyScenario&&uuid.test(historyScenario)){
  const history=await client.from('fi_scenario_revisions').select(revisionColumns,{count:'exact'}).eq('organization_id',org).eq('scenario_id',historyScenario).order('revision',{ascending:false}).limit(100)
  if(history.error)registryWarning=true
  else{historicalCount=history.count;for(const row of (history.data??[]) as HistoricalChoice[])addChoice(row)}
 }
 const choices=[...choicesById.values()]
 const historyLink=(scenarioId:string)=>{const q=new URLSearchParams({org,historyScenario:scenarioId});if(selected){q.set('scenario',selected.revision.scenario_id);q.set('revision',selected.revision.revision_id)}for(const ref of refs.slice(0,5))q.append('ref',ref);return '/finance/intelligence/analysis?'+q}

 const cfmt=(v:string,currency:string)=>formatFinancialAmount(v,currency)
 const compareApi=new URLSearchParams({org});for(const ref of refs)compareApi.append('ref',ref)
 const stressApi=new URLSearchParams({org,scenario:scenario??'',revision:revision??''});for(const [k,v] of Object.entries(input))stressApi.append(k,String(v))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/scenarios?org='+org}>Escenarios</Link><Link href={'/finance/intelligence/budgets?org='+org}>Presupuestos</Link><Link href={'/finance/intelligence/projects?org='+org}>Proyectos productivos</Link><Link href={'/finance/intelligence/reports?org='+org}>Informes gerenciales</Link><Link aria-current="page" href={href()}>Análisis</Link></nav></aside><main className="workspace"><header><div><h1>Análisis de decisiones financieras</h1><p>Compara alternativas y somete sus hipótesis a perturbaciones controladas.</p></div></header>
 <FinancialHero eyebrow="FINANCIAL DECISION LAB" title="Mide el impacto antes de decidir." description="Resultados exactos de simulaciones fijadas, sin escritura contable ni probabilidades inventadas." stats={[{label:'Revisiones comparadas',value:comparison?.variants.length??null},{label:'Pruebas de sensibilidad',value:sensitivity?.variants.length??null},{label:'Escrituras contables',value:0}]}/>
 {error&&<section className="panel"><p role="alert">{error}</p></section>}
 <section className="panel"><h2>Comparar revisiones exactas</h2><p>La primera revisión es la referencia. Solo se comparan bases contables y horizontes idénticos. Se ofrecen hasta 100 escenarios principales, las revisiones históricas solicitadas y el historial de un escenario seleccionado. Una revisión fijada no se sustituye automáticamente por la más reciente.</p>
 {(query.count??0)>100&&<p>Se muestran 100 escenarios. Abre otro desde su historial para incorporarlo como referencia.</p>}
 {registryWarning&&<p role="alert">No se pudo recuperar parte de la selección histórica. Las revisiones disponibles siguen siendo explícitas.</p>}
 <details><summary>Consultar revisiones históricas de un escenario</summary><ul>{[...new Map([...options,...choices].map(o=>[o.scenario_id,o])).values()].map(o=><li key={o.scenario_id}><Link href={historyLink(o.scenario_id)}>{o.title}</Link></li>)}</ul>{historicalCount!==null&&<p>{Math.min(historicalCount,100)} de {historicalCount} revisiones históricas disponibles en la selección.</p>}{historicalCount!==null&&historicalCount>100&&<p>Para versiones anteriores, abre la revisión concreta desde su enlace fijado.</p>}</details>
 <form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="mode" value="compare"/>{historyScenario&&uuid.test(historyScenario)&&<input type="hidden" name="historyScenario" value={historyScenario}/>}{selected&&<><input type="hidden" name="scenario" value={selected.revision.scenario_id}/><input type="hidden" name="revision" value={selected.revision.revision_id}/></>}{Array.from({length:5},(_,i)=><label key={i}>{i===0?'Revisión de referencia':'Alternativa '+i}<select name="ref" required={i<2} defaultValue={refs[i]??(i===0?selectedRef??'':'')}><option value="">Seleccionar</option>{choices.map(o=><option key={o.revision_id} value={o.scenario_id+':'+o.revision_id}>{o.title} · v{o.revision} · {o.months} meses</option>)}</select></label>)}<button type="submit">Comparar escenarios</button></form></section>
 {comparison&&<section className="panel"><h2>Comparación de escenarios</h2><p>Horizonte {comparison.start_month} — {comparison.end_month_exclusive} (fin exclusivo). Las desviaciones son alternativa menos referencia, no una clasificación de conveniencia.</p>
 <NexusDataTable label="Resultados por alternativa" columns={[{label:'Revisión'},{label:'Resultado neto',numeric:true},{label:'Diferencia',numeric:true},{label:'Efectivo final',numeric:true},{label:'Déficit máximo',numeric:true},{label:'Días con cierre negativo',numeric:true},{label:'Control'}]} rows={comparison.variants.map((v,i)=>({id:v.revision_id,search:v.title,cells:[<Link key={v.revision_id} href={scenarioHref(v.scenario_id,v.revision_id)}>{i===0?'Referencia · ':''}{v.title} · v{v.revision}</Link>,cfmt(v.horizon.net_profit.alternative,comparison.currency_code),cfmt(v.horizon.net_profit.delta,comparison.currency_code),cfmt(v.horizon.closing_cash.alternative,comparison.currency_code),cfmt(v.horizon.funding_gap.alternative,comparison.currency_code),v.liquidity.negative_close_days,v.status==='balanced'?'Conciliado':v.status==='cash_shortfall'?'Déficit':'Revisar saldos']}))}/>
 <NexusDataTable label="Desviaciones del horizonte contra la referencia" columns={[{label:'Indicador'},...comparison.variants.map((v,i)=>({label:i===0?'Referencia':v.title+' · v'+v.revision,numeric:true}))]} rows={Object.entries(comparisonMetrics).map(([k,label])=>({id:k,search:label,cells:[label,...comparison!.variants.map((v,i)=>cfmt(i===0?v.horizon[k].reference:v.horizon[k].delta,comparison!.currency_code))]}))}/>
 {comparison.variants.slice(1).map(v=><details key={v.revision_id}><summary>{v.title} · desviación mensual</summary><NexusDataTable label={'Desviación mensual '+v.title} columns={[{label:'Mes'},{label:'Ingresos',numeric:true},{label:'Resultado neto',numeric:true},{label:'Efectivo final',numeric:true},{label:'Déficit',numeric:true},{label:'Capital de trabajo',numeric:true}]} rows={v.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start,...['operating_revenue','net_profit','closing_cash','funding_gap','working_capital'].map(k=>cfmt(m.metrics[k].delta,comparison!.currency_code))]}))}/></details>)}
 <Link href={'/api/financial-intelligence/compare?'+compareApi}>Comparación exacta (JSON)</Link></section>}
 {comparison&&<section className="panel"><h2>Financiación común ante distintos escenarios</h2><p>Compara un mismo préstamo y cronograma en todas estas revisiones, sin promediar brechas de caja.</p><Link href={'/finance/intelligence/seasonal-financing/robust?'+compareApi}>Evaluar financiación robusta →</Link></section>}
 {comparison&&<section className="panel"><h2>Rentabilidad comparada por líneas comerciales</h2><p>Distribuye las hipótesis y gastos operativos de cada revisión entre líneas comunes. Conserva la conciliación del resultado total y las partidas sin asignación.</p><Link href={'/finance/intelligence/analysis?'+new URLSearchParams([...compareApi,['mode','line-comparison']])}>Comparar líneas comerciales →</Link>{lineError&&<p role="alert">Todas las revisiones deben conservar hipótesis operativas verificadas para comparar las líneas.</p>}</section>}
 {comparison&&lineSources&&<LineComparisonWorkspace key={comparison.variants.map(v=>v.input_sha256).join(':')} comparison={comparison} sources={lineSources}/>}
 {comparison&&<InvestmentPanel comparison={comparison} params={p}/>}
 {comparison&&<CapitalAlternativesPanel comparison={comparison} params={p}/>}
 <WeightedScenariosPanel comparison={comparison} result={weightedScenarios} error={weightedScenariosError} params={p}/>
 <ConstrainedFrontierPanel comparison={comparison} result={constrained} error={constrainedError} params={p}/>
 <DecisionFrontierPanel comparison={comparison} result={frontier} error={frontierError} params={p}/>
 <CommonFacilityPanel comparison={comparison} result={commonFacility} error={commonFacilityError}/>
 <RiskComparisonPanel comparison={comparison} result={riskComparison} error={riskComparisonError} params={p}/>
 <CashVariancePanel comparison={comparison} result={cashVariance} error={cashVarianceError} params={p}/>
 <OperatingVariancePanel comparison={comparison} result={variance} error={varianceError} params={p}/>
 {selected&&<section className="panel"><h2>Entorno macroeconómico</h2><p>Traslada hipótesis de precios, insumos, tipo de cambio y demanda a esta revisión exacta.</p><Link href={'/finance/intelligence/macro?'+new URLSearchParams({org,scenario:selected.revision.scenario_id,revision:selected.revision.revision_id})}>Abrir simulador macroeconómico →</Link></section>}
 {selected&&<section className="panel"><h2>Asistente financiero</h2><Link href={'/finance/intelligence/brief?'+new URLSearchParams({org,period:selected.revision.period_id,version:selected.revision.classification_version_id,scenario:selected.revision.scenario_id,revision:selected.revision.revision_id})}>Consultar síntesis de esta revisión y su base aprobada →</Link></section>}
 {selected&&<CashBridgePanel replay={selected} params={p}/>}
 {selected&&<SourceEconomicsPanel replay={selected} params={p}/>}
 {selected&&<OperatingMaturityPanel replay={selected} params={p}/>}
 {selected&&<section className="panel"><h2>Negociación de capital de trabajo</h2><p>Evalúa nuevos plazos de cobro y pago sin alterar los importes causados del escenario.</p><Link href={'/finance/intelligence/working-capital?'+new URLSearchParams({org,scenario:selected.revision.scenario_id,revision:selected.revision.revision_id})}>Comparar condiciones de cobro y pago →</Link></section>}
 {selected&&<MonteCarloPanel replay={selected} result={monteCarlo} error={monteCarloError} params={p}/>}
 {selected&&<MonteCarloFacilityPanel replay={selected} simulation={mcFacilityPolicy} result={mcFacility} error={mcFacilityError} params={p}/>}
 {selected&&<JointStressPanel replay={selected} result={jointStress} failed={jointStressError} params={p}/>}
 {jointStress&&<ProbabilityAmbiguityPanel joint={jointStress} result={ambiguity} failed={ambiguityError} params={p}/>}
 {selected&&<WeightedGridPanel replay={selected} result={weightedGrid} failed={weightedGridError} params={p}/>}
 {selected&&<StressGridPanel replay={selected} grid={grid} failed={gridError}/>}
 {selected&&<BreakEvenPanel replay={selected} params={p} price={price} priceError={priceError}/>}
 {selected&&<section className="panel"><h2>Financiación estacional y cobertura de deuda</h2><p>Compara ofertas de crédito con desembolso en distintos meses, restricciones de reserva y servicio explícito de deuda.</p><Link href={'/finance/intelligence/seasonal-financing?'+new URLSearchParams({org,scenario:selected.revision.scenario_id,revision:selected.revision.revision_id})}>Abrir comparador de financiación →</Link></section>}
 {selected&&<TermLoanPanel org={org} scenario={selected.revision.scenario_id} revision={selected.revision.revision_id} projection={selected.projection} params={p}/>}
 {selected&&<RiskPolicyPanel org={org} scenario={selected.revision.scenario_id} revision={selected.revision.revision_id} projection={selected.projection} params={p}/>}
 {selected&&<FacilityPanel org={org} scenario={selected.revision.scenario_id} revision={selected.revision.revision_id} projection={selected.projection} params={p}/>}
 <section className="panel"><h2>Sensibilidad operativa</h2>{!selected?<p>Abre una revisión de escenario con hipótesis operativas y selecciona «Analizar sensibilidad» desde su detalle.</p>:<>
 <p><Link href={scenarioHref(selected.revision.scenario_id,selected.revision.revision_id)}>{selected.revision.title} · v{selected.revision.revision}</Link>. Los cambios son deterministas; no son previsiones probabilísticas. Se conservan las cantidades compradas, los impuestos y las liquidaciones iniciales. No se ejecuta financiación automática.</p>
 <form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={selected.revision.scenario_id}/><input type="hidden" name="revision" value={selected.revision.revision_id}/><input type="hidden" name="mode" value="stress"/>
 <p>100 puntos básicos = 1%. Por ejemplo, −1000 equivale a una reducción del 10%.</p>{Object.entries(stressDefinitions).map(([key,label])=><label key={key}>{label}{key==='collection_delay_days'?' (días)':' (puntos básicos)'}<input type="number" name={key} min={key==='collection_delay_days'?0:-9000} max={key==='collection_delay_days'?365:20000} step={1} required defaultValue={input[key as keyof StressInput]}/></label>)}<button type="submit" disabled={!selected.revision.operating_source||!!selected.operating_source?.manual_event_ids.length}>Calcular sensibilidad</button></form>
 {!selected.revision.operating_source||selected.operating_source?.manual_event_ids.length?<p role="status">Se requiere una revisión exclusivamente generada desde hipótesis operativas.</p>:null}</>}</section>
 {sensitivity&&<section className="panel"><h2>Impactos de sensibilidad</h2><p>La prueba combinada modifica todas las variables elegidas. Cada prueba individual aísla una variable, sin sumar efectos no lineales.</p>
 <NexusDataTable label="Impacto individual y combinado" columns={[{label:'Prueba'},{label:'Resultado neto',numeric:true},{label:'Diferencia de resultado',numeric:true},{label:'Efectivo final',numeric:true},{label:'Déficit máximo',numeric:true},{label:'Cobros fuera del horizonte',numeric:true},{label:'Control'}]} rows={[{id:'base',search:'Base',cells:['Base',cfmt(sensitivity.base.net_profit,sensitivity.currency_code),'—',cfmt(sensitivity.base.closing_cash,sensitivity.currency_code),cfmt(sensitivity.base.funding_gap,sensitivity.currency_code),cfmt(sensitivity.base.collections_after_horizon,sensitivity.currency_code),sensitivity.base.status]},...sensitivity.variants.map(v=>({id:v.key,search:stressLabels[v.key],cells:[stressLabels[v.key],v.result?cfmt(v.result.net_profit,sensitivity!.currency_code):'—',v.delta?cfmt(v.delta.net_profit,sensitivity!.currency_code):'—',v.result?cfmt(v.result.closing_cash,sensitivity!.currency_code):'—',v.result?cfmt(v.result.funding_gap,sensitivity!.currency_code):'—',v.result?cfmt(v.result.collections_after_horizon,sensitivity!.currency_code):'—',v.error?'Hipótesis inválida: '+v.error:v.result?.status??'—']}))]}/>
 <Link href={'/api/financial-intelligence/sensitivity?'+stressApi}>Resultados exactos (JSON)</Link></section>}
 </main></div>
}
