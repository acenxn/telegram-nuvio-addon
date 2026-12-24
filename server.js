#!/usr/bin/env node

/**
 * Standalone Private Telegram Channel Addon for Nuvio / Stremio.
 *
 * Streams movies, series, and anime directly from your private Telegram channel(s)
 * with HTTP 206 Range seeking, filename + caption parsing, and optional TG_SECRET
 * URL protection.
 */

"use strict";

const http = require("http");
const { createTelegramChannel } = require("./lib/telegram-channel");

const PORT = Number(process.env.PORT) || 7000;
const TMDB_KEY = process.env.TMDB_API_KEY || "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const TMDB_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const tgChannel = createTelegramChannel();

const ADDON_MANIFEST = {
  id: "org.acenxn.telegramnuvio.private",
  version: "1.0.0",
  name: "Telegram Private Addon",
  description: "Private Telegram channel streams (movies, series & anime) with HTTP 206 seeking.",
  logo: "https://telegram.org/img/t_logo.png",
  resources: ["stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt", "tmdb:"],
  catalogs: [],
};

// ── Simple bounded TTL cache for TMDB lookups ────────────────────────────────

const tmdbCache = new Map();

function tmdbCacheGet(key) {
  const hit = tmdbCache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiresAt) {
    tmdbCache.delete(key);
    return undefined;
  }
  return hit.value;
}

