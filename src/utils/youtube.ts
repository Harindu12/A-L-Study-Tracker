export interface VideoDurationLookupResult {
  supported: boolean;
  reason?: 'non-youtube' | 'live' | 'unavailable' | 'network';
  videoId?: string;
  durationSeconds?: number | null;
  durationMinutes?: number | null;
  isLive?: boolean;
}

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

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

/**
 * Extracts a validated 11-character YouTube video ID from standard watch, youtu.be,
 * shorts, live, or embed URLs. Returns null for non-YouTube or malformed URLs.
 */
export function extractYouTubeVideoId(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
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

export function isYouTubeUrl(rawUrl?: string): boolean {
  return extractYouTubeVideoId(rawUrl) !== null;
}

export async function fetchYouTubeVideoDuration(
  url: string,
  signal?: AbortSignal
): Promise<VideoDurationLookupResult> {
  if (!isYouTubeUrl(url)) {
    return { supported: false, reason: 'non-youtube' };
  }

  const response = await fetch(`/api/video-duration?url=${encodeURIComponent(url)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    return { supported: true, reason: 'unavailable', durationSeconds: null, durationMinutes: null };
  }

  const data = (await response.json()) as VideoDurationLookupResult;
  return data;
}
