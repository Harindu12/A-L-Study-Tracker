import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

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

function parseColonDurationSeconds(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}(?::\d{2}){1,2}$/.test(trimmed)) return null;
  const parts = trimmed.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  let total = 0;
  if (parts.length === 2) {
    total = parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    total = parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return total > 0 && total < 604800 ? total : null;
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

function extractDurationFromSearchHtml(
  html: string,
  targetVideoId: string
): { durationSeconds: number | null; isLive: boolean } {
  const marker = 'var ytInitialData = ';
  const startIdx = html.indexOf(marker);
  if (startIdx < 0) return { durationSeconds: null, isLive: false };
  const endIdx = html.indexOf(';</script>', startIdx);
  if (endIdx < 0) return { durationSeconds: null, isLive: false };

  let data: unknown;
  try {
    data = JSON.parse(html.slice(startIdx + marker.length, endIdx));
  } catch {
    return { durationSeconds: null, isLive: false };
  }

  let resolved: { durationSeconds: number | null; isLive: boolean } | null = null;

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || resolved) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const rec = node as Record<string, unknown>;
    if (rec.videoId === targetVideoId) {
      const overlays = Array.isArray(rec.thumbnailOverlays) ? rec.thumbnailOverlays : [];
      for (const overlay of overlays) {
        const statusRenderer = (overlay as Record<string, unknown>)?.thumbnailOverlayTimeStatusRenderer as
          | Record<string, unknown>
          | undefined;
        if (statusRenderer) {
          if (statusRenderer.style === 'LIVE') {
            resolved = { durationSeconds: null, isLive: true };
            return;
          }
          const overlayText = (statusRenderer.text as Record<string, unknown> | undefined)?.simpleText;
          if (typeof overlayText === 'string') {
            const secs = parseColonDurationSeconds(overlayText);
            if (secs !== null) {
              resolved = { durationSeconds: secs, isLive: false };
              return;
            }
          }
        }
      }

      const lengthSimple = (rec.lengthText as Record<string, unknown> | undefined)?.simpleText;
      if (typeof lengthSimple === 'string') {
        const secs = parseColonDurationSeconds(lengthSimple);
        if (secs !== null) {
          resolved = { durationSeconds: secs, isLive: false };
          return;
        }
      }
    }

    for (const val of Object.values(rec)) {
      walk(val);
    }
  };

  walk(data);
  return resolved || { durationSeconds: null, isLive: false };
}

