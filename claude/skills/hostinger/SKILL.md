---
name: hostinger
description: Gestiona la cuenta de Hostinger del usuario bajo demanda (sin servidores MCP residentes). Úsala cuando pida subir, publicar o desplegar algo en Hostinger ("sube esto a hostinger", "despliega la web", "publica en mi dominio"), o gestionar webs/hosting, WordPress (sitios, plugins, temas, entradas, WooCommerce), dominios, DNS, bases de datos, correo, VPS, Reach o facturación de Hostinger.
---

# Hostinger bajo demanda

Los servidores MCP de Hostinger NO están cargados en Claude Code (decisión del usuario: nada residente).
Esta skill usa un cliente de un solo uso que arranca el servidor oficial fijado (`@hostinger/mcp` 6.8.1 en
`vendor/`), hace UNA petición y lo cierra. La autenticación es el OAuth ya guardado en
`%APPDATA%\hostinger-mcp\credentials.json`; si caducó, el servidor abre el navegador para iniciar sesión.

```
HX = ~/.claude/skills/hostinger/scripts/hx.mjs   (Windows: "$env:USERPROFILE\.claude\skills\hostinger\scripts\hx.mjs")
node HX [--server <s>] tools                       # lista herramientas
node HX [--server <s>] call <tool> -               # argumentos JSON por stdin (recomendado)
node HX [--server <s>] call <tool> @args.json      # o desde archivo
```
En PowerShell pasa siempre el JSON por stdin: `'{"query":"..."}' | node $HX call search -`
(no como argumento: PowerShell 5.1 rompe las comillas al llamar a programas nativos).
stderr trae mensajes de arranque del servidor; el resultado está en stdout (JSON).

Servidores (`--server`): `all` (por defecto, 468 operaciones), `hosting` (incluye `hosting_deploy`),
`wordpress`, `dns`, `domains`, `billing`, `mail`, `vps`, `reach`, `ecommerce`, `agency-hosting`, `gpu`,
y `wp-sites` (habilidades dentro de cada WordPress: `list_sites`, `list_site_tools`, `get_site_tool_info`, `execute_site_tool`).

## Flujo
1. **Buscar** la operación: `call search` con `{"query":"palabras clave"}`. El `inputSchema` devuelto es la
   referencia exacta de parámetros. Mira `readOnly` y `destructive`.
2. **Ejecutar**: `call execute` con `{"operation":"<nombre>","params":{...}}` (params planos: ruta, query y body).
   Varias en cadena: `multi-execute` (máx. 20; `"$steps.<i>.<ruta>"` reutiliza resultados).
3. **Asíncronas**: un éxito suele significar "en cola". Consulta el estado con la operación de lectura
   correspondiente, con esperas crecientes; nunca repitas la escritura.
   - Despliegue Node.js → `hosting_get-deployment` con el dominio hasta `completed`/`failed` (si falla trae logs y análisis).
   - `hosting_websites_create` → `hosting_websites_list-setups` hasta `completed`.
   - Trabajos de WordPress → `wordpress_installations_list`.

## "Sube esto a Hostinger"
- Usa `--server hosting` y la operación `hosting_deploy`: acepta un directorio local (detecta estático/PHP,
  Node.js, sitio/plugin/tema de WordPress y lo empaqueta), un archivo con `type`, o `git: {repository, branch}`.
- Si el usuario no dice el dominio, lista sus webs (`hosting_websites_list`, solo lectura) y pregúntale cuál.
- **Cada despliegue sobrescribe el contenido del sitio**: confirma el dominio con el usuario antes del primer
  despliegue a un sitio que ya tiene contenido.
- Despliegue Node.js desde carpeta: pasa siempre `message` (resumen tipo commit, primera línea < 72 caracteres).
- Estático/PHP/plugin/tema: termina cuando vuelve la llamada. Importación de WordPress: tarda unos minutos.

## Reglas
- Operaciones `destructive` o de pago (borrar webs/DNS/bases de datos, comprar, renovar, cambiar contactos de
  dominio): explica el efecto y pide confirmación explícita antes de ejecutarlas.
- Nunca escribas contraseñas de bases de datos ni tokens en código, JavaScript del cliente o `.env` versionados.
  Node.js: variables de entorno con `hosting_nodejs_replace-environment-variables` (reemplazo completo).
  Genera contraseñas fuertes y no las repitas una vez guardadas.
- MySQL desde la propia app: host `127.0.0.1`, puerto 3306 (no el `srvNNNN.hstgr.io`, que es solo para acceso remoto).
- Correo: `mail_*` configura buzones; no lee ni envía mensajes.
- No vuelvas a añadir los servidores de Hostinger a `~/.claude.json`. Si el usuario quiere la versión MCP
  completa en una sesión concreta: `claude --mcp-config "$env:USERPROFILE\.claude\mcp-hostinger.json"`.
- Actualizar la versión fijada (solo si el usuario lo pide): `npm install --prefix <skill>\vendor @hostinger/mcp@<versión>`.
