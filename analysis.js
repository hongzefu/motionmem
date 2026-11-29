'use strict';
(() => {
  const section = document.getElementById('analysis');
  const buttons = [...section.querySelectorAll('#analysis-tabs button')];
  const panels = [...section.querySelectorAll('.tabpanel[data-tab]')];
  const links = [...document.querySelectorAll('#toc-links [data-analysis]')];
  let active;

  function show(key) {
    if (active === key) return;
    active = key;
    for (const button of buttons) {
      const open = button.dataset.tab === key;
      button.setAttribute('aria-pressed', String(open));
      button.setAttribute('aria-expanded', String(open));
    }
    for (const panel of panels) panel.hidden = panel.dataset.tab !== key;
    document.dispatchEvent(new CustomEvent('analysischanged', {detail: key}));
  }

  function navigate(key, scroll) {
    const hash = links.find(link => link.dataset.analysis === key)?.hash || '#analysis';
    if (location.hash !== hash) history.pushState(null, '', hash);
    show(key);
    if (scroll) section.scrollIntoView({block: 'start'});
  }
  buttons.forEach(button => button.addEventListener('click', () => {
    const opening = active !== button.dataset.tab;
    navigate(opening ? button.dataset.tab : null, opening);
  }));
  links.forEach(link => link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    navigate(link.dataset.analysis, true);
  }));
  function followHash() {
    const key = location.hash === '#reconstruction' ? 'recon' :
      links.find(link => link.hash === location.hash)?.dataset.analysis;
    show(key || null);
    if (key) requestAnimationFrame(() => {
      const target = location.hash === '#reconstruction' ? document.getElementById('reconstruction') : section;
      target?.scrollIntoView({block: 'start'});
    });
    if (location.hash === '#history-demo') document.getElementById('evaluation-videos').scrollIntoView();
  }
  window.addEventListener('hashchange', followHash);
  followHash();
})();
