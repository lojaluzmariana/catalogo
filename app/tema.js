// Tema claro/escuro. A escolha fica salva neste aparelho; sem escolha, segue o celular.
(() => {
  const KEY = 'lm-theme', root = document.documentElement;
  const get = () => root.dataset.theme === 'dark' ? 'dark' : 'light';
  function apply(t, save) {
    root.dataset.theme = t;
    if (save) try {localStorage.setItem(KEY, t);} catch {}
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0d1520' : '#102d4b');
    const b = document.getElementById('theme');
    if (b) {b.setAttribute('aria-label', t === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'); b.title = b.getAttribute('aria-label'); b.setAttribute('aria-pressed', String(t === 'dark'));}
    // A tela de Orçamentos é outra página dentro do app (mesmo endereço): repassa o tema.
    document.querySelectorAll('.quote-module').forEach(f => {try {f.contentDocument.documentElement.setAttribute('data-theme', t);} catch {}});
  }
  window.Theme = {apply, get};
  apply(get(), false);
  document.addEventListener('click', e => {if (e.target.closest('#theme')) apply(get() === 'dark' ? 'light' : 'dark', true);});
  document.addEventListener('load', e => {if (e.target.classList?.contains('quote-module')) apply(get(), false);}, true);
})();
