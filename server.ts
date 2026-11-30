import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

interface CachedDurationEntry {
  expiresAt: number;
  payload: {
    supported: true;
    videoId: string;
    durationSeconds: number | null;
    durationMinutes: number | null;
    isLive: boolean;
    reason?: 'live' | 'unavailable';
  };
}

const durationCache = new Map<string, CachedDurationEntry>();

function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let candidate: string | null = null;
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    candidate = segments[0] || null;
  } else {
    const queryId = parsed.searchParams.get('v');
    if (queryId) {
      candidate = queryId;
    } else {
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        (segments[0] === 'shorts' ||
          segments[0] === 'embed' ||
          segments[0] === 'live' ||
          segments[0] === 'v')
      ) {
        candidate = segments[1];
      }
    }
  }

  if (!candidate || !YOUTUBE_ID_REGEX.test(candidate)) {
    return null;
  }

  return candidate;
}

function parseIso8601DurationSeconds(iso: string): number | null {
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const mins = match[2] ? Number(match[2]) : 0;
  const secs = match[3] ? Number(match[3]) : 0;
  const total = hours * 3600 + mins * 60 + secs;
  return Number.isFinite(total) && total > 0 ? total : null;
}

function extractDurationFromWatchHtml(html: string): {
  durationSeconds: number | null;
  isLive: boolean;
} {
  const isLiveNow =
    /"isLiveNow"\s*:\s*true/i.test(html) ||
    (/"isLive"\s*:\s*true/i.test(html) && /"lengthSeconds"\s*:\s*"0"/i.test(html));

  if (isLiveNow) {
    return { durationSeconds: null, isLive: true };
  }

  // Prefer explicit lengthSeconds from YouTube player JSON
  const lengthMatch = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
  if (lengthMatch) {
    const secs = Number(lengthMatch[1]);
    if (Number.isFinite(secs) && secs > 0 && secs < 604800) {
      return { durationSeconds: secs, isLive: false };
    }
  }

  // Fallback to approxDurationMs in streaming formats
  const approxMatch = html.match(/"approxDurationMs"\s*:\s*"(\d+)"/);
  if (approxMatch) {
    const ms = Number(approxMatch[1]);
    if (Number.isFinite(ms) && ms > 0) {
      const secs = Math.round(ms / 1000);
      if (secs > 0 && secs < 604800) {
        return { durationSeconds: secs, isLive: false };
      }
    }
  }

  // Fallback to schema.org meta itemprop="duration"
  const metaMatch = html.match(/<meta\s+itemprop=["']duration["']\s+content=["'](PT[^"']+)["']/i);
  if (metaMatch) {
    const secs = parseIso8601DurationSeconds(metaMatch[1]);
    if (secs !== null && secs > 0 && secs < 604800) {
      return { durationSeconds: secs, isLive: false };
    }
  }

  return { durationSeconds: null, isLive: false };
}

async function fetchYouTubeDurationMetadata(videoId: string): Promise<{
  durationSeconds: number | null;
  isLive: boolean;
}> {
  // Primary: canonical YouTube watch page (strictly constructed from validated 11-char videoId)
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
  try {
    const res = await fetch(watchUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.en+FX+667',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const html = await res.text();
      const parsed = extractDurationFromWatchHtml(html);
      if (parsed.isLive || parsed.durationSeconds !== null) {
        return parsed;
      }
    }
  } catch {
    // Fall through to player endpoint
  }

  // Secondary fallback: YouTube player metadata endpoint
  try {
    const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'com.google.android.youtube/19.09.37 (Linux; U; Android 11) gzip',
      },
      body: JSON.stringify({
        videoId,
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: '19.09.37',
            androidSdkVersion: 30,
            hl: 'en',
            gl: 'US',
          },
        },
      }),
      signal: AbortSignal.timeout(6000),
    });

    if (playerRes.ok) {
      const json = (await playerRes.json()) as {
        videoDetails?: { lengthSeconds?: string; isLive?: boolean; isLiveContent?: boolean };
      };
      const details = json?.videoDetails;
      if (details) {
        if (details.isLive && (!details.lengthSeconds || details.lengthSeconds === '0')) {
          return { durationSeconds: null, isLive: true };
        }
        const secs = details.lengthSeconds ? Number(details.lengthSeconds) : 0;
        if (Number.isFinite(secs) && secs > 0 && secs < 604800) {
          return { durationSeconds: secs, isLive: false };
        }
      }
    }
  } catch {
    // Return unavailable below
  }

  return { durationSeconds: null, isLive: false };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.get('/api/video-duration', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const forceRefresh = req.query.refresh === '1';

    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Please provide a valid URL.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Please provide a valid URL.' });
      return;
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      res.status(400).json({ error: 'Only HTTP/HTTPS URLs are supported.' });
      return;
    }

    const videoId = extractYouTubeVideoId(rawUrl);
    if (!videoId) {
      res.json({
        supported: false,
        reason: 'non-youtube',
        durationSeconds: null,
        durationMinutes: null,
      });
      return;
    }

    const cached = !forceRefresh ? durationCache.get(videoId) : undefined;
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    const { durationSeconds, isLive } = await fetchYouTubeDurationMetadata(videoId);
    const durationMinutes =
      durationSeconds !== null ? Math.max(1, Math.round(durationSeconds / 60)) : null;

    const payload: CachedDurationEntry['payload'] = {
      supported: true,
      videoId,
      durationSeconds,
      durationMinutes,
      isLive,
      ...(isLive ? { reason: 'live' as const } : durationMinutes === null ? { reason: 'unavailable' as const } : {}),
    };

    if (durationMinutes !== null || isLive) {
      if (durationCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = durationCache.keys().next().value;
        if (oldestKey) durationCache.delete(oldestKey);
      }
      durationCache.set(videoId, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        payload,
      });
    }

    res.json(payload);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
