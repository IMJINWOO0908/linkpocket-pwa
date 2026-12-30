import {
  limitedBody,
  isAllowedUrl,
  isSameOriginAllowed,
  jsonResponse,
  MAX_THUMB_BYTES,
  safeFetch,
} from '../_lib/ig.js';

export async function onRequestGet(context) {
  const { request } = context;
  if (!isSameOriginAllowed(request)) {
    return jsonResponse({ error: '허용되지 않은 요청 출처입니다.', code: 'forbidden' }, 403);
  }

  const reqUrl = new URL(request.url);
  const target = reqUrl.searchParams.get('url') || '';
  if (!isAllowedUrl(target, true)) {
    return jsonResponse({ error: '허용되지 않은 미디어 도메인입니다.', code: 'invalid_url' }, 400);
  }

  try {
    const { response } = await safeFetch(target, {
      media: true,
      timeoutMs: 15000,
    });

    if (response.status !== 200) {
      response.body?.cancel().catch(() => {});
      return jsonResponse({ error: '미리보기 이미지를 불러오지 못했습니다.', code: 'upstream_error' }, 502);
    }

    const contentType = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp|avif|gif|heic)$/.test(contentType)) {
      response.body?.cancel().catch(() => {});
      return jsonResponse({ error: '이미지 형식이 아닙니다.', code: 'unsupported_type' }, 415);
    }

    const len = Number(response.headers.get('Content-Length') || 0);
    if (len > MAX_THUMB_BYTES) {
      response.body?.cancel().catch(() => {});
      return jsonResponse({ error: '미리보기 이미지가 너무 큽니다.', code: 'too_large' }, 413);
    }

    const buf = await new Response(limitedBody(response, MAX_THUMB_BYTES)).arrayBuffer();
    if (buf.byteLength > MAX_THUMB_BYTES) {
      return jsonResponse({ error: '미리보기 이미지가 너무 큽니다.', code: 'too_large' }, 413);
    }

    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (err) {
    return jsonResponse(
      { error: (err.code === 'login_required' && err.message) || '미리보기 오류', code: err.code || 'upstream_error' },
      err.code === 'too_large' ? 413 : err.code === 'timeout' ? 504 : 502
    );
  }
}
