'use client'
import {FinanceForm} from '../finance/forms'
export type SetupProfile={business_mode:string;migration_mode:string;intended_start:string;revision:number;confirmed_at:string|null;confirmed_revision:number|null;confirmation_note:string|null;confirmation_snapshot:Record<string,unknown>|null}
export function SetupConfiguration({org,profile,today}:{org:string;profile:SetupProfile|null;today:string}){
 return <FinanceForm org={org} action="setup.configure" label="Guardar planificación inicial" build={f=>({revision:profile?.revision??0,business_mode:String(f.get('mode')),migration_mode:String(f.get('migration')),intended_start:String(f.get('start'))})}>
 <label>Modalidad comercial prevista<select name="mode" defaultValue={profile?.business_mode??'mixed'}><option value="direct">Compra y venta directa</option><option value="intermediation">Intermediación</option><option value="mixed">Ambas modalidades</option></select></label>
 <label>Origen de los datos<select name="migration" defaultValue={profile?.migration_mode??'fresh'}><option value="fresh">Inicio sin historial</option><option value="legacy_import">Migración desde otro sistema o archivos</option></select></label>
 <label>Fecha prevista de inicio<input name="start" type="date" required defaultValue={profile?.intended_start??today}/></label><p>Estos parámetros planifican la puesta en marcha; no restringen los tipos de operaciones ya autorizadas ni importan información automáticamente.</p></FinanceForm>
}
export function SetupConfirm({org,revision}:{org:string;revision:number}){
 return <FinanceForm org={org} action="setup.confirm" label="Confirmar preparación operativa interna" build={f=>({revision,note:String(f.get('note')??'').trim()})}><label>Observación de puesta en marcha<textarea name="note" required minLength={10} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo la preparación básica. Esto no certifica migración, contabilidad, facturación electrónica ni disponibilidad de producción.</label></FinanceForm>
}