async function fetchYouTubeDurationMetadata(videoId: string): Promise<{
  durationSeconds: number | null;
  isLive: boolean;
}> {
  // Optional fast path when a server-side YOUTUBE_API_KEY is configured
  const ytApiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (ytApiKey) {
    try {
      const apiRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${encodeURIComponent(
          videoId
        )}&key=${encodeURIComponent(ytApiKey)}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (apiRes.ok) {
        const json = (await apiRes.json()) as {
          items?: Array<{
            contentDetails?: { duration?: string };
            snippet?: { liveBroadcastContent?: string };
          }>;
        };
        const item = json.items?.[0];
        if (item) {
          if (item.snippet?.liveBroadcastContent === 'live') {
            return { durationSeconds: null, isLive: true };
          }
          const iso = item.contentDetails?.duration;
          if (iso) {
            const secs = parseIso8601DurationSeconds(iso);
            if (secs !== null && secs > 0 && secs < 604800) {
              return { durationSeconds: secs, isLive: false };
            }
          }
        }
      }
    } catch {
      // Fall through to public metadata lookup
    }
  }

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
    // Fall through to search/player fallbacks
  }

  // Secondary fallback: YouTube search index (resilient when watch pages ask for sign-in on cloud IPs)
  for (const searchQuery of [videoId, `"${videoId}"`]) {
    try {
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}&hl=en`;
      const searchRes = await fetch(searchUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: 'SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.en+FX+667',
        },
        signal: AbortSignal.timeout(7000),
      });

      if (searchRes.ok) {
        const searchHtml = await searchRes.text();
        const parsed = extractDurationFromSearchHtml(searchHtml, videoId);
        if (parsed.isLive || parsed.durationSeconds !== null) {
          return parsed;
        }
      }
    } catch {
      // Try next query or player endpoint
    }
  }

  // Tertiary fallback: YouTube player metadata endpoint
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

type StudySheetSourceMode = 'video' | 'captions' | 'notes' | 'topic' | 'unavailable';

interface PartImageAttachment {
  mimeType: string;
  data: string;
}

interface AnalyzePartInput {
  id: string;
  name: string;
  title?: string;
  videoLink?: string;
  userContext?: string;
  images?: PartImageAttachment[];
  allowTopicOnly?: boolean;
}

interface AnalyzedPartOutput {
  id: string;
  aiPoints: string[];
  aiFocusPoints: string[];
  aiSpecialPoints: string[];
  aiSourceMode: StudySheetSourceMode;
  aiUpdatedAt: string;
}

interface YouTubeCaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

interface YouTubeRichContext {
  title: string;
  authorName: string;
  description: string;
  durationSeconds: number | null;
  isUnlisted: boolean | null;
  transcript: string;
  captionLang: string | null;
}

const GEMINI_TEXT_MODEL = 'gemini-4-hydrogen';
const MAX_PARTS_PER_REQUEST = 24;
const MAX_TRANSCRIPT_CHARS = 18000;
const MAX_DESCRIPTION_CHARS = 3500;
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGES_PER_PART = 2;
const MAX_IMAGE_BASE64_CHARS = 3_500_000;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      timeout: 45000,
      retryOptions: {
        attempts: 2,
        initialDelay: 0.6,
        maxDelay: 2,
      },
    },
  });
}

function safeParseJsonObject(raw: string | undefined): Record<string, unknown> {
  const text = (raw || '').trim();
  if (!text) return {};
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      } catch {
        return {};
      }
    }
    return {};
  }
}

function classifyGeminiError(err: unknown): {
  status: number;
  message: string;
  isVideoAccessIssue: boolean;
  isFatalKeyOrQuota: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err || 'Unknown AI error');
  const lower = msg.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key')
  ) {
    return {
      status: 400,
      message: 'Your Gemini API key appears invalid. Please check it in Settings > Secrets.',
      isVideoAccessIssue: false,
      isFatalKeyOrQuota: true,
    };
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Gemini API rate limit or daily quota reached. Please wait a moment and retry.',
      isVideoAccessIssue: false,
      isFatalKeyOrQuota: true,
    };
  }

  if (
    lower.includes('permission_denied') &&
    !lower.includes('video') &&
    !lower.includes('youtube') &&
    !lower.includes('file') &&
    !lower.includes('uri')
  ) {
    return {
      status: 403,
      message: 'Gemini API permission denied. Please verify your API key in Settings > Secrets.',
      isVideoAccessIssue: false,
      isFatalKeyOrQuota: true,
    };
  }

  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('timed out')) {
    return {
      status: 504,
      message: 'Video analysis took too long to respond. Please retry in a moment.',
      isVideoAccessIssue: false,
      isFatalKeyOrQuota: false,
    };
  }

  if (
    lower.includes('not_found') ||
    (lower.includes('model') && (lower.includes('404') || lower.includes('not found') || lower.includes('unsupported')))
  ) {
    return {
      status: 502,
      message: 'Configured AI model is temporarily unavailable. Please try again.',
      isVideoAccessIssue: false,
      isFatalKeyOrQuota: false,
    };
  }

  const isVideoAccessIssue =
    lower.includes('youtube') ||
    lower.includes('file_uri') ||
    lower.includes('fileuri') ||
    lower.includes('video') ||
    lower.includes('unlisted') ||
    lower.includes('private') ||
    lower.includes('unavailable') ||
    lower.includes('cannot access') ||
    lower.includes('unable to process');

  return {
    status: 502,
    message: msg.length > 220 ? `${msg.slice(0, 220)}...` : msg,
    isVideoAccessIssue,
    isFatalKeyOrQuota: false,
  };
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      if (classified.isFatalKeyOrQuota || classified.isVideoAccessIssue || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
  throw lastError;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function formatMsTimestamp(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function sampleLongTranscript(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const third = Math.floor((maxChars - 120) / 3);
  const start = text.slice(0, third);
  const midStart = Math.floor(text.length / 2 - third / 2);
  const middle = text.slice(midStart, midStart + third);
  const end = text.slice(text.length - third);
  return `${start}\n\n[...middle section sampled...]\n\n${middle}\n\n[...later section sampled...]\n\n${end}`;
}

function pickBestCaptionTrack(tracks: YouTubeCaptionTrack[]): YouTubeCaptionTrack | null {
  const valid = tracks.filter((t) => typeof t.baseUrl === 'string' && t.baseUrl.startsWith('https://'));
  if (valid.length === 0) return null;

  const isManual = (t: YouTubeCaptionTrack) => !t.kind || t.kind !== 'asr';
  const lang = (t: YouTubeCaptionTrack) => (t.languageCode || '').toLowerCase();

  return (
    valid.find((t) => isManual(t) && lang(t).startsWith('en')) ||
    valid.find((t) => isManual(t)) ||
    valid.find((t) => lang(t).startsWith('en')) ||
    valid[0]
  );
}

async function fetchCaptionText(track: YouTubeCaptionTrack): Promise<string> {
  if (!track.baseUrl) return '';

  // Try JSON3 first for crisp timestamps
  try {
    const url = track.baseUrl.includes('fmt=') ? track.baseUrl : `${track.baseUrl}&fmt=json3`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (res.ok) {
      const raw = await res.text();
      if (raw.trim().startsWith('{')) {
        const parsed = JSON.parse(raw) as {
          events?: Array<{
            tStartMs?: number;
            segs?: Array<{ utf8?: string }>;
          }>;
        };
        const lines: string[] = [];
        let lastStampedBucket = -1;
        for (const ev of parsed.events || []) {
          const text = (ev.segs || [])
            .map((s) => s.utf8 || '')
            .join('')
            .replace(/\s+/g, ' ')
            .trim();
          if (!text || text === '\n') continue;
          const ms = typeof ev.tStartMs === 'number' ? ev.tStartMs : 0;
          const bucket = Math.floor(ms / 30000);
          if (bucket > lastStampedBucket) {
            lastStampedBucket = bucket;
            lines.push(`[${formatMsTimestamp(ms)}] ${text}`);
          } else {
            lines.push(text);
          }
        }
        const joined = lines.join(' ').replace(/\s+\[/g, '\n[').trim();
        if (joined.length >= 20) {
          return sampleLongTranscript(joined, MAX_TRANSCRIPT_CHARS);
        }
      }
    }
  } catch {
    // Fall back to XML caption track
  }

  try {
    const res = await fetch(track.baseUrl, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return '';
    const xml = await res.text();
    const lines: string[] = [];
    const regex = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
    let match: RegExpExecArray | null;
    let lastBucket = -1;
    while ((match = regex.exec(xml)) !== null) {
      const attrs = match[1] || '';
      const startMatch = attrs.match(/start="([\d.]+)"/);
      const startSec = startMatch ? Number(startMatch[1]) : 0;
      const clean = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean) continue;
      const bucket = Math.floor(startSec / 30);
      if (bucket > lastBucket) {
        lastBucket = bucket;
        lines.push(`[${formatMsTimestamp(startSec * 1000)}] ${clean}`);
      } else {
        lines.push(clean);
      }
    }
    const joined = lines.join(' ').replace(/\s+\[/g, '\n[').trim();
    return joined.length >= 20 ? sampleLongTranscript(joined, MAX_TRANSCRIPT_CHARS) : '';
  } catch {
    return '';
  }
}

function extractPlayerResponseFromWatchHtml(html: string): Record<string, any> | null {
  const markers = ['var ytInitialPlayerResponse = ', 'ytInitialPlayerResponse = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx < 0) continue;
    const jsonStart = html.indexOf('{', idx + marker.length);
    if (jsonStart < 0) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = jsonStart; i < html.length && i < jsonStart + 1_200_000; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(jsonStart, i + 1)) as Record<string, any>;
            } catch {
              break;
            }
          }
        }
      }
    }
  }
  return null;
}

async function fetchYouTubeRichContext(videoId: string): Promise<YouTubeRichContext> {
  let title = '';
  let authorName = '';
  let description = '';
  let durationSeconds: number | null = null;
  let isUnlisted: boolean | null = null;
  let tracks: YouTubeCaptionTrack[] = [];

  const canonicalUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

  const oembedPromise = fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`, {
    signal: AbortSignal.timeout(3500),
  })
    .then(async (r) => (r.ok ? ((await r.json()) as Record<string, unknown>) : null))
    .catch(() => null);

  const playerPromise = fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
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
    signal: AbortSignal.timeout(3500),
  })
    .then(async (r) => (r.ok ? ((await r.json()) as Record<string, any>) : null))
    .catch(() => null);

  const watchPromise = fetch(`${canonicalUrl}&hl=en`, {
    method: 'GET',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.en+FX+667',
    },
    signal: AbortSignal.timeout(4500),
  })
    .then(async (r) => (r.ok ? extractPlayerResponseFromWatchHtml(await r.text()) : null))
    .catch(() => null);

  const durationPromise = (async () => {
    const cached = durationCache.get(videoId);
    if (cached && cached.expiresAt > Date.now() && cached.payload.durationSeconds) {
      return cached.payload.durationSeconds;
    }
    const meta = await fetchYouTubeDurationMetadata(videoId).catch(() => ({
      durationSeconds: null,
      isLive: false,
    }));
    return meta.durationSeconds;
  })();

  const [oembed, playerJson, watchPlayer, resolvedDuration] = await Promise.all([
    oembedPromise,
    playerPromise,
    watchPromise,
    durationPromise,
  ]);

  if (resolvedDuration) {
    durationSeconds = resolvedDuration;
  }

  for (const src of [playerJson, watchPlayer]) {
    if (!src) continue;
    const details = src?.videoDetails as Record<string, any> | undefined;
    if (!title && typeof details?.title === 'string') title = details.title.trim();
    if (!authorName && typeof details?.author === 'string') authorName = details.author.trim();
    if (!description && typeof details?.shortDescription === 'string') {
      description = details.shortDescription.trim().slice(0, MAX_DESCRIPTION_CHARS);
    }
    if (!durationSeconds && details?.lengthSeconds) {
      const parsedSecs = Number(details.lengthSeconds);
      if (Number.isFinite(parsedSecs) && parsedSecs > 0 && parsedSecs < 604800) {
        durationSeconds = parsedSecs;
      }
    }
    const micro = src?.microformat?.playerMicroformatRenderer as Record<string, any> | undefined;
    if (isUnlisted === null && micro && typeof micro.isUnlisted === 'boolean') {
      isUnlisted = micro.isUnlisted;
    }
    const rawTracks = src?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (tracks.length === 0 && Array.isArray(rawTracks)) {
      tracks = rawTracks;
    }
  }

  if (oembed) {
    if (!title && typeof oembed.title === 'string') title = oembed.title.trim();
    if (!authorName && typeof oembed.author_name === 'string') authorName = oembed.author_name.trim();
  }

  let transcript = '';
  let captionLang: string | null = null;
  const bestTrack = pickBestCaptionTrack(tracks);
  if (bestTrack) {
    transcript = await fetchCaptionText(bestTrack);
    if (transcript) {
      captionLang = bestTrack.languageCode || 'auto';
    }
  }

  return { title, authorName, description, durationSeconds, isUnlisted, transcript, captionLang };
}

