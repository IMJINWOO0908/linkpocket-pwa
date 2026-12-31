(() => {
  const $ = (id) => document.getElementById(id);

  const input = $('link');
  const clearBtn = $('clear');
  const pasteBtn = $('paste');
  const grid = $('grid');
  const emptyState = $('emptyState');
  const hint = $('hint');
  const loader = $('loader');
  const retryBtn = $('retryBtn');
  const summary = $('summary');
  const allBtn = $('all');
  const shareBtn = $('shareBtn');
  const dlBtn = $('dlBtn');
  const dest = $('dest');
  const progressWrap = $('progressWrap');
  const progressBar = $('progressBar');
  const progressFill = $('progressFill');
  const progressText = $('progressText');
  const updateToast = $('updateToast');
  const updateReloadBtn = $('updateReloadBtn');

  const IG_URL_RE =
    /^(?:https?:\/\/)?(?:(?:www|m)\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{5,30})(?:[/?#]|$)/i;

  let items = [];
  let code = '';
  let version = 0;
  let timer = null;
  let busy = false;
  let prepared = null;
  let progressTimer;
  let waitingWorker = null;
  let activeObjectUrls = [];
  const DOWNLOAD_STAGGER_MS = 500;

  function hasFileShare() {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function revokeThumbs() {
    for (const u of activeObjectUrls) URL.revokeObjectURL(u);
    activeObjectUrls = [];
  }

  function setStatus(text, isError = false) {
    dest.textContent = text;
    dest.classList.toggle('error', isError);
  }

  function setEmptyMessage(text, { loading = false, error = false, canRetry = false } = {}) {
    hint.textContent = text;
    loader.hidden = !loading;
    emptyState.classList.toggle('error', error);
    retryBtn.hidden = !canRetry;
  }

  function setProgress(pct, label) {
    if (pct === null) {
      progressWrap.hidden = true;
      progressFill.style.width = '0%';
      progressBar.setAttribute('aria-valuenow', '0');
      progressText.textContent = '0%';
      return;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    progressWrap.hidden = false;
    progressFill.style.width = clamped + '%';
    progressBar.setAttribute('aria-valuenow', String(clamped));
    progressText.textContent = label || clamped + '%';
  }

  function updateControls() {
    const selected = items.filter((x) => x.selected);
    const n = selected.length;
    summary.textContent = items.length ? `${n} / ${items.length} 선택` : '';
    allBtn.hidden = !items.length;
    allBtn.disabled = busy || !items.length;
    allBtn.textContent = n && n === items.length ? '전체 해제' : '전체 선택';
    clearBtn.hidden = !input.value || busy;
    pasteBtn.hidden = busy;
    input.disabled = busy;

    const canShareFiles = hasFileShare();
    shareBtn.disabled = busy || !n;
    prepared = null;
    shareBtn.textContent = canShareFiles ? '사진 앱 저장' : '파일 저장';
    shareBtn.title = canShareFiles ? '공유 시트에서 이미지/비디오 저장' : '이 브라우저는 파일 공유를 지원하지 않습니다.';
    dlBtn.disabled = busy || !n;

    if (busy) {
      dlBtn.textContent = '처리 중…';
    } else if (n === 1) {
      dlBtn.textContent = '↓  낱장 다운로드';
    } else if (n > 1) {
      dlBtn.textContent = `↓  ${n}개 낱장 다운로드`;
    } else {
      dlBtn.textContent = '낱장 다운로드';
    }

    for (const x of items) {
      if (x.btn) {
        x.btn.setAttribute('aria-pressed', String(x.selected));
        x.btn.disabled = busy;
      }
      if (x.link) {
        x.link.classList.toggle('is-disabled', busy);
        x.link.setAttribute('aria-disabled', String(busy));
        x.link.tabIndex = busy ? -1 : 0;
      }
      if (x.shareBtn) x.shareBtn.disabled = busy;
    }
  }

  function resetPreview(message = '링크를 입력하면 사진과 영상이 여기에 표시됩니다.') {
    clearTimeout(timer);
    version++;
    revokeThumbs();
    items = [];
    code = '';
    grid.textContent = '';
    setEmptyMessage(message);
    setStatus('저장 위치 · 사진 앱 공유 또는 낱장 다운로드');
    setProgress(null);
    updateControls();
  }

  async function fetchPreview() {
    clearTimeout(timer);
    if (busy) return;
    const raw = input.value.trim();
    if (!raw) {
      resetPreview();
      return;
    }
    const m = raw.match(IG_URL_RE);
    if (!m) {
      resetPreview();
      setEmptyMessage('공개 Instagram 게시물(/p/) 또는 릴스(/reel/) 링크를 확인하세요.', { error: true });
      return;
    }

    const v = ++version;
    const id = m[1];
    code = id;
    revokeThumbs();
    items = [];
    grid.textContent = '';
    setProgress(null);
    setEmptyMessage('공개 게시물을 확인하고 있습니다…', { loading: true });
    updateControls();

    try {
      const res = await fetch(`/api/fetch?id=${encodeURIComponent(id)}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (v !== version) return;

      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }

      if (v !== version) return;
      if (!res.ok || !Array.isArray(data.items) || !data.items.length) {
        const msg =
          data.error ||
          '미디어를 찾지 못했습니다. 공개 게시물 여부와 네트워크 상태를 확인해 주세요.';
        setEmptyMessage(msg, { error: true, canRetry: true });
        return;
      }

      items = data.items.map((x, idx) => ({
        i: typeof x.i === 'number' ? x.i : idx,
        url: x.url,
        thumb: x.thumb || null,
        video: Boolean(x.video),
        selected: true,
        btn: null,
        img: null,
        link: null,
        shareBtn: null,
        preparedFile: null,
      }));

      setEmptyMessage('사진이나 영상을 눌러 선택을 변경하세요. 카드 아래 버튼으로 하나씩 저장할 수 있습니다.');
      const canShareFiles = hasFileShare();
      for (const x of items) {
        const itemEl = document.createElement('div');
        itemEl.className = 'media-item';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'media-card';
        btn.setAttribute('aria-pressed', 'true');

        const wrap = document.createElement('div');
        wrap.className = 'thumb-wrap';

        const img = document.createElement('img');
        img.alt = `${x.i + 1}번 ${x.video ? '영상' : '사진'} 미리보기`;
        img.decoding = 'async';

        const fallback = document.createElement('span');
        fallback.className = 'thumb-fallback';
        fallback.textContent = x.thumb ? '불러오는 중…' : '미리보기 없음';

        wrap.append(fallback, img);

        const kindText = `${x.i + 1}번 ${x.video ? '영상' : '사진'}`;
        const label = document.createElement('span');
        label.className = 'badge-kind';
        label.textContent = `${String(x.i + 1).padStart(2, '0')} ${x.video ? '▶ 영상' : '사진'}`;

        btn.append(wrap, label);
        btn.setAttribute('aria-label', `${kindText} 선택 전환`);
        btn.onclick = () => {
          x.selected = !x.selected;
          updateControls();
        };

        const actions = document.createElement('div');
        actions.className = 'item-actions';

        const link = document.createElement('a');
        link.className = 'item-action item-download';
        link.href = mediaDownloadUrl(code, x);
        link.setAttribute('download', '');
        link.textContent = '↓ 저장';
        link.setAttribute('aria-label', `${kindText} 개별 다운로드`);
        link.title = `${kindText} 낱장 다운로드`;
        link.onclick = (e) => {
          if (busy) {
            e.preventDefault();
            return;
          }
          setStatus(`${kindText}을 낱장 다운로드합니다…`);
        };
        actions.append(link);

        let shareItemBtn = null;
        if (canShareFiles) {
          shareItemBtn = document.createElement('button');
          shareItemBtn.type = 'button';
          shareItemBtn.className = 'item-action item-share';
          shareItemBtn.textContent = '공유';
          shareItemBtn.setAttribute('aria-label', `${kindText} 공유 · 사진 앱에 저장`);
          shareItemBtn.title = `${kindText} 공유 시트에서 사진 앱에 저장`;
          shareItemBtn.onclick = () => shareSingleItem(x);
          actions.append(shareItemBtn);
        }

        x.btn = btn;
        x.img = img;
        x.fallback = fallback;
        x.link = link;
        x.shareBtn = shareItemBtn;
        itemEl.append(btn, actions);
        grid.append(itemEl);
      }
      updateControls();
      loadThumbs(v, items.slice());
    } catch {
      if (v !== version) return;
      setEmptyMessage('네트워크 오류가 발생했습니다. 연결 상태를 확인하고 다시 시도해 주세요.', {
        error: true,
        canRetry: true,
      });
    }
  }

  async function loadThumbs(v, queue) {
    async function worker() {
      while (v === version && queue.length) {
        const x = queue.shift();
        if (!x.thumb) continue;
        try {
          const res = await fetch(`/api/thumb?url=${encodeURIComponent(x.thumb)}`, {
            cache: 'no-store',
          });
          if (v !== version) return;
          if (!res.ok) throw new Error('thumb fail');
          const blob = await res.blob();
          if (v !== version) return;
          const objUrl = URL.createObjectURL(blob);
          activeObjectUrls.push(objUrl);
          x.img.onload = () => {
            x.img.classList.add('loaded');
            x.fallback.hidden = true;
          };
          x.img.src = objUrl;
        } catch {
          if (x.fallback) x.fallback.textContent = '미리보기 없음';
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  }

  function extFromMime(mime, fallbackVideo) {
    const clean = (mime || '').split(';')[0].trim().toLowerCase();
    const map = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/heic': 'heic',
      'video/mp4': 'mp4',
      'video/quicktime': 'mov',
      'video/webm': 'webm',
    };
    return map[clean] || (fallbackVideo ? 'mp4' : 'jpg');
  }

  function mediaDownloadUrl(shortcode, item) {
    const baseName = `${shortcode}_${String(item.i + 1).padStart(2, '0')}`;
    return `/api/download?url=${encodeURIComponent(item.url)}&name=${encodeURIComponent(baseName)}&v=${item.video ? '1' : '0'}`;
  }

  async function downloadBlobWithProgress(item, onChunk) {
    const baseName = `${code}_${String(item.i + 1).padStart(2, '0')}`;
    const res = await fetch(mediaDownloadUrl(code, item), { cache: 'no-store' });
    if (!res.ok) {
      let msg = '미디어 다운로드에 실패했습니다.';
      try {
        const j = await res.json();
        if (j.error) msg = j.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }

    const mime = res.headers.get('Content-Type') || (item.video ? 'video/mp4' : 'image/jpeg');
    const total = Number(res.headers.get('Content-Length') || 0);
    const limit = 100 * 1024 * 1024;
    if (total > limit) throw new Error('파일이 100MB를 초과합니다.');
    const ext = extFromMime(mime, item.video);
    const filename = `${baseName}.${ext}`;

    if (!res.body || !res.body.getReader) {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (!buf.length || buf.length > limit || (total && buf.length !== total)) throw new Error('파일 크기를 확인하세요.');
      if (onChunk) onChunk(buf.byteLength, buf.byteLength);
      return { filename, mime, data: buf };
    }

    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (received + value.length > limit) {
        await reader.cancel();
        throw new Error('파일이 100MB를 초과합니다.');
      }
      chunks.push(value);
      received += value.byteLength;
      if (onChunk) onChunk(received, total);
    }

    if (!received || (total && total !== received)) throw new Error('파일 전송이 중단되었습니다.');
    const data = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      data.set(c, offset);
      offset += c.byteLength;
    }
    return { filename, mime, data };
  }

  function triggerBrowserDownload(blob, filename) {
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
  }

  function saveSingleFile(fileObj) {
    triggerBrowserDownload(new Blob([fileObj.data], { type: fileObj.mime }), fileObj.filename);
  }

  async function sharePreparedFiles(downloaded) {
    const files = downloaded.map((d) => new File([d.data], d.filename, { type: d.mime }));
    if (typeof navigator.canShare !== 'function' || !navigator.canShare({ files })) return 'unsupported';
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (err) {
      return err && err.name === 'AbortError' ? 'canceled' : 'failed';
    }
  }

  async function handleDownload(mode) {
    const queued = items.filter((x) => x.selected);
    if (!queued.length || busy) return;

    busy = true;
    updateControls();
    clearTimeout(progressTimer);
    setProgress(0, '0%');

    const downloaded = [];
    let failCount = 0;
    let failure = '';
    let pending = null;

    const onProgress = (idx) => (got, total) => {
      const partPct = total > 0 ? Math.min(1, got / total) : 0;
      const overall = ((idx + partPct) / queued.length) * 100;
      setProgress(
        overall,
        total ? `${Math.round(overall)}%` : `${idx + 1}/${queued.length} · ${(got / 1048576).toFixed(1)} MB`
      );
    };

    try {
      if (mode === 'share') {
        for (let idx = 0; idx < queued.length; idx++) {
          const item = queued[idx];
          setStatus(`${idx + 1} / ${queued.length} 공유 준비 중…`);
          try {
            const fileObj = await downloadBlobWithProgress(item, onProgress(idx));
            downloaded.push({ item, ...fileObj });
          } catch (err) {
            failCount++;
            failure = err.message;
          }
        }

        if (!downloaded.length) {
          setProgress(null);
          setStatus(failure || '다운로드에 실패했습니다. 링크 만료나 서버 차단 여부를 확인하세요.', true);
          return;
        }

        setProgress(100, '100%');

        if (hasFileShare()) {
          if (navigator.userActivation?.isActive) await shareFiles(downloaded, failCount);
          else pending = { downloaded, failCount };
        } else {
          await saveDownloadedFiles(downloaded, failCount);
        }
      } else {
        // Individual (one-by-one) downloads — never bundled.
        for (let idx = 0; idx < queued.length; idx++) {
          const item = queued[idx];
          setStatus(`${idx + 1} / ${queued.length} 낱장 다운로드 중…`);
          try {
            const fileObj = await downloadBlobWithProgress(item, onProgress(idx));
            saveSingleFile(fileObj);
            item.selected = false;
            updateControls();
            downloaded.push({ item, filename: fileObj.filename });
          } catch (err) {
            failCount++;
            failure = err.message;
          }
          if (idx < queued.length - 1) await sleep(DOWNLOAD_STAGGER_MS);
        }

        if (!downloaded.length) {
          setProgress(null);
          setStatus(failure || '다운로드에 실패했습니다. 링크 만료나 서버 차단 여부를 확인하세요.', true);
          return;
        }

        setProgress(100, '100%');
        setStatus(
          `${downloaded.length}개 낱장 다운로드 완료 · 각 파일이 따로 저장됩니다(파일 앱 > 다운로드).` +
            (failCount ? ` · ${failCount}개 실패` : '')
        );
      }
    } catch {
      setStatus('파일을 준비하지 못했습니다. 선택 개수를 줄여 주세요.', true);
    } finally {
      busy = false;
      updateControls();
      if (pending) {
        prepared = pending;
        shareBtn.textContent = '공유 열기';
        setStatus('파일 준비 완료 · 공유 열기를 눌러 주세요.');
      }
      progressTimer = setTimeout(() => {
        if (!busy) setProgress(null);
      }, 1800);
    }
  }

  async function shareFiles(downloaded, failCount) {
    const result = await sharePreparedFiles(downloaded);
    if (result === 'shared') {
      for (const d of downloaded) d.item.selected = false;
      setStatus(
        `${downloaded.length}개 공유 완료 · 공유 시트에서 '이미지/비디오 저장'을 선택하세요.` +
          (failCount ? ` · ${failCount}개 실패` : '')
      );
      return;
    }
    // Canceled, denied or unsupported file sharing falls back to individual downloads.
    await saveDownloadedFiles(downloaded, failCount);
  }

  async function saveDownloadedFiles(downloaded, failCount) {
    for (let idx = 0; idx < downloaded.length; idx++) {
      const d = downloaded[idx];
      saveSingleFile(d);
      d.item.selected = false;
      updateControls();
      if (idx < downloaded.length - 1) await sleep(DOWNLOAD_STAGGER_MS);
    }
    setStatus(
      (downloaded.length === 1
        ? `1개 낱장 다운로드 완료 (${downloaded[0].filename})`
        : `${downloaded.length}개 낱장 다운로드 완료 · 각 파일이 따로 저장됩니다(파일 앱 > 다운로드).`) +
        (failCount ? ` · ${failCount}개 실패` : '')
    );
  }

  async function shareSingleItem(item) {
    if (busy || !item.shareBtn) return;
    const btnEl = item.shareBtn;
    const kindText = `${item.i + 1}번 ${item.video ? '영상' : '사진'}`;
    busy = true;
    updateControls();

    let d = item.preparedFile;
    if (!d) {
      btnEl.textContent = '준비 중…';
      try {
        const fileObj = await downloadBlobWithProgress(item, null);
        d = { item, ...fileObj };
      } catch (err) {
        btnEl.textContent = '공유';
        busy = false;
        updateControls();
        setStatus(err.message || '파일을 준비하지 못했습니다.', true);
        return;
      }
      if (!navigator.userActivation?.isActive) {
        item.preparedFile = d;
        btnEl.textContent = '공유 열기';
        busy = false;
        updateControls();
        setStatus(`${kindText} 준비 완료 · '공유 열기'를 눌러 사진 앱에 저장하세요.`);
        return;
      }
    }

    const result = await sharePreparedFiles([d]);
    if (result === 'shared') {
      item.preparedFile = null;
      item.selected = false;
      btnEl.textContent = '공유';
      setStatus(`${kindText} 공유 완료 · 공유 시트에서 '이미지/비디오 저장'을 선택하세요.`);
    } else if (result === 'unsupported') {
      item.preparedFile = null;
      btnEl.textContent = '공유';
      saveSingleFile(d);
      setStatus(`${kindText}을 낱장 다운로드했습니다.`);
    } else {
      item.preparedFile = d;
      btnEl.textContent = '공유 열기';
      setStatus(`공유 시트를 열지 못했습니다. '공유 열기'를 다시 눌러 주세요.`);
    }
    busy = false;
    updateControls();
  }

  // Events
  input.oninput = () => {
    resetPreview();
    if (!input.value.trim()) {
      return;
    }
    timer = setTimeout(fetchPreview, 500);
  };

  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      clearTimeout(timer);
      input.blur();
      fetchPreview();
    }
  };

  clearBtn.onclick = () => {
    input.value = '';
    resetPreview();
    input.focus();
  };

  pasteBtn.onclick = async () => {
    try {
      const snapshot = version;
      const text = await navigator.clipboard.readText();
      if (busy || version !== snapshot) return;
      if (text && text.trim()) {
        input.value = text.trim();
        updateControls();
        fetchPreview();
      } else {
        setStatus('클립보드가 비어 있습니다.', true);
      }
    } catch {
      input.focus();
      setStatus('입력창을 길게 눌러 붙여넣기를 선택해 주세요.');
    }
  };

  retryBtn.onclick = fetchPreview;

  allBtn.onclick = () => {
    const on = !items.every((x) => x.selected);
    items.forEach((x) => (x.selected = on));
    updateControls();
  };

  shareBtn.onclick = async () => {
    if (!prepared) return handleDownload('share');
    const batch = prepared;
    busy = true;
    updateControls();
    try { await shareFiles(batch.downloaded, batch.failCount); }
    catch { setStatus('파일 저장에 실패했습니다.', true); }
    finally { busy = false; updateControls(); }
  };
  dlBtn.onclick = () => handleDownload('download');

  // Dialogs
  $('noticeBtn').onclick = () => $('noticeDialog').showModal();
  $('installHelpBtn').onclick = () => $('installDialog').showModal();
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.onclick = () => {
      const target = document.getElementById(btn.getAttribute('data-close'));
      if (target && target.open) target.close();
    };
  });
  document.querySelectorAll('dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  });

  // Service Worker registration + update prompt
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        if (reg.waiting) {
          waitingWorker = reg.waiting;
          updateToast.hidden = false;
        }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = nw;
              updateToast.hidden = false;
            }
          });
        });
      } catch {
        // SW unavailable (e.g. non-HTTPS local preview)
      }
    });

    let refreshing = false;
    let controlled = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!controlled) { controlled = true; return; }
      if (refreshing) return;
      if (busy) { waitingWorker = null; updateToast.hidden = false; return; }
      refreshing = true;
      window.location.reload();
    });
  }

  updateReloadBtn.onclick = () => {
    if (busy) return;
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  };

  updateControls();
})();
