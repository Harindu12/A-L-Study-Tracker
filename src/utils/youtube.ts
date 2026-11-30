export interface VideoDurationLookupResult {
  supported: boolean;
  reason?: 'non-youtube' | 'live' | 'unavailable' | 'network';
  videoId?: string;
  durationSeconds?: number | null;
  durationMinutes?: number | null;
  isLive?: boolean;
}

interface YouTubePlayerInstance {
  getDuration?: () => number;
  getVideoData?: () => { isLive?: boolean; video_id?: string };
  cueVideoById?: (videoId: string) => void;
  destroy?: () => void;
}

interface YouTubeNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YouTubePlayerInstance }) => void;
        onStateChange?: (event: { target: YouTubePlayerInstance; data: number }) => void;
        onError?: () => void;
      };
    }
  ) => YouTubePlayerInstance;
}

declare global {
  interface Window {
    YT?: YouTubeNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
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

let ytIframeApiPromise: Promise<YouTubeNamespace | null> | null = null;

function loadYouTubeIframeApi(): Promise<YouTubeNamespace | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytIframeApiPromise) {
    return ytIframeApiPromise;
  }

  ytIframeApiPromise = new Promise<YouTubeNamespace | null>((resolve) => {
    let settled = false;
    let checkIntervalId: number | null = null;
    const finish = (yt: YouTubeNamespace | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (checkIntervalId !== null) window.clearInterval(checkIntervalId);
      if (!yt) ytIframeApiPromise = null;
      resolve(yt);
    };

    const timeoutId = window.setTimeout(() => finish(null), 6000);
    checkIntervalId = window.setInterval(() => {
      if (window.YT && typeof window.YT.Player === 'function') {
        finish(window.YT);
      }
    }, 150);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') {
        try {
          prevReady();
        } catch {
          // ignore
        }
      }
      if (window.YT && typeof window.YT.Player === 'function') {
        finish(window.YT);
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => finish(null);
      document.head.appendChild(script);
    }
  });

  return ytIframeApiPromise;
}

async function fetchYouTubeDurationViaIframe(
  videoId: string,
  signal?: AbortSignal
): Promise<VideoDurationLookupResult> {
  if (!YOUTUBE_ID_REGEX.test(videoId) || signal?.aborted) {
    return { supported: true, videoId, durationSeconds: null, durationMinutes: null, reason: 'unavailable' };
  }

  const YT = await loadYouTubeIframeApi();
  if (!YT || signal?.aborted) {
    return { supported: true, videoId, durationSeconds: null, durationMinutes: null, reason: 'unavailable' };
  }

  return new Promise<VideoDurationLookupResult>((resolve) => {
    let settled = false;
    let player: YouTubePlayerInstance | null = null;
    let pollId: number | null = null;
    let timeoutId: number | null = null;

    const hostEl = document.createElement('div');
    hostEl.setAttribute('aria-hidden', 'true');
    hostEl.style.position = 'fixed';
    hostEl.style.left = '-9999px';
    hostEl.style.top = '-9999px';
    hostEl.style.width = '1px';
    hostEl.style.height = '1px';
    hostEl.style.opacity = '0';
    hostEl.style.pointerEvents = 'none';

    const targetEl = document.createElement('div');
    hostEl.appendChild(targetEl);
    document.body.appendChild(hostEl);

    const cleanup = () => {
      if (pollId !== null) window.clearInterval(pollId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
      try {
        player?.destroy?.();
      } catch {
        // ignore
      }
      hostEl.remove();
    };

    const finish = (result: VideoDurationLookupResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onAbort = () => {
      finish({ supported: true, videoId, durationSeconds: null, durationMinutes: null, reason: 'unavailable' });
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const tryReadDuration = (p: YouTubePlayerInstance) => {
      try {
        const videoData = p.getVideoData?.();
        const secs = typeof p.getDuration === 'function' ? p.getDuration() : 0;
        if (videoData?.isLive && (!secs || secs <= 0)) {
          finish({ supported: true, videoId, durationSeconds: null, durationMinutes: null, isLive: true, reason: 'live' });
          return true;
        }
        if (typeof secs === 'number' && Number.isFinite(secs) && secs > 0) {
          const roundedSecs = Math.round(secs);
          finish({
            supported: true,
            videoId,
            durationSeconds: roundedSecs,
            durationMinutes: Math.max(1, Math.round(roundedSecs / 60)),
            isLive: false,
          });
          return true;
        }
      } catch {
        // ignore until ready
      }
      return false;
    };

    timeoutId = window.setTimeout(() => {
      finish({ supported: true, videoId, durationSeconds: null, durationMinutes: null, reason: 'unavailable' });
    }, 6500);

    try {
      player = new YT.Player(targetEl, {
        width: 1,
        height: 1,
        videoId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          mute: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (!tryReadDuration(event.target)) {
              try {
                event.target.cueVideoById?.(videoId);
              } catch {
                // ignore
              }
              pollId = window.setInterval(() => {
                if (player) tryReadDuration(player);
              }, 150);
            }
          },
          onStateChange: (event) => {
            tryReadDuration(event.target);
          },
          onError: () => {
            finish({ supported: true, videoId, durationSeconds: null, durationMinutes: null, reason: 'unavailable' });
          },
        },
      });
    } catch {
      finish({ supported: true, videoId, durationSeconds: null, durationMinutes: null, reason: 'unavailable' });
    }
  });
}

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
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<VideoDurationLookupResult> {
  const videoId = extractYouTubeVideoId(url);
  if (!videoId) {
    return { supported: false, reason: 'non-youtube' };
  }

  try {
    const queryUrl = `/api/video-duration?url=${encodeURIComponent(url.trim())}${
      options?.forceRefresh ? '&refresh=1' : ''
    }`;
    const response = await fetch(queryUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: options?.signal,
    });

    if (response.ok) {
      const data = (await response.json()) as VideoDurationLookupResult;
      if (data.isLive || (typeof data.durationMinutes === 'number' && data.durationMinutes > 0)) {
        return data;
      }
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    // Fall back to client-side YouTube IFrame API below
  }

  if (options?.signal?.aborted) {
    return { supported: true, videoId, durationSeconds: null, durationMinutes: null, reason: 'unavailable' };
  }

  // Fallback for unlisted videos or when cloud IPs hit YouTube watch-page verification
  return fetchYouTubeDurationViaIframe(videoId, options?.signal);
}