const PART_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 5 concise, high-signal takeaways of what is taught in this part.',
    },
    focusPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 4 points on what the student should focus on more when revising.',
    },
    specialPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 4 exact formulas, exam traps, definitions, or key conditions.',
    },
  },
  required: ['keyPoints', 'focusPoints', 'specialPoints'],
};

const LESSON_SYNTHESIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    overview: {
      type: Type.STRING,
      description: '1 to 2 crisp sentences summarizing the entire lesson for quick spaced-repetition recall.',
    },
    specialPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 5 top cross-part exam points, must-remember formulas, or common pitfalls.',
    },
  },
  required: ['overview', 'specialPoints'],
};

type StudySheetLanguage = 'si' | 'en';

function parseStudySheetLanguage(raw: unknown): StudySheetLanguage {
  return raw === 'en' ? 'en' : 'si';
}

function sanitizeBullets(raw: unknown, maxItems: number): string[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const text = item.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(text.slice(0, 360));
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

function hasMeaningfulNotesContext(part: AnalyzePartInput): boolean {
  const userCtx = (part.userContext || '').trim();
  const title = (part.title || '').trim();
  const hasImages = Boolean(part.images && part.images.length > 0);
  return userCtx.length >= 8 || title.length >= 4 || hasImages;
}

async function analyzeSinglePart(
  ai: GoogleGenAI,
  subjectName: string,
  lessonName: string,
  part: AnalyzePartInput,
  language: StudySheetLanguage = 'si'
): Promise<AnalyzedPartOutput> {
  const nowIso = new Date().toISOString();
  const basePrompt = [
    `Subject: ${subjectName || 'Study Subject'}`,
    `Lesson: ${lessonName}`,
    `Part: ${part.name}`,
    part.title?.trim() ? `Part Subtitle: ${part.title.trim()}` : '',
    part.userContext?.trim() ? `Student Notes / Pasted Context:\n${part.userContext.trim().slice(0, 8000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction =
    language === 'si'
      ? 'You are a Sri Lankan A/L revision coach building crisp, high-retention spaced-repetition notes in Sinhala (සිංහල) so a student can revise WITHOUT re-watching long lecture videos. ' +
        'Write ALL output fields (keyPoints, focusPoints, specialPoints) in clear, natural academic Sinhala (සිංහල). ' +
        'Keep universal scientific formulas, chemical symbols, equations, SI units, and standard English technical terms in parentheses where helpful for A/L exams (e.g., "රසායනික සමතුලිතතාව (Chemical Equilibrium)", "mol dm⁻³"). ' +
        'Never write filler like "මෙම වීඩියෝවෙන් පැහැදිලි කරන්නේ...". Start every bullet directly with the core concept, step, formula, or exam trap. Keep each bullet concise (under 28 words).'
      : 'You are an A/L and STEM revision coach building crisp, high-retention spaced-repetition notes so a student can revise WITHOUT re-watching long lecture videos. ' +
        'Write in clean English (translating or clarifying Sinhala/Tamil technical explanations accurately while keeping standard scientific terms and symbols). ' +
        'Never write filler like "In this video the teacher explains...". Start every bullet directly with the concept, step, formula, or exam trap. Keep each bullet concise (under 24 words).';

  const attachedImages = (part.images || []).map((img) => ({
    inlineData: {
      mimeType: img.mimeType,
      data: img.data,
    },
  }));

  const videoId = part.videoLink ? extractYouTubeVideoId(part.videoLink) : null;
  let yt: YouTubeRichContext = {
    title: '',
    authorName: '',
    description: '',
    durationSeconds: null,
    isUnlisted: null,
    transcript: '',
    captionLang: null,
  };
  let ytMetaBlock = '';

  if (videoId) {
    yt = await fetchYouTubeRichContext(videoId);
    ytMetaBlock = [
      yt.title ? `Video Title: ${yt.title}` : '',
      yt.authorName ? `Channel: ${yt.authorName}` : '',
      yt.description ? `Video Description / Chapters:\n${yt.description}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  // Priority 0: Student attached whiteboard / slide images (with optional text notes & YT metadata)
  if (attachedImages.length > 0) {
    const multimodalPrompt = [
      basePrompt,
      ytMetaBlock,
      yt.transcript ? `Video Captions (${yt.captionLang || 'auto'}):\n${yt.transcript}` : '',
      'Read the attached lecture slide/whiteboard photo(s) carefully (including equations, graphs, diagrams, and handwritten/printed points) together with any notes above.',
      'Extract:',
      '- keyPoints: 3–5 concrete takeaways taught here.',
      '- focusPoints: 2–4 concepts/steps the student should focus on more when revising.',
      '- specialPoints: 2–4 exact formulas, conditions, definitions, or exam traps visible or implied.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: GEMINI_TEXT_MODEL,
        contents: {
          parts: [...attachedImages, { text: multimodalPrompt }],
        },
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: PART_ANALYSIS_SCHEMA,
        },
      })
    );

    const parsed = safeParseJsonObject(response.text);
    const aiPoints = sanitizeBullets(parsed.keyPoints, 5);
    const aiFocusPoints = sanitizeBullets(parsed.focusPoints, 4);
    const aiSpecialPoints = sanitizeBullets(parsed.specialPoints, 4);

    return {
      id: part.id,
      aiPoints,
      aiFocusPoints,
      aiSpecialPoints,
      aiSourceMode:
        aiPoints.length > 0 || aiFocusPoints.length > 0 || aiSpecialPoints.length > 0
          ? 'notes'
          : 'unavailable',
      aiUpdatedAt: nowIso,
    };
  }

  if (videoId) {
    const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;

    // Tier 1: Direct Gemini multimodal reading ONLY when confirmed public (skip unlisted/unknown links)
    if (yt.isUnlisted === false && !part.userContext?.trim()) {
      try {
        const isLongLecture = typeof yt.durationSeconds === 'number' && yt.durationSeconds > 2400;
        const isVeryLongLecture = typeof yt.durationSeconds === 'number' && yt.durationSeconds > 4500;
        const videoPrompt = [
          basePrompt,
          ytMetaBlock,
          'Watch and listen to this lesson video carefully (including equations, diagrams, slides, and spoken explanations).',
          isVeryLongLecture
            ? 'For this long lecture, extract the core concepts, key methods, formulas, and exam traps covered.'
            : '',
          'Extract:',
          '- keyPoints: 3–5 concrete things taught in this part (include [MM:SS] timestamps when helpful).',
          '- focusPoints: 2–4 concepts/steps the student must focus on more during revision.',
          '- specialPoints: 2–4 exact formulas, conditions, constants, or common exam traps.',
        ]
          .filter(Boolean)
          .join('\n\n');

        const videoPart: Record<string, unknown> = {
          fileData: { fileUri: canonicalWatchUrl },
          videoMetadata: isVeryLongLecture
            ? { fps: 0.1, startOffset: '0s', endOffset: '2700s' }
            : isLongLecture
            ? { fps: 0.2 }
            : { fps: 0.5 },
        };

        const response = await withGeminiRetry(() =>
          ai.models.generateContent({
            model: GEMINI_TEXT_MODEL,
            contents: {
              parts: [videoPart, { text: videoPrompt }],
            },
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: PART_ANALYSIS_SCHEMA,
            },
          })
        );

        const parsed = safeParseJsonObject(response.text);
        const aiPoints = sanitizeBullets(parsed.keyPoints, 5);
        const aiFocusPoints = sanitizeBullets(parsed.focusPoints, 4);
        const aiSpecialPoints = sanitizeBullets(parsed.specialPoints, 4);

        if (aiPoints.length > 0 || aiFocusPoints.length > 0 || aiSpecialPoints.length > 0) {
          return {
            id: part.id,
            aiPoints,
            aiFocusPoints,
            aiSpecialPoints,
            aiSourceMode: 'video',
            aiUpdatedAt: nowIso,
          };
        }
      } catch (err) {
        const classified = classifyGeminiError(err);
        if (classified.isFatalKeyOrQuota) {
          throw err;
        }
        // Gracefully fall through to Tier 2 captions / Tier 3 metadata fallback
      }
    }

    // Tier 2: Captions, chapters/description, or pasted student notes
    const hasRichCaptionOrNotes =
      yt.transcript.length >= 20 || yt.description.length >= 80 || (part.userContext || '').trim().length >= 8;
    if (hasRichCaptionOrNotes) {
      const captionPrompt = [
        basePrompt,
        ytMetaBlock,
        yt.transcript
          ? `Video Transcript / Captions (${yt.captionLang || 'auto'}):\n${yt.transcript}`
          : 'Note: Video captions were unavailable (common on unlisted uploads); rely strictly on the video metadata, part subtitle, and student notes above.',
        'Extract grounded, accurate revision points from the content above (never invent unmentioned topics):',
        '- keyPoints: 3–5 concise takeaways from this part (keep [MM:SS] timestamps when present).',
        '- focusPoints: 2–4 concepts or derivations to focus on more.',
        '- specialPoints: 2–4 exact formulas, laws, definitions, or exam traps.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: GEMINI_TEXT_MODEL,
          contents: captionPrompt,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: PART_ANALYSIS_SCHEMA,
          },
        })
      );

      const parsed = safeParseJsonObject(response.text);
      return {
        id: part.id,
        aiPoints: sanitizeBullets(parsed.keyPoints, 5),
        aiFocusPoints: sanitizeBullets(parsed.focusPoints, 4),
        aiSpecialPoints: sanitizeBullets(parsed.specialPoints, 4),
        aiSourceMode: yt.transcript.length >= 20 ? 'captions' : 'notes',
        aiUpdatedAt: nowIso,
      };
    }

    // Tier 3: Video title / part subtitle OR explicit topic-only syllabus synthesis requested by student
    const hasMetaOrSubtitle = yt.title.length >= 6 || (part.title || '').trim().length >= 4;
    if (hasMetaOrSubtitle || part.allowTopicOnly) {
      const notesPrompt = [
        basePrompt,
        ytMetaBlock,
        'This is an unlisted or captionless lecture recording where automated video streaming is unavailable.',
        hasMetaOrSubtitle
          ? 'Using the subject, lesson, video title, and part subtitle above, generate crisp Sri Lankan A/L syllabus-aligned study checkpoints, key formulas, and exam pitfalls without inventing fake video timestamps.'
          : 'Using ONLY the subject, lesson name, and part name above, generate core Sri Lankan A/L syllabus revision checkpoints, key equations/rules, and common exam mistakes to check while revising this part (never invent fake video timestamps).',
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: GEMINI_TEXT_MODEL,
          contents: notesPrompt,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: PART_ANALYSIS_SCHEMA,
          },
        })
      );

      const parsed = safeParseJsonObject(response.text);
      return {
        id: part.id,
        aiPoints: sanitizeBullets(parsed.keyPoints, 5),
        aiFocusPoints: sanitizeBullets(parsed.focusPoints, 4),
        aiSpecialPoints: sanitizeBullets(parsed.specialPoints, 4),
        aiSourceMode: hasMetaOrSubtitle ? 'notes' : 'topic',
        aiUpdatedAt: nowIso,
      };
    }

    return {
      id: part.id,
      aiPoints: [],
      aiFocusPoints: [],
      aiSpecialPoints: [],
      aiSourceMode: 'unavailable',
      aiUpdatedAt: nowIso,
    };
  }

  // Non-YouTube or no video link: synthesize from notes/subtitle, or from topic if explicitly requested
  if (hasMeaningfulNotesContext(part) || part.allowTopicOnly) {
    const notesPrompt = [
      basePrompt,
      hasMeaningfulNotesContext(part)
        ? 'Organize high-yield spaced-repetition checkpoints strictly from the part topic and student notes above.'
        : 'Using the subject, lesson, and part topic above, generate high-yield Sri Lankan A/L syllabus checkpoints, formulas, and exam traps for quick revision.',
    ].join('\n\n');

    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: GEMINI_TEXT_MODEL,
        contents: notesPrompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: PART_ANALYSIS_SCHEMA,
        },
      })
    );

    const parsed = safeParseJsonObject(response.text);
    return {
      id: part.id,
      aiPoints: sanitizeBullets(parsed.keyPoints, 5),
      aiFocusPoints: sanitizeBullets(parsed.focusPoints, 4),
      aiSpecialPoints: sanitizeBullets(parsed.specialPoints, 4),
      aiSourceMode: hasMeaningfulNotesContext(part) ? 'notes' : 'topic',
      aiUpdatedAt: nowIso,
    };
  }

  return {
    id: part.id,
    aiPoints: [],
    aiFocusPoints: [],
    aiSpecialPoints: [],
    aiSourceMode: 'unavailable',
    aiUpdatedAt: nowIso,
  };
}

