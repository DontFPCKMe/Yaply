(async function () {
  const api = window.yhUI;
  await api.ready;
  const update = () => {
    document.getElementById('title').textContent = String(api.props.title || '快捷便笺');
    document.documentElement.style.setProperty('--widget-accent', String(api.props.accent || '#8b7aff'));
  };
  const off = api.on('update', update);
  update();
  const fill = async () => {
    const status = document.getElementById('status');
    try { await api.call('composer.setText', {text:document.getElementById('text').value}); status.textContent = '已填入当前会话，检查后发送。'; }
    catch (error) { status.textContent = error.message + '；请在 UI 设置中检查权限。'; }
  };
  document.getElementById('fill').addEventListener('click', fill);
  api.on('dispose', () => { off(); document.getElementById('fill').removeEventListener('click', fill); });
})();
