'use strict';
// 版面：左右两组（Original / Donor），每组从左到右是「记忆里的示范 → 策略的动作」。
// 主动作共享原始时钟；两侧的示范按原帧率独立循环，只跟随主播放键启停，不随主动作重播而归零。
(() => {
  const aliases = {'original-demo': 0, 'demo-original': 0, originalDemo: 0,
    'donor-demo': 1, 'demo-donor': 1, donorDemo: 1,
    'original-action': 2, 'action-original': 2, originalAction: 2,
    'replaced-action': 3, 'replacement-action': 3, 'action-replaced': 3, replacedAction: 3};
  const node = (tag, cls, text) => {
    const value = document.createElement(tag); if (cls) value.className = cls;
    if (text !== undefined) value.textContent = text; return value;
  };
  const interval = value => Array.isArray(value) ? value : typeof value === 'number' ? [value, value + 33] : [value?.start, value?.end];
  const rangesFor = (example, phase) => (example.segments?.[phase] || []).map(interval)
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start);
  const lengthOf = (ranges, fps) => ranges.reduce((sum, [start, end]) => sum + (end - start) / fps, 0);
  function originalFrame(ranges, seconds, fps) {
    let frame = Math.max(0, seconds) * fps;
    const nearest = Math.round(frame); if (Math.abs(frame - nearest) < 1e-7) frame = nearest;
    for (const [start, end] of ranges) {
      if (frame < end - start) return start + Math.floor(frame);
      frame -= end - start;
    }
    return ranges.length ? ranges.at(-1)[1] - 1 : null;
  }
  function clipTime(ranges, frame, fps) {
    let seconds = 0;
    for (const [start, end] of ranges) {
      if (frame >= start && frame < end) return seconds + (frame - start) / fps;
      seconds += (end - start) / fps;
    }
    return null;
  }

  function mountPlayer(target, groups) {
    target.classList.add('rs-short');
    if (!groups.length) { target.append(node('p', 'rs-empty', 'Not available')); return null; }
    let groupIndex = 0, exampleIndex = 0, fps = 30, elapsed = 0, span = 0;
    let generation = 0, raf = 0, tickTime = 0, endSince = 0, loopCount = 0;
    let playing = true, ready = false, visible = false, intersecting = false, disposed = false;
    let clips = [], actionRanges = [], demoRanges = [];
    // 两条主动作各自播放的原始帧区间，以及该区间在动作短片里的起始时间。默认两侧都播完整短片；
    // 两侧的按下落在不同片段时（StopCube），各侧只播自己按下之前的那一段，同时开始、同时按下。
    let sideRanges = [[], []], sideOffset = [0, 0];
    const pressOf = side => (current()?.marks || []).find(mark => (mark.phase || 'action') === 'action' &&
      (mark.kind === 'press' || /press/i.test(mark.label || '')) && aliases[mark.role] === side + 2 && Number.isFinite(mark.frame));
    function splitSides() {
      sideRanges = [actionRanges, actionRanges]; sideOffset = [0, 0];
      const own = [0, 1].map(side => { const press = pressOf(side); return press ? actionRanges.find(([start, end]) => press.frame >= start && press.frame < end) : null; });
      if (!own[0] || !own[1] || own[0] === own[1]) return;
      sideRanges = own.map(range => [range]); sideOffset = own.map(range => clipTime(actionRanges, range[0], fps));
    }
    let fullTimeline = null, timelineNodes = [], timelineCalls = [], timelineCursor = null, timelineBand = null, timelineSamples = null;
    const pendingMedia = new Set(), panel = target.closest('[data-tab="replace"]');
    const cancelMediaWaits = () => { for (const cancel of [...pendingMedia]) cancel(); };
    const current = () => groups[groupIndex]?.examples?.[exampleIndex];
    const isVisible = () => !disposed && !document.hidden && intersecting && (!panel || !panel.hidden) && target.getClientRects().length > 0;
    const header = node('div', 'rs-header');
    const condition = node('div', 'pills small rs-condition'); condition.setAttribute('role', 'group'); condition.setAttribute('aria-label', 'RouteStick turn');
    const previous = node('button', '', '‹'), next = node('button', '', '›'), count = node('span', 'rs-count'), pager = node('div', 'pager');
    previous.type = next.type = 'button'; previous.setAttribute('aria-label', 'Previous example'); next.setAttribute('aria-label', 'Next example');
    pager.append(previous, count, next); if (groups.length > 1) header.append(condition); header.append(pager);
    const readout = node('div', 'rs-readout'), stage = node('div', 'rs-stage');
    const workspace = node('div', 'rs-workspace'), rail = node('div', 'rs-full-timeline'), mainColumn = node('div', 'rs-main-column');
    rail.setAttribute('aria-label', 'Whole episode memory timeline');
    const pair = node('div', 'rs-pair rs-main-pair');
    const mainVideos = [], mainCaptions = [], pressLabels = [], demos = [], values = [];
    for (let side = 0; side < 2; side++) {
      const figure = node('figure'), frame = node('div', 'rs-video-frame');
      const main = node('video', 'rs-main-video');
      main.dataset.role = side ? 'replaced-action' : 'original-action';
      main.setAttribute('aria-label', side ? 'Replacement action' : 'Original action');
      const press = node('span', 'rs-press'); press.hidden = true;
      const inset = node('div', 'rs-demo-inset');
      const demoVideo = node('video', 'rs-demo-video'); demoVideo.loop = true;
      demoVideo.dataset.role = side ? 'donor-demo' : 'original-demo';
      demoVideo.setAttribute('aria-label', side ? 'Donor demonstration inset' : 'Original demonstration inset');
      inset.append(demoVideo); frame.append(main, press);
      // 每个画面正下方写结果（转向或数值），再标明它是记忆还是策略。
      const cell = (media, kind) => { const box = node('div', 'rs-cell'), value = node('p', 'rs-value'); box.append(media, value, node('p', 'rs-kind eyebrow', kind)); return {box, value}; };
      const memory = cell(inset, 'Memory'), policy = cell(frame, 'Policy'), flow = node('div', 'rs-flow'), arrow = node('span', 'rs-arrow', '→');
      arrow.setAttribute('aria-hidden', 'true'); flow.append(memory.box, arrow, policy.box);
      const caption = node('figcaption'); figure.className = 'rs-group'; figure.dataset.side = side ? 'donor' : 'original'; figure.append(caption, flow); pair.append(figure);
      values.push({memory: memory.value, policy: policy.value});
      for (const video of [main, demoVideo]) {
        video.muted = true; video.playsInline = true; video.preload = 'metadata'; video.controls = false;
        video.setAttribute('playsinline', ''); video.playbackRate = video.defaultPlaybackRate = 1;
      }
      mainVideos.push(main); mainCaptions.push(caption); pressLabels.push(press);
      demos.push({video: demoVideo, inset, ready: false, span: 0, fps: 30});
    }
    const controls = node('div', 'rs-controls'), toggle = node('button', '', 'Pause');
    toggle.type = 'button'; toggle.setAttribute('aria-label', 'Pause comparison');
    const legend = node('div', 'rs-timeline-legend'); legend.append(window.subgoalLegend(), node('span', 'rs-legend-frame', 'frame'), node('span', 'rs-legend-gradient', 'motion window'), node('span', 'rs-legend-replaced', 'replaced'));
    controls.append(toggle, legend);
    const status = node('p', 'rs-status');
    status.setAttribute('role', 'status'); status.hidden = true;
    stage.append(pair, readout); mainColumn.append(stage, rail, controls); workspace.append(mainColumn);
    target.append(header, workspace, status);

    function updateButtons() {
      toggle.textContent = playing ? 'Pause' : 'Play'; toggle.setAttribute('aria-label', playing ? 'Pause comparison' : 'Play comparison');
      toggle.setAttribute('aria-pressed', String(playing));
      target.dataset.phase = 'action'; target.dataset.playing = String(playing && visible && ready); target.dataset.loopCount = String(loopCount);
      demos.forEach(demo => { demo.inset.dataset.playing = String(playing && visible && demo.ready); });
    }
    function drawMain() {
      const frame = originalFrame(sideRanges[0], elapsed, fps);
      target.dataset.originalFrame = frame === null ? '' : String(frame);
      mainVideos.forEach((video, side) => {
        const press = pressOf(side), own = originalFrame(sideRanges[side], elapsed, fps);
        pressLabels[side].hidden = !press || own === null;
        if (press && own !== null) {
          const pressed = own >= press.frame; pressLabels[side].textContent = 'Pressed'; pressLabels[side].hidden = !pressed;
          pressLabels[side].dataset.pressed = String(pressed); pressLabels[side].title = press.label || `Recorded press at frame ${press.frame}`;
        }
      });
      updateTimeline(frame);
      target.dispatchEvent(new CustomEvent('replacementframe', {bubbles: true, detail: {id: current()?.id, frame, replacedFrame: originalFrame(sideRanges[1], elapsed, fps)}}));
    }
    function synchronizeMain(force = false) {
      mainVideos.forEach((video, side) => {
        if (video.readyState < 2 || !Number.isFinite(video.duration)) return;
        const freeze = Number.isFinite(clips[side + 2]?.freezeAt) ? clips[side + 2].freezeAt : Math.max(0, video.duration - 1 / fps);
        const at = sideOffset[side] + elapsed, time = Math.min(at, freeze, sideOffset[side] + Math.max(0, span - 1 / fps));
        if (force || Math.abs(video.currentTime - time) > 0.08) video.currentTime = time;
        if (playing && visible && !endSince && at < freeze && video.paused) video.play().catch(() => {});
        else if (!playing || !visible || endSince || at >= freeze) video.pause();
      });
      drawMain();
    }
    function applyDemoPlayback() {
      demos.forEach(demo => {
        if (playing && visible && demo.ready) {
          if (demo.video.paused) demo.video.play().catch(() => {});
        } else demo.video.pause();
      });
      updateButtons();
    }
    function stopTick() { cancelAnimationFrame(raf); raf = 0; tickTime = 0; mainVideos.forEach(video => video.pause()); demos.forEach(demo => demo.video.pause()); }
    function tick(now) {
      raf = 0;
      if (!visible || !playing || !ready || disposed) return;
      if (endSince) {
        elapsed = Math.max(0, span - 1 / fps); synchronizeMain();
        if (now - endSince >= 700) {
          // 只重播两条主动作；绝不重载或归零正在独立循环的记忆小窗。
          elapsed = 0; endSince = 0; loopCount++; tickTime = now; synchronizeMain(true); updateButtons();
        }
        raf = requestAnimationFrame(tick); return;
      }
      if (mainVideos.some((video, side) => sideOffset[side] + elapsed < (clips[side + 2]?.freezeAt ?? video.duration - 1 / fps) && video.readyState < 2)) {
        tickTime = now; raf = requestAnimationFrame(tick); return;
      }
      if (tickTime) elapsed += Math.min((now - tickTime) / 1000, 0.15);
      tickTime = now;
      if (elapsed >= span - 1 / fps) { elapsed = Math.max(0, span - 1 / fps); endSince = now; }
      synchronizeMain(Boolean(endSince)); raf = requestAnimationFrame(tick);
    }
    function startTick() { updateButtons(); if (visible && playing && ready && !raf) { tickTime = 0; raf = requestAnimationFrame(tick); } }
    function mediaReady(video, clip, token) {
      if (!clip?.src) return Promise.resolve(false);
      return new Promise(resolve => {
        let settled = false;
        const finish = ok => {
          if (settled) return; settled = true; pendingMedia.delete(cancel);
          video.removeEventListener('loadedmetadata', loaded); video.removeEventListener('loadeddata', loaded);
          video.removeEventListener('canplay', loaded); video.removeEventListener('error', failed); resolve(ok);
        };
        const currentLoad = () => token === generation && visible && !disposed;
        const cancel = () => finish(false);
        const loaded = () => { if (!currentLoad()) finish(false); else if (video.readyState >= 2) finish(true); };
        const failed = () => { if (!currentLoad() || video.error) finish(false); };
        pendingMedia.add(cancel);
        video.addEventListener('loadedmetadata', loaded); video.addEventListener('loadeddata', loaded);
        video.addEventListener('canplay', loaded); video.addEventListener('error', failed);
        // 旧素材卸载产生的 emptied 不是当前素材的失败；绕过旧 ready 的事件竞争。
        if (window.motionMedia) {
          window.motionMedia.set(video, clip.src);
          Promise.resolve(window.motionMedia.ensure(video)).then(ok => { if (!settled) { if (!ok || !currentLoad()) finish(false); else loaded(); } }, () => finish(false));
        } else { video.src = clip.src; video.load(); loaded(); }
      });
    }
    function seekDemo(side, seconds) {
      const demo = demos[side]; if (!demo.ready) return;
      demo.video.currentTime = Math.max(0, Math.min(seconds, demo.span - 1 / demo.fps));
      applyDemoPlayback();
    }
    function seekOriginalFrame(frame) {
      const at = clipTime(sideRanges[0], frame, fps);
      if (at !== null && ready) {
        elapsed = Math.min(at, span - 1 / fps); endSince = 0; playing = false;
        synchronizeMain(true); applyDemoPlayback(); stopTick(); updateButtons();
        return;
      }
      const demoAt = clipTime(demoRanges, frame, fps);
      if (demoAt !== null) demos.forEach((demo, side) => seekDemo(side, demoAt));
    }
    function updateTimeline(frame) {
      if (!fullTimeline || !timelineCursor || !Number.isInteger(frame)) return;
      const denominator = Math.max(1, fullTimeline.lastFrame);
      const actualFrame = Math.max(0, Math.min(frame, fullTimeline.lastFrame));
      const replacementEnded = Number.isFinite(fullTimeline.replacementLastFrame) && frame > fullTimeline.replacementLastFrame;
      timelineCursor.style.left = `${actualFrame / denominator * 100}%`;
      rail.dataset.frame = String(actualFrame); rail.dataset.ended = String(replacementEnded);
      rail.querySelector('.rs-timeline-body').setAttribute('aria-valuenow', String(actualFrame));
      let call = null;
      for (const candidate of timelineCalls) { if (candidate.frame <= actualFrame) call = candidate; else break; }
      // 替换实验没有逐次调用的采样帧与可见窗口记录；这里按 Policy rollouts 的同一规则推出来画：
      // 记忆截止帧 through 为当前帧（示范段）或最近一次策略调用帧（执行段）；采样帧为 0..through 上均匀取至多 8 帧；
      // 整窗结束于 through 之前的窗口算已进入记忆。有实录 starts 时以实录为准。
      const known = !!call && Array.isArray(call.starts), visibleStarts = new Set(known ? call.starts : []);
      const through = actualFrame < fullTimeline.boundary || !call ? actualFrame : call.frame, sampleCount = Math.min(8, through + 1);
      const samples = Array.from({length: sampleCount}, (_, i) => sampleCount === 1 ? 0 : Math.floor(i * through / (sampleCount - 1)));
      let visibleCount = 0;
      timelineNodes.forEach(({window, button}) => {
        const visibleNow = known ? visibleStarts.has(window.start) : window.end <= through;
        button.dataset.visible = String(visibleNow);
        button.classList.toggle('is-not-visible', !visibleNow); if (visibleNow) visibleCount++;
      });
      if (timelineSamples && timelineSamples.dataset.key !== samples.join()) {
        timelineSamples.dataset.key = samples.join();
        timelineSamples.replaceChildren(...samples.map(sample => { const tick = node('span', 'rs-timeline-sample'); tick.style.left = `${sample / denominator * 100}%`; tick.dataset.frame = String(sample); return tick; }));
      }
      timelineBand?.update(actualFrame, {snapshots: samples, frontier: through, ended: actualFrame >= fullTimeline.lastFrame});
      rail.dataset.callFrame = call ? String(call.frame) : '';
      rail.dataset.callSource = call?.source || '';
      rail.dataset.visibleWindows = String(visibleCount);
    }
    // 全站 memory 时间轴统一按步长 16 画（2026-11-28 用户指令，不要求与记录逐窗一致）。
    // 记录步长不是 16 的案例（StopCube 替换实验实录为 32，见 windowStride）在这里按 16 重排：
    // 起点从首个记录窗口到末个记录窗口每 16 帧一个，长度与记录窗口相同；起点落在某个被替换的记录窗口内即标为被替换。
    function stride16(recorded, timeline) {
      if (!recorded.length || (timeline.windowStride ?? 16) === 16) return recorded;
      const length = Math.max(...recorded.map(w => w.end - w.start)), first = recorded[0].start, last = recorded.at(-1).start, drawn = [];
      for (let start = first; start <= last; start += 16) {
        const source = recorded.filter(w => w.start <= start && start < w.end).at(-1) || recorded.filter(w => w.start <= start).at(-1);
        const limit = start < timeline.boundary ? timeline.boundary - 1 : timeline.lastFrame;
        drawn.push({start, end: Math.min(start + length, limit), replaced: source?.replaced === true});
      }
      return drawn;
    }
    function renderRail(example) {
      rail.replaceChildren(); timelineNodes = []; timelineCursor = null; timelineBand = null; timelineSamples = null;
      fullTimeline = window.fullReplacementWindows?.[groups[groupIndex].id + '/' + example.id] || null;
      if (!fullTimeline || !Array.isArray(fullTimeline.windows) || !Number.isFinite(fullTimeline.lastFrame)) {
        rail.append(node('p', 'rs-timeline-unrecorded', 'Not available')); rail.dataset.recordedWindows = '0'; return;
      }
      const denominator = Math.max(1, fullTimeline.lastFrame);
      timelineCalls = Array.isArray(fullTimeline.calls) ? [...fullTimeline.calls].sort((a, b) => a.frame - b.frame) : [];
      // 子目标条与 Policy rollouts 共用 subgoal-view.js 的同一份实现。
      const goals = window.replacementSubgoals?.[groups[groupIndex].id + '/' + example.id] || {};
      timelineBand = window.subgoalBand({demo: goals.demo || [], execution: goals.execution || [], boundary: fullTimeline.boundary, axisEnd: fullTimeline.lastFrame, onSeek: goal => seekOriginalFrame(goal.start)});
      const body = node('div', 'rs-timeline-body'); body.tabIndex = 0; body.setAttribute('role', 'slider');
      body.style.background = `linear-gradient(90deg,#fff ${fullTimeline.boundary / denominator * 100}%,#eaf0f5 ${fullTimeline.boundary / denominator * 100}%)`;
      body.setAttribute('aria-label', 'Whole episode original frame'); body.setAttribute('aria-valuemin', '0'); body.setAttribute('aria-valuemax', String(fullTimeline.lastFrame));
      const tracks = [0, 1].map(row => { const track = node('div', 'rs-timeline-track'); track.dataset.row = String(row); body.append(track); return track; });
      const windows = stride16([...fullTimeline.windows].sort((a, b) => a.start - b.start), fullTimeline);
      rail.dataset.recordedStride = String(fullTimeline.windowStride ?? ''); rail.dataset.drawnStride = '16';
      windows.forEach((window, index) => {
        const button = node('button', 'rs-timeline-window'); button.type = 'button';
        button.style.left = `${window.start / denominator * 100}%`; button.style.width = `${(window.end - window.start) / denominator * 100}%`;
        button.dataset.start = String(window.start); button.dataset.end = String(window.end); button.dataset.replaced = String(window.replaced === true);
        button.classList.toggle('is-replaced', window.replaced === true);
        button.setAttribute('aria-label', `Frames ${window.start}–${window.end}${window.replaced ? ' · replaced' : ''}`); button.title = button.getAttribute('aria-label');
        button.onclick = event => {
          event.stopPropagation(); timelineNodes.forEach(entry => entry.button.classList.toggle('is-selected', entry.button === button));
          seekOriginalFrame(window.start);
        };
        tracks[index % 2].append(button); timelineNodes.push({window, button});
      });
      sideRanges[0].slice(1).forEach(([start], i) => {
        const from = sideRanges[0][i][1]; if (from >= start) return;
        const cut = node('span', 'rs-timeline-cut'); cut.style.left = `${from / denominator * 100}%`; cut.style.width = `${(start - from) / denominator * 100}%`;
        cut.title = `Frames ${from}–${start - 1} are skipped in this clip`; body.append(cut);
      });
      (example.marks || []).forEach(mark => {
        if (!Number.isFinite(mark.frame)) return;
        const pin = node('span', 'rs-timeline-press'); pin.dataset.role = aliases[mark.role] === 3 ? 'donor' : 'original';
        pin.style.left = `${mark.frame / denominator * 100}%`; pin.title = mark.label || 'Press'; body.append(pin);
      });
      timelineSamples = node('div', 'rs-timeline-samples'); body.append(timelineSamples);
      const boundary = node('span', 'rs-timeline-boundary'); boundary.style.left = `${fullTimeline.boundary / denominator * 100}%`; boundary.title = `Execution starts at frame ${fullTimeline.boundary}`; body.append(boundary);
      timelineCursor = node('span', 'rs-timeline-cursor'); body.append(timelineCursor);
      const seekPointer = event => { const rect = body.getBoundingClientRect(); seekOriginalFrame(Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * fullTimeline.lastFrame)); };
      body.onpointerdown = event => { if (event.target.closest('button')) return; body.setPointerCapture(event.pointerId); seekPointer(event); };
      body.onpointermove = event => { if (event.buttons === 1 && body.hasPointerCapture(event.pointerId)) seekPointer(event); };
      body.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault();
        const ranges = sideRanges[0], frame = originalFrame(ranges, elapsed, fps) ?? 0;
        let next = event.key === 'Home' ? ranges[0]?.[0] ?? 0 : event.key === 'End' ? ranges.at(-1)?.[1] - 1 : frame + (event.key === 'ArrowRight' ? 1 : -1);
        if (clipTime(ranges, next, fps) === null) {
          const candidates = ranges.flatMap(([a, b]) => [a, b - 1]);
          if (event.key === 'ArrowRight') next = candidates.filter(value => value > frame).sort((a, b) => a - b)[0] ?? frame;
          if (event.key === 'ArrowLeft') next = candidates.filter(value => value < frame).sort((a, b) => b - a)[0] ?? frame;
        }
        seekOriginalFrame(next);
      };
      rail.append(timelineBand.band, body); rail.dataset.recordedWindows = String(windows.length);
    }
    // 各画面下方的结果：记忆里是什么、策略随之做了什么；取自清单里的片段标签与按压标记。
    function renderReadout(example, group) {
      const part = clip => (clip?.label || '').split(' · ')[1] || '';
      const number = (text, pattern) => (String(text || '').match(pattern) || [])[1] || '';
      const stop = /stopcube/i.test(`${group.task || ''} ${group.id || ''} ${group.title || ''}`);
      const press = slot => number((example.marks || []).find(mark => aliases[mark.role] === slot)?.label, /step (\d+)/);
      values.forEach(({memory, policy}, side) => {
        const interval = number(clips[side]?.label, /=\s*(\d+)/), step = press(side + 2);
        memory.textContent = stop ? (interval ? 'interval ' + interval : '') : part(clips[side]);
        policy.textContent = stop ? (step ? 'press at step ' + step : '') : part(clips[side + 2]);
      });
      readout.replaceChildren(); readout.hidden = !stop;
      if (stop) readout.append(node('p', 'rs-ghost-key', 'Donor cube'));
    }
    async function loadCase() {
      if (!visible || disposed) return;
      cancelMediaWaits(); const token = ++generation; ready = false; demos.forEach(demo => { demo.ready = false; }); stopTick();
      status.textContent = 'Loading…'; status.hidden = false; updateButtons();
      const media = [mainVideos[0], mainVideos[1], demos[0].video, demos[1].video];
      const picked = [clips[2], clips[3], clips[0], clips[1]];
      const ok = await Promise.all(media.map((video, i) => mediaReady(video, picked[i], token)));
      if (token !== generation || !visible || disposed) return;
      if (!ok.slice(0, 2).every(Boolean)) { status.textContent = 'Could not load'; status.hidden = false; updateButtons(); return; }
      span = actionRanges.length ? Math.max(...sideRanges.map(ranges => lengthOf(ranges, fps))) : Math.max(...mainVideos.map(video => video.duration));
      elapsed = Math.min(elapsed, Math.max(0, span - 1 / fps));
      mainVideos.forEach(video => { if (video.videoWidth && video.videoHeight) video.parentElement.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`; });
      demos.forEach((demo, side) => {
        demo.ready = ok[side + 2]; demo.fps = clips[side]?.fps || fps;
        demo.span = demoRanges.length ? Math.min(lengthOf(demoRanges, demo.fps), demo.video.duration) : demo.video.duration;
        demo.inset.classList.toggle('rs-unavailable', !demo.ready);
      });
      ready = true; status.textContent = ''; status.hidden = true;
      synchronizeMain(true); applyDemoPlayback(); startTick();
    }
    function choose() {
      generation++; cancelMediaWaits(); stopTick(); ready = false; elapsed = 0; endSince = 0; loopCount = 0; playing = true;
      const group = groups[groupIndex], example = current(); if (!example) return;
      target.dataset.groupId = group.id; target.dataset.exampleId = example.id;
      fps = example.fps || 30; actionRanges = rangesFor(example, 'action'); demoRanges = rangesFor(example, 'demo'); splitSides();
      [...condition.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === groupIndex)));
      count.textContent = `${exampleIndex + 1} / ${group.examples.length}`; previous.disabled = next.disabled = group.examples.length < 2;
      clips = Array(4).fill(null); (example.clips || []).forEach((clip, i) => { const slot = aliases[clip.role] ?? i; if (slot < 4) clips[slot] = clip; });
      status.textContent = ''; status.hidden = true;
      mainCaptions.forEach((caption, side) => { caption.textContent = side ? 'Donor memory' : 'Original memory'; });
      renderReadout(example, group);
      demos.forEach(demo => { demo.ready = false; demo.video.currentTime = 0; });
      renderRail(example); updateButtons(); drawMain(); if (visible) loadCase();
    }
    groups.forEach((group, i) => { const option = node('button', '', /first/i.test(`${group.kind || ''} ${group.id || ''} ${group.title || ''}`) ? 'First turn' : 'Second turn'); option.type = 'button'; option.onclick = () => { groupIndex = i; exampleIndex = 0; choose(); }; condition.append(option); });
    const move = delta => { exampleIndex = (exampleIndex + delta + groups[groupIndex].examples.length) % groups[groupIndex].examples.length; choose(); };
    previous.onclick = () => move(-1); next.onclick = () => move(1);
    toggle.onclick = () => {
      playing = !playing;
      if (!playing) stopTick(); else if (ready) synchronizeMain(); else loadCase();
      applyDemoPlayback(); startTick();
    };
    function syncVisibility() {
      const nextVisible = isVisible(); if (nextVisible === visible) return; visible = nextVisible;
      if (!visible) { generation++; cancelMediaWaits(); stopTick(); updateButtons(); }
      else if (ready && mainVideos.every(video => video.readyState >= 2) && demos.every(demo => !demo.ready || demo.video.readyState >= 2)) {
        applyDemoPlayback(); synchronizeMain(); startTick();
      } else loadCase();
    }
    const observer = new IntersectionObserver(entries => { intersecting = entries[0].isIntersecting; syncVisibility(); }, {rootMargin: '80px 0px'}); observer.observe(target);
    document.addEventListener('analysischanged', syncVisibility); document.addEventListener('visibilitychange', syncVisibility); document.addEventListener('replacementtask', syncVisibility);
    const controller = {destroy() {
      disposed = true; generation++; cancelMediaWaits(); stopTick(); observer.disconnect();
      document.removeEventListener('analysischanged', syncVisibility); document.removeEventListener('visibilitychange', syncVisibility); document.removeEventListener('replacementtask', syncVisibility);
      [...mainVideos, ...demos.map(demo => demo.video)].forEach(video => { if (window.motionMedia) window.motionMedia.release(video); else { video.removeAttribute('src'); video.load(); } });
    }, restart() { elapsed = 0; endSince = 0; synchronizeMain(true); startTick(); }};
    choose(); return controller;
  }

  function mount(target = document.getElementById('replacement-shorts'), groups = window.shortReplacements || []) {
    if (!target) return null;
    target.shortReplacementController?.destroy(); target.replaceChildren();
    const identify = group => `${group.task || ''} ${group.id || ''} ${group.title || ''}`;
    const route = groups.filter(group => /route/i.test(identify(group))).sort((a, b) => Number(/first/i.test(b.kind || identify(b))) - Number(/first/i.test(a.kind || identify(a))));
    const stop = groups.filter(group => /stopcube/i.test(identify(group))), controllers = [];
    const tabs = node('div', 'pills center rs-tasks'), blocks = []; tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Token replacement task'); target.append(tabs);
    [['RouteStick', route], ['StopCube', stop]].forEach(([name, selected], index) => {
      const block = node('section', 'rs-block'); block.dataset.task = name; block.hidden = index > 0;
      const tab = node('button', '', name); tab.type = 'button'; tab.setAttribute('aria-pressed', String(index === 0));
      tab.onclick = () => { blocks.forEach((entry, i) => { entry.block.hidden = i !== index; entry.tab.setAttribute('aria-pressed', String(i === index)); }); document.dispatchEvent(new Event('replacementtask')); };
      tabs.append(tab); blocks.push({block, tab});
      const body = node('div'); block.append(body); target.append(block); const controller = mountPlayer(body, selected); if (controller) controllers.push(controller);
    });
    const controller = {destroy() { controllers.forEach(value => value.destroy()); }}; target.shortReplacementController = controller; return controller;
  }
  window.mountShortReplacements = mount;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(), {once: true}); else mount();
})();
