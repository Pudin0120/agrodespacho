'use client'
import {useEffect,useRef,useState} from 'react'
import {quantityMilli} from './logistics-model.mjs'
import {CatalogSelect} from '../catalog/search-select'
import {CommandForm} from './forms'
import {addScaleSample,createScaleFramer,type ScaleSample,type ScaleProtocol} from '../../lib/scale-protocol.mjs'
import type {Ticket,WeighingSource} from './weighing-forms'
export type ScaleDevice={id:string;branch_id:string;code:string;name:string;serial_number:string;protocol:ScaleProtocol;baud_rate:number;parity:'none'|'even'|'odd';data_bits:7|8;stop_bits:1|2;capacity_kg:number;division_kg:number;verification_reference:string;verification_valid_until:string;active:boolean;revision:number}
type SerialPort={open(options:{baudRate:number;dataBits:7|8;stopBits:1|2;parity:'none'|'even'|'odd';flowControl:'none'}):Promise<void>;readable:ReadableStream<Uint8Array>|null;close():Promise<void>}
type SerialNavigator=Navigator&{serial?:{requestPort():Promise<SerialPort>}}
type Window={frames:ScaleSample[];weight:number|null;stable:boolean}
type Connection={port:SerialPort|null;reader:ReadableStreamDefaultReader<Uint8Array>|null;cancelled:boolean;done:Promise<void>|null}
const blank=():Window=>({frames:[],weight:null,stable:false})
const v=(f:FormData,k:string)=>String(f.get(k)??'').trim()
const kg=(n:number)=> (n/1000).toLocaleString('es-CO',{maximumFractionDigits:3})+' kg'
export function ScaleDeviceForm({org,branches,device}:{org:string;branches:{id:string;name:string}[];device?:ScaleDevice}){
 const [capacity,setCapacity]=useState(String(device?.capacity_kg??'')),[division,setDivision]=useState(String(device?.division_kg??'')),cap=quantityMilli(capacity),div=quantityMilli(division),valid=cap!==null&&div!==null&&div>0&&cap>=div&&cap%div===0
 return <CommandForm org={org} action="scale.configure" label={device?'Guardar nueva revisión':'Registrar dispositivo'} disabled={!branches.length} submitDisabled={!valid} build={f=>({id:device?.id??null,revision:device?.revision??0,branch_id:v(f,'branch'),code:v(f,'code').toUpperCase(),name:v(f,'name'),serial_number:v(f,'serial'),protocol:v(f,'protocol'),baud_rate:v(f,'baud'),parity:v(f,'parity'),data_bits:v(f,'bits'),stop_bits:v(f,'stop'),capacity_kg:v(f,'capacity'),division_kg:v(f,'division'),verification_reference:v(f,'verification'),verification_valid_until:v(f,'valid_until'),active:f.has('active')})}>
 <div className="op-grid"><label>Sucursal<select name="branch" defaultValue={device?.branch_id??''} required><option value="">Seleccionar</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Código interno<input name="code" required pattern="[A-Za-z0-9-]{2,40}" defaultValue={device?.code}/></label><label>Nombre y modelo<input name="name" required minLength={2} maxLength={100} defaultValue={device?.name}/></label><label>Serie física<input name="serial" required minLength={2} maxLength={100} defaultValue={device?.serial_number}/></label><label>Formato de salida continua<select name="protocol" defaultValue={device?.protocol??'stable_gross_csv'}><option value="stable_gross_csv">ST,GS,123.456,kg</option><option value="stable_gross_ascii">ST GS 123.456 kg</option></select></label><label>Velocidad (baud)<select name="baud" defaultValue={device?.baud_rate??9600}>{[1200,2400,4800,9600,19200,38400,57600,115200].map(x=><option key={x}>{x}</option>)}</select></label><label>Paridad<select name="parity" defaultValue={device?.parity??'none'}><option value="none">Ninguna</option><option value="even">Par</option><option value="odd">Impar</option></select></label><label>Bits de datos<select name="bits" defaultValue={device?.data_bits??8}><option>7</option><option>8</option></select></label><label>Bits de parada<select name="stop" defaultValue={device?.stop_bits??1}><option>1</option><option>2</option></select></label><label>Capacidad máxima kg<input name="capacity" type="number" min="0.001" max="999999999" step="0.001" required value={capacity} onChange={e=>setCapacity(e.target.value)}/></label><label>División kg<input name="division" type="number" min="0.001" max="999999999" step="0.001" required value={division} onChange={e=>setDivision(e.target.value)}/></label><label>Referencia de verificación metrológica<input name="verification" required minLength={5} maxLength={300} defaultValue={device?.verification_reference}/></label><label>Vigencia registrada hasta<input type="date" name="valid_until" required defaultValue={device?.verification_valid_until}/></label></div>
 <p role="status">{valid?'Capacidad y división válidas para preparar la solicitud.':'La capacidad y la división deben ser positivas. La capacidad debe ser múltiplo exacto de la división.'}</p><label className="confirm"><input name="active" type="checkbox" defaultChecked={device?.active??true}/>Dispositivo habilitado internamente</label><p>Configura solo formatos confirmados por el fabricante o adaptador. La referencia y vigencia son controles internos, no una certificación automática.</p>
 </CommandForm>
}
export function ElectronicWeighing({org,source,previous,devices,evidence,timezone}:{org:string;timezone:string;source:WeighingSource;previous:Ticket|null;devices:ScaleDevice[];evidence:{id:string;original_name:string;captured_on:string}[]}){
 const [id,setId]=useState(''),[state,setState]=useState<'idle'|'connecting'|'connected'|'closing'>('idle'),[message,setMessage]=useState(''),[live,setLive]=useState<Window>(blank),[gross,setGross]=useState<Window|null>(null),[tare,setTare]=useState<Window|null>(null),[session,setSession]=useState(''),[sessionRevision,setSessionRevision]=useState<number|null>(null),[now,setNow]=useState(0)
 const conn=useRef<Connection|null>(null),liveRef=useRef<Window>(blank()),mounted=useRef(false)
 const device=devices.find(d=>d.id===id)
 function resetLive(){liveRef.current=blank();if(mounted.current)setLive(blank())}
 async function disconnect(){
  const c=conn.current;if(!c)return
  c.cancelled=true;if(mounted.current)setState('closing')
  try{await c.reader?.cancel()}catch{}
  try{await c.done}catch{}
 }
 useEffect(()=>{mounted.current=true;const timer=setInterval(()=>setNow(Date.now()),500);return()=>{mounted.current=false;clearInterval(timer);const c=conn.current;if(c){c.cancelled=true;void c.reader?.cancel().catch(()=>{})}}},[])
 async function connect(){
  if(!device||conn.current)return
  const serial=(navigator as SerialNavigator).serial
  if(!window.isSecureContext||!serial){setMessage('Se necesita un navegador compatible con Web Serial y un contexto seguro (HTTPS o localhost).');return}
  const c:Connection={port:null,reader:null,cancelled:false,done:null};conn.current=c
  setState('connecting');setMessage('');setGross(null);setTare(null);setSession('');resetLive()
  const config=device
  c.done=(async()=>{
   try{
    const port=await serial.requestPort();c.port=port
    if(c.cancelled)return
    await port.open({baudRate:config.baud_rate,dataBits:config.data_bits,stopBits:config.stop_bits,parity:config.parity,flowControl:'none'})
    if(c.cancelled)return
    if(!port.readable)throw Error('unreadable')
    const reader=port.readable.getReader();c.reader=reader
    if(mounted.current){setSession(crypto.randomUUID());setSessionRevision(config.revision);setState('connected');setMessage('Puerto abierto. Confirma que pertenece a la báscula seleccionada.')}
    const decoder=new TextDecoder('utf-8',{fatal:true})
    const framer=createScaleFramer(raw=>{
      const at=Date.now(),next=addScaleSample(liveRef.current.frames,raw,at,config)
      liveRef.current=next;if(mounted.current){setLive(next);setNow(at)}
    },resetLive)
    while(!c.cancelled){const {value,done}=await reader.read();if(done)break;if(value)framer.push(decoder.decode(value,{stream:true}))}
    if(!c.cancelled&&mounted.current)setMessage('El flujo de lecturas se interrumpió. Verifica el cable y el dispositivo.')
   }catch{if(!c.cancelled&&mounted.current)setMessage('No se pudo abrir o leer el puerto. Verifica permisos, parámetros, cable y que otro programa no esté usando el dispositivo.')}
   finally{
    try{c.reader?.releaseLock()}catch{};c.reader=null
    try{await c.port?.close()}catch{}
    if(conn.current===c)conn.current=null
    resetLive();if(mounted.current)setState('idle')
   }
  })()
  await c.done
 }
 const localDay=(ms:number)=>{try{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms));return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')}catch{return ''}}
 const businessDay=now?localDay(now):'',lastLive=live.frames.at(-1)?.at_ms??0
 const fresh=!!businessDay&&live.stable&&lastLive>0&&now-lastLive<=2000&&lastLive<=now+5000&&localDay(lastLive)===businessDay
 function capture(which:'gross'|'tare'){
  const w=liveRef.current,last=w.frames.at(-1)?.at_ms??0
  const capturedAt=Date.now(),day=localDay(capturedAt)
  if(!device||device.revision!==sessionRevision||!day||device.verification_valid_until<day||!w.stable||capturedAt-last>2000||last>capturedAt+5000||localDay(last)!==day||state!=='connected'){setMessage('La lectura, la fecha empresarial o la revisión del dispositivo ya no es válida.');return}
  const other=which==='gross'?tare:gross
  if(other&&w.frames[0].at_ms<=(other.frames.at(-1)?.at_ms??0)){setMessage('Espera una ventana nueva de muestras para el siguiente peso.');return}
  if(which==='gross')setGross(w);else setTare(w)
  resetLive()
  setMessage(which==='gross'?'Peso bruto conservado.':'Tara conservada.')
 }
 const captureFresh=(w:Window|null)=>!!businessDay&&!!w&&w.frames.length>=3&&w.frames.every(f=>now-f.at_ms<=43200000&&f.at_ms<=now+5000)&&localDay(w.frames.at(-1)!.at_ms)===businessDay
 const valid=!!device&&device.active&&!!businessDay&&device.verification_valid_until>=businessDay&&device.revision===sessionRevision&&!!session&&gross?.weight!=null&&tare?.weight!=null&&gross.weight>0&&tare.weight<=gross.weight&&captureFresh(gross)&&captureFresh(tare)
 return <section className="op-record"><h3>Captura electrónica</h3><p>Selecciona una báscula registrada y confirma físicamente su identidad. Se requieren tres o más lecturas brutas estables en kg. Captura el peso del vehículo/carga y la tara por separado; no uses el modo neto ni la tara electrónica del indicador.</p>
 <CommandForm org={org} action="scale.capture" label="Registrar comprobante electrónico" disabled={previous?.review_status==='pending'} submitDisabled={!valid} build={f=>({device_id:id,device_revision:sessionRevision,session_id:session,source_kind:source.source_kind,source_id:source.source_id,previous_id:previous?.id??null,ticket_reference:v(f,'reference'),gross_frames:gross?.frames,tare_frames:tare?.frames,evidence_id:v(f,'evidence')||null,note:v(f,'note')})} onConfirmed={()=>{setGross(null);setTare(null);setSession('');void disconnect()}}>
 <label>Dispositivo<select value={id} disabled={state!=='idle'} onChange={e=>{setId(e.target.value);setGross(null);setTare(null);setSession('');resetLive()}}><option value="">Seleccionar</option>{devices.map(d=><option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}</select></label>
 {device&&sessionRevision!==null&&device.revision!==sessionRevision&&<p role="alert">La configuración cambió. Desconecta y abre una nueva sesión antes de registrar.</p>}{device&&<p>Serie registrada: {device.serial_number} · Capacidad {device.capacity_kg} kg · División {device.division_kg} kg · Revisión {device.revision}</p>}
 <div className="op-buttons"><button type="button" disabled={!device||state!=='idle'} onClick={()=>void connect()}>Conectar puerto</button><button type="button" className="secondary" disabled={state==='idle'||state==='closing'} onClick={()=>void disconnect()}>Desconectar</button></div>
 <p role="status">{state==='connected'?'Conectada':state==='connecting'?'Conectando…':state==='closing'?'Cerrando…':'Desconectada'} · {fresh?'Lectura estable':'Sin ventana estable vigente'}</p>{message&&<p role="status">{message}</p>}
 <div className="op-record"><strong>{live.weight===null?'—':kg(live.weight)}</strong><p>{live.frames.length} muestras consecutivas válidas.</p></div>
 <div className="op-buttons"><button type="button" disabled={!fresh||state!=='connected'||live.weight===0} onClick={()=>capture('gross')}>Capturar bruto</button><button type="button" disabled={!fresh||state!=='connected'} onClick={()=>capture('tare')}>Capturar tara</button><button type="button" className="secondary" onClick={()=>{setGross(null);setTare(null);resetLive()}}>Borrar capturas</button></div>
 {(gross||tare)&&(!captureFresh(gross)&&gross||!captureFresh(tare)&&tare)&&<p role="alert">Una captura ya no corresponde a la fecha empresarial actual o excede las doce horas de vigencia. Realiza nuevas capturas.</p>}{businessDay&&<p>Fecha empresarial de registro: {businessDay} · {timezone}</p>}{device&&businessDay&&device.verification_valid_until<businessDay&&<p role="alert">La vigencia metrológica registrada venció. Selecciona un dispositivo vigente.</p>}<p>Bruto: {gross?.weight==null?'—':kg(gross.weight)} · Tara: {tare?.weight==null?'—':kg(tare.weight)} · Neto: {valid?kg(gross!.weight!-tare!.weight!):'—'}</p>

 <label>Número de comprobante<input name="reference" required maxLength={120}/></label><CatalogSelect name="evidence" label="Archivo aprobado (opcional)" required={false} options={evidence.map(e=>({value:e.id,label:e.original_name+' · '+e.captured_on}))}/><label>Observaciones<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo la identidad física de la báscula y que ambas capturas corresponden a la misma operación.</label><p>El servidor recalcula las lecturas y conserva las tramas. No cambia existencias ni pagos. La captura desde el navegador no demuestra por sí sola la autenticidad física de la báscula.</p>
 </CommandForm></section>
}
