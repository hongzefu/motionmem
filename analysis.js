'use strict';
// Analysis 的四个小节平铺显示，不再切换。这里只负责锚点：旧链接 #history-demo 的兼容，
// 以及页面内容加载完、高度变化之后再对一次位置。
(() => {
  const alias = {'history-demo': 'evaluation-videos'};
  function followHash() {
    const id = decodeURIComponent(location.hash.slice(1)), target = id && document.getElementById(alias[id] || id);
    if (target) requestAnimationFrame(() => target.scrollIntoView({block: 'start'}));
  }
  window.addEventListener('hashchange', followHash);
  window.addEventListener('load', followHash);
  followHash();
})();
