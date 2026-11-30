#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
command -v docker >/dev/null || { echo 'Instala Docker Engine primero: https://docs.docker.com/engine/install/ubuntu/'; exit 1; }
docker info >/dev/null || { echo 'Docker no está iniciado o tu usuario no tiene acceso.'; exit 1; }
command -v npx >/dev/null || { echo 'Instala Node.js LTS (22 o superior) y npm.'; exit 1; }
# v3: configuración local y remota separadas. Pin solicitado por reproducibilidad.
cli=(npx --yes supabase@3.4.0)
"${cli[@]}" --version
if [[ ! -f supabase/config.jsonc && ! -f supabase/config.toml ]]; then
  "${cli[@]}" init
fi
"${cli[@]}" start
"${cli[@]}" migration up --local
"${cli[@]}" status
printf '\nEntorno local iniciado. No se han modificado proyectos remotos.\n'
