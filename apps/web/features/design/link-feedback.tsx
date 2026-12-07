'use client'
import {useLinkStatus} from 'next/link'
// Render inside Next Link. No global click interception, progress simulation or router replacement.
export function LinkFeedback(){
 const {pending}=useLinkStatus()
 return <span className="nx-link-feedback" data-pending={pending?'true':'false'}><span className="nx-link-indicator" aria-hidden="true"/><span className="nx-motion-sr" role="status">{pending?'Abriendo módulo…':''}</span></span>
}
