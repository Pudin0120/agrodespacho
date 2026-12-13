// Explicit OpenNext configuration for the existing Cloudflare Worker.
// Runs only in the Cloudflare build; the normal Next.js development flow is unchanged.
import { writeFileSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
if (pkg.name !== '@agrodespacho/web') throw new Error('Run from apps/web')
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
if (!url || new URL(url).protocol !== 'https:' || !key || key.startsWith('sb_secret_')) {
  throw new Error('Missing or invalid public Supabase build configuration')
}
const name = 'agrodespacho'
const config = {
  name,
  main: '.open-next/worker.js',
  compatibility_date: '2026-12-08',
  compatibility_flags: ['global_fetch_strictly_public'],
  workers_dev: true,
  preview_urls: false,
  keep_vars: true,
  assets: { directory: '.open-next/assets', binding: 'ASSETS' },
  services: [{ binding: 'WORKER_SELF_REFERENCE', service: name }],
  images: { binding: 'IMAGES' },
  observability: { enabled: true },
  vars: {
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
    AGRODESPACHO_APP_ORIGIN: 'https://agrodespacho.josefflaverde.workers.dev',
    AGRODESPACHO_FISCAL_GATEWAY_BINDINGS: '[]',
    AGRODESPACHO_FISCAL_GATEWAY_ORIGIN: ''
  }
}
function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
run('npm', ['install', '--no-save', '--package-lock=false', '@opennextjs/cloudflare@1.21.0', 'wrangler@4.173.1'])
writeFileSync('wrangler.jsonc', JSON.stringify(config, null, 2) + '\n')
writeFileSync('open-next.config.ts', 'import { defineCloudflareConfig } from "@opennextjs/cloudflare";\nexport default defineCloudflareConfig({});\n')
run(resolve('node_modules/.bin/opennextjs-cloudflare'), ['build'], {...process.env, AGRODESPACHO_STANDALONE: '1'})
