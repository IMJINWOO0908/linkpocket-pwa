import {
  limitedBody,
  inferExtension,
  isAllowedUrl,
  isSameOriginAllowed,
  jsonResponse,
  MAX_DOWNLOAD_BYTES,
  safeFetch,
  sanitizeFilename,
} from '../_lib/ig.js';

export async function onRequestGet(context) {
  const { request } = context;
  if (!isSameOriginAllowed(request)) {
    return jsonResponse({ error: '허용되지 않은 요청 출처입니다.', code: 'forbidden' }, 403);
  }

  const reqUrl = new URL(request.url);
  const target = reqUrl.searchParams.get('url') || '';
  const requestedName = reqUrl.searchParams.get('name') || 'linkpocket_media';
  const isVideoHint = reqUrl.searchParams.get('v') === '1';

  if (!isAllowedUrl(target, true)) {
    return jsonResponse({ error: '허용되지 않은 미디어 도메인입니다.', code: 'invalid_url' }, 400);
  }

  try {
    const { response, finalUrl } = await safeFetch(target, {
      media: true,
      timeoutMs: 60000,
    });

    if (response.status !== 200) {
      response.body?.cancel().catch(() => {});
      return jsonResponse(
        { error: '미디어를 다운로드하지 못했습니다. 링크가 만료되었거나 차단되었습니다.', code: 'upstream_error' },
        502
      );
    }

    const lenHeader = Number(response.headers.get('Content-Length') || 0);
    if (lenHeader > MAX_DOWNLOAD_BYTES) {
      response.body?.cancel().catch(() => {});
      return jsonResponse({ error: '파일 크기가 100MB를 초과하여 무료 프록시에서 처리할 수 없습니다.', code: 'too_large' }, 413);
    }

    const info = inferExtension(response.headers.get('Content-Type') || '', finalUrl, isVideoHint);
    if (!info || !response.body) {
      response.body?.cancel().catch(() => {});
      return jsonResponse({code:'unsupported_type',error:'지원하지 않는 미디어 형식입니다.'}, 415);
    }
    const base = sanitizeFilename(requestedName).replace(/\..*$/, '') || 'linkpocket_media';
    const fileName = `${base}.${info.ext}`;

    const headers = new Headers({
      'Content-Type': info.mime,
      'Content-Disposition': `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (lenHeader > 0 && !response.headers.has("Content-Encoding")) {
      headers.set('Content-Length', String(lenHeader));
    }

    return new Response(limitedBody(response, MAX_DOWNLOAD_BYTES, 60000), {
      status: 200,
      headers,
    });
  } catch (err) {
    return jsonResponse(
      { error: (err.code === 'login_required' && err.message) || '다운로드 중 오류가 발생했습니다.', code: err.code || 'upstream_error' },
      err.code === 'timeout' ? 504 : 502
    );
  }
}
