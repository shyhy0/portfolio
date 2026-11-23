(function () {
  'use strict';

  /* ============================================================
     설정 / 콘텐츠
     ============================================================ */
  const DATA_VERSION = '5'; // data.json 수정 시 올리면 캐시가 무효화됩니다
  const SITE_NAME = '문혜영 · 프론트엔드 개발자 포트폴리오';
  const CATEGORIES = ['전체', '지자체', '국가기관', '교육기관', '연구기관', '박물관', '병원', '기타'];
  // 프로젝트 구분 — data.json의 "type" 값과 일치해야 합니다. 한 프로젝트가 여러 구분이면 배열로 씁니다: "type": ["아카이브", "홈페이지"]
  // (값이 없으면 필터 '전체'에서만 보입니다)
  const TYPES = ['전체', '홈페이지', '아카이브', '내부시스템', 'KIOSK', '빅데이터'];

  /* ============================================================
     유틸
     ============================================================ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const hasText = (v) => typeof v === 'string' && v.trim() !== '';
  // type은 문자열 하나 또는 배열 모두 허용 → 항상 배열로 통일
  const typesOf = (d) => (Array.isArray(d.type) ? d.type : [d.type]).filter(Boolean);
  // JSON 문장 안의 <br> 또는 줄바꿈(\n)만 줄바꿈으로 인정하고, 그 외 HTML은 전부 이스케이프합니다.
  const BR_RE = /(?:<br\s*\/?>\s*)+|\r?\n/gi;
  const escBr = (s) => String(s == null ? '' : s).split(BR_RE).map(esc).join('<br>');
  const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '');

  function periodKey(p) {
    const years = String(p).match(/\d{4}/g) || [];
    return [parseInt(years[0] || 0, 10), parseInt(years[years.length - 1] || 0, 10)];
  }

  /* ============================================================
     테마
     ============================================================ */
  const SUN = '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>';
  const MOON = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"></path>';
  const root = document.documentElement;
  const themeBtn = $('#themeToggle');
  const themeIcon = $('#themeIcon');

  function currentTheme() {
    const t = root.getAttribute('data-theme');
    if (t === 'light' || t === 'dark') return t;
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyTheme(mode) {
    root.setAttribute('data-theme', mode);
    // 아이콘은 "현재 모드"를 보여주고, 레이블은 눌렀을 때 일어나는 동작을 알려줍니다.
    themeIcon.innerHTML = mode === 'dark' ? MOON : SUN;
    themeBtn.setAttribute('aria-label', mode === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
  }
  applyTheme(currentTheme());
  themeBtn.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    themeIcon.classList.remove('spin');
    void themeIcon.getBoundingClientRect();
    themeIcon.classList.add('spin');
    try { localStorage.setItem('portfolio-theme', next); } catch (e) { /* storage unavailable */ }
  });

  /* ============================================================
     데이터 로딩 (한 번만 불러와 캐시)
     ============================================================ */
  // data.json(프로젝트)과 profile.json(소개·경력·역량)을 같은 방식으로 한 번만 불러와 캐시합니다.
  const jsonCache = {};
  function loadJson(name) {
    if (!jsonCache[name]) {
      jsonCache[name] = fetch('./' + name + '?v=' + encodeURIComponent(DATA_VERSION))
        .then((res) => {
          if (!res.ok) throw new Error(name + ' HTTP ' + res.status);
          return res.json();
        })
        .catch((err) => {
          delete jsonCache[name]; // 다시 시도할 수 있도록 초기화
          throw err;
        });
    }
    return jsonCache[name];
  }
  const loadData = () => loadJson('data.json');
  const loadProfile = () => loadJson('profile.json');


  /* ============================================================
     모션 (1단계: 미세 모션 · 2단계: 도트 그리드/카드 틸트)
     - prefers-reduced-motion이면 전부 정지 상태로 두고, 터치 기기는 도트 그리드를 정적으로 그립니다.
     ============================================================ */
  const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mqFine = window.matchMedia('(pointer: fine)');

  // Genesis의 유일한 장식 요소: 포인터에 반응하는 도트 그리드 (2D canvas, 라이브러리 없음)
  function initDotGrid(host) {
    const canvas = document.createElement('canvas');
    canvas.className = 'dotgrid';
    canvas.setAttribute('aria-hidden', 'true');
    host.prepend(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => canvas.remove();

    const GAP = 24;     // 4px 그리드의 배수
    const RADIUS = 140; // 포인터 영향 반경
    const ptr = { x: 0, y: 0, tx: 0, ty: 0, e: 0, target: 0 };
    let w = 0, h = 0, cols = 0, rows = 0;
    let raf = 0, visible = true, colors = { base: '#6B6B6B', hot: '#6366F1' };

    const readColors = () => {
      const cs = getComputedStyle(root);
      colors = {
        base: cs.getPropertyValue('--text-2').trim() || colors.base,
        hot: cs.getPropertyValue('--primary').trim() || colors.hot
      };
    };

    function draw() {
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          let x = j * GAP + GAP / 2;
          let y = i * GAP + GAP / 2;
          let k = 0;
          if (ptr.e > 0.01) {
            const dx = x - ptr.x, dy = y - ptr.y;
            const d = Math.hypot(dx, dy);
            k = Math.max(0, 1 - d / RADIUS);
            k = k * k * ptr.e;
            if (d > 0.01) { x += (dx / d) * k * 8; y += (dy / d) * k * 8; } // 포인터에서 살짝 밀려남
          }
          ctx.globalAlpha = k > 0.02 ? 0.35 + 0.6 * k : 0.35;
          ctx.fillStyle = k > 0.02 ? colors.hot : colors.base;
          ctx.beginPath();
          ctx.arc(x, y, 1 + k * 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    function tick() {
      ptr.x += (ptr.tx - ptr.x) * 0.18;
      ptr.y += (ptr.ty - ptr.y) * 0.18;
      ptr.e += (ptr.target - ptr.e) * 0.12;
      draw();
      // 포인터가 떠나 잔상이 사라지면 루프를 멈춰 CPU를 쓰지 않습니다.
      raf = visible && (ptr.target > 0 || ptr.e > 0.01) ? requestAnimationFrame(tick) : 0;
    }
    const kick = () => { if (!raf && visible) raf = requestAnimationFrame(tick); };

    function resize() {
      const r = host.getBoundingClientRect();
      w = r.width; h = r.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / GAP);
      rows = Math.ceil(h / GAP);
      draw();
    }

    const interactive = () => mqFine.matches && !mqReduce.matches;
    const onMove = (e) => {
      if (e.pointerType !== 'mouse' || !interactive()) return;
      const r = host.getBoundingClientRect();
      ptr.tx = e.clientX - r.left;
      ptr.ty = e.clientY - r.top;
      if (ptr.e < 0.01) { ptr.x = ptr.tx; ptr.y = ptr.ty; } // 처음 들어올 때 멀리서 끌려오지 않게
      ptr.target = 1;
      kick();
    };
    const onLeave = () => { ptr.target = 0; kick(); };
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);

    const ro = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(host); else window.addEventListener('resize', resize);

    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible) kick(); })
      : null;
    if (io) io.observe(host);

    // 라이트/다크 전환 시 색을 다시 읽어 즉시 반영
    let ft = 0;
    const onFonts = () => { clearTimeout(ft); ft = setTimeout(() => { if (alive && N) build(); }, 120); };
    document.fonts.addEventListener('loadingdone', onFonts);
    const mo = new MutationObserver(() => { readColors(); draw(); });
    mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });

    readColors();
    resize();

    return () => {
      cancelAnimationFrame(raf);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
      if (io) io.disconnect();
      mo.disconnect();
      canvas.remove();
    };
  }

  // 스크롤로 화면에 들어올 때 순서대로 나타남 (모션 축소 설정이면 아예 적용하지 않아 내용이 항상 보입니다)
  function initReveal(scope) {
    if (mqReduce.matches || !('IntersectionObserver' in window)) return () => {};
    const items = $$('.job, .proj', scope);
    items.forEach((el, i) => { el.classList.add('will-reveal'); el.style.setProperty('--i', i % 4); });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    items.forEach((el) => io.observe(el));
    const safety = setTimeout(() => items.forEach((el) => el.classList.add('in')), 3000); // 만일의 경우 대비
    return () => { io.disconnect(); clearTimeout(safety); };
  }

  // 카드 입체감: 최대 4° 기울기 (마우스 전용)
  function initTilt(scope) {
    if (mqReduce.matches || !mqFine.matches) return;
    const MAX = 4;
    $$('[data-tilt]', scope).forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = `perspective(900px) rotateX(${(-py * MAX * 2).toFixed(2)}deg) rotateY(${(px * MAX * 2).toFixed(2)}deg) translateY(-2px)`;
      });
      el.addEventListener('pointerleave', () => { el.style.transform = ''; });
    });
  }

  /* ============================================================
     상단 메뉴: 프로필 · 경력사항 · 프로젝트 (스크롤 이동 + 현재 섹션 표시)
     ============================================================ */
  let pendingSec = null;
  function setNavActive(id) {
    $$('.nav-links a').forEach((a) => {
      if (a.dataset.sec === id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  }
  function scrollToSec(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: mqReduce.matches ? 'auto' : 'smooth', block: 'start' });
  }
  function goSection(id) {
    if (parseHash().path === '/') scrollToSec(id);
    else { pendingSec = id; location.hash = '#/'; }
  }
  function initNav() {
    $$('.nav-links a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); goSection(a.dataset.sec); }));
  }
  // 히어로(aria-labelledby="heroName")를 지나 스크롤하면 알약 메뉴가 나타납니다. 히어로가 없는 페이지에서는 항상 보입니다.
  function initNavReveal(hero) {
    const nav = $('.nav');
    if (!hero || !('IntersectionObserver' in window)) { nav.classList.remove('nav-hidden'); return () => {}; }
    nav.classList.add('nav-hidden');
    const io = new IntersectionObserver(([e]) => nav.classList.toggle('nav-hidden', e.isIntersecting), { rootMargin: '-80px 0px 0px 0px' });
    io.observe(hero);
    return () => { io.disconnect(); nav.classList.remove('nav-hidden'); };
  }
  function initScrollSpy() {
    const secs = ['profile', 'career', 'featured'].map((id) => document.getElementById(id)).filter(Boolean);
    if (!secs.length || !('IntersectionObserver' in window)) return () => {};
    const vis = new Set();
    const io = new IntersectionObserver((en) => {
      en.forEach((e) => { if (e.isIntersecting) vis.add(e.target.id); else vis.delete(e.target.id); });
      const cur = secs.find((x) => vis.has(x.id));
      setNavActive(cur ? cur.id : null);
    }, { rootMargin: '-120px 0px -55% 0px' });
    secs.forEach((x) => io.observe(x));
    return () => { io.disconnect(); setNavActive(null); };
  }

  /* ============================================================
     라우터 (#/ , #/projects?cat=&sort=&dir=)
     ============================================================ */
  const view = $('#view');
  const routes = {
    '/': { title: '이력서', render: renderResume },
    '/projects': { title: '프로젝트', render: renderProjects }
  };

  function parseHash() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, query = ''] = raw.split('?');
    return { path: path || '/', params: new URLSearchParams(query) };
  }

  // 내비 로고·푸터처럼 모든 페이지에 보이는 영역은 프로필 값으로 채웁니다.
  function applyProfileChrome(p) {
    const logo = $('.logo'); if (logo) logo.textContent = p.name;
    const fn = $('#footerName'); if (fn) fn.textContent = '© ' + p.name;
    const fe = $('#footerEmail'); if (fe) fe.textContent = p.email;
  }

  let renderToken = 0;
  let teardown = null; // 페이지를 떠날 때 정리할 것(애니메이션 루프, 옵저버 등)
  async function navigate(isFirst) {
    const { path, params } = parseHash();
    const route = routes[path] || routes['/'];
    const token = ++renderToken;
    if (teardown) { teardown(); teardown = null; }

    setNavActive(path === '/projects' ? 'featured' : null);

    const profile = await loadProfile().catch(() => null);
    if (token !== renderToken) return;
    if (profile) applyProfileChrome(profile);
    document.title = route.title + ' · ' + (profile ? profile.name : SITE_NAME);

    // 페이지 전환 페이드 (160ms)
    view.classList.remove('enter');
    void view.offsetWidth;
    view.classList.add('enter');

    await route.render(params, () => token === renderToken, profile);
    if (token !== renderToken) return; // 렌더 도중 다른 페이지로 이동한 경우

    if (!isFirst) {
      window.scrollTo(0, 0);
      const h1 = $('h1', view);
      if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    }
  }
  window.addEventListener('hashchange', () => navigate(false));

  /* ============================================================
     공통 헬퍼 (상세 모달 · 근속 기간 · 꾹 누르는 텍스트)
     ============================================================ */
  function openDetail(d) {
    if (!d) return;
    const modal = $('#detailModal');
    $('#detailOrg').textContent = d.organization;
    $('#detailTitle').textContent = d.project;
    const meta = $('#detailMeta');
    meta.textContent = '';
    [d.period, d.category, ...typesOf(d)].filter(Boolean).forEach((t) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = t;
      meta.appendChild(chip);
    });
    const showRole = hasText(d.role);
    const showCase = hasText(d.caseStudy);
    $('#detailRole').hidden = !showRole;
    $('#detailRoleText').textContent = showRole ? d.role.replace(BR_RE, '\n') : '';
    $('#detailCase').hidden = !showCase;
    $('#detailCaseText').textContent = showCase ? d.caseStudy.replace(BR_RE, '\n') : '';
    modal.showModal();
  }
  function initDialog() {
    const modal = $('#detailModal');
    $('#detailClose').addEventListener('click', () => modal.close());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });
  }

  // "2016.09 – 2026.07" → "9년 11개월", "2026.02 ~ 재직 중" → 오늘까지 계산 (시작·종료월 포함)
  function tenure(period) {
    const str = String(period), now = new Date();
    let sy, sm, ey, em, m = str.match(/(\d{4})\.(\d{1,2})\s*\D+?\s*(\d{4})\.(\d{1,2})/);
    if (m) { sy = +m[1]; sm = +m[2]; ey = +m[3]; em = +m[4]; }
    else {
      m = str.match(/(\d{4})\.(\d{1,2})\D+(재직|present)/i);
      if (!m) return '';
      sy = +m[1]; sm = +m[2]; ey = now.getFullYear(); em = now.getMonth() + 1;
    }
    const total = (ey - sy) * 12 + (em - sm) + 1;
    const y = Math.floor(total / 12), mo = total % 12;
    return [y ? y + '년' : '', mo ? mo + '개월' : ''].filter(Boolean).join(' ');
  }

  // 파티클 타이틀: 글자를 작은 알갱이로 그리고, 포인터가 닿으면 흩어졌다가 제자리로 돌아옵니다.
  function initParticleTitle(h, lines) {
    const cv = h.querySelector('canvas');
    if (!cv) return () => {};
    const ctx = cv.getContext('2d');
    const still = mqReduce.matches;
    const ptr = { x: -999, y: -999, on: false, r: 80 };
    let N = 0, hx, hy, x, y, vx, vy, sz, w = 0, hgt = 0, dpr = 1, raf = 0, color = '#fff', lastW = 0, alive = true, fam = '', fs = 0, lh = 0, baseTint = null, sprites = [];
    const BASE_ALPHA = 0.16; // 기본 텍스트의 진하기 (0~1)
    const FORCE = 2.2, BURST = 5.5; // 흩어지는 힘 (작을수록 천천히 퍼짐) / 클릭 시 힘
    const SPRING = 0.035, DRAG = 0.9; // 제자리로 돌아오는 힘 / 감쇠(클수록 오래 미끄러짐)
    const readColor = () => {
      color = getComputedStyle(h).color;
      const mk = (d, a) => {
        const c = document.createElement('canvas');
        c.width = c.height = Math.ceil(d * dpr) + 2;
        const g = c.getContext('2d');
        g.globalAlpha = a; g.fillStyle = color;
        g.beginPath(); g.arc(c.width / 2, c.height / 2, (d * dpr) / 2, 0, Math.PI * 2); g.fill();
        return c;
      };
      sprites = [2.2, 2.7, 3.2, 2.2, 2.7, 3.2].map((d, i) => mk(d, i < 3 ? 1 : 0.78));
      if (baseTint && baseTint._src) {
        const t = baseTint.getContext('2d');
        t.globalCompositeOperation = 'source-over';
        t.clearRect(0, 0, baseTint.width, baseTint.height);
        t.drawImage(baseTint._src, 0, 0);
        t.globalCompositeOperation = 'source-in';
        t.fillStyle = color;
        t.fillRect(0, 0, baseTint.width, baseTint.height);
      }
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, hgt);
      ctx.fillStyle = color;
      if (baseTint) { ctx.globalAlpha = BASE_ALPHA; ctx.drawImage(baseTint, 0, 0, w, hgt); ctx.globalAlpha = 1; }
      for (let i = 0; i < N; i++) {
        const sp = sprites[sz[i]], d = sp.width / dpr;
        ctx.drawImage(sp, x[i] - d / 2, y[i] - d / 2, d, d);
      }
    };
    const step = () => {
      const R = ptr.r, R2 = R * R;
      let energy = 0;
      for (let i = 0; i < N; i++) {
        if (ptr.on) {
          const dx = x[i] - ptr.x, dy = y[i] - ptr.y, d2 = dx * dx + dy * dy;
          if (d2 < R2 && d2 > 0.01) {
            const d = Math.sqrt(d2), f = (1 - d / R) * (ptr.r > 100 ? BURST : FORCE);
            vx[i] += (dx / d) * f; vy[i] += (dy / d) * f;
          }
        }
        vx[i] = (vx[i] + (hx[i] - x[i]) * SPRING) * DRAG;
        vy[i] = (vy[i] + (hy[i] - y[i]) * SPRING) * DRAG;
        x[i] += vx[i]; y[i] += vy[i];
        energy += Math.abs(vx[i]) + Math.abs(vy[i]) + Math.abs(hx[i] - x[i]) + Math.abs(hy[i] - y[i]);
      }
      ptr.r += (80 - ptr.r) * 0.08;
      return energy > N * 0.02;
    };
    const frame = () => { const moving = step(); draw(); raf = ptr.on || moving ? requestAnimationFrame(frame) : 0; };
    const kick = () => { if (!raf && !still) raf = requestAnimationFrame(frame); };

    const build = () => {
      fam = getComputedStyle(h).fontFamily;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(240, Math.floor(h.clientWidth));
      lastW = w;
      const off = document.createElement('canvas');
      const octx = off.getContext('2d');
      octx.font = `800 100px ${fam}`;
      const widest = Math.max(...lines.map((t) => octx.measureText(t).width));
      fs = Math.max(16, Math.min(76, (w * 0.94 * 100) / widest));
      lh = fs * 1.3;
      hgt = Math.ceil(lh * lines.length + fs * 0.2);
      // 글자는 딱 한 번, 화면 해상도(dpr)로 그리고 그 결과를 알갱이 샘플링과 밑글자 양쪽에 똑같이 사용합니다.
      off.width = Math.floor(w * dpr); off.height = Math.floor(hgt * dpr);
      octx.scale(dpr, dpr);
      octx.font = `800 ${fs}px ${fam}`;
      octx.textAlign = 'center'; octx.textBaseline = 'middle'; octx.fillStyle = '#000';
      lines.forEach((t, i) => octx.fillText(t, w / 2, lh * (i + 0.5) + fs * 0.1));
      const img = octx.getImageData(0, 0, off.width, off.height).data;
      // 촘촘하게 샘플링하고 알갱이를 살짝 흩뜨려 자갈 같은 질감을 냅니다. 빈틈은 연한 밑글자가 메웁니다.
      const gap = w * hgt > 700000 ? 3 : 2, half = gap >> 1, pts = [];
      for (let py = 0; py < hgt; py += gap) for (let px = 0; px < w; px += gap) {
        const sx = Math.min(off.width - 1, Math.round((px + half) * dpr)), sy = Math.min(off.height - 1, Math.round((py + half) * dpr));
        if (img[(sy * off.width + sx) * 4 + 3] > 128) pts.push(px + half + (Math.random() - 0.5) * 1.8, py + half + (Math.random() - 0.5) * 1.8);
      }
      baseTint = document.createElement('canvas');
      baseTint.width = off.width; baseTint.height = off.height;
      baseTint._src = off;
      N = pts.length / 2;
      hx = new Float32Array(N); hy = new Float32Array(N); x = new Float32Array(N); y = new Float32Array(N);
      vx = new Float32Array(N); vy = new Float32Array(N); sz = new Uint8Array(N);
      for (let i = 0; i < N; i++) { hx[i] = x[i] = pts[i * 2]; hy[i] = y[i] = pts[i * 2 + 1]; sz[i] = (Math.random() * 6) | 0; }
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(hgt * dpr);
      cv.style.height = hgt + 'px';
      readColor(); draw();
    };

    const local = (e) => { const r = cv.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; };
    if (!still) {
      cv.addEventListener('pointermove', (e) => { local(e); ptr.on = true; kick(); });
      cv.addEventListener('pointerdown', (e) => { local(e); ptr.on = true; ptr.r = 170; kick(); });
      ['pointerleave', 'pointercancel', 'pointerup'].forEach((ev) => cv.addEventListener(ev, () => { ptr.on = false; kick(); }));
    }
    const ready = Promise.all([document.fonts.load(`800 40px ${getComputedStyle(h).fontFamily}`, lines.join('')), document.fonts.ready]).catch(() => {});
    ready.then(() => { if (alive) build(); });
    let t = 0;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { if (alive && N && Math.floor(h.clientWidth) !== lastW) build(); }, 150); });
    ro.observe(h);
    const mo = new MutationObserver(() => { readColor(); if (N) draw(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { alive = false; cancelAnimationFrame(raf); clearTimeout(t); clearTimeout(ft); document.fonts.removeEventListener('loadingdone', onFonts); ro.disconnect(); mo.disconnect(); };
  }

  // 기술 스택 기본 아이콘 세트 (외부 이미지 없이 인라인 SVG). 공식 로고가 아닌 브랜드 색상의 약식 배지입니다.
  // stack 항목은 문자열("HTML") 또는 { "name": "...", "icon": "이미지 URL" } 로 적을 수 있고, icon을 주면 그 이미지를 씁니다.
  const BADGES = {
    html: ['#E34F26', '#fff', 'H5'], css: ['#1572B6', '#fff', 'C3'], scss: ['#CC6699', '#fff', 'Ss'], js: ['#F7DF1E', '#222', 'JS'],
    ts: ['#3178C6', '#fff', 'TS'], jquery: ['#0769AD', '#fff', 'jQ'], vue: ['#42B883', '#fff', 'V'], react: ['#20232A', '#61DAFB', 'Re'],
    bootstrap: ['#7952B3', '#fff', 'B'], tailwind: ['#06B6D4', '#fff', 'Tw'], webpack: ['#1C78C0', '#fff', 'Wp'], storybook: ['#FF4785', '#fff', 'Sb'],
    figma: ['#A259FF', '#fff', 'Fg'], git: ['#F05032', '#fff', 'Git'], svn: ['#809CC9', '#fff', 'SVN'], node: ['#339933', '#fff', 'Nd']
  };
  const GLYPHS = {
    a11y: '<circle cx="24" cy="14" r="3.5"/><path d="M13 20.5h22M24 20.5V29m0 0l-5.5 8.5M24 29l5.5 8.5"/>',
    bem: '<rect x="11" y="11" width="26" height="26" rx="3"/><rect x="17" y="17" width="14" height="14" rx="2"/><rect x="22" y="22" width="4" height="4" rx="1"/>',
    responsive: '<rect x="9" y="13" width="22" height="15" rx="2"/><rect x="26" y="21" width="12" height="17" rx="2" style="fill:var(--bg-alt)"/><path d="M15 33h8"/>',
    design: '<path d="M13 36l2-8 14-14 6 6-14 14-8 2z"/><path d="M26 17l5 5"/>'
  };
  const TECH_RULES = [
    [/^html/, 'html'], [/^(scss|sass)/, 'scss'], [/^css/, 'css'], [/^(javascript|js)/, 'js'], [/^(typescript|ts$)/, 'ts'], [/^jquery/, 'jquery'],
    [/^vue/, 'vue'], [/^react/, 'react'], [/^bootstrap/, 'bootstrap'], [/^tailwind/, 'tailwind'], [/^webpack/, 'webpack'], [/^storybook/, 'storybook'],
    [/^figma/, 'figma'], [/^git/, 'git'], [/^svn/, 'svn'], [/^node/, 'node'],
    [/kwcag|wcag|접근성|^wa/, 'a11y'], [/^bem/, 'bem'], [/반응형/, 'responsive'], [/ui\/?ux|디자인/, 'design']
  ];
  const techIcon = (t) => {
    const o = typeof t === 'string' ? { name: t } : t;
    if (o.icon) return `<span class="tech-logo is-img"><img src="${esc(o.icon)}" alt="" loading="lazy" width="28" height="28"></span>`;
    const key = String(o.name).toLowerCase().replace(/\s/g, '');
    const hit = TECH_RULES.find(([re]) => re.test(key));
    const id = hit ? hit[1] : '';
    let svg;
    if (BADGES[id]) {
      const [bg, fg, tx] = BADGES[id];
      svg = `<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><rect width="48" height="48" rx="12" fill="${bg}"/><text x="24" y="${tx.length > 2 ? 29 : 31}" text-anchor="middle" font-size="${tx.length > 2 ? 15 : 20}" font-weight="700" font-family="Pretendard, system-ui, sans-serif" fill="${fg}">${tx}</text></svg>`;
    } else {
      const inner = GLYPHS[id] || `<text x="24" y="30" text-anchor="middle" font-size="15" font-weight="700" font-family="Pretendard, system-ui, sans-serif" fill="currentColor" stroke="none">${esc([...String(o.name).replace(/[^\p{L}\p{N}]/gu, '')].slice(0, 2).join('').toUpperCase())}</text>`;
      svg = `<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><rect x=".5" y=".5" width="47" height="47" rx="11.5" style="fill:var(--bg-alt);stroke:var(--border)"/><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
    }
    return `<span class="tech-logo">${svg}</span>`;
  };
  const techList = (arr) => `<ul class="tech-list">${arr.map((t) => `<li class="tech">${techIcon(t)}<span class="tech-name">${esc(typeof t === 'string' ? t : t.name)}</span></li>`).join('')}</ul>`;

  /* ============================================================
     뷰: 이력서
     ============================================================ */
  async function renderResume(params, isCurrent, p) {
    if (!p) {
      view.innerHTML = `
        <div class="container">
          <div class="empty" role="alert">
            <p>프로필 데이터를 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.</p>
            <button class="btn btn-primary" type="button" id="retry">다시 불러오기</button>
          </div>
        </div>`;
      $('#retry').addEventListener('click', () => navigate(false));
      return;
    }
    const data = await loadData().catch(() => []);
    if (!isCurrent()) return;
    const intro = p.intro || [];
    const skills = p.skills || [];
    const career = p.career || [];
    const headlineLines = p.headline && p.headline.length ? p.headline : [p.name];
    // profile.json의 "featured": 프로젝트명(문자열, data.json과 일치) 또는 객체({ "project": "...", "summary": "...", "tags": [...] }). 적은 순서대로 표시됩니다.
    const featured = (p.featured || []).map((f) => {
      const key = typeof f === 'string' ? f : f && f.project;
      const base = data.find((d) => d.project === key);
      if (typeof f === 'string') { if (!base) console.warn('[featured] data.json에서 찾을 수 없는 프로젝트명:', f); return base; }
      return f ? Object.assign({}, base || {}, f) : null;
    }).filter(Boolean);
    const head = (id, title, sub, extra = '') => `<div class="section-head"><div><h2 id="${id}">${title}</h2><p class="section-sub">${sub}</p></div>${extra}</div>`;
    const divider = '<div class="flex items-center justify-center mb-6" aria-hidden="true"><div class="flex-1 h-px bg-gradient-to-r from-transparent via-gray-300 dark:via-gray-600 to-transparent"></div></div>';
    const chips = (a) => (a || []).map((i) => `<span class="chip">${esc(i)}</span>`).join('');

    view.innerHTML = `
      <div class="container">
        <section class="hero" aria-labelledby="heroName">
          <h1 id="heroName" class="particle-title"><span class="sr-only">${esc(headlineLines.join(' '))}</span><canvas aria-hidden="true"></canvas></h1>
          <p class="role rise" style="--i:1">${esc(p.role)}</p>
          <div class="lead rise" style="--i:2">${intro.map((t) => `<p>${escBr(t)}</p>`).join('')}</div>
        </section>

        <section class="section" id="profile" aria-labelledby="profileTitle">
          ${divider}
          ${head('profileTitle', '프로필', '기본 정보와 보유 역량을 소개합니다')}
          <div class="panel-grid">
            <div class="panel" data-tilt>
              <h3 class="panel-title">기본 정보</h3>
              <ul class="facts">
                <li>경력 <b class="num">${esc(p.years)}</b></li>
                <li>전공 <b>${esc(p.major)}</b></li>
                <li>연락처 <b><a href="mailto:${esc(p.email)}">${esc(p.email)}</a></b></li>
              </ul>
            </div>
            <div class="panel" data-tilt>
              <h3 class="panel-title">보유 역량</h3>
              ${skills.map((g) => `
                <div class="skill-group">
                  <h3>${esc(g.label)}</h3>
                  <div class="chips">${chips(g.items)}</div>
                </div>`).join('')}
            </div>
          </div>
        </section>


        <section class="section" id="career" aria-labelledby="careerTitle">
          ${divider}
          ${head('careerTitle', '경력사항', '개발 경험을 소개합니다.')}
          <div class="jobs">
            ${career.map((c) => {
              const lines = String(c.desc || '').split(BR_RE).map((t) => t.trim()).filter(Boolean);
              const items = lines.filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
              const text = lines.filter((l) => !l.startsWith('- '));
              const name = c.company || c.title || '';
              const works = c.works && c.works.length ? c.works : (items.length ? [{ items }] : []);
              const tn = tenure(c.period);
              return `
              <article class="job">
                <header class="job-head">
                  <span class="job-logo" aria-hidden="true">${c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy">` : esc([...name][0] || '')}</span>
                  <div class="job-id"><h3>${esc(name)}</h3><p class="period num">${esc(c.period)}</p></div>
                  <div class="job-badges">${tn ? `<span class="badge num">${esc(tn)}</span>` : ''}${c.rank ? `<span class="badge badge-rank">${esc(c.rank)}</span>` : ''}${c.position ? `<span class="badge badge-rank">${esc(c.position)}</span>` : ''}</div>
                </header>
                ${c.summary ? `<p class="job-sum">${esc(c.summary)}</p>` : text.map((t) => `<p class="job-sum">${esc(t)}</p>`).join('')}
                ${works.length ? `<h4 class="job-sub">주요 업무 내용</h4>${works.map((w) => `${w.name ? `<h5 class="work-name">${esc(w.name)}</h5>` : ''}<ul class="bullets">${(w.items || []).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`).join('')}` : ''}
                ${(c.stack || []).length ? `<h4 class="job-sub">기술 스택</h4>${techList(c.stack)}` : ''}
              </article>`;
            }).join('')}
          </div>
        </section>

        ${featured.length ? `
        <section class="section" id="featured" aria-labelledby="featTitle">
          ${divider}
          ${head('featTitle', '프로젝트', '실무에서 담당한 최근 프로젝트를 소개합니다', `<a href="#/projects">전체 보기</a>`)}
          <div class="proj-grid">
            ${featured.map((d, i) => {
              const hasD = hasText(d.role) || hasText(d.caseStudy);
              const url = safeUrl(d.url);
              const body = `<span class="proj-org">${esc(d.organization)}</span><span class="proj-name">${esc(d.project)}</span>${hasText(d.summary) ? `<span class="proj-sum">${esc(d.summary)}</span>` : ''}<span class="proj-meta num">${esc([d.period, ...typesOf(d)].join(' · '))}</span>${(d.tags || []).length ? `<span class="chips">${chips(d.tags)}</span>` : ''}<span class="proj-go" aria-hidden="true">${hasD ? '자세히 보기' : '사이트 방문'} →</span>`;
              if (hasD) return `<button type="button" class="proj" data-feat="${i}" aria-haspopup="dialog">${body}</button>`;
              if (url) return `<a class="proj" href="${esc(url)}" target="_blank" rel="noopener">${body}<span class="sr-only"> (새 창)</span></a>`;
              return `<div class="proj">${body}</div>`;
            }).join('')}
          </div>
        </section>` : ''}
      </div>`;

    $$('[data-feat]', view).forEach((b) => b.addEventListener('click', () => openDetail(featured[Number(b.dataset.feat)])));

    const cleanups = [initDotGrid($('.hero', view)), initReveal(view), initParticleTitle($('#heroName', view), headlineLines), initScrollSpy(), initNavReveal($('.hero', view))];
    initTilt(view);
    teardown = () => cleanups.forEach((fn) => fn && fn());
    if (pendingSec) { const id = pendingSec; pendingSec = null; requestAnimationFrame(() => scrollToSec(id)); }
  }

  /* ============================================================
     뷰: 프로젝트 (분포 + 검색/필터/정렬 목록 + 사례 모달)
     ============================================================ */
  const pState = { cat: '전체', type: '전체', sortKey: 'period', sortDir: 'desc' };

  function readState(params) {
    const cat = params.get('cat');
    pState.cat = CATEGORIES.includes(cat) ? cat : '전체';
    const type = params.get('type');
    pState.type = TYPES.includes(type) ? type : '전체';
    const sort = params.get('sort');
    pState.sortKey = ['category', 'organization', 'project', 'type', 'period'].includes(sort) ? sort : 'period';
    const dir = params.get('dir');
    pState.sortDir = dir === 'asc' || dir === 'desc' ? dir : (pState.sortKey === 'period' ? 'desc' : 'asc');
  }

  // 상태를 URL에 반영 (링크를 복사해 같은 화면을 공유할 수 있음). hashchange는 발생하지 않습니다.
  function syncUrl() {
    const sp = new URLSearchParams();
    if (pState.cat !== '전체') sp.set('cat', pState.cat);
    if (pState.type !== '전체') sp.set('type', pState.type);
    if (pState.sortKey !== 'period' || pState.sortDir !== 'desc') {
      sp.set('sort', pState.sortKey);
      sp.set('dir', pState.sortDir);
    }
    const qs = sp.toString();
    history.replaceState(null, '', '#/projects' + (qs ? '?' + qs : ''));
  }

  async function renderProjects(params, isCurrent) {
    readState(params);
    view.innerHTML = '<div class="container"><p class="empty">프로젝트를 불러오는 중입니다.</p></div>';

    let DATA;
    try {
      DATA = await loadData();
    } catch (err) {
      if (!isCurrent()) return;
      view.innerHTML = `
        <div class="container">
          <div class="empty" role="alert">
            <p>프로젝트 데이터를 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.</p>
            <button class="btn btn-primary" type="button" id="retry">다시 불러오기</button>
          </div>
        </div>`;
      $('#retry').addEventListener('click', () => navigate(false));
      return;
    }
    if (!isCurrent()) return;

    view.innerHTML = `
      <div class="container">
        <div class="page-head">
          <h1>프로젝트</h1>
          <p>다양한 프로젝트 수행 경험과 축적된 운영 노하우를 바탕으로 잠재 리스크를 선제적으로 식별·관리하고, 안정적인 운영 환경을 확보합니다.</p>
          <p>문제 해결의 방향은 결국 그 문제를 어떻게 추상화하고 정의하느냐에서 갈린다고 생각합니다. 해결책을 고민하기 전에 문제 자체를 명확히 정의하는 것을 우선시하고, <br>정의가 끝나면 하나의 미션을 완수하듯 순서대로 풀어나가는 방식을 선호합니다.</p>
        </div>

        <section class="section" aria-label="전체 프로젝트 이력">
          <div class="toolbar">
            <div class="filter-groups">
              <div class="filter-group">
                <span class="filter-label" id="typeLabel">구분</span>
                <div class="filters" role="group" aria-labelledby="typeLabel">
                  ${TYPES.map((t) => `<button class="filter" type="button" data-group="type" data-value="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('')}
                </div>
              </div>
              <div class="filter-group">
                <span class="filter-label" id="catLabel">기관 유형</span>
                <div class="filters" role="group" aria-labelledby="catLabel">
                  ${CATEGORIES.map((c) => `<button class="filter" type="button" data-group="cat" data-value="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('')}
                </div>
              </div>
            </div>
            <button class="link-btn" type="button" id="resetInline" hidden>필터 초기화</button>
          </div>
          <p class="sr-only" id="liveCount" role="status" aria-live="polite"></p>
          <div class="table-wrap">
            <table id="fullTable">
              <caption class="sr-only">프로젝트 이력 목록</caption>
              <thead>
                <tr>
                  ${[['category', '기관 유형'], ['organization', '기관명'], ['project', '프로젝트명'], ['type', '구분'], ['period', '기간']].map(([k, l]) => `
                    <th scope="col" data-key="${k}" aria-sort="none">
                      <button class="th-btn" type="button">${l}<span class="arrow" aria-hidden="true"></span></button>
                    </th>`).join('')}
                  <th scope="col"><span class="th-static">사이트</span></th>
                </tr>
              </thead>
              <tbody id="tbody"></tbody>
            </table>
          </div>
        </section>
      </div>`;

    teardown = initDotGrid($('.page-head', view));

    const tbody = $('#tbody');
    const filterBtns = $$('.filters .filter');
    const heads = $$('#fullTable thead th[data-key]');
    let rows = [];

    function updateControls() {
      filterBtns.forEach((b) => {
        const g = b.dataset.group;
        const v = b.dataset.value;
        const selected = v === pState[g];
        b.setAttribute('aria-pressed', String(selected));
        // 다른 필터와 조합했을 때 결과가 0건이면 비활성화해서 빈 화면으로 가는 길을 막습니다.
        let disabled = false;
        if (v !== '전체' && !selected) {
          disabled = !DATA.some((d) => (g === 'cat' ? d.category === v : typesOf(d).includes(v))
            && (g === 'cat'
              ? (pState.type === '전체' || typesOf(d).includes(pState.type))
              : (pState.cat === '전체' || d.category === pState.cat)));
        }
        b.disabled = disabled;
      });
      $('#resetInline').hidden = pState.cat === '전체' && pState.type === '전체';
      heads.forEach((th) => {
        const active = th.dataset.key === pState.sortKey;
        $('.arrow', th).textContent = active ? (pState.sortDir === 'asc' ? '▲' : '▼') : '';
        th.setAttribute('aria-sort', active ? (pState.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
      });
    }

    function renderRows() {
      rows = DATA.filter((d) =>
        (pState.cat === '전체' || d.category === pState.cat) &&
        (pState.type === '전체' || typesOf(d).includes(pState.type)));

      const dir = pState.sortDir === 'asc' ? 1 : -1;
      rows.sort((a, b) => {
        if (pState.sortKey === 'period') {
          const [as, ae] = periodKey(a.period);
          const [bs, be] = periodKey(b.period);
          return ((as - bs) || (ae - be)) * dir;
        }
        const k = pState.sortKey;
        const val = (o) => (k === 'type' ? typesOf(o).join(' ') : String(o[k] || ''));
        return val(a).localeCompare(val(b), 'ko') * dir;
      });

      $('#liveCount').textContent = rows.length + '건';

      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6"><div class="empty">
          <p>조건에 맞는 프로젝트가 없습니다. 필터를 초기화해 보세요.</p>
          <button class="btn btn-secondary" type="button" id="resetFilters">필터 초기화</button>
        </div></td></tr>`;
        $('#resetFilters').addEventListener('click', () => {
          pState.cat = '전체'; pState.type = '전체';
          update();
        });
        return;
      }

      tbody.innerHTML = rows.map((d, i) => {
        const hasRole = hasText(d.role);
        const hasDetail = hasRole || hasText(d.caseStudy);
        const hint = hasRole ? '역할 보기' : '상세 보기';
        const url = safeUrl(d.url);
        return `
          <tr class="${hasDetail ? 'has-detail' : ''}${i < 20 ? ' row-in' : ''}" style="--i:${Math.min(i, 14)}">
            <td><span class="cat-badge">${esc(d.category)}</span></td>
            <td class="col-org">${esc(d.organization)}</td>
            <td>${hasDetail
              ? `<button type="button" class="detail-btn" data-idx="${i}" aria-haspopup="dialog" aria-label="${esc(d.project)} ${hint}"><span class="detail-name">${esc(d.project)}</span></button>`
              : esc(d.project)}</td>
            <td>${typesOf(d).length ? `<div class="type-badges">${typesOf(d).map((t) => `<span class="type-badge">${esc(t)}</span>`).join('')}</div>` : '<span class="muted" aria-label="구분 없음">-</span>'}</td>
            <td class="col-period num">${esc(d.period)}</td>
            <td>${url ? `<a class="visit" href="${esc(url)}" target="_blank" rel="noopener">사이트 방문<span class="sr-only"> (새 창)</span></a>` : '<span class="muted" aria-label="사이트 없음">-</span>'}</td>
          </tr>`;
      }).join('');
    }

    function update() {
      updateControls();
      renderRows();
      syncUrl();
    }

    // 상세가 있는 행은 행 아무 곳이나 클릭해도 열리고, 키보드는 프로젝트명 버튼으로 접근합니다.
    tbody.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const btn = e.target.closest('.detail-btn');
      const tr = e.target.closest('tr.has-detail');
      const target = btn || (tr && $('.detail-btn', tr));
      if (target) openDetail(rows[Number(target.dataset.idx)]);
    });

    filterBtns.forEach((b) => b.addEventListener('click', () => {
      const g = b.dataset.group;
      // 이미 선택된 칩을 다시 누르면 '전체'로 되돌립니다.
      pState[g] = pState[g] === b.dataset.value ? '전체' : b.dataset.value;
      update();
    }));
    $('#resetInline').addEventListener('click', () => {
      pState.cat = '전체'; pState.type = '전체';
      update();
    });
    heads.forEach((th) => $('.th-btn', th).addEventListener('click', () => {
      const key = th.dataset.key;
      if (pState.sortKey === key) {
        pState.sortDir = pState.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        pState.sortKey = key;
        pState.sortDir = key === 'period' ? 'desc' : 'asc';
      }
      update();
    }));

    updateControls();
    renderRows();
  }

  /* ============================================================
     시작
     ============================================================ */
  document.title = SITE_NAME;
  initDialog();
  initNav();
  if (location.protocol === 'file:') {
    // file://에서는 브라우저가 data.json fetch를 막으므로 로컬 서버 실행 방법을 안내합니다.
    view.innerHTML = `
      <div class="container">
        <div class="empty" role="alert">
          <p>파일을 직접 열면 데이터를 불러올 수 없습니다. 로컬 서버로 실행해 주세요.</p>
          <p><code>npm start</code> 실행 후 <a href="http://localhost:5173/">http://localhost:5173/</a> 접속</p>
        </div>
      </div>`;
  } else {
    navigate(true);
  }
})();
