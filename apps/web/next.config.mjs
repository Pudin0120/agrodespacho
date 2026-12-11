/** @type {import('next').NextConfig} */
const config={
 poweredByHeader:false,
 ...(process.env.AGRODESPACHO_STANDALONE==='1'?{output:'standalone'}:{}),
 async headers(){return [
 {source:'/:path*',headers:[
 {key:'X-Content-Type-Options',value:'nosniff'},
 {key:'X-Frame-Options',value:'DENY'},
 {key:'Referrer-Policy',value:'same-origin'},
 {key:'Permissions-Policy',value:'camera=(self), microphone=(), geolocation=(), payment=(), usb=()'},
 {key:'Content-Security-Policy',value:"frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"}
 ]},
 {source:'/field/sw.js',headers:[{key:'Content-Type',value:'application/javascript; charset=utf-8'},{key:'Cache-Control',value:'no-cache, no-store, must-revalidate'},{key:'Service-Worker-Allowed',value:'/field/'},{key:'Content-Security-Policy',value:"default-src 'none'; script-src 'self'; connect-src 'self'"}]},
 {source:'/field/manifest.webmanifest',headers:[{key:'Content-Type',value:'application/manifest+json; charset=utf-8'}]}
 ]}
}
export default config
