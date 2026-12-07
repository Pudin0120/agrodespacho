import type { Metadata } from 'next'
import {Suspense} from 'react'
import {cookies} from 'next/headers'
import {WorkspaceNavigation} from '../features/navigation/workspace-navigation'
import {normalizeTheme,NEXUS_THEME_COOKIE} from '../features/design/theme'
import '../features/design/fonts.css'
import '../features/design/tokens.css'
import './globals.css'
import './workspace.css'
import '../features/navigation/nexus-workspace.css'
import '../features/operations/nexus-operations.css'
import '../features/operations/nexus-logistics.css'
import '../features/finance/nexus-finance.css'
import '../features/design/components.css'
import '../features/design/nexus-interaction.css'
import '../features/account/nexus-auth.css'
export const metadata: Metadata = {title:'AgroDespacho ERP',description:'Gestión agrocomercial empresarial'}
export default async function RootLayout({children}:{children:React.ReactNode}) {
 const theme=normalizeTheme((await cookies()).get(NEXUS_THEME_COOKIE)?.value)
 return <html lang="es-CO" data-theme={theme}><body><Suspense fallback={null}><WorkspaceNavigation initialTheme={theme}/></Suspense>{children}</body></html>
}
