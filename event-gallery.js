'use strict';
// 四组测试共用一个查看器位置，胶囊切换，只有当前一组推进；通过标记只属于整窗实验，不充作逐帧判定。
(() => {
  const root = document.getElementById('event-gallery'); if (!root) return;
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const palette = [[0,[0,0,4]],[.25,[87,15,109]],[.5,[188,55,84]],[.75,[249,142,8]],[1,[252,255,164]]];
  const lut = Array.from({length:256}, (_, value) => { const t = Math.min(1,value/64), upper = palette.findIndex(stop => stop[0] >= t), i = Math.max(1,upper), a=palette[i-1], b=palette[i], w=(t-a[0])/(b[0]-a[0]); return a[1].map((channel,k)=>Math.round(channel+(b[1][k]-channel)*w)); });
  const FRAMES = 33, labels = ['Observed','Decoded','RGB error'];
  const scaleNote = 'Mean absolute RGB difference, 0–64 / 255; brighter is larger. The box marks the region tested at the last frame: teal = hit, dashed orange = miss.';

  function player(config) {
    const examples = config.examples || [], section = make('article','eg-player');
    const name = String(config.title || '').replace(/^\d+\.\s*/,'');
    section.dataset.eventGroup = config.id || '';
    const controls = make('div','pager eg-controls'), previous = make('button','','‹'), next = make('button','','›'), count = make('span','eg-count');
    previous.type = next.type = 'button'; previous.setAttribute('aria-label',name+': previous example'); next.setAttribute('aria-label',name+': next example'); controls.append(previous,count,next);
    const rate = typeof config.rate === 'number' ? (config.rate <= 1 ? config.rate*100 : config.rate)+'%' : config.rate;
    const hasRate = rate !== undefined && rate !== null;
    const grid = make('div','eg-triplet'), badge = make('span','badge eg-badge'), foot = make('div','eg-foot'); badge.hidden = true;
    const canvases = labels.map((label,i) => { const figure = make('figure'), canvas = make('canvas'); canvas.width = canvas.height = 256; canvas.setAttribute('aria-label',name+' · '+label); const caption = make('figcaption','',label); if (i === 2) { const scale = make('span','eg-scale'); scale.setAttribute('aria-hidden','true'); caption.append(scale); caption.title = scaleNote; } figure.append(caption,canvas); if (i === 1) figure.append(badge); grid.append(figure); return canvas; });
    foot.append(controls); section.append(grid,foot); root.append(section);
    const tab = make('button'); tab.type = 'button'; tab.append(make('span','',name)); if (hasRate) tab.append(make('b','',String(rate))); tab.title = [config.summary, config.n !== undefined ? 'n = '+config.n : ''].filter(Boolean).join(' · ');
    const raw = labels.map(() => { const c = document.createElement('canvas'); c.width = c.height = 256; return c; });
    let selected = 0, frame = 0, revision = 0, busy = false, due = 0, images = new Map();
    const image = url => { if (!url) return Promise.resolve(null); if (!images.has(url)) images.set(url,new Promise(resolve => { const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = url; })); return images.get(url); };
    function choose(delta) { revision++; busy = false; selected = examples.length ? (selected+delta+examples.length)%examples.length : 0; frame = 0; due = 0; images = new Map(); previous.disabled = next.disabled = examples.length < 2; }
    previous.onclick = () => choose(-1); next.onclick = () => choose(1);
    function message(canvas,text) { const context = canvas.getContext('2d'); context.clearRect(0,0,256,256); context.fillStyle = '#edf0f2'; context.fillRect(0,0,256,256); context.fillStyle = '#59616a'; context.font = '12px Arial'; context.textAlign = 'center'; context.fillText(text,128,128); }
    async function draw(example,index,version) {
      const [source,decoded] = await Promise.all([image(example.src),image(example.dec)]); if (version !== revision) return;
      const contexts = raw.map(c => c.getContext('2d',{willReadFrequently:true})); contexts.forEach(c => c.clearRect(0,0,256,256));
      const cell = [index%6*256,Math.floor(index/6)*256,256,256,0,0,256,256];
      if (source) contexts[0].drawImage(source,...cell);
      if (decoded) contexts[1].drawImage(decoded,...cell);
      let errorReady = false;
      if (source && decoded) { try { const a = contexts[0].getImageData(0,0,256,256), b = contexts[1].getImageData(0,0,256,256), heat = contexts[2].createImageData(256,256);
        for (let p = 0; p < a.data.length; p += 4) { const value = Math.round((Math.abs(a.data[p]-b.data[p])+Math.abs(a.data[p+1]-b.data[p+1])+Math.abs(a.data[p+2]-b.data[p+2]))/3), color = lut[value]; heat.data[p] = color[0]; heat.data[p+1] = color[1]; heat.data[p+2] = color[2]; heat.data[p+3] = 255; } contexts[2].putImageData(heat,0,0); errorReady = true;
      } catch { errorReady = false; } }
      const box = Array.isArray(example.box) && example.box.length === 4 ? example.box : null;
      const valid = box && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0 && box[0] >= 0 && box[1] >= 0 && box[0]+box[2] <= 256 && box[1]+box[3] <= 256;
      canvases.forEach((canvas,i) => { const available = i === 0 ? source : i === 1 ? decoded : errorReady; if (!available) { message(canvas,'Not available'); return; }
        const context = canvas.getContext('2d'); context.clearRect(0,0,256,256); context.drawImage(raw[i],0,0);
        if (valid) { const [x,y,w,h] = box, scale = 72/Math.max(w,h), zw = w*scale, zh = h*scale, zx = x+w/2 > 128 ? 4 : 252-zw, zy = y+h/2 > 128 ? 4 : 252-zh; context.drawImage(raw[i],x,y,w,h,zx,zy,zw,zh); context.strokeStyle = '#fff'; context.lineWidth = 3; context.strokeRect(x,y,w,h); context.strokeRect(zx,zy,zw,zh); context.strokeStyle = example.passed ? '#00bfa9' : '#ff722e'; context.setLineDash(example.passed ? [] : [5,2]); context.lineWidth = 2; context.strokeRect(x,y,w,h); context.strokeRect(zx,zy,zw,zh); context.setLineDash([]); if (example.missingBox) { context.strokeStyle = '#ff722e'; context.lineWidth = 2; context.setLineDash([5,2]); context.strokeRect(...example.missingBox); context.setLineDash([]); } }
      });
      count.textContent = (selected+1)+' / '+examples.length; controls.title = example.task+' · ep '+example.episode;
      badge.textContent = example.passed === true ? 'Hit' : example.passed === false ? 'Miss' : ''; badge.hidden = !badge.textContent; badge.dataset.outcome = example.passed ? 'success' : 'failure';
      badge.title = example.caption || '';
    }
    choose(0);
    const state = { tick(now) { if (section.hidden || busy || now < due) return; if (!examples.length) { canvases.forEach(c => message(c,'Not available')); due = now+1000; return; }
      let example = examples[selected]; if (frame >= FRAMES) { choose(1); example = examples[selected]; }
      const version = revision, index = frame; busy = true; draw(example,index,version).catch(() => { if (version === revision) canvases.forEach(c => message(c,'Could not load')); }).finally(() => { if (version === revision) { busy = false; frame = index+1; due = performance.now()+100; } });
    }, resume() { due = 0; } };
    return {section,tab,state};
  }

  const tabs = make('div','pills center eg-tabs'); tabs.setAttribute('role','group'); tabs.setAttribute('aria-label','Decoding test'); root.append(tabs);
  const views = Array.from({length:4},(_,i) => (window.keyEventGallery || [])[i] || {title:'Test '+(i+1),examples:[]}).map(player);
  views.forEach((view,i) => { view.section.hidden = i > 0; view.tab.setAttribute('aria-pressed',String(i === 0)); view.tab.onclick = () => views.forEach((other,j) => { other.section.hidden = j !== i; other.tab.setAttribute('aria-pressed',String(j === i)); if (j === i) other.state.resume(); }); tabs.append(view.tab); });
  function tick(now) { if (!document.hidden && !root.closest('[hidden]')) views.forEach(view => view.state.tick(now)); requestAnimationFrame(tick); } requestAnimationFrame(tick);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) views.forEach(view => view.state.resume()); });
})();
