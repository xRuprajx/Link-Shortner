(function () {
  const state = {
    gatewayUrl: window.localStorage.getItem('gateway_url') || 'http://localhost:3000',
    apiKey: window.localStorage.getItem('api_key') || 'csi303-secret-key',
    dailyTarget: Number(window.localStorage.getItem('daily_target')) || 100,
    activeScope: 'all',
    activeDimension: 'browserBreakdown',
    pollingActive: true,
    countdown: 5,
    pollTimerId: null,
    latestStats: null,
  };

  const els = {
    gatewayUrlInput: document.getElementById('gatewayUrlInput'),
    apiKeyInput: document.getElementById('apiKeyInput'),
    saveConfigBtn: document.getElementById('saveConfigBtn'),
    connectionBadge: document.getElementById('connectionBadge'),
    statusMsg: document.getElementById('statusMsg'),
    shortenForm: document.getElementById('shortenForm'),
    longUrlInput: document.getElementById('longUrlInput'),
    customCodeInput: document.getElementById('customCodeInput'),
    shortenResult: document.getElementById('shortenResult'),
    shortResultLink: document.getElementById('shortResultLink'),
    copyResultBtn: document.getElementById('copyResultBtn'),
    activeScopeLabel: document.getElementById('activeScopeLabel'),
    dailyTargetInput: document.getElementById('dailyTargetInput'),
    gaugeCanvas: document.getElementById('gaugeCanvas'),
    todayClicksValue: document.getElementById('todayClicksValue'),
    totalClicksValue: document.getElementById('totalClicksValue'),
    dimensionSelect: document.getElementById('dimensionSelect'),
    pieCanvas: document.getElementById('pieCanvas'),
    pieLegend: document.getElementById('pieLegend'),
    linksCount: document.getElementById('linksCount'),
    scopeAllBtn: document.getElementById('scopeAllBtn'),
    togglePollingBtn: document.getElementById('togglePollingBtn'),
    pollCountdown: document.getElementById('pollCountdown'),
    linksTableBody: document.getElementById('linksTableBody'),
    bomInfo: document.getElementById('bomInfo'),
  };

  function setStatus(msg, isError) {
    els.statusMsg.textContent = msg;
    els.statusMsg.className = isError ? 'status-msg error' : 'status-msg';
  }

  async function copyText(text) {
    try {
      await window.navigator.clipboard.writeText(text);
      setStatus('Copied: ' + text, false);
    } catch {
      setStatus('Could not copy automatically. Copy manually: ' + text, true);
    }
  }

  function updateBomFooter() {
    els.bomInfo.textContent =
      'Window: ' + window.innerWidth + 'x' + window.innerHeight +
      ' | Screen: ' + window.screen.width + 'x' + window.screen.height +
      ' | Online: ' + (window.navigator.onLine ? 'Yes' : 'No');
  }

  async function apiFetch(path, options) {
    const base = state.gatewayUrl.replace(/\/+$/, '');
    const opts = options || {};
    const headers = Object.assign(
      { 'Content-Type': 'application/json', 'x-api-key': state.apiKey },
      opts.headers || {}
    );
    const res = await window.fetch(base + path, Object.assign({}, opts, { headers }));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Request failed (' + res.status + ')');
    }
    return data;
  }

  function renderStats(stats) {
    state.latestStats = stats;
    const todayClicks = stats.todayClicks || 0;
    const totalClicks = stats.totalClicks || 0;

    els.activeScopeLabel.textContent = state.activeScope === 'all' ? 'All Links' : '/' + state.activeScope;
    els.todayClicksValue.textContent = todayClicks;
    els.totalClicksValue.textContent = totalClicks;

    window.SimpleCharts.renderGaugeChart(els.gaugeCanvas, todayClicks, state.dailyTarget);
    window.SimpleCharts.renderPieChart(
      els.pieCanvas,
      els.pieLegend,
      stats[state.activeDimension] || []
    );
  }

  function renderLinks(links) {
    els.linksCount.textContent = links.length;
    if (!links.length) {
      els.linksTableBody.innerHTML = '<tr><td colspan="3">No links created yet.</td></tr>';
      return;
    }

    const esc = window.SimpleCharts.escapeHtml;
    els.linksTableBody.innerHTML = links
      .map((link) => {
        const shortUrl = link.shortUrl || state.gatewayUrl.replace(/\/+$/, '') + '/' + link.code;
        return `
          <tr>
            <td><a href="${esc(shortUrl)}" target="_blank" rel="noopener noreferrer">/${esc(link.code)}</a></td>
            <td class="url-cell" title="${esc(link.originalUrl)}">${esc(link.originalUrl)}</td>
            <td class="actions-cell">
              <button type="button" class="btn-secondary" data-action="copy" data-url="${esc(shortUrl)}">Copy</button>
              <button type="button" class="btn-secondary" data-action="stats" data-code="${esc(link.code)}">Stats</button>
              <button type="button" class="btn-delete" data-action="delete" data-code="${esc(link.code)}">Delete</button>
            </td>
          </tr>`;
      })
      .join('');
  }

  async function refreshAll() {
    try {
      const base = state.gatewayUrl.replace(/\/+$/, '');
      const healthRes = await window.fetch(base + '/health');
      els.connectionBadge.textContent = healthRes.ok ? 'Connected' : 'Degraded';

      const [linksRes, statsRes] = await Promise.all([
        apiFetch('/links'),
        apiFetch('/stats/' + encodeURIComponent(state.activeScope)),
      ]);

      renderLinks(linksRes.links || []);
      renderStats(statsRes);
    } catch (err) {
      els.connectionBadge.textContent = 'Offline';
      setStatus(err.message, true);
    }
  }

  function startPolling() {
    if (state.pollTimerId !== null) {
      window.clearInterval(state.pollTimerId);
    }
    state.pollTimerId = window.setInterval(() => {
      if (!state.pollingActive) return;
      state.countdown -= 1;
      if (state.countdown <= 0) {
        state.countdown = 5;
        refreshAll();
      }
      els.pollCountdown.textContent = state.countdown;
    }, 1000);
  }

  function bindEvents() {
    window.addEventListener('resize', updateBomFooter);

    els.saveConfigBtn.addEventListener('click', () => {
      state.gatewayUrl = els.gatewayUrlInput.value.trim() || 'http://localhost:3000';
      state.apiKey = els.apiKeyInput.value.trim();
      window.localStorage.setItem('gateway_url', state.gatewayUrl);
      window.localStorage.setItem('api_key', state.apiKey);
      setStatus('Configuration updated.', false);
      refreshAll();
    });

    els.shortenForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const created = await apiFetch('/shorten', {
          method: 'POST',
          body: JSON.stringify({
            url: els.longUrlInput.value.trim(),
            customCode: els.customCodeInput.value.trim() || undefined,
          }),
        });
        els.shortResultLink.href = created.shortUrl;
        els.shortResultLink.textContent = created.shortUrl;
        els.shortenResult.classList.remove('hidden');
        els.longUrlInput.value = '';
        els.customCodeInput.value = '';
        setStatus('Short link created: /' + created.code, false);
        await refreshAll();
      } catch (err) {
        setStatus(err.message, true);
      }
    });

    els.copyResultBtn.addEventListener('click', () => {
      if (els.shortResultLink.href) copyText(els.shortResultLink.href);
    });

    els.dailyTargetInput.addEventListener('input', () => {
      state.dailyTarget = Math.max(1, Number(els.dailyTargetInput.value) || 100);
      window.localStorage.setItem('daily_target', String(state.dailyTarget));
      if (state.latestStats) renderStats(state.latestStats);
    });

    els.dimensionSelect.addEventListener('change', () => {
      state.activeDimension = els.dimensionSelect.value;
      if (state.latestStats) renderStats(state.latestStats);
    });

    els.scopeAllBtn.addEventListener('click', () => {
      state.activeScope = 'all';
      refreshAll();
    });

    els.togglePollingBtn.addEventListener('click', () => {
      state.pollingActive = !state.pollingActive;
      els.togglePollingBtn.textContent = state.pollingActive ? 'Pause Auto-Refresh' : 'Resume Auto-Refresh';
    });

    els.linksTableBody.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'copy') {
        copyText(btn.dataset.url);
      } else if (action === 'stats') {
        state.activeScope = btn.dataset.code;
        refreshAll();
      } else if (action === 'delete') {
        const code = btn.dataset.code;
        if (!window.confirm('Delete link /' + code + '?')) return;
        try {
          await apiFetch('/links/' + encodeURIComponent(code), { method: 'DELETE' });
          if (state.activeScope === code) state.activeScope = 'all';
          setStatus('Deleted /' + code, false);
          await refreshAll();
        } catch (err) {
          setStatus(err.message, true);
        }
      }
    });
  }

  els.gatewayUrlInput.value = state.gatewayUrl;
  els.apiKeyInput.value = state.apiKey;
  els.dailyTargetInput.value = state.dailyTarget;

  updateBomFooter();
  bindEvents();
  window.SimpleCharts.renderGaugeChart(els.gaugeCanvas, 0, state.dailyTarget);
  window.SimpleCharts.renderPieChart(els.pieCanvas, els.pieLegend, []);
  refreshAll();
  startPolling();
})();
