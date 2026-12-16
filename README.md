# claude-config

Mi configuración global de [Claude Code](https://claude.com/claude-code) (`~/.claude`): instrucciones, ajustes, agentes, hooks y skills. Sirve para llevarla a cualquier máquina y mantenerla sincronizada.

Solo hace falta **Node 18+** y **git**. Funciona igual en Windows, macOS y Linux.

## Instalar en una máquina nueva

```bash
git clone https://github.com/Julenn06/claude-config.git
cd claude-config
node sync.mjs install --dry-run   # muestra qué cambiaría, sin escribir nada
node sync.mjs install
```

Antes de sobrescribir un archivo, el instalador guarda el original en `~/.claude/backups/claude-config-<fecha>/`. Nunca borra archivos que solo existan en tu máquina.

## Uso diario

| Quiero… | Comando |
|---|---|
| Subir lo que he cambiado en `~/.claude` | `node sync.mjs push "mensaje opcional"` |
| Traer lo último de GitHub a esta máquina | `node sync.mjs pull` |
| Solo copiar `~/.claude` al repo, sin commit | `node sync.mjs export` |
| Solo aplicar el repo a `~/.claude` | `node sync.mjs install` |

Si usas `CLAUDE_CONFIG_DIR`, el script lo respeta.

## Qué incluye

| Ruta | Contenido |
|---|---|
| `claude/CLAUDE.md` | Instrucciones globales |
| `claude/RTK.md` | Notas de RTK (el hook `PreToolUse` requiere el binario `rtk` en el PATH) |
| `claude/settings.json` | Ajustes, hooks, plugins activados y sus marketplaces |
| `claude/mcp-hostinger.json` | Servidores MCP de Hostinger para usar bajo demanda |
| `claude/agents/` | Agentes: `code-architect`, `code-reviewer`, `build-validator` |
| `claude/hooks/` | Scripts de hooks |
| `claude/skills/` | Skills propias e instaladas |
| `external-skills.json` | Skills que son repos públicos (gstack, prompt-master): se clonan en el commit exacto al instalar |

Los plugins (context-mode, android-vibex, optimizer-model…) no se copian. Quedan declarados en `settings.json` (`enabledPlugins` y `extraKnownMarketplaces`) y Claude Code los instala desde sus marketplaces.

## Qué NO incluye, a propósito

Este repo es público, así que `export` deja fuera:

- **Credenciales y secretos**: `.credentials.json`, `.env`, claves `.pem`/`.key`…
- **Datos personales y de uso**: historial, sesiones, transcripciones de proyectos, memoria, telemetría, `.claude.json` (IDs de cuenta y máquina).
- **Cachés y estado regenerable**: plugins descargados, `node_modules` (se reinstalan con `npm ci`), skills sincronizadas por claude.ai (`skills/synced`).
- **Claves propias de la máquina**: `remote.defaultEnvironmentId` y el `PATH` de los servidores MCP.

Las rutas absolutas de tu usuario se convierten en `{{HOME}}` y `{{CLAUDE_HOME}}` al exportar y se restauran al instalar. En `settings.json` se conservan las claves locales que el repo no define.

### Escaneo de secretos

`export` (y por tanto `push`) revisa todo lo exportado en busca de tokens de GitHub, Anthropic, OpenAI, AWS, Google y Slack, claves privadas y campos tipo `"password": "…"`. Si encuentra algo, **no deja subir nada**. Ante un falso positivo, añade la ruta a `secret-allowlist.txt`.

Aun así, revisa el diff (`git diff --cached`) antes de un `push` si has añadido algo nuevo y delicado.

## Requisitos externos que no viajan con el repo

- `rtk` en el PATH, para el hook `PreToolUse`.
- La skill `hostinger` usa `~/.hostinger-mcp/wordpress-sites.js` y el login OAuth de Hostinger, que se guarda en cada máquina.
- El MCP `rea` (en `~/.claude.json`) apunta a un proyecto local y no se exporta.
