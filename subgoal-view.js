'use strict';
// 子目标条全站只有这一份实现：Policy rollouts 与 Token replacement 的 memory 时间轴都调 window.subgoalBand。
// 只画色块，不写字；名称在悬停提示里。改这里就是同时改两处（项目约定：memory 的显示全局一致）。
(() => {
  const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
  const valid=data=>(Array.isArray(data)?data:[]).filter(g=>(typeof g.label==='string'||g.verification_level==='unknown')&&Number.isFinite(g.start)&&Number.isFinite(g.end)&&g.end>=g.start).map(g=>({...g,label:typeof g.label==='string'?g.label:'Not annotated'})).sort((a,b)=>a.start-b.start||a.end-b.end);

  // 建一条子目标条。demo / execution 为 [{start,end,label,…}]，帧坐标与时间轴一致；boundary 为执行段起点，axisEnd 为轴上最后一帧。
  // 返回 {band, update}；update(frame,{snapshots,frontier,ended}) 按当前帧刷新各色块的状态。
  window.subgoalBand=({demo,execution,boundary,axisEnd,onSeek})=>{
    const band=make('div','sg-band'),phases=make('div','sg-band-phases'),total=Math.max(1,axisEnd+1),split=Math.min(total,Math.max(0,boundary));
    // 没有示范段的任务（boundary 为 0）只有 Execution 一栏。
    phases.style.gridTemplateColumns=split>0?'minmax(0,'+split+'fr) minmax(0,'+Math.max(total-split,1)+'fr)':'minmax(0,1fr)';
    const lane=(label,cls)=>{const phase=make('div','sg-phase '+cls),rail=make('div','sg-band-rail');phase.append(make('div','sg-band-label',label),rail);phases.append(phase);return rail;};
    function interval(rail,goal,index,phase,offset,length){
      const node=make('button','sg-interval');node.type='button';
      const left=Math.max(offset,goal.start),right=Math.min(offset+length,goal.end+1);
      node.style.left=(left-offset)/length*100+'%';node.style.width=Math.max(0,right-left)/length*100+'%';node.hidden=right<=left;
      node.setAttribute('aria-label',phase+': '+goal.label+', frames '+goal.start+'–'+goal.end);
      node.title=goal.label+' · frames '+goal.start+'–'+goal.end;
      node.onclick=event=>{event.stopPropagation();onSeek?.(goal,index,phase);};
      rail.append(node);return {goal,interval:node};
    }
    const demoRows=split>0?(rail=>valid(demo).filter(g=>g.start<boundary).map(g=>({...g,end:Math.min(g.end,boundary-1)})).map((g,i)=>interval(rail,g,i,'demonstration',0,Math.max(1,boundary))))(lane('Demonstration','sg-demo-phase')):[];
    const executionRows=(rail=>valid(execution).filter(g=>g.end>=boundary&&g.start<=axisEnd).map(g=>({...g,start:Math.max(boundary,g.start),end:Math.min(axisEnd,g.end)})).map((g,i)=>interval(rail,g,i,'execution',boundary,Math.max(1,axisEnd+1-boundary))))(lane('Execution','sg-exec-phase'));
    // 条的上方一行写当前子目标的名称。
    const head=make('div','sg-band-head'),now=make('p','sg-band-now'),tag=make('span','eyebrow'),text=make('span','sg-band-now-text');
    now.append(tag,text);head.append(now);band.append(head,phases);
    function update(frame,{snapshots,frontier,ended}={}){
      const active=Number.isFinite(boundary)&&frame>=boundary;
      band.dataset.phase=active?'execution':'demonstration';
      const rows=active?executionRows:demoRows,index=rows.findIndex(r=>r.goal.start<=frame&&frame<=r.goal.end);
      // 只写当前子目标的名称；处在示范段时在名称后加「(demo)」。
      tag.textContent='Current subgoal';
      text.textContent=ended?'Episode ended':index<0?'–':rows[index].goal.label+(active?'':' (demo)');
      // 三态（帧记忆对一个子目标的掌握程度）：落进 2 帧及以上才算看到；只有 1 帧是一个瞬间，看不出动作；0 帧即漏掉。
      // 示范段和执行段的子目标用同一套画法、同一套颜色：还没到的为浅色，到了的按三态，当前子目标加深色描边。
      const paint=(goal,interval)=>{
        const inside=snapshots?.filter(f=>f>=goal.start&&f<=goal.end)||[],span=goal.end-goal.start+1;
        interval.dataset.state=snapshots===null?'unknown':inside.length>=2?'covered':inside.length===1?'single':frontier>=goal.start?'missed':'future';
        interval.style.setProperty('--notch',inside.length===1?((inside[0]-goal.start+.5)/span*100)+'%':'50%');
        interval.title=goal.label+' · frames '+goal.start+'–'+goal.end+(snapshots===null?'':' · '+inside.length+' sampled frame'+(inside.length===1?'':'s'));
      };
      demoRows.forEach(({goal,interval})=>{
        paint(goal,interval);interval.dataset.current=String(!active&&goal.start<=frame&&frame<=goal.end);
      });
      executionRows.forEach(({goal,interval})=>{
        paint(goal,interval);interval.dataset.current=String(active&&!ended&&goal.start<=frame&&frame<=goal.end);
        interval.dataset.verification=goal.verification_level||(goal.verified===false?'unknown':'raw_verified');
      });
    }
    return {band,update};
  };

  // 图例里子目标三态的三项，两处时间轴共用。
  window.subgoalLegend=()=>{const box=make('span','sg-legend');box.append('subgoal');for(const [state,label] of [['covered','≥2 frames'],['single','1 frame'],['missed','no frame']]){const item=make('span','sg-legend-item'),swatch=make('i');swatch.dataset.state=state;item.append(swatch,label);box.append(item);}return box;};
  // Policy rollouts：在主播放轨道之前挂一条，案例或轴变化时重建。
  let mounted,cachedCase,cachedDemo,cachedExecution,cachedMemory,cachedBoundary,cachedAxisEnd,cachedEnd,current;
  window.renderSubgoals=({caseId,frame,boundary,call,kept}={})=>{
    const track=document.getElementById('ep-track');if(!track)return;
    const selected=(window.motionGallery?.cases||[]).find(c=>c.id===caseId),memory=selected?.memory,evidence=window.executionSubgoalEvidence?.[caseId];
    const axisEnd=Number(track.getAttribute('aria-valuemax')),end=Number.isFinite(memory?.lastFrame)?memory.lastFrame:Number.isFinite(evidence?.video_frames)?evidence.video_frames-1:axisEnd;
    if(track!==mounted||caseId!==cachedCase||window.episodeSubgoals?.[caseId]!==cachedDemo||window.executionSubgoals?.[caseId]!==cachedExecution||memory!==cachedMemory||boundary!==cachedBoundary||axisEnd!==cachedAxisEnd||end!==cachedEnd){
      mounted=track;cachedCase=caseId;cachedDemo=window.episodeSubgoals?.[caseId];cachedExecution=window.executionSubgoals?.[caseId];cachedMemory=memory;cachedBoundary=boundary;cachedAxisEnd=axisEnd;cachedEnd=end;
      document.getElementById('ep-subgoal-band')?.remove();
      current=window.subgoalBand({demo:cachedDemo,execution:valid(cachedExecution).filter(g=>g.start<=end).map(g=>({...g,end:Math.min(end,g.end)})),boundary,axisEnd,
        onSeek:(goal,index,phase)=>document.dispatchEvent(new CustomEvent('subgoalseek',{detail:{caseId,frame:goal.start,subgoalIndex:index,label:goal.label,phase}}))});
      current.band.id='ep-subgoal-band';track.before(current.band);
    }
    const active=Number.isFinite(boundary)&&frame>=boundary,ended=active&&Number.isFinite(end)&&frame>=end;
    const recorded=active&&!!call&&Number.isFinite(call.frame)&&Array.isArray(call.frames);
    current.update(frame,{snapshots:active?(recorded?call.frames:null):(Array.isArray(kept)?kept:[]),frontier:active?(Number.isFinite(call?.frame)?call.frame:-1):frame,ended});
    const foot=document.querySelector('.ep-map-foot span');if(foot&&!foot.querySelector('.sg-legend'))foot.prepend(window.subgoalLegend());
  };
})();
