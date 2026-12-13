
const SB = (() => {
  /* ---------- Icons (Lucide) ---------- */
  function icons() {
    if (window.lucide) window.lucide.createIcons();
  }

  /* ---------- HTML escaping ---------- */
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  /* ---------- Toast ---------- */
  function toast(message, tone = 'default') {
    let wrap = document.querySelector('.sb-toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'sb-toast-wrap';
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = 'sb-toast' + (tone === 'success' ? ' sb-toast-success' : tone === 'error' ? ' sb-toast-error' : '');
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, 3200);
  }

  /* ---------- Progress bar (returns HTML string) ---------- */
  function progressBar({ value = 0, tone = 'brand', showLabel = false, label = '', height = 10 }) {
    const pct = Math.max(0, Math.min(100, value));
    const heightClass = height === 8 ? ' sb-pbar-h8' : height === 12 ? ' sb-pbar-h12' : '';
    const rowHtml = (showLabel || label) ? `
      <div class="sb-pbar-row">
        <span class="sb-pbar-label">${esc(label)}</span>
        ${showLabel ? `<span class="sb-pbar-pct">${Math.round(pct)}%</span>` : ''}
      </div>` : '';
    return `<div class="sb-pbar">${rowHtml}
      <div class="sb-pbar-track${heightClass}">
        <div class="sb-pbar-fill sb-pbar-${tone}" style="width:${pct}%"></div>
      </div>
    </div>`;
  }

  /* ---------- Progress ring (returns HTML string, SVG) ---------- */
  function progressRing({ value = 0, size = 120, stroke = 10, label, sublabel = '' }) {
    const pct = Math.max(0, Math.min(100, value));
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const offset = c - (pct / 100) * c;
    const gid = 'sbg' + Math.round(size) + '' + Math.round(pct) + Math.round(Math.random() * 9999);
    const lbl = label ?? `${Math.round(pct)}%`;
    return `<div class="sb-pring" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}">
        <defs><linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="var(--blue-600)"/><stop offset="100%" stop-color="var(--aqua-500)"/>
        </linearGradient></defs>
        <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="var(--surface-sunken)" stroke-width="${stroke}"/>
        <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="url(#${gid})" stroke-width="${stroke}"
          stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c}"
          style="transition:stroke-dashoffset 900ms cubic-bezier(.16,1,.3,1) 60ms"
          data-final-offset="${offset}"/>
      </svg>
      <div class="sb-pring-label">
        <span class="sb-pring-value" style="font-size:${size*0.26}px">${esc(lbl)}</span>
        ${sublabel ? `<span class="sb-pring-sub">${esc(sublabel)}</span>` : ''}
      </div>
    </div>`;
  }
  // Call after inserting ring HTML into DOM to animate fill on mount.
  function animateRings(container) {
    (container || document).querySelectorAll('.sb-pring circle[data-final-offset]').forEach((c) => {
      requestAnimationFrame(() => { c.style.strokeDashoffset = c.dataset.finalOffset; });
    });
  }

  /* ---------- Tabs ---------- */
  // container: element with [data-tabs] and child buttons [data-tab-value]
  function initTabs(container, onChange) {
    container.querySelectorAll('[data-tab-value]').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('[data-tab-value]').forEach((b) => b.classList.remove('sb-tab-active'));
        btn.classList.add('sb-tab-active');
        onChange(btn.dataset.tabValue);
      });
    });
  }

  /* ---------- Dialog ---------- */
  function openDialog(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('sb-open');
  }
  function closeDialog(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('sb-open');
  }
  function wireDialogBackdrops() {
    document.querySelectorAll('.sb-dialog-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => { if (e.target === bd) bd.classList.remove('sb-open'); });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') document.querySelectorAll('.sb-dialog-backdrop.sb-open').forEach((bd) => bd.classList.remove('sb-open'));
    });
  }

  /* ---------- Initials for avatars ---------- */
  function initials(name) {
    return String(name || '').split(' ').filter(Boolean).slice(0, 2).map((n) => n[0]).join('').toUpperCase();
  }

  return { icons, esc, toast, progressBar, progressRing, animateRings, initTabs, openDialog, closeDialog, wireDialogBackdrops, initials };
})();
