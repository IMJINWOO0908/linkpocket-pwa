import {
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

  let sawLoginWall = false;
  let sawRateLimit = false;
  let sawBlocked = false;
  let sawNotFound = false;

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

      if (response.status === 429) {
        sawRateLimit = true;
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        sawBlocked = true;
        continue;
      }
      if (response.status === 404) {
        sawNotFound = true;
        continue;
      }
      if (response.status !== 200) {
        continue;
      }

      const contentLength = Number(response.headers.get('Content-Length') || 0);
      if (contentLength > MAX_TEXT_BYTES) continue;

      const text = await response.text();
      if (text.length > MAX_TEXT_BYTES) continue;

      if (/LoginPage|"login_and_signup_page"|accounts\/login/.test(text) && !text.includes('contextJSON')) {
        sawLoginWall = true;
        continue;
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
      if (err.code === 'login_required') sawLoginWall = true;
      else if (err.code === 'timeout') {
        sawBlocked = true;
      }
    }
  }

  if (sawRateLimit) {
    return jsonResponse(
      {
        code: 'rate_limited',
        error:
          '무료 서버 요청 한도가 Instagram 측에서 일시 제한되었습니다. 잠시 후 다시 시도하거나 원본 링크에서 직접 확인해 주세요.',
      },
      429
    );
  }
  if (sawLoginWall) {
    return jsonResponse(
      {
        code: 'login_required',
        error:
          'Instagram이 현재 서버 IP에 로그인 화면을 반환했습니다. 비공개 게시물이거나 무료 서버 IP가 제한된 상태일 수 있습니다.',
      },
      502
    );
  }
  if (sawBlocked && !sawNotFound) {
    return jsonResponse(
      {
        code: 'upstream_blocked',
        error:
          'Instagram이 무료 서버의 요청을 차단하거나 응답을 지연했습니다. 공개 게시물인지 확인하고 잠시 후 다시 시도해 주세요.',
      },
      502
    );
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
