# 🎮 Aternos Bedrock 24/7 AFK Bot (NetherNet)

Minecraft **Bedrock Edition** (Aternos) server-ah 24/7 online-la veikkira AFK bot.
Idhu [bedrock-protocol](https://github.com/PrismarineJS/bedrock-protocol) + [nethernet](https://github.com/PrismarineJS/node-nethernet) use pannudhu.

> **Minecraft 26.60+ update:** RakNet remove aagiduchu; Aternos servers ippo **NetherNet** (WebRTC over HTTP signalling) use pannudhu. Adhaala indha bot **HTTP signalling** (`https://<server>:19132`) vazhiya connect aagum. Old RakNet-only bots (`Ping timed out`) work aagadhu.

Render.com free tier-la kooda run aagum — native build thevai illa (NetherNet WebRTC-ku pure JS `werift` use pannirukom). Status dashboard + self-ping keep-alive ellam inbuilt.

> **Note:** Indha bot server-ah **start panna mudiyadhu**. Aternos-la server start aana piragu dhaan bot join aagum. Aternos rules-padi AFK bot vechi server-ah artificially online-la veikkuradhu ToS violation aagalaam — unga risk.

---

## ⚙️ Settings (`settings.json`)

| Field | Meaning |
|---|---|
| `bot-account.username` | Bot-oda in-game name (Bedrock-la max 16 chars) |
| `bot-account.offline` | `true` = cracked/offline-mode server (no login needed). `false` = premium/online-mode (Microsoft/Xbox login needed) |
| `server.ip` | Aternos address (e.g. `mylife8899.aternos.me`) |
| `server.port` | Aternos port (Bedrock default `19132`) |
| `server.transport` | `"nethernet"` (26.60+ servers-ku idhu dhaan) |
| `server.signalling` | `"http"` = NetherNet HTTP signalling (Aternos/BDS 26.60+) |
| `server.signallingUrl` | HTTP signalling origin. Aternos-ku `https://<server>:19132` (TLS mandatory) |
| `server.version` | `"auto"` = server-oda protocol-ah ping panni compatible version select pannum. Illa `"1.26.70"` madhiri manual-ah set pannalam |
| `utils.auto-reconnect` | Connection poona automatic-ah reconnect aagum |
| `utils.anti-afk.interval` | Evlo ms-ku oru thadava arm swing + look-around (default 10000) |
| `utils.auto-auth` | Server-la `/login` plugin irundha password podanum (`enabled: true`, `password: "..."`) |
| `utils.chat-messages` | Bot periodic-ah chat panna. Default **off** (spam kick risk) |
| `discord.webhookUrl` | Status-ah Discord-ku anupalaam (optional) |

Env variables (Render-ku useful): `SERVER_HOST`, `SERVER_PORT`, `SERVER_VERSION`, `SERVER_TRANSPORT`, `SERVER_SIGNALLING`, `SERVER_SIGNALLING_URL`, `BOT_USERNAME`, `BOT_OFFLINE`, `BOT_AUTH_PASSWORD`, `PORT`.

> `server.signallingUrl` kudukkala na, domain-ku `https://<host>:<port>`, IP/localhost-ku `http://<host>:<port>` automatic-ah use aagum. Aternos HTTP-ku 308 redirect anuppudhu, so HTTPS dhaan venum.

---

## 💻 Local-la run panna

```bash
# Node.js 22+ venum (Node 24 recommended)
npm install
npm start
```

Browser-la `http://localhost:5000` open pannunga — status dashboard varum.

---

## 📁 Vendored packages (`vendor/`)

| Folder | Enna |
|---|---|
| `vendor/bedrock-protocol` | 3.62.0 + NetherNet HTTP signalling patch (PR #831) |
| `vendor/nethernet` | 1.1.2 + HTTP signalling support |
| `vendor/prismarine-xbox-services` | Offline stub (Xbox world sessions indha bot-ku thevai illa) |

Ivai repo-la commit pannanum, illa na Render-la `npm install` fail aagum. `npm install` pothu `file:vendor/...` dependencies link aagum.

---

## ☁️ Render.com-la 24/7 free hosting

1. Indha folder-ah unga GitHub repo-ku push pannunga (`vendor/` include pannunga).
2. Render → **New → Web Service** → GitHub repo select pannunga.
3. Settings:
   - **Runtime:** Node
   - **Build Command:** `npm install` (`.npmrc`-la `ignore-scripts=true` already irukku, so native build problem varaadhu)
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Environment variables (optional but recommended):
   - `SERVER_HOST` = `mylife8899.aternos.me`
   - `SERVER_PORT` = `19132`
   - `SERVER_SIGNALLING_URL` = `https://mylife8899.aternos.me:19132`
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

- **`Unsupported server version`** → `settings.json`-la `server.version`-ah `"auto"` vainga (supported version-ah ping-la irundhu select pannum).
- **`The operation was aborted due to timeout` (ping)** → Server offline/sleeping-la irukku; online aana piragu bot automatic-ah join aagum.
- **`connecterror:9` / `InactivityTimeout`** → Oru transient WebRTC negotiation failure; bot automatic-ah reconnect aagum.
- **Bot join aagala** → Aternos dashboard-la server **Online**-la irukkanum; address + port correct-ah check pannunga. Aternos panel-la `dynip` vera-madhiri irundhalum `mylife8899.aternos.me:19132` constant-ah work aagum.
- **Kick aagudhu** → `utils.chat-messages.enabled` false-ah vainga; server-la AFK kick plugin irundha server settings-ah paarunga.
- **`Missing/placeholder values`** → `settings.json` fill pannunga illa env vars set pannunga.

---

## Credits

- Original AFK bot idea: DbGaming / mc688-a/afk-bot-aternos (Java Edition version)
- Rewritten for Bedrock Edition using [bedrock-protocol](https://github.com/PrismarineJS/bedrock-protocol) + [nethernet](https://github.com/PrismarineJS/node-nethernet) (NetherNet HTTP signalling).
- License: MIT
