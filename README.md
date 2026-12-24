# Telegram Nuvio Addon

Stream movies, series, and anime directly from your **private Telegram channel(s)** in **Nuvio** or **Stremio**.

- Supports files up to **2 GB** (or **4 GB** with Telegram Premium) via MTProto (GramJS)
- **HTTP 206 Range seeking** (instant scrub/resume)
- Matches **both filenames and captions** (movies, TV series `S01E01`, and anime)
- **Private URL protection** (`/<TG_SECRET>/manifest.json`) + HMAC-signed stream links

---

## Setup Guide (Render Free Tier)

### 1. Get Telegram API ID & Hash
1. Log in at https://my.telegram.org → **API development tools**
2. Create an app and copy **`api_id`** and **`api_hash`**

### 2. Create a Bot & Add to Channel
1. Message **@BotFather** → `/newbot` → copy the **Bot Token**
2. Add your bot as an **Administrator** to your private Telegram channel

### 3. Get Your Channel ID
- Forward a message from your channel to **@userinfobot** or **@RawDataBot**
- Copy the ID starting with **`-100`** (e.g. `-1001234567890`)
- Multiple channels can be comma-separated: `-1001111111111,-1002222222222`

### 4. Deploy on Render
1. Go to https://dashboard.render.com → **New +** → **Web Service**
2. Connect this repository (`acenxn/telegram-nuvio-addon`)
3. Set:
   - **Region**: Singapore
   - **Build Command**: `npm install`
   - **Start Command**: `node server.js`
   - **Instance Type**: Free
4. Under **Environment**, add:

| Key | Value |
|---|---|
| `TG_API_ID` | Your numeric `api_id` |
| `TG_API_HASH` | Your `api_hash` |
| `TG_BOT_TOKEN` | Your bot token from @BotFather |
| `TG_CHANNEL_ID` | Your `-100...` channel ID(s) |
| `TG_SECRET` | Any private password (e.g. `mysecret2026`) |

5. Deploy, then verify at `https://<your-app>.onrender.com/health`

### 5. Install in Nuvio / Stremio
Paste your **private** manifest URL into **Nuvio → Settings → Addons → Add Addon**:

```
https://<your-app>.onrender.com/<YOUR_TG_SECRET>/manifest.json
```

### Refresh After Uploading New Files
Visit in your browser:

```
https://<your-app>.onrender.com/tg/reindex?key=<YOUR_TG_SECRET>
```

> **Tip:** To keep Render Free Tier awake, set up a free ping to `https://<your-app>.onrender.com/health` every 10 minutes using [cron-job.org](https://cron-job.org) or [UptimeRobot](https://uptimerobot.com).
