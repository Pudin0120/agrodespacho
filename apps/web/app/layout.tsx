import type { Metadata } from 'next'
import {Suspense} from 'react'
import {WorkspaceNavigation} from '../features/navigation/workspace-navigation'
import './globals.css'
import './workspace.css'
export const metadata: Metadata = {title:'AgroDespacho ERP',description:'Gestión agrocomercial empresarial'}
export default function RootLayout({children}:{children:React.ReactNode}) {
 return <html lang="es-CO"><body><Suspense fallback={null}><WorkspaceNavigation/></Suspense>{children}</body></html>
}
