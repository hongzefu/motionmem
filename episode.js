'use strict';
// 案例与素材只读统一清单；旧干预样例不自动混入评测案例。
(() => {
  const get = id => document.getElementById(id);
  const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const cases = window.motionGallery?.cases || [];
  const models = [['motion', 'MotionMEM', 'ep-video'], ['frame', 'FrameSamp-4096', 'ep-frame-video'], ['wan', 'Wan-1', 'ep-wan']];
  const taskNames = [...new Set(cases.map(c => c.task))];
  let taskName = taskNames[0];
  const chooser = node('div', 'pills ep-tasks'); chooser.setAttribute('role', 'group'); chooser.setAttribute('aria-label', 'Policy rollout task');
  for (const task of taskNames) { const b = node('button', '', task); b.type = 'button'; b.dataset.task = task; b.onclick = () => { setTask(task); startPlayback(); }; chooser.append(b); }
  const caseNav = get('ep-cases'), caseLabel = get('ep-case-id');
  get('goal').closest('p').before(chooser);
  const run = get('ep-video').closest('.ep-run'), comparisons = node('div', 'ep-comparisons');
  // 方法条：MotionMEM 恒为主画面；两条基线各自开关，成败不展开即可见。
  const methods = node('div', 'ep-methods'), secondary = node('div', 'ep-baseline-pair'), shown = new Set(), chips = {};
  const activeModels = () => models.filter(([key]) => key === 'motion' || shown.has(key));
  models.forEach(([key, label, id]) => {
    const figure = node('figure', 'ep-model'), video = node('video');
    figure.dataset.model = key;
    video.id = id; video.muted = true; video.playsInline = true; video.preload = 'metadata'; video.controls = false; video.setAttribute('aria-label', label + ' full episode');
    const pending = node('div', 'ep-ph', 'Not available'); pending.id = 'ep-missing-' + key;
    const badge = node('span', 'badge'); badge.id = 'ep-caption-' + key; figure.append(video, pending, badge);
    if (key !== 'motion') figure.append(node('span', 'ep-model-name', label));
    (key==='motion'?comparisons:secondary).append(figure);
    const chip = node(key === 'motion' ? 'span' : 'button', 'ep-method'), mark = node('i');
    chip.append(node('span', '', label), mark); chip.dataset.model = key; chips[key] = {chip, mark};
    if (key !== 'motion') { chip.type = 'button'; chip.setAttribute('aria-pressed', 'false'); chip.onclick = () => toggleBaseline(key); }
    methods.append(chip);
  });
  run.querySelector('figure').replaceWith(comparisons); run.prepend(methods); run.append(secondary);
  function showBaselines() { secondary.hidden = !shown.size; secondary.dataset.count = shown.size; secondary.querySelectorAll('.ep-model').forEach(f => { f.hidden = !shown.has(f.dataset.model); }); for (const [key] of models.slice(1)) chips[key].chip.setAttribute('aria-pressed', String(shown.has(key))); }
  function toggleBaseline(key) { if (shown.has(key)) shown.delete(key); else shown.add(key); showBaselines(); const [, , id] = models.find(m => m[0] === key); window.motionMedia.set(get(id), shown.has(key) ? current?.models?.[key]?.src : null); duration(); pos = Math.min(last, pos); sync(true); render(); if (shown.has(key)) window.motionMedia.ready(get(id)).then(() => { duration(); sync(true); render(); }); }
  showBaselines();
  const track = get('ep-track'), ctx = get('ep-decoded').getContext('2d');
  let current = null, rec = null, pos = 0, last = 0, boundary = 0, fps = 30;
  let playing = false, animation = 0, epoch = 0, selected = null, offset = 0, clock = null, generation = 0, nativeMotion = false;
  let kept = [], ready = [], frameKey = '', tokenKey = '', sprite = null;
  const sheets = new Map(), asset = (dir, name) => dir ? dir.replace(/\/$/, '') + '/' + name : '';
  const frameURL = n => asset(rec?.frameDir, 'frame-' + String(n).padStart(3, '0') + '.jpg');
  const traceURL = s => asset(rec?.traceDir, 'token-' + s + '.jpg');
  const winEnd = s => Math.min(s + 32, s < rec.phaseBoundary ? rec.phaseBoundary - 1 : rec.lastFrame);
  const frameTotal = key => { const m = current?.models?.[key], v = get(models.find(x => x[0] === key)[2]); return m?.frames || (Number.isFinite(v.duration) ? Math.round(v.duration * (m?.fps || fps)) : 0); };
  const modelBoundary = key => Number.isFinite(current?.models?.[key]?.boundary) ? current.models[key].boundary : 0;
  const mapped = key => Math.max(0, Math.min(frameTotal(key) - 1, pos < boundary ? Math.min(pos, Math.max(0, modelBoundary(key) - 1)) : modelBoundary(key) + pos - boundary));
  function stopWindow() { clearInterval(clock); clock = null; get('ep-win-play').textContent = 'Play'; }
  let pendingPlay=0;
  function pause() { pendingPlay++;playing = false; cancelAnimationFrame(animation); models.forEach(([, , id]) => get(id).pause()); get('ep-play').textContent = 'Play'; }
  function sync(force = false) {
    activeModels().forEach(([key, , id]) => { const v = get(id), m = current?.models?.[key]; if (!m?.src || v.readyState < 1) return;
      const time = (mapped(key) + .05) / (m.fps || fps);
      const ended = mapped(key) >= frameTotal(key) - 1;
      if (force || Math.abs(v.currentTime - time) > (ended ? .0001 : .18)) v.currentTime = Math.min(time, Math.max(0, v.duration - .001));
      if (playing && mapped(key) < frameTotal(key) - 1) v.play().catch(() => {}); else v.pause();
    });
  }
  function duration() {
    last = Math.max(0, rec?.lastFrame || 0, ...activeModels().map(([key]) => boundary + Math.max(0, frameTotal(key) - modelBoundary(key) - 1)));
    track.setAttribute('aria-valuemax', last);
  }
  function paintOffset() {
    if (!selected || selected.kind !== 'token' || !rec) return;
    const actual = Math.min(selected.id + offset, winEnd(selected.id));
    get('ep-win-seek').value = offset;
    get('ep-observed').hidden = !rec.frameDir; if (rec.frameDir) get('ep-observed').src = frameURL(actual);
    ctx.clearRect(0, 0, 256, 256);
    if (sprite?.complete && sprite.naturalWidth) ctx.drawImage(sprite, offset % 6 * 256, Math.floor(offset / 6) * 256, 256, 256, 0, 0, 256, 256);
  }
  function inspect(next) {
    stopWindow(); selected = next; get('ep-inspector').hidden = !next;
    document.querySelectorAll('#ep-frames button,#ep-tokens button').forEach(b => b.setAttribute('aria-pressed', String(!!next && b.dataset.kind === next.kind && +b.dataset.id === next.id)));
    if (!next || !rec) return;
    const token = next.kind === 'token'; get('ep-insp-token').hidden = !token; get('ep-insp-frame').hidden = token;
    get('ep-insp-title').textContent = token ? 'Motion token' : 'Frame';
    if (!token) { get('ep-window').textContent = ''; get('ep-frame-big').hidden = !rec.frameDir; if (rec.frameDir) get('ep-frame-big').src = frameURL(next.id); get('ep-frame-note').textContent = rec.frameDir ? '' : 'Not available'; return; }
    get('ep-window').textContent = rec.sheetDir ? '' : 'Not available';
    get('ep-trace').hidden = !rec.traceDir; if (rec.traceDir) get('ep-trace').src = traceURL(next.id);
    const url = asset(rec.sheetDir, 'token-' + next.id + '.jpg');
    if (url && !sheets.has(url)) { const image = new Image(); image.onload = () => { if (sprite === image) paintOffset(); }; image.src = url; sheets.set(url, image); }
    sprite = sheets.get(url); offset = 0; paintOffset();
  }
  function tile(kind, id, src, label) {
    const button = node('button', 'ep-tile'); button.type = 'button'; button.dataset.kind = kind; button.dataset.id = id;
    if (src) { const image = new Image(); image.src = src; image.alt = ''; image.loading = 'lazy'; button.append(image); }
    button.title = (kind === 'frame' ? 'Frame ' : 'Frames ') + label; button.setAttribute('aria-label', button.title);
    button.onclick = () => { pause(); inspect(selected?.kind === kind && selected.id === id ? null : {kind, id}); }; return button;
  }
  function renderMemory() {
    if (!rec || !Array.isArray(rec.calls) || !Array.isArray(rec.steps)) {
      get('ep-frames').replaceChildren(); get('ep-tokens').replaceChildren(); return;
    }
    const n = Math.min(pos, rec.lastFrame), active = n >= rec.phaseBoundary;
    const step = active && n > rec.phaseBoundary ? rec.steps[n - rec.phaseBoundary - 1] : null;
    const call = active && n === rec.phaseBoundary ? rec.calls.find(c => c.seq === 0 && c.frame === rec.phaseBoundary) : active && step && Number.isInteger(step.call) ? rec.calls.find(c => c.seq === step.call) : null;
    if (active && !call) { get('ep-frames').replaceChildren(); get('ep-tokens').replaceChildren(); frameKey = tokenKey = ''; kept = ready = []; inspect(null); return; }
    const t = active ? call.frame : n;
    const count = Math.min(8, t + 1);
    kept = active ? (Array.isArray(call.frames) ? call.frames : []) : Array.from({length: count}, (_, i) => count === 1 ? 0 : Math.floor(i * t / (count - 1)));
    // 执行段必须读取推理 mask 实际保留的窗口，不能从可见时间推算。
    ready = active ? (Array.isArray(call.motionStarts) ? call.motionStarts : []) : (rec.starts || []).filter(s => n >= winEnd(s));
    if (kept.join() !== frameKey) { frameKey = kept.join(); get('ep-frames').replaceChildren(...kept.map(i => tile('frame', i, frameURL(i), i))); }
    if (ready.join() !== tokenKey) { tokenKey = ready.join(); get('ep-tokens').replaceChildren(...ready.map(s => tile('token', s, traceURL(s), s + '–' + winEnd(s)))); get('ep-tokens').scrollTop = get('ep-tokens').scrollHeight; }
    if (selected && !(selected.kind === 'frame' ? kept : ready).includes(selected.id)) inspect(null);
    return call;
  }
  function render() {
    track.setAttribute('aria-valuenow', pos); track.replaceChildren();
    const call=renderMemory();
    window.renderSubgoals({caseId:current?.id,frame:pos,boundary,call,kept,ready});
    const phase = node('div', 'ep-phase'); phase.style.left = boundary / Math.max(1, last) * 100 + '%'; track.append(phase);
    kept.forEach(n => { const tick = node('div', 'ep-tick'); tick.style.left = n / Math.max(1, last) * 100 + '%'; tick.dataset.id = n; tick.classList.toggle('sel', selected?.kind === 'frame' && selected.id === n); track.append(tick); });
    const head = node('div', 'ep-playhead'); head.style.left = (last ? pos / last * 100 : 0) + '%'; track.append(head);
    if (rec) (rec.starts || []).forEach((s, i) => { const bar = node('div', 'ep-bar' + (ready.includes(s) ? '' : ' off')); bar.style.cssText = 'left:' + (s / Math.max(1, last) * 100) + '%;width:' + ((winEnd(s) - s) / Math.max(1, last) * 100) + '%;top:' + (22 + i % 2 * 9) + 'px'; track.append(bar); });
  }
  function seek(n) { nativeMotion = false; pause(); stopWindow(); pos = Math.max(0, Math.min(last, Math.round(n))); const g = generation; activeModels().forEach(([, , id]) => window.motionMedia.ready(get(id)).then(ok => { if (ok && g === generation) sync(true); })); sync(true); render(); }
  document.addEventListener('subgoalseek',e=>{if(e.detail.caseId===current?.id)seek(e.detail.frame);});
  function tick() { if (!playing) return; pos = Math.min(last, Math.floor((performance.now() - epoch) / 1000 * fps)); sync(); render(); if (pos >= last) { moveCase(1); return; } animation = requestAnimationFrame(tick); }
  function selectCase(id, announce = true) {
    nativeMotion = false; pause(); inspect(null); generation++; current = cases.find(c => c.id === id) || null; rec = current?.memory || null;
    frameKey = tokenKey = null; kept = ready = []; sheets.clear(); sprite = null;
    ['ep-observed','ep-trace','ep-frame-big'].forEach(id => get(id).removeAttribute('src')); ctx.clearRect(0, 0, 256, 256);
    boundary = rec?.phaseBoundary ?? current?.models?.motion?.boundary ?? Object.values(current?.models || {}).find(m => Number.isFinite(m?.boundary))?.boundary ?? 0; fps = rec?.fps || current?.models?.motion?.fps || 30; pos = 0;
    get('goal').textContent = current?.goal || 'Not available';
    for(const button of caseNav.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.case===current?.id));
    caseLabel.textContent=current?current.difficulty:'';
    models.forEach(([key, label]) => { const m = current?.models?.[key], ok = m?.outcome === 'success', known = !!m?.src && !!m?.outcome, badge = get('ep-caption-' + key);
      badge.textContent = known ? (ok ? 'Success' : 'Failure') : ''; badge.hidden = !known; badge.dataset.outcome = ok ? 'success' : 'failure';
      chips[key].mark.textContent = known ? (ok ? '✓' : '✗') : '–'; chips[key].chip.dataset.outcome = known ? (ok ? 'success' : 'failure') : 'pending'; chips[key].chip.title = label + ' · ' + (known ? m.outcome : 'recording pending'); });
    models.forEach(([key, , videoId]) => { const video = get(videoId), m = current?.models?.[key]; video.hidden = !m?.src; get('ep-missing-' + key).hidden = !!m?.src; get('ep-missing-' + key).textContent = 'Not available'; const g = generation; video.onloadedmetadata = () => { if (g !== generation) return; duration(); sync(true); render(); }; video.onerror = () => { if (g === generation && m?.src) { get('ep-missing-' + key).hidden = false; get('ep-missing-' + key).textContent = 'Could not load'; } }; window.motionMedia.set(video, key==='motion' || shown.has(key) ? m?.src : null); });
    get('ep-live').hidden = false; get('ep-pending').hidden = !!current; duration(); render();
    if (announce) document.dispatchEvent(new CustomEvent('gallerycasechange', {detail:{id: current?.id, source:'rollout'}}));
  }
  const group=()=>cases.filter(c=>c.task===taskName);
  function setTask(task, preferred){
    taskName=task;
    for(const b of chooser.children)b.setAttribute('aria-pressed',String(b.dataset.task===task));
    caseNav.querySelectorAll('button').forEach(b=>b.remove());
    for(const [i,c] of group().entries()){
      const b=node('button','ep-case-option',String(i+1));b.type='button';b.dataset.case=c.id;
      const outcome=c.models?.motion?.outcome;b.dataset.outcome=outcome==='success'?'success':outcome?'failure':'pending';
      b.title=c.difficulty+' · episode '+c.episode+' · MotionMEM '+(outcome||'pending');b.setAttribute('aria-label','Episode '+(i+1)+', '+b.title);
      b.onclick=()=>{selectCase(c.id);startPlayback();};caseNav.append(b);
    }
    selectCase(preferred||group()[0]?.id);
  }
  function moveCase(delta){const list=group(),i=list.findIndex(c=>c.id===current?.id);if(list.length){selectCase(list[(i+delta+list.length)%list.length].id);startPlayback();}}
  const at = e => { const r = track.getBoundingClientRect(); return (e.clientX - r.left) / r.width * last; };
  track.onpointerdown = e => { track.setPointerCapture(e.pointerId); seek(at(e)); };
  track.onpointermove = e => { if (track.hasPointerCapture(e.pointerId)) seek(at(e)); };
  track.onkeydown = e => { const d = {ArrowLeft:-1, ArrowRight:1, PageDown:-16, PageUp:16}[e.key]; if (d || e.key === 'Home' || e.key === 'End') { e.preventDefault(); seek(d ? pos + d : e.key === 'Home' ? 0 : last); } };
  get('ep-close').onclick = () => inspect(null);
  async function startPlayback(){if(playing || document.hidden)return; if (!models.some(([key]) => current?.models?.[key]?.src)) return; nativeMotion = false; const ticket=++pendingPlay,g=generation; get('ep-play').textContent='Loading…'; await Promise.all(activeModels().map(([, , id]) => window.motionMedia.ready(get(id)))); if (g !== generation || ticket!==pendingPlay || document.hidden) return; if (pos === last) pos = 0; stopWindow(); playing = true; epoch = performance.now() - pos / fps * 1000; get('ep-play').textContent = 'Pause'; tick(); }
  get('ep-play').onclick=()=>playing?pause():startPlayback();
  // 原生控件独立观看 MotionMEM 时，左侧仍跟随该录像的真实帧。
  get('ep-video').addEventListener('pointerdown', () => { if (!playing) nativeMotion = true; });
  get('ep-video').addEventListener('keydown', () => { if (!playing) nativeMotion = true; });
  get('ep-video').addEventListener('timeupdate', () => { if (!nativeMotion || playing || !current?.models?.motion?.src) return; pos = Math.min(last, Math.floor(get('ep-video').currentTime * (current.models.motion.fps || fps))); render(); });
  get('ep-win-seek').oninput = e => { stopWindow(); offset = +e.target.value; paintOffset(); };
  get('ep-win-play').onclick = () => { if (clock) { stopWindow(); return; } if (!sprite) return; get('ep-win-play').textContent = 'Pause'; clock = setInterval(() => { offset = (offset + 1) % 33; paintOffset(); }, 100); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); stopWindow(); } });
  setTask(cases[0]?.task || 'RouteStick');
  new IntersectionObserver(entries=>{if(entries[0].isIntersecting)startPlayback();else pause();}).observe(get('ep-video'));
})();