function tmdbCacheSet(key, value) {
  if (tmdbCache.has(key)) tmdbCache.delete(key);
  tmdbCache.set(key, { value, expiresAt: Date.now() + TMDB_CACHE_TTL_MS });
  while (tmdbCache.size > 2000) {
    tmdbCache.delete(tmdbCache.keys().next().value);
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

async function resolveTmdbMeta(rawId, mediaType) {
  const cacheKey = `${mediaType}:${rawId}`;
  const cached = tmdbCacheGet(cacheKey);
  if (cached !== undefined) return cached;

  let tmdbId = null;
  if (/^tmdb:\d+$/i.test(rawId)) tmdbId = rawId.split(":")[1];
  else if (/^\d+$/.test(rawId)) tmdbId = rawId;

  if (!tmdbId && /^tt\d+$/i.test(rawId)) {
    for (const host of TMDB_HOSTS) {
      try {
        const res = await withTimeout(
          fetch(`${host}/find/${encodeURIComponent(rawId)}?api_key=${TMDB_KEY}&external_source=imdb_id`, {
            headers: { "User-Agent": UA },
          }),
          5000
        );
        if (!res.ok) continue;
        const data = await res.json();
        const list = mediaType === "tv"
          ? [...(data.tv_results || []), ...(data.movie_results || [])]
          : [...(data.movie_results || []), ...(data.tv_results || [])];
        const hit = list[0];
        if (hit && hit.id) {
          const meta = {
            id: String(hit.id),
            titles: [hit.title || hit.name, hit.original_title || hit.original_name].filter(Boolean),
            year: parseInt(((hit.release_date || hit.first_air_date || "").slice(0, 4)), 10) || null,
          };
          tmdbCacheSet(cacheKey, meta);
          return meta;
        }
        tmdbCacheSet(cacheKey, null);
        return null;
      } catch (_) {}
    }
    return null;
  }

  if (!tmdbId) return null;

  const ep = mediaType === "tv" ? "tv" : "movie";
  for (const host of TMDB_HOSTS) {
    try {
      const res = await withTimeout(
        fetch(`${host}/${ep}/${tmdbId}?api_key=${TMDB_KEY}`, { headers: { "User-Agent": UA } }),
        5000
      );
      if (!res.ok) continue;
      const d = await res.json();
      const meta = {
        id: tmdbId,
        titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
        year: parseInt(((d.release_date || d.first_air_date || "").slice(0, 4)), 10) || null,
      };
      tmdbCacheSet(cacheKey, meta);
      return meta;
    } catch (_) {}
  }
  return null;
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────

function sendJson(res, status, obj, cacheControl = "no-store") {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": cacheControl,
  });
  res.end(JSON.stringify(obj));
}

function requestBaseUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || `localhost:${PORT}`;
  const proto = req.headers["x-forwarded-proto"] || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

function landingHtml(req) {
  const st = tgChannel.status();
  const base = requestBaseUrl(req);
  const manifestHint = st.privateUrlProtected
    ? `${base}/&lt;YOUR_TG_SECRET&gt;/manifest.json`
    : `${base}/manifest.json`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Telegram Nuvio Addon</title>
<style>
  body { font-family: system-ui, sans-serif; background: #0f1115; color: #e8ecf1; max-width: 680px; margin: 48px auto; padding: 0 20px; line-height: 1.5; }
  code, pre { background: #1a1f29; padding: 10px 14px; border-radius: 8px; display: block; overflow-x: auto; color: #8be9fd; }
  .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 13px; background: ${st.enabled ? "#14532d" : "#7c2d12"}; color: #fff; }
</style>
</head>
<body>
  <h1>Telegram Private Addon <small>v${ADDON_MANIFEST.version}</small></h1>
  <p><span class="badge">${st.enabled ? `Connected · ${st.indexedFiles} video(s) indexed` : "Not configured — set TG_* env vars"}</span></p>
  <p>Paste this URL into <strong>Nuvio → Settings → Addons → Add Addon</strong> (or Stremio):</p>
  <pre>${manifestHint}</pre>
  <p style="margin-top:24px;color:#94a3b8;font-size:13px;">
    Channels: ${st.channels} · Private URL protection: ${st.privateUrlProtected ? "ON" : "OFF"} · <a href="/health" style="color:#8be9fd">/health</a>
  </p>
</body>
</html>`;
}

// ── HTTP Server ──────────────────────────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range");

  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, "http://localhost");
  } catch (_) {
    return sendJson(res, 400, { error: "Bad request" });
  }
  let pathname;
  try {
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch (_) {
    return sendJson(res, 400, { error: "Bad request" });
  }

  // Signed Telegram video stream endpoint (HTTP 206 Range seeking)
  const tgStreamMatch = pathname.match(/^\/tg\/stream\/([^/]+)\/(\d+)\/[^/]+$/);
  if (tgStreamMatch && (req.method === "GET" || req.method === "HEAD")) {
    return tgChannel.handleStreamRequest(
      req,
      res,
      tgStreamMatch[1],
      tgStreamMatch[2],
      parsedUrl.searchParams.get("sig")
    );
  }

  // Manual channel re-index endpoint
  if (pathname === "/tg/reindex" && (req.method === "GET" || req.method === "POST")) {
    if (!tgChannel.enabled) return sendJson(res, 404, { error: "Telegram not configured" });
    if (tgChannel.secret && parsedUrl.searchParams.get("key") !== tgChannel.secret) {
      return sendJson(res, 403, { error: "Forbidden" });
    }
    const result = await tgChannel.reindex();
    return sendJson(res, 200, result);
  }

  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }

  if (pathname === "/" || pathname === "/configure") {
    const html = landingHtml(req);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(req.method === "HEAD" ? undefined : html);
  }

  if (pathname === "/health") {
    return sendJson(res, 200, {
      ok: true,
      version: ADDON_MANIFEST.version,
      telegram: tgChannel.status(),
      tmdbCache: tmdbCache.size,
      uptimeSec: Math.floor(process.uptime()),
    });
  }

  // Require /<TG_SECRET>/ prefix for manifest and streams whenever TG_SECRET is set
  let authorized = !tgChannel.secret;
  if (tgChannel.secret && pathname.startsWith(`/${tgChannel.secret}/`)) {
    authorized = true;
    pathname = pathname.slice(tgChannel.secret.length + 1);
  }

  if (pathname === "/manifest.json") {
    if (!authorized) return sendJson(res, 403, { error: "Private addon: include /<TG_SECRET>/manifest.json" });
    return sendJson(res, 200, ADDON_MANIFEST, "private, max-age=300");
  }

  const streamMatch = pathname.match(/^\/stream\/(movie|series)\/(.+)\.json$/);
  if (streamMatch) {
    if (!authorized) return sendJson(res, 403, { streams: [] });
    if (!tgChannel.enabled) return sendJson(res, 200, { streams: [] });

    const mediaType = streamMatch[1] === "series" ? "tv" : "movie";
    const parts = streamMatch[2].split(":");
    let baseId = parts[0];
    let season;
    let episode;

    if (baseId.toLowerCase() === "tmdb" && parts.length >= 2) {
      baseId = `tmdb:${parts[1]}`;
      if (mediaType === "tv") {
        season = Number(parts[2]) || 1;
        episode = Number(parts[3]) || 1;
      }
    } else if (mediaType === "tv") {
      season = Number(parts[1]) || 1;
      episode = Number(parts[2]) || 1;
    }

    const t0 = Date.now();
    const tmdbMeta = await resolveTmdbMeta(baseId, mediaType);
    if (!tmdbMeta || !tmdbMeta.titles.length) {
      return sendJson(res, 200, { streams: [] });
    }

    const streams = tgChannel.findStreams({
      titles: tmdbMeta.titles,
      year: tmdbMeta.year,
      mediaType,
      season,
      episode,
      baseUrl: requestBaseUrl(req),
    });

    console.log(`[tg-stream] ${streamMatch[1]}/${streamMatch[2]} (${tmdbMeta.titles[0]}) -> ${streams.length} stream(s) in ${Date.now() - t0}ms`);
    return sendJson(res, 200, { streams }, "private, max-age=60");
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Telegram Private Addon v${ADDON_MANIFEST.version} listening on http://0.0.0.0:${PORT}`);
  if (tgChannel.enabled) {
    tgChannel.init().catch((err) => console.error("[tg] Startup failed:", err.message));
  } else {
    console.log("[tg] Not configured yet. Set TG_API_ID, TG_API_HASH, TG_CHANNEL_ID, and TG_BOT_TOKEN (or TG_SESSION).");
  }
});
