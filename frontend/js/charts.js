(function () {
  const COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#9333ea', '#0891b2', '#6b7280'];

  function renderGaugeChart(canvas, currentValue, targetValue) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const target = Math.max(1, Number(targetValue) || 100);
    const value = Math.max(0, Number(currentValue) || 0);
    const ratio = Math.min(value / target, 1);
    const pct = Math.round((value / target) * 100);

    const cx = w / 2;
    const cy = h - 30;
    const radius = 85;

    // Background arc
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, 2 * Math.PI);
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#3a3a42';
    ctx.stroke();

    // Progress arc
    if (ratio > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI, Math.PI + ratio * Math.PI);
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.strokeStyle = pct >= 100 ? '#22c55e' : '#3b82f6';
      ctx.stroke();
    }

    // Center percentage text
    ctx.fillStyle = '#e4e4e7';
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pct + '%', cx, cy - 18);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '12px Arial, sans-serif';
    ctx.fillText(value + ' / ' + target + ' clicks', cx, cy + 16);
  }

  function renderPieChart(canvas, legendEl, items) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const data = Array.isArray(items) ? items.filter((item) => item.count > 0) : [];
    const total = data.reduce((sum, item) => sum + item.count, 0);

    const cx = w / 2;
    const cy = h / 2;
    const radius = 75;

    if (!total) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
      ctx.fillStyle = '#3a3a42';
      ctx.fill();

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No clicks yet', cx, cy + 4);
      legendEl.innerHTML = '<li>No click data yet</li>';
      return;
    }

    let startAngle = -Math.PI / 2;
    const legendHtml = [];

    data.forEach((item, idx) => {
      const color = COLORS[idx % COLORS.length];
      const sliceAngle = (item.count / total) * 2 * Math.PI;
      const pct = ((item.count / total) * 100).toFixed(1);

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startAngle, startAngle + sliceAngle);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();

      startAngle += sliceAngle;
      legendHtml.push(
        `<li><span class="swatch" style="background:${color}"></span> ${escapeHtml(item.name)}: <strong>${item.count}</strong> (${pct}%)</li>`
      );
    });

    legendEl.innerHTML = legendHtml.join('');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  window.SimpleCharts = {
    renderGaugeChart,
    renderPieChart,
    escapeHtml,
  };
})();
