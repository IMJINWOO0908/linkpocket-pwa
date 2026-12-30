import {
  limitedBody,
  extractMediaFromBody,
  isSameOriginAllowed,
  isValidShortcode,
  jsonResponse,
  MAX_TEXT_BYTES,
  safeFetch,
} from '../_lib/ig.js';

export async function onRequestGet(context) {
  const { request } = context;
  if (!isSameOriginAllowed(request)) {
    return jsonResponse({ error: '허용되지 않은 요청 출처입니다.', code: 'forbidden' }, 403);
  }

  const reqUrl = new URL(request.url);
  const id = (reqUrl.searchParams.get('id') || '').trim();
  if (!isValidShortcode(id)) {
    return jsonResponse(
      { error: '공개 Instagram 게시물 또는 릴스 링크를 확인해 주세요.', code: 'invalid_url' },
      400
    );
  }

  const attempts = [
    { name: 'embed', url: `https://www.instagram.com/p/${id}/embed/captioned/` },
    { name: 'plain', url: `https://www.instagram.com/p/${id}/embed/` },
    { name: 'page', url: `https://www.instagram.com/p/${id}/` },
    {
      name: 'query',
      url: `https://www.instagram.com/graphql/query/?doc_id=8845758582119845&variables=${encodeURIComponent(
        JSON.stringify({ shortcode: id })
      )}`,
    },
  ];

  for (const attempt of attempts) {
    try {
      const { response } = await safeFetch(attempt.url, {
        media: false,
        timeoutMs: 12000,
        headers: {
          Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });

      if (response.status !== 200) {
        response.body?.cancel().catch(() => {});
        if (response.status === 404) continue;
        const status = response.status;
        const code = status === 429 ? 'rate_limited' : status === 401 ? 'login_required' : 'upstream_blocked';
        return jsonResponse({code, error: 'Instagram 요청이 거부되었습니다 (HTTP ' + status + ').'}, status === 429 ? 429 : 502);
      }
      const text = await new Response(limitedBody(response, MAX_TEXT_BYTES)).text();
      if (/"LoginPage"|"login_and_signup_page"|"login_required"|<form[^>]+accounts\/login/i.test(text)) {
        return jsonResponse({code:'login_required',error:'Instagram에서 로그인을 요구합니다.'}, 502);
      }
      if (/"(?:challenge_required|checkpoint_required|feedback_required|rate_limit_error)"/i.test(text)) {
        return jsonResponse({code:'upstream_blocked',error:'Instagram이 요청을 제한했습니다.'}, 502);
      }
      const items = extractMediaFromBody(text, id);
      if (items.length > 0) {
        return jsonResponse({
          id,
          source: attempt.name,
          count: items.length,
          items,
        });
      }
    } catch (err) {
      return jsonResponse({code:err.code || 'upstream_error', error:err.code ? err.message : 'Instagram 연결에 실패했습니다.'}, err.code === 'timeout' ? 504 : 502);
    }
  }
  return jsonResponse(
    {
      code: 'not_found',
      error:
        '미디어를 찾지 못했습니다. 공개 게시물/릴스인지 확인해 주세요. (비공개·삭제·스토리 링크는 지원하지 않습니다.)',
    },
    404
  );
}
