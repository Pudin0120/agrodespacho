import type {ReactNode} from 'react'
const paths:Record<string,ReactNode>={
 business:<><path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"/><path d="m7.5 5 9 4"/></>,
 transport:<><path d="M2 5h13v12H2zM15 9h4l3 4v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
 market:<><path d="M3 3v18h18M6 15l5-5 4 3 6-7M16 6h5v5"/></>,
 finance:<><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18m-14 6h3m4 0h3"/></>,
 fiscal:<><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/></>,
 integration:<><circle cx="12" cy="5" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M12 7v5m0 0-7 4m7-4 7 4"/></>,
 admin:<><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM9 12l2 2 4-4"/></>
}
export function NexusAreaIcon({area}:{area:string}){
 return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[area]??<rect x="4" y="4" width="16" height="16" rx="3"/>}</svg>
}
