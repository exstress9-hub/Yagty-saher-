# Ýagty Şäher — Lighting Showroom & 3D Catalog

Single-service FastAPI + SQLite web application for the **Ýagty Şäher** lighting and chandelier showroom in Ashgabat, featuring an interactive Three.js 360° 3D showroom, multilingual storefront (`TM` / `RU` / `EN`), room-sizing calculator, WhatsApp shortlist inquiry, and a device-locked administration panel (`1 Director + 3 Admin Slots`).

For full installation, VPS (`systemd` + Nginx + Let's Encrypt), cloud (`Render` / `Railway`), and CLI instructions, see [`KURULUM.md`](KURULUM.md).

---

## Architecture

```mermaid
flowchart TD

  actor_visitor(("Visitor"))
  actor_admin(("Director / Admin"))
  actor_cli(("Server Operator"))

  subgraph group_frontend["Frontend (Browser)"]
    node_html["Showroom Page — index.html"]
    node_i18n["Translations & Fallback Data — js/translations.js"]
    node_main["Catalog & 3D Showroom — js/main.js"]
    node_postfx["AgX Bloom & Studio Dome — js/showroom-postfx.js"]
    node_vendor["Vendor Libraries — js/vendor/ (Three.js, Lucide)"]
    node_admin["Admin Panel — js/admin-panel.js"]
  end

  subgraph group_backend["Backend (FastAPI + Python)"]
    node_server["Web Server & Static Mounts — server.py"]
    node_api["Public & Admin Routers — backend/api.py"]
    node_db["Database Layer — backend/db.py"]
    node_sec["Auth, Scrypt & Lockout — backend/security.py"]
    node_mail["Email Delivery — backend/mailer.py"]
    node_trans["AI Translation — backend/translate.py"]
    node_cfg["Configuration — backend/config.py"]
    node_cli["Management CLI — manage.py"]
  end

  subgraph group_storage["Persistence & Static Assets"]
    node_sqlite[("SQLite DB — data/app.db")]
    node_uploads[("Uploaded Media — uploads/")]
    node_assets["Static Assets — OPTIMIZED/, assets/, css/"]
    node_seed["Catalog Seed — backend/seed_products.json"]
    node_env["Config & Secret — .env, data/secret.key"]
  end

  subgraph group_external["External Integrations"]
    node_smtp{{"Email API / SMTP (Resend, Brevo, Gmail)"}}
    node_gemini{{"Google Gemini API"}}
  end

  %% Browser & HTTP Entry
  actor_visitor -->|"opens site"| node_server
  actor_admin -->|"opens Help panel"| node_admin
  node_server -->|"serves HTML & static mounts"| node_html
  node_server -->|"serves /css, /js, /assets, /OPTIMIZED"| node_assets
  node_server -->|"serves /uploads"| node_uploads

  %% Frontend Wiring
  node_html -.->|"loads"| node_i18n
  node_html -.->|"loads"| node_postfx
  node_html -.->|"loads"| node_vendor
  node_html -.->|"loads"| node_main
  node_html -.->|"loads & triggers #adminHelpBtn"| node_admin
  node_main -->|"reads window.YAGTY_DATA"| node_i18n
  node_main -->|"renders HDR bloom & env"| node_postfx
  node_main -->|"uses Three.js & Lucide"| node_vendor
  node_main -->|"loads .glb models & studio images"| node_assets
  node_main -->|"GET /api/catalog & /api/settings"| node_server
  node_admin -->|"calls /api/admin/*"| node_server
  node_admin <-->|"syncs via window.YAGTY_APP & events"| node_main

  %% Backend Routing & Services
  node_server -->|"registers routers"| node_api
  node_server -->|"initializes DB & ensures upload dirs"| node_db
  node_server -->|"reads runtime settings"| node_cfg
  node_server -.->|"checks AI status at startup"| node_trans

  node_api -->|"reads/writes catalog, settings, users, audit"| node_db
  node_api -->|"verifies sessions, scrypt, lockouts"| node_sec
  node_api -->|"sends 2FA & device approval codes"| node_mail
  node_api -->|"translates TM -> RU/EN"| node_trans
  node_api -->|"reads limits & cookie settings"| node_cfg
  node_api -->|"saves & cleans orphan media"| node_uploads

  node_db -->|"queries & migrations"| node_sqlite
  node_db -->|"seeds initial catalog"| node_seed
  node_db -->|"reads DATA_DIR & bootstrap env"| node_cfg
  node_db -->|"hashes env-bootstrapped director"| node_sec

  node_sec -->|"checks sessions, devices, throttle"| node_sqlite
  node_sec -->|"reads SECRET_KEY & TTLs"| node_cfg

  node_mail -->|"sends verification emails"| node_smtp
  node_mail -->|"reads SMTP config"| node_cfg

  node_trans -->|"requests JSON translations"| node_gemini
  node_trans -->|"reads GEMINI_API_KEY & model"| node_cfg

  node_cfg -->|"loads env & writes secret.key"| node_env

  %% CLI Administration
  actor_cli -->|"runs commands"| node_cli
  node_cli -->|"manages users, slots, seed"| node_db
  node_cli -->|"hashes passwords & reads bound devices"| node_sec
  node_cli -->|"runs test-mail"| node_mail
  node_cli -->|"reads settings"| node_cfg
  node_cli -.->|"checks AI status"| node_trans
```

---

## Key Features

- **Interactive 3D Showroom**: Three.js viewer (`js/main.js` + `js/showroom-postfx.js`) with AgX tone mapping, Karis-averaged bloom, 3000K / Dual / 6000K lighting modes, and optimized `.glb` chandelier models (`OPTIMIZED/`).
- **Multilingual Storefront (`TM` / `RU` / `EN`)**: Dynamic language switching backed by `js/translations.js`, inline FAQ translations in `index.html`, and live site settings from `/api/settings`.
- **Room Calculator & Shortlist**: Calculates recommended chandelier diameter and drop height from room dimensions and formats a localized WhatsApp inquiry bundle.
- **Device-Locked Admin Panel (`1 Director + 3 Admin Slots`)**:
  - Hidden behind the footer `Help` trigger (`js/admin-panel.js`).
  - Director account is created/reset via `manage.py` CLI (or first-boot `DIRECTOR_*` env vars) and locked to one browser device via 6-digit Gmail 2FA.
  - Up to 3 Admin slots with live Director approval/rejection, freeze, and instant termination.
  - Product CRUD, stock toggle, media uploads (`image`, `model`, `video`, `poster`) with magic-byte validation and automatic orphan-file cleanup, optional Gemini AI translation, and audit log.

---

## Quick Start

```bash
pip install -r requirements.txt
cp .env.example .env          # configure SMTP / GEMINI_API_KEY as needed
python manage.py create-director
python server.py
```

Open `http://127.0.0.1:8000` (health check at `/api/health`).

---

## Project Layout

```text
.
├── server.py                  # FastAPI entry point, static mounts, security/cache headers
├── manage.py                  # CLI for Director creation, device resets, slot & SMTP tools
├── index.html                 # Showroom SPA markup, seasonal canvas, FAQ i18n
├── backend/
│   ├── api.py                 # Public (/api/*) and Admin (/api/admin/*) routers
│   ├── config.py              # Environment / .env loader, limits, STORAGE_DIR paths
│   ├── db.py                  # SQLite schema, migrations, seeding, audit helper
│   ├── mailer.py              # Resend/Brevo HTTPS API & SMTP 2FA / device approval mailer
│   ├── security.py            # scrypt hashing, session/device tokens, brute-force throttle
│   ├── translate.py           # Optional Google Gemini TM -> RU/EN translator
│   └── seed_products.json     # Default catalog seeded on first boot
├── js/
│   ├── translations.js        # TM/RU/EN UI copy, category labels, fallback catalog
│   ├── main.js                # Catalog, calculator, shortlist, 3D showroom, window.YAGTY_APP
│   ├── showroom-postfx.js     # WebGL2 HDR bloom & procedural studio reflection dome
│   ├── admin-panel.js         # Admin & Director management UI
│   └── vendor/                # Three.js, OrbitControls, GLTFLoader, RoomEnvironment, Lucide
├── css/                       # style.css, admin-panel.css
├── OPTIMIZED/                 # Optimized .glb (and .glb.js offline fallback) 3D models
├── assets/                    # Studio product photography & showroom video
├── Procfile                   # Cloud start command (Render / Railway)
├── requirements.txt           # Python dependencies
└── KURULUM.md                 # Detailed Turkish setup, VPS, and cloud operations guide
```
