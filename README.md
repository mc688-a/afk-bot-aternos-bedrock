# 🎮 Aternos Bedrock 24/7 AFK Bot

Minecraft **Bedrock Edition** (Aternos) server-ah 24/7 online-la veikkira AFK bot.
Idhu [bedrock-protocol](https://github.com/PrismarineJS/bedrock-protocol) (pure JS RakNet) use pannudhu, so Render.com free tier-la kooda run aagum. Oru status dashboard + self-ping keep-alive ellam inbuilt.

> **Note:** Indha bot server-ah **start panna mudiyadhu**. Aternos-la server start aana piragu dhaan bot join aagum. Aternos rules-padi AFK bot vechi server-ah artificially online-la veikkuradhu ToS violation aagalaam — unga risk.

---

## ⚙️ Settings (`settings.json`)

| Field | Meaning |
|---|---|
| `bot-account.username` | Bot-oda in-game name (Bedrock-la max 16 chars) |
| `bot-account.offline` | `true` = cracked/offline-mode server (no login needed). `false` = premium/online-mode (Microsoft/Xbox login needed) |
| `server.ip` | Aternos address (e.g. `mylife8899.aternos.me`) |
| `server.port` | Aternos port (Bedrock default `19132`) |
| `server.version` | `"auto"` = server-ah ping panni version detect pannum. Illa `"1.26.70"` madhiri manual-ah set pannalam |
| `utils.auto-reconnect` | Connection poona automatic-ah reconnect aagum |
| `utils.anti-afk.interval` | Evlo ms-ku oru thadava arm swing + look-around (default 10000) |
| `utils.auto-auth` | Server-la `/login` plugin irundha password podanum (`enabled: true`, `password: "..."`) |
| `utils.chat-messages` | Bot periodic-ah chat panna. Default **off** (spam kick risk) |
| `discord.webhookUrl` | Status-ah Discord-ku anupalaam (optional) |

Env variables (Render-ku useful): `SERVER_HOST`, `SERVER_PORT`, `SERVER_VERSION`, `BOT_USERNAME`, `BOT_OFFLINE`, `BOT_AUTH_PASSWORD`, `PORT`.

---

## 💻 Local-la run panna

```bash
# Node.js 18+ venum
npm install
npm start
```

Browser-la `http://localhost:5000` open pannunga — status dashboard varum.

---

## ☁️ Render.com-la 24/7 free hosting

1. Indha folder-ah unga GitHub repo-ku push pannunga.
2. Render → **New → Web Service** → GitHub repo select pannunga.
3. Settings:
   - **Runtime:** Node
   - **Build Command:** `npm install` (`.npmrc`-la `ignore-scripts=true` already irukku, so native build problem varaadhu)
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Environment variables (optional but recommended):
   - `SERVER_HOST` = `mylife8899.aternos.me`
   - `SERVER_PORT` = `19132`
   - `BOT_USERNAME` = `AFKBot24x7`
   - `BOT_OFFLINE` = `true`
5. Deploy pannunga. Render `RENDER_EXTERNAL_URL`-ah automatic-ah set pannum; bot every 5 min thanna ping panni free instance sleep aagama paathukkum.
6. Render URL-ah open panna live status dashboard paakalaam.

> Render free plan-la 750 hours/month free. Oru service mattum run panna 24/7 fit aagum.

---

## 🔐 Premium (online-mode) server-na

`bot-account.offline`-ah `false` aakunga. Bot console-la Microsoft device-code login link + code print pannum. Andha link-ah browser-la open panni code enter panni Microsoft account-oda login pannunga. Login cache `auth-cache/` folder-la save aagum.

---

## 🩺 Troubleshooting

- **`Unsupported server version`** → `settings.json`-la `server.version`-ah supported list-la irukkira version-ah set pannunga (console-la list print aagum).
- **Bot join aagala** → Aternos dashboard-la server **Online**-la irukkanum; address + port correct-ah check pannunga.
- **Kick aagudhu** → `utils.chat-messages.enabled` false-ah vainga; server-la AFK kick plugin irundha server settings-ah paarunga.
- **`Missing/placeholder values`** → `settings.json` fill pannunga illa env vars set pannunga.

---

## Credits

- Original AFK bot idea: DbGaming / mc688-a/afk-bot-aternos (Java Edition version)
- Rewritten for Bedrock Edition using [bedrock-protocol](https://github.com/PrismarineJS/bedrock-protocol) + jsp-raknet.
- License: MIT
