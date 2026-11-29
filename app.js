'use strict';
// 本机静态服务不支持 Range；活动视频先完整取成 blob 才能可靠跳帧。
window.motionMedia = (() => {
  const records = new WeakMap();
  const visible = video => video.isConnected && video.getClientRects().length > 0;
  const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting && visible(entry.target)) ensure(entry.target); }));
  function release(video) {
    const record = records.get(video); if (record) { record.controller?.abort(); if (record.url) URL.revokeObjectURL(record.url); }
    records.delete(video); observer.unobserve(video); video.pause(); video.removeAttribute('src'); video.load();
  }
  function set(video, src) {
    release(video); if (!src) return;
    records.set(video, {src, promise: null, url: null, controller: null});
    if (location.protocol === 'file:') { video.src = src; video.load(); }
    else { observer.observe(video); if (visible(video)) ensure(video); }
  }
  function ensure(video) {
    const record = records.get(video); if (!record) return Promise.resolve(false);
    if (location.protocol === 'file:') { if (!video.getAttribute('src')) { video.src = record.src; video.load(); } return Promise.resolve(true); }
    if (record.url) return Promise.resolve(true);
    if (record.promise) return record.promise;
    record.controller = new AbortController();
    record.promise = fetch(record.src, {signal: record.controller.signal}).then(response => { if (!response.ok) throw new Error('Video unavailable'); return response.blob(); }).then(blob => {
      if (records.get(video) !== record) return false;
      record.url = URL.createObjectURL(blob); video.src = record.url; video.load(); return true;
    }).catch(error => { if (error.name !== 'AbortError' && records.get(video) === record) video.dispatchEvent(new Event('error')); return false; });
    return record.promise;
  }
  function ready(video) {
    return ensure(video).then(ok => { if (!ok || video.readyState >= 1) return ok;
      return new Promise(resolve => { const finish = event => { video.removeEventListener('loadedmetadata', finish); video.removeEventListener('error', finish); video.removeEventListener('emptied', finish); resolve(event.type === 'loadedmetadata'); }; video.addEventListener('loadedmetadata', finish); video.addEventListener('error', finish); video.addEventListener('emptied', finish); });
    });
  }
  function suspend(video) { const src = records.get(video)?.src; release(video); if (src) { records.set(video, {src, promise:null, url:null, controller:null}); observer.observe(video); } }
  return {set, release, suspend, ensure, ready};
})();
// 干预案例仅从统一清单读取，允许独立播放已存在的真实录像。
document.querySelectorAll('[data-player]').forEach((group, index) => {
  const task = index === 0 ? 'RouteStick' : 'StopCube';
  const cases = window.motionGallery?.replacement?.[task] || [];
  const chooser = document.createElement('label'); chooser.className = 'gallery-select'; chooser.textContent = 'Case ';
  const select = document.createElement('select'); select.setAttribute('aria-label', task + ' replacement case'); chooser.append(select); group.before(chooser);
  const description = document.createElement('p'); description.className = 'gallery-note'; group.querySelector('.vhead').after(description);
  cases.forEach((c, i) => { const option = document.createElement('option'); option.value = c.id; option.textContent = (i + 1) + ' · episode ' + c.episode + ' · ' + c.title; select.append(option); });
  function choose() {
    group.querySelectorAll('video').forEach(v => window.motionMedia.release(v));
    const item = cases.find(c => c.id === select.value);
    group.querySelector('.vhead strong').textContent = item?.title || task + ' · case pending';
    group.querySelector('.vhead .meta').textContent = item ? task + ' · episode ' + item.episode : task;
    description.textContent = (item?.description || 'Case details pending.') + (item?.complete ? ' · Complete paired recordings.' : ' · Full paired recordings pending; available clips can be viewed independently.');
    const clips = group.querySelector('.clips'); clips.replaceChildren();
    (item?.clips || []).forEach(clip => { const figure = document.createElement('figure'), frame = document.createElement('div'), caption = document.createElement('figcaption'); frame.className = 'clipframe';
      if (clip.src) { const video = document.createElement('video'); video.controls = true; video.muted = true; video.playsInline = true; video.preload = 'metadata'; frame.append(video); window.motionMedia.set(video, clip.src); }
      else { const pending = document.createElement('div'); pending.className = 'ep-ph'; pending.textContent = 'Recording pending'; frame.append(pending); }
      caption.textContent = clip.label; figure.append(frame, caption); clips.append(figure);
    });
    if (!clips.children.length) { const empty = document.createElement('p'); empty.className = 'ep-ph'; empty.textContent = 'Recordings pending'; clips.append(empty); }
    clips.classList.toggle('three', (item?.clips?.length || 0) >= 3);
    clips.dataset.count = item?.clips?.length || 0;
    group.dispatchEvent(new Event('replaceclips'));
  }
  select.onchange = choose; choose();
});
for (const group of document.querySelectorAll('[data-player]')) {
  let videos = [...group.querySelectorAll('video')];
  const play = group.querySelector('[data-play]');
  const seek = group.querySelector('input');
  const out = group.querySelector('output');
  let active = false, epoch = 0, position = 0, animation = 0, revision = 0;
  const end = () => Math.max(0, ...videos.map(v => Number.isFinite(v.duration) ? v.duration : 0));
  const display = () => {
    const length = end();
    seek.value = length ? 1000 * position / length : 0;
    out.value = Math.floor(position / 60) + ':' + String(Math.floor(position % 60)).padStart(2, '0');
  };
  function pause() {
    active = false; cancelAnimationFrame(animation);
    videos.forEach(v => v.pause()); play.textContent = 'Play';
  }
  function tick() {
    if (!active) return;
    position = Math.min(end(), (performance.now() - epoch) / 1000);
    display();
    if (position >= end()) { pause(); return; }
    for (const v of videos) {
      if (!v.seeking && position < v.duration && Math.abs(v.currentTime - position) > .28) v.currentTime = position;
    }
    animation = requestAnimationFrame(tick);
  }
  const setPosition = time => {
    position = time;
    for (const v of videos) if (Number.isFinite(v.duration)) v.currentTime = Math.min(time, v.duration);
    display();
  };
  group.addEventListener('replaceclips',()=>{revision++;pause();videos=[...group.querySelectorAll('video')];position=0;display();});
  group.addEventListener('pauseplayer',()=>{revision++;pause();});
  play.addEventListener('click', async () => {
    if (active) { pause(); return; }
    try {
      const loading = revision; play.textContent = 'Loading…';
      await Promise.all(videos.map(v => window.motionMedia.ready(v)));
      if (loading !== revision) return;
      if (position >= end() - .04) setPosition(0);
      const starts = videos.filter(v => !Number.isFinite(v.duration) || position < v.duration).map(v=>v.play());
      await Promise.all(starts);
      if (!end()) { pause(); return; }
      active = true; play.textContent='Pause'; epoch=performance.now()-position*1000; tick();
    } catch { pause(); out.value='Playback unavailable'; }
  });
  seek.addEventListener('input', async () => { const ratio=Number(seek.value)/1000, loading=revision; pause(); await Promise.all(videos.map(v => window.motionMedia.ready(v))); if (loading === revision) setPosition(ratio*end()); });
  document.addEventListener('visibilitychange', () => { if(document.hidden) pause(); });
}

