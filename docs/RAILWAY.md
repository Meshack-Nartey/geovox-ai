# Deploying GeoVox on Railway

Everything runs on Railway: four services in one project, no external database (the hub keeps its SQLite file on a Railway volume).

```
 phones / browsers
   │ https                                   ┌────────────┐
   ├──────────────► operator  (Next.js) ─┐   │  Groq API  │
   ├──────────────► responder (Next.js) ─┤   └─────▲──────┘
   │ https + wss                         ▼         │
   └──────────────► hub (REST /hub/api, WS /hub/ws, SQLite on /data volume)
                         │ private network
                         ▼
                      ai (gateway :8000 → speech + semantic, calls Groq)
```

| Service | Dockerfile | Config file | Public domain | Volume |
|---|---|---|---|---|
| `hub` | `backend/hub/Dockerfile` | `deploy/railway/hub.json` | yes | `/data` |
| `ai` | `backend/docker/Dockerfile.ai` | `deploy/railway/ai.json` | no (private only) | – |
| `operator` | `geovox-operator/Dockerfile` | `deploy/railway/operator.json` | yes | – |
| `responder` | `geovox-responder/Dockerfile` | `deploy/railway/responder.json` | yes | – |

All four build from the **repo root** (the apps import `shared/`). Leave "Root Directory" empty and set the **Config as Code path** (Settings → Config-as-code) to the file in the table; it carries the Dockerfile path and health check.

## 1. Create the project and services

1. Railway → New Project → Deploy from GitHub repo → pick `ransjnr/geovox-ai`. Cancel the auto-created service, or rename it `hub`.
2. Add three more services from the same repo and name them exactly `hub`, `ai`, `operator`, `responder` (the variable references below use these names).
3. For each service set its **Config as Code path** (table above).

## 2. Variables

Set these in each service's Variables tab. `${{ … }}` are Railway references.

**ai**
| Variable | Value |
|---|---|
| `PORT` | `8000` |
| `GROQ_API_KEY` | your Groq key (required: speech and LLM both run on Groq) |
| `HF_TOKEN` | optional second LLM provider |

**hub**
| Variable | Value |
|---|---|
| `GEOVOX_AI_URL` | `http://${{ai.RAILWAY_PRIVATE_DOMAIN}}:8000` |
| `GEOVOX_ADMIN_PASSWORD` | a strong password (first start creates the admin; otherwise a random one is printed once in the logs) |
| `GEOVOX_ALLOWED_ORIGINS` | `https://<operator-domain>,https://<responder-domain>` (exact origins, no trailing slash) |
| `MISTRAL_API_KEY`, `FIRMS_MAP_KEY` | optional |

`PORT` is injected by Railway. `GEOVOX_DATA_DIR=/data` is already set in the Dockerfile.

**operator** (build-time, baked into the bundle)
| Variable | Value |
|---|---|
| `NEXT_PUBLIC_HUB_URL` | `https://<hub-domain>` |
| `NEXT_PUBLIC_FIELD_URL` | `https://<responder-domain>` |

**responder** (build-time)
| Variable | Value |
|---|---|
| `NEXT_PUBLIC_HUB_URL` | `https://<hub-domain>` |

Because `NEXT_PUBLIC_*` are build-time, **changing them needs a redeploy (rebuild)**, not just a restart.

## 3. Volume (the database)

On `hub`: Settings → Volumes → New Volume → mount path `/data`. The SQLite database (`geovox.db`) and the API cache live there. Keep **replicas at 1**: SQLite and the in-memory live state allow a single instance only.

Backups: Railway volumes have a Backups tab, so enable scheduled backups. You can also download the database: `railway ssh` into the hub, then `sqlite3 /data/geovox.db ".backup /data/backup.db"`.

## 4. Domains and order of first deploy

The frontends need the hub's public URL at build time, and the hub needs the frontends' URLs for CORS. Break the loop by generating domains first:

1. Settings → Networking → **Generate Domain** on `hub`, `operator`, `responder`. Do not generate one for `ai`.
2. Fill in all the variables above using those domains.
3. Deploy `ai`, then `hub` (wait for the health check at `/hub/api/health`), then `operator` and `responder`.

If you attach custom domains later, update `GEOVOX_ALLOWED_ORIGINS` and the two `NEXT_PUBLIC_*` variables, then redeploy.

## 5. Smoke test

```bash
HUB=https://<hub-domain>/hub/api
curl -s $HUB/health
TOKEN=$(curl -s -X POST $HUB/auth/operator/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"<GEOVOX_ADMIN_PASSWORD>"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s -H "Authorization: Bearer $TOKEN" $HUB/personnel
```

Then open the operator domain, sign in as `admin`, add a responder, sign in with the PIN on the responder domain from a phone (HTTPS is provided by Railway, so microphone and GPS work), and send a voice report. In the hub logs you should see `[db] SQLite`, then `[hub] GeoVox AI @ http://….railway.internal:8000: speech ✓ … semantic ✓ …`. Redeploy the hub and check that the personnel are still there: that confirms the volume.

## Notes

- **Single admin bootstrap:** `GEOVOX_ADMIN_USER` (default `admin`) and `GEOVOX_ADMIN_PASSWORD` are only used when the database has no operator yet. Changing the variable later does not change an existing password.
- **MongoDB is optional.** If you ever set `MONGODB_URI` on the hub, it uses MongoDB instead of the volume (see `backend/database/README.md`). Not needed for this setup.
- **No GPU on Railway.** That is why `ai` uses Groq for Whisper and the LLM and has no local-model fallback (`SPEECH_FALLBACK=0`, `LLM_FALLBACK=0`). If `GROQ_API_KEY` is missing or Groq is down, voice reports fail; the rest of the hub keeps working.
- **CLI:** `railway link`, then `railway up --service hub` deploys the current directory. Pushing to the connected branch also deploys.
