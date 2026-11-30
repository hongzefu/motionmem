'use strict';
// 方块中心和轨迹均用已经恢复为 256×256 的主相机像素坐标。
(() => {
  const views = new WeakMap();
  function createView(player) {
    const video = player.querySelector('video[data-role="replaced-action"]');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    canvas.className = 'rs-ghost-overlay';
    canvas.setAttribute('aria-label', 'Donor cube position and recent path');
    video.after(canvas);
    const context = canvas.getContext('2d');
    context.scale(2, 2);
    const view = { canvas, context };
    views.set(player, view);
    return view;
  }
  function showCase(view, record, id) {
    view.id = id;
    view.byFrame = new Map(record.points.map(([frame,x,y]) => [frame,[x,y]]));
    view.lastFrame = null;
  }
  function draw(view, record, frame) {
    if (view.lastFrame === frame) return;
    view.lastFrame = frame;
    const ctx = view.context;
    ctx.clearRect(0, 0, 256, 256);
    view.canvas.dataset.sourceFrame = String(frame);
    const point = view.byFrame.get(frame);
    if (!point) return;
    if (frame > record.pressFrame) {
      const atPress = view.byFrame.get(record.pressFrame);
      if (atPress) {
        ctx.strokeStyle='rgba(255,220,110,.85)';ctx.lineWidth=1;ctx.setLineDash([2,2]);
        ctx.strokeRect(atPress[0]-5,atPress[1]-5,10,10);ctx.setLineDash([]);
      }
    }
    const [cx,cy] = record.center;
    if (frame >= record.pressFrame && record.futureAtPress?.length > 1) {
      ctx.beginPath();
      record.futureAtPress.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      ctx.setLineDash([3,3]);ctx.lineWidth=1.25;ctx.strokeStyle='#ffe077';ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle='white';
    ctx.lineWidth=1.4;
    ctx.setLineDash([2,2]);
    ctx.beginPath(); ctx.arc(cx,cy,8,0,Math.PI*2); ctx.stroke();
    ctx.setLineDash([]);
    // 跳剪前后的尾迹依据真实源帧重画。
    ctx.lineCap='round';
    for (let f=frame-15;f<=frame;f++) {
      const a=view.byFrame.get(f-1), b=view.byFrame.get(f);
      if (!a || !b) continue;
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b);
      ctx.lineWidth=2.5;
      ctx.strokeStyle='rgba(15,28,51,'+(0.25+0.7*(f-frame+15)/15)+')';
      ctx.stroke();
      ctx.lineWidth=1.4;
      ctx.strokeStyle='rgba(255,218,86,'+(0.25+0.7*(f-frame+15)/15)+')';
      ctx.stroke();
    }
    const [x,y]=point;
    ctx.fillStyle='rgba(255,214,65,.46)';
    ctx.fillRect(x-5,y-5,10,10);
    ctx.strokeStyle='#533c0b';ctx.lineWidth=2.8;ctx.strokeRect(x-5,y-5,10,10);
    ctx.strokeStyle='#ffe077';ctx.lineWidth=1.4;ctx.strokeRect(x-5,y-5,10,10);
  }
  document.addEventListener('replacementframe', e => {
    // 叠加层画在替换一侧的画面上，要用替换一侧自己正在播放的帧（两侧各播各的片段时与原始一侧不同）。
    const {id}=e.detail, frame=e.detail.replacedFrame ?? e.detail.frame;
    const record=window.stopCubeGhost?.[id];
    if (!record || !Number.isInteger(frame)) return;
    const player=e.target;
    const view=views.get(player) || createView(player);
    if (view.id!==id) showCase(view,record,id);
    draw(view,record,Math.min(frame,record.lastFrame ?? record.points.at(-1)[0]));
  });
})();
