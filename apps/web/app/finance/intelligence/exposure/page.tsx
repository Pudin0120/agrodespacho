import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {FinancialHero} from '../../../../features/finance/nexus-finance'
import {PositionExposureResults} from '../../../../features/financial-intelligence/position-exposure-results'
import {exposureReadLimit,exposureKinds,parseExposureScope,loadPositionExposure,type PositionExposure} from '../../../../features/financial-intelligence/position-exposure.mjs'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
async function namesFor(client:Awaited<ReturnType<typeof supabase>>,org:string,source:PositionExposure){
 const ids=[...new Set(source.parties.map(p=>p.party_id))].slice(0,1200),names:Record<string,string>={}
 for(let i=0;i<ids.length;i+=240){
  const batches=Array.from({length:4},(_,j)=>ids.slice(i+j*60,i+(j+1)*60)).filter(v=>v.length)
  const results=await Promise.all(batches.map(batch=>client.from('parties').select('id,display_name').eq('organization_id',org).in('id',batch)))
  for(const q of results)if(!q.error)for(const p of q.data??[])if(typeof p.id==='string'&&typeof p.display_name==='string')names[p.id]=p.display_name
 }
 return names
}
export default async function PositionExposurePage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)q.append(k,item);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,company=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 let result:PositionExposure|null=null,failed=false,names:Record<string,string>={}
 try{
  const scope=parseExposureScope(q)
  result=await loadPositionExposure(client,org,scope,company.data.currency_code,today)
  names=await namesFor(client,org,result)
 }catch{failed=true}
 const href=(kind:string)=>'/finance/intelligence/exposure?'+new URLSearchParams({org,kind,horizon:String(result?.scope.horizon??30)})
 const treasury='/finance/treasury?'+new URLSearchParams({org,tab:'receivables'})
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link aria-current="page" href={href('customer')}>Exposición de cartera</Link><Link href={href('all')}>Obligaciones consolidadas</Link><Link href={treasury}>Tesorería y cartera</Link><Link href={'/finance/liquidity?org='+org}>Programación de liquidez</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Exposición financiera y riesgo de recaudo</h1><p>Saldos abiertos, vencimientos y concentración por tercero.</p></div><Link href={'/finance/liquidity?org='+org}>Ver liquidez registrada</Link></header>
 <FinancialHero eyebrow="NEXUS / RECEIVABLE EXPOSURE" title="Entiende qué está pendiente y cuándo." description="Separa cartera contractual, programación aprobada y obligaciones sin fecha. Evalúa condiciones de recaudo explícitas sin modificar saldos." stats={[{label:'Posiciones consultadas',value:result?.loaded_rows??null},{label:'Cartera vencida del ámbito',value:result?.summary?result.summary.in.overdue+' '+result.currency_code:null},{label:'Horizonte',value:result?.scope.horizon?result.scope.horizon+' días':null}]}/>
 <section className="panel"><h2>Ámbito y horizonte</h2><form method="get"><input type="hidden" name="org" value={org}/><div className="op-grid"><label>Clase de obligación<select name="kind" defaultValue={q.get('kind')??'customer'}><option value="all">Todas las obligaciones vigentes</option>{Object.entries(exposureKinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Horizonte desde hoy<select name="horizon" defaultValue={q.get('horizon')??'30'}>{[7,30,60,90].map(n=><option key={n} value={n}>{n} días</option>)}</select></label></div><p>Consulta de posiciones vigentes al día local de la empresa. Máximo {exposureReadLimit.toLocaleString('es-CO')} registros por ámbito. Los nombres se resuelven hasta 1.200 contrapartes; las restantes conservan sus identificadores. No es posible reconstruir una cartera histórica con esta fuente.</p><button>Consultar exposición</button> <Link href={href('all')}>Incluir todas para simular recaudo</Link></form>{failed&&<p role="alert">No se pudo completar la consulta o conciliar la programación. Verifica la disponibilidad de datos y el ámbito solicitado.</p>}</section>
 {result&&<PositionExposureResults key={JSON.stringify([org,result.as_of,result.scope,result.summary])} source={result} names={names}/>}
 </main></div>
}
