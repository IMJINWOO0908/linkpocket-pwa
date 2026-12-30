const SHORTCODE_RE = /^[A-Za-z0-9_-]{5,30}$/;
const MAX_REDIRECTS = 5;
export const MAX_TEXT_BYTES = 16 * 1024 * 1024;
export const MAX_THUMB_BYTES = 16 * 1024 * 1024;
export const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;

export function isValidShortcode(id) {
  return typeof id === 'string' && SHORTCODE_RE.test(id);
}

export function isAllowedUrl(raw, media = false) {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== '443') return null;

  const host = url.hostname.toLowerCase();
  const ok = media
    ? host.endsWith('.cdninstagram.com') || host.endsWith('.fbcdn.net')
    : host === 'www.instagram.com' || host === 'instagram.com';

  return ok ? url : null;
}

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extraHeaders,
    },
  });
}

export function sanitizeFilename(name, fallback = 'linkpocket_media') {
  const cleaned = String(name || '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
  return cleaned || fallback;
}

export function inferExtension(contentType, rawUrl, isVideoHint = false) {
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  const map = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
  };
  if (map[mime]) return { ext: map[mime], mime, isVideo: mime.startsWith('video/') };

  try {
    const p = new URL(rawUrl).pathname.toLowerCase();
    for (const ext of ['mp4', 'mov', 'webm', 'jpg', 'jpeg', 'png', 'webp']) {
      if (p.endsWith('.' + ext)) {
        const norm = ext === 'jpeg' ? 'jpg' : ext;
        return {
          ext: norm,
          mime: ['mp4', 'mov', 'webm'].includes(norm) ? `video/${norm === 'mov' ? 'quicktime' : norm}` : `image/${norm === 'jpg' ? 'jpeg' : norm}`,
          isVideo: ['mp4', 'mov', 'webm'].includes(norm),
        };
      }
    }
  } catch {
    // ignore
  }

  return isVideoHint
    ? { ext: 'mp4', mime: 'video/mp4', isVideo: true }
    : { ext: 'jpg', mime: 'image/jpeg', isVideo: false };
}

export async function safeFetch(rawUrl, { media = false, timeoutMs = 15000, headers = {} } = {}) {
  let current = isAllowedUrl(rawUrl, media);
  if (!current) {
    const err = new Error('허용되지 않은 주소입니다.');
    err.code = 'invalid_url';
    throw err;
  }

  const reqHeaders = new Headers(headers);
  if (!reqHeaders.has('User-Agent')) {
    reqHeaders.set('User-Agent', 'LinkPocket/3.5');
  }
  if (media) {
    reqHeaders.set('Referer', 'https://www.instagram.com/');
  } else if (!reqHeaders.has('X-IG-App-ID')) {
    reqHeaders.set('X-IG-App-ID', '936619743392459');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(current.toString(), {
        method: 'GET',
        headers: reqHeaders,
        redirect: 'manual',
        signal: controller.signal,
      });

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('Location');
        if (!loc) {
          const err = new Error('리다이렉트 주소를 확인할 수 없습니다.');
          err.code = 'upstream_blocked';
          throw err;
        }
        const nextRaw = new URL(loc, current).toString();
        const nextHost = (() => {
          try { return new URL(nextRaw).pathname.toLowerCase(); } catch { return ''; }
        })();
        if (!media && nextHost.includes('/accounts/login')) {
          const err = new Error('Instagram에서 로그인을 요구하고 있습니다. 공개 게시물 여부 또는 서버 IP 제한을 확인해 주세요.');
          err.code = 'login_required';
          throw err;
        }
        const nextUrl = isAllowedUrl(nextRaw, media);
        if (!nextUrl) {
          const err = new Error('허용되지 않은 도메인으로 리다이렉트되었습니다.');
          err.code = 'invalid_redirect';
          throw err;
        }
        current = nextUrl;
        continue;
      }

      return { response: res, finalUrl: current.toString() };
    }

    const err = new Error('리다이렉트가 너무 많습니다.');
    err.code = 'upstream_blocked';
    throw err;
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
      e.code = 'timeout';
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function extractMediaFromBody(s, id) {
  let found = [];

  function walk(o) {
    if (!o || typeof o !== 'object' || found.length) return;
    if (o.code === id || o.shortcode === id) {
      const list =
        o.carousel_media ||
        o.edge_sidecar_to_children?.edges?.map((e) => e?.node).filter(Boolean) ||
        [o];

      const candidateItems = list
        .map((x, i) => {
          if (!x || typeof x !== 'object') return null;
          const isVideoType = Boolean(
            x.is_video ||
              x.media_type === 2 ||
              x.__typename === 'GraphVideo' ||
              x.video_url ||
              (Array.isArray(x.video_versions) && x.video_versions.length > 0)
          );
          const videoUrl = x.video_versions?.[0]?.url || x.video_url || null;
          const imageUrl =
            x.image_versions2?.candidates?.[0]?.url || x.display_url || null;
          const mediaUrl = videoUrl || (isVideoType ? null : imageUrl);
          if (!mediaUrl || !isAllowedUrl(mediaUrl, true)) return null;
          const thumbUrl = imageUrl && isAllowedUrl(imageUrl, true) ? imageUrl : null;
          return {
            i,
            url: mediaUrl,
            thumb: thumbUrl,
            video: Boolean(videoUrl),
          };
        })
        .filter(Boolean);

      if (candidateItems.length) {
        found = candidateItems;
        return;
      }
    }
    for (const val of Object.values(o)) {
      walk(val);
      if (found.length) return;
    }
  }

  for (const m of s.matchAll(/"contextJSON"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
    try {
      const parsed = JSON.parse(JSON.parse(m[1]));
      walk(parsed);
    } catch {
      // skip invalid JSON fragment
    }
    if (found.length) break;
  }

  if (!found.length) {
    const trimmed = s.trim();
    const blocks = trimmed.startsWith('{')
      ? [s]
      : Array.from(s.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi), (m) => m[1]);
    for (const t of blocks) {
      try {
        walk(JSON.parse(t));
      } catch {
        // skip
      }
      if (found.length) break;
    }
  }

  if (!found.length && s.includes(`/p/${id}/`) && !/GraphVideo|GraphSidecar|"isRichEmbed":true/.test(s)) {
    const m = s.match(/<img[^>]*class="EmbeddedMediaImage"[^>]*src="([^"]+)"/i);
    if (m) {
      const url = m[1].replaceAll('&amp;', '&');
      if (isAllowedUrl(url, true)) {
        found = [{ i: 0, url, thumb: url, video: false }];
      }
    }
  }

  return found;
}

export function isSameOriginAllowed(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    const reqUrl = new URL(request.url);
    return new URL(origin).origin === reqUrl.origin;
  } catch {
    return false;
  }
}