const toc=document.querySelector('.toc'), toggle=toc.querySelector('button');
const links=[...toc.querySelectorAll('a')];
function closeToc(){toc.classList.remove('open');toggle.setAttribute('aria-expanded','false');}
toggle.onclick=()=>toggle.setAttribute('aria-expanded',String(toc.classList.toggle('open')));
links.forEach(link=>link.addEventListener('click',closeToc));
document.addEventListener('keydown',e=>{if(e.key==='Escape' && toc.classList.contains('open')){closeToc();toggle.focus();}});
function highlight(){
 const sections=links.filter(link=>!link.dataset.analysis);
 let current=sections[0];
 for(const link of sections){if(document.querySelector(link.hash).getBoundingClientRect().top<=100)current=link;}
 if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-3)current=sections.at(-1);
 const analysisTop=document.getElementById('analysis').getBoundingClientRect().top;
 const selectedAnalysis=links.some(link=>link.dataset.analysis && link.hash===location.hash);
 if(current.hash==='#analysis' || (selectedAnalysis && analysisTop>=0 && analysisTop<window.innerHeight*.8)){
   const active=document.querySelector('#analysis-tabs [aria-pressed="true"]')?.dataset.tab;
   current=(active && links.find(link=>link.dataset.analysis===active))||current;
 }
 for(const link of links){if(link===current)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');}
}
document.addEventListener('analysischanged',e=>{
 for(const link of links){if(link.dataset.analysis===e.detail)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');}
});
window.addEventListener('scroll',highlight,{passive:true});window.addEventListener('load',highlight);highlight();