async function synthesizeLessonOverview(
  ai: GoogleGenAI,
  subjectName: string,
  lessonName: string,
  analyzedParts: Array<{ partName: string; analysis: AnalyzedPartOutput }>,
  language: StudySheetLanguage = 'si'
): Promise<{ overview: string; specialPoints: string[] }> {
  const usable = analyzedParts.filter(
    (entry) =>
      entry.analysis.aiSourceMode !== 'unavailable' &&
      (entry.analysis.aiPoints.length > 0 ||
        entry.analysis.aiFocusPoints.length > 0 ||
        entry.analysis.aiSpecialPoints.length > 0)
  );

  if (usable.length === 0) {
    return { overview: '', specialPoints: [] };
  }

  const summaryBlock = usable
    .map(
      ({ partName, analysis }) =>
        `[${partName}]\nKey: ${analysis.aiPoints.join(' | ')}\nFocus: ${analysis.aiFocusPoints.join(' | ')}\nSpecial: ${analysis.aiSpecialPoints.join(' | ')}`
    )
    .join('\n\n');

  const prompt = [
    `Subject: ${subjectName || 'Study Subject'}`,
    `Lesson: ${lessonName}`,
    language === 'si'
      ? 'Synthesize a high-level spaced-repetition overview and top cross-part special exam points in clear academic Sinhala (සිංහල) from these analyzed parts:'
      : 'Synthesize a high-level spaced-repetition overview and top cross-part special exam points from these analyzed parts:',
    summaryBlock.slice(0, 12000),
  ].join('\n\n');

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: GEMINI_TEXT_MODEL,
      contents: prompt,
      config: {
        systemInstruction:
          language === 'si'
            ? 'Return a crisp 1-2 sentence lesson overview and 3-5 top special exam points, formulas, or common pitfalls across the parts in natural academic Sinhala (සිංහල). Keep scientific symbols and key English technical terms in parentheses where helpful. Zero fluff.'
            : 'Return a crisp 1-2 sentence lesson overview and 3-5 top special exam points/formulas across the parts. Zero fluff.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: LESSON_SYNTHESIS_SCHEMA,
      },
    })
  );

  const parsed = safeParseJsonObject(response.text);
  const overview =
    typeof parsed.overview === 'string' ? parsed.overview.replace(/\s+/g, ' ').trim().slice(0, 600) : '';
  const specialPoints = sanitizeBullets(parsed.specialPoints, 5);
  return { overview, specialPoints };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  const runWorker = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const count = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: count }, () => runWorker()));
  return results;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '8mb' }));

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

  const sanitizeRawPart = (rawPart: unknown): AnalyzePartInput | null => {
    if (!rawPart || typeof rawPart !== 'object') return null;
    const p = rawPart as Record<string, unknown>;
    const id = typeof p.id === 'string' ? p.id.trim().slice(0, 64) : '';
    const name = typeof p.name === 'string' ? p.name.trim().slice(0, 160) : '';
    if (!id || !name) return null;
    const title = typeof p.title === 'string' ? p.title.trim().slice(0, 300) : undefined;
    const rawLink = typeof p.videoLink === 'string' ? p.videoLink.trim().slice(0, 2048) : undefined;
    let videoLink: string | undefined;
    if (rawLink) {
      try {
        const parsedUrl = new URL(rawLink);
        if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
          videoLink = rawLink;
        }
      } catch {
        // Ignore malformed link
      }
    }
    const userContext =
      typeof p.userContext === 'string' ? p.userContext.trim().slice(0, 8000) : undefined;
    const allowTopicOnly = p.allowTopicOnly === true;

    let images: PartImageAttachment[] | undefined;
    if (Array.isArray(p.images) && p.images.length > 0) {
      const cleanedImages: PartImageAttachment[] = [];
      for (const rawImg of p.images.slice(0, MAX_IMAGES_PER_PART)) {
        if (!rawImg || typeof rawImg !== 'object') continue;
        const rec = rawImg as Record<string, unknown>;
        const mimeType = typeof rec.mimeType === 'string' ? rec.mimeType.trim().toLowerCase() : '';
        const data = typeof rec.data === 'string' ? rec.data.trim() : '';
        if (
          ALLOWED_IMAGE_MIME_TYPES.has(mimeType) &&
          data.length > 32 &&
          data.length <= MAX_IMAGE_BASE64_CHARS &&
          /^[A-Za-z0-9+/=]+$/.test(data)
        ) {
          cleanedImages.push({ mimeType, data });
        }
      }
      if (cleanedImages.length > 0) {
        images = cleanedImages;
      }
    }

    return { id, name, title, videoLink, userContext, images, allowTopicOnly };
  };

  app.post('/api/revisit/analyze-part', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      subjectName?: unknown;
      lessonName?: unknown;
      part?: unknown;
      language?: unknown;
    };

    const subjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
    const lessonName = typeof body.lessonName === 'string' ? body.lessonName.trim().slice(0, 180) : '';
    const language = parseStudySheetLanguage(body.language);
    const sanitizedPart = sanitizeRawPart(body.part);

    if (!lessonName || !sanitizedPart) {
      res.status(400).json({ error: 'Lesson name and valid part details are required.' });
      return;
    }

    try {
      const analysis = await analyzeSinglePart(ai, subjectName, lessonName, sanitizedPart, language);
      res.json({ part: analysis });
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  app.post('/api/revisit/synthesize-lesson', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      subjectName?: unknown;
      lessonName?: unknown;
      parts?: unknown;
      language?: unknown;
    };

    const subjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
    const lessonName = typeof body.lessonName === 'string' ? body.lessonName.trim().slice(0, 180) : '';
    const language = parseStudySheetLanguage(body.language);

    if (!lessonName || !Array.isArray(body.parts) || body.parts.length === 0) {
      res.status(400).json({ error: 'Lesson name and analyzed parts are required.' });
      return;
    }

    const entries: Array<{ partName: string; analysis: AnalyzedPartOutput }> = [];
    for (const raw of body.parts.slice(0, MAX_PARTS_PER_REQUEST)) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const partName = typeof item.partName === 'string' ? item.partName.trim().slice(0, 160) : 'Part';
      const aiSourceMode: StudySheetSourceMode =
        item.aiSourceMode === 'video' ||
        item.aiSourceMode === 'captions' ||
        item.aiSourceMode === 'notes' ||
        item.aiSourceMode === 'topic' ||
        item.aiSourceMode === 'unavailable'
          ? item.aiSourceMode
          : 'notes';
      entries.push({
        partName,
        analysis: {
          id: typeof item.id === 'string' ? item.id.slice(0, 64) : '',
          aiPoints: sanitizeBullets(item.aiPoints, 5),
          aiFocusPoints: sanitizeBullets(item.aiFocusPoints, 4),
          aiSpecialPoints: sanitizeBullets(item.aiSpecialPoints, 4),
          aiSourceMode,
          aiUpdatedAt: new Date().toISOString(),
        },
      });
    }

    try {
      const { overview, specialPoints } = await synthesizeLessonOverview(
        ai,
        subjectName,
        lessonName,
        entries,
        language
      );
      res.json({
        overview,
        specialPoints,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  app.post('/api/revisit/analyze-lesson', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      subjectName?: unknown;
      lessonName?: unknown;
      parts?: unknown;
      language?: unknown;
    };

    const subjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
    const lessonName = typeof body.lessonName === 'string' ? body.lessonName.trim().slice(0, 180) : '';
    const language = parseStudySheetLanguage(body.language);

    if (!lessonName || !Array.isArray(body.parts) || body.parts.length === 0) {
      res.status(400).json({ error: 'Lesson name and at least one lesson part are required.' });
      return;
    }

    const sanitizedParts: AnalyzePartInput[] = [];
    for (const rawPart of body.parts.slice(0, MAX_PARTS_PER_REQUEST)) {
      const sanitized = sanitizeRawPart(rawPart);
      if (sanitized) sanitizedParts.push(sanitized);
    }

    if (sanitizedParts.length === 0) {
      res.status(400).json({ error: 'No valid lesson parts were provided.' });
      return;
    }

    try {
      const partResults = await mapWithConcurrency(sanitizedParts, 2, async (part) => {
        const analysis = await analyzeSinglePart(ai, subjectName, lessonName, part, language);
        return { partName: part.name, analysis };
      });

      const { overview, specialPoints } = await synthesizeLessonOverview(
        ai,
        subjectName,
        lessonName,
        partResults,
        language
      );

      const analyzedParts = partResults.map((r) => r.analysis);
      const hasUnavailable = analyzedParts.some((p) => p.aiSourceMode === 'unavailable');
      const hasAnyUsable = analyzedParts.some((p) => p.aiSourceMode !== 'unavailable');

      res.json({
        overview,
        specialPoints,
        generatedAt: new Date().toISOString(),
        status: !hasAnyUsable ? 'partial' : hasUnavailable ? 'partial' : 'ready',
        parts: analyzedParts,
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      plugins: disableHmr
        ? [
            {
              name: 'disable-hmr-client-ws',
              enforce: 'post',
              transform(code: string, id: string) {
                if (!id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
                  return null;
                }
                const startMarker = 'const transport = normalizeModuleRunnerTransport(';
                const endMarker = 'let willUnload = false;';
                const startIdx = code.indexOf(startMarker);
                const endIdx = code.indexOf(endMarker, startIdx);
                if (startIdx === -1 || endIdx === -1) {
                  return null;
                }
                return {
                  code:
                    code.slice(0, startIdx) +
                    'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });\n' +
                    code.slice(endIdx),
                  map: null,
                };
              },
            },
          ]
        : [],
      server: {
        allowedHosts: true,
        middlewareMode: true,
        ws: disableHmr ? false : undefined,
        hmr: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : {},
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
