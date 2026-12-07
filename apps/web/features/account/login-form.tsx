'use client'
import {useFormStatus} from 'react-dom'
import {NexusButton,NexusField} from '../design/primitives'
import {PasswordField} from './password-field'
function Submit(){const {pending}=useFormStatus();return <NexusButton className="nx-auth-submit" type="submit" busy={pending}>{pending?'Verificando acceso…':'Ingresar al sistema'}{!pending&&<span aria-hidden="true">↗</span>}</NexusButton>}
export function LoginForm({action,next}:{action:(data:FormData)=>Promise<void>;next?:string}){
 return <form action={action} className="nx-auth-form"><input type="hidden" name="next" value={next??''}/><NexusField id="login-email" label="Correo electrónico" name="email" type="email" autoComplete="email" required maxLength={254} placeholder="tu@empresa.com"/><PasswordField id="login-password" label="Contraseña" name="password" autoComplete="current-password" required maxLength={1024}/><Submit/></form>
}
