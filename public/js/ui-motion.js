(() => {
  const desktop = matchMedia('(min-width:769px)');
  const reduced = matchMedia('(prefers-reduced-motion:reduce)');
  const owned = new Set();
  const slots = new WeakMap();
  const pending = new WeakMap();
  const ease = 'cubic-bezier(.22,.8,.25,1)';
  const visible = node => node?.isConnected && node.checkVisibility({checkVisibilityCSS:true})
    && !node.closest('[inert],[hidden],.hidden,.fade-out');
  const enabled = node => desktop.matches && !reduced.matches && document.documentElement.dataset.still !== 'on' && document.documentElement.dataset.lowFx !== 'on' && !document.hidden && visible(node);

  function play(node, frames, options = {}, channel = 'state') {
    const channels = slots.get(node);
    channels?.get(channel)?.cancel();
    if (!enabled(node)) return null;
    const animation = node.animate(frames, {duration:180, easing:ease, ...options});
    animation.id = 'ui-' + channel;
    const next = channels || new Map();
    next.set(channel, animation);
    slots.set(node, next);
    owned.add(animation);
    const release = () => {
      owned.delete(animation);
      if (next.get(channel) === animation) next.delete(channel);
    };
    animation.finished.then(release, release);
    return animation;
  }

  function cancel(root) {
    for (const animation of owned) {
      if (!root || root.contains(animation.effect?.target)) animation.cancel();
    }
    const frame = root && pending.get(root);
    if (frame) cancelAnimationFrame(frame);
    if (root) pending.delete(root);
  }

  const scenes = {
    'screen-landing': ['.logo-title,.landing-dek', '.landing-actions'],
    'screen-create': ['.form-header', '.form-card > .field', '.advanced-settings,.form-card > .btn-block'],
    'screen-join': ['.form-header', '.form-card > .field', '.form-card > .btn-block'],
    'screen-how': ['h2', '.how-grid', '.btn-block'],
    'screen-lobby': ['.lobby-header', '.lobby-settings', '.player-grid,.lobby-footer'],
    'screen-role': ['.role-icon,.role-title', '.role-desc', '.role-countdown,.role-tips'],
    'screen-game': ['.hud-left,.hud-tabs', '.station-map', '.action-controls'],
    'screen-meeting': ['.meeting-title', '.meeting-timer-row', '.meeting-body'],
    'screen-voting': ['.voting-title', '.voting-timer-row', '.vote-grid,.vote-selection-status'],
    'screen-results': ['.results-title', '.ejected-summary,.ejected-outcome', '.results-return-actions,.results-return'],
    'screen-gameover': ['.gameover-title', '.gameover-reason', '#gameover-results,.truth-timeline'],
    'screen-pause': ['.pause-title', '.pause-sub', '.pause-tools,.pause-card > .btn']
  };

  function enter(root) {
    if (!root) return;
    const frame = pending.get(root);
    if (frame) cancelAnimationFrame(frame);
    pending.set(root, requestAnimationFrame(() => {
      pending.delete(root);
      if (!enabled(root)) return;
      (scenes[root.id] || []).forEach((selector, index) => {
        root.querySelectorAll(selector).forEach(node => {
          const fixedTargets = node.matches('.hud-left,.station-map,.hud-tabs,.action-controls');
          play(node, fixedTargets ? [{opacity:.8}, {opacity:1}]
            : [{opacity:.72, translate:'0 5px'}, {opacity:1, translate:'0 0'}],
          {duration:200, delay:index * 28}, 'enter');
        });
      });
    }));
  }

  function capture(container, selector) {
    if (!enabled(container)) return () => {};
    const key = node => node.dataset.motionKey || node.dataset.id || node.textContent.trim();
    const rects = new Map([...container.querySelectorAll(selector)].map(node => [key(node), {
      box:node.getBoundingClientRect(), state:node.getAttribute('class'), text:node.textContent
    }]));
    for (const animation of owned) {
      const target = animation.effect?.target;
      if (target !== container && container.contains(target)) animation.cancel();
    }
    return () => {
      if (!enabled(container) || !rects.size) return;
      for (const node of container.querySelectorAll(selector)) {
        const old = rects.get(key(node));
        if (!old) {
          play(node, [{opacity:.6, translate:'0 5px'}, {opacity:1, translate:'0 0'}], {duration:200}, 'list');
          continue;
        }
        const box = node.getBoundingClientRect();
        const dx = old.box.left - box.left, dy = old.box.top - box.top;
        if (Math.abs(dx) + Math.abs(dy) > 1 && Math.abs(dx) < container.clientWidth && Math.abs(dy) < container.clientHeight) {
          play(node, [{translate:`${dx}px ${dy}px`}, {translate:'0 0'}], {duration:240}, 'list');
        } else if (old.state !== node.getAttribute('class') || old.text !== node.textContent) {
          const status = node.querySelector('.task-state,.player-list-room') || node;
          play(status, [{opacity:.65}, {opacity:1}], {duration:180}, 'state');
        }
      }
    };
  }

  const watched = new WeakSet();
  function watchText(node, numeric = false) {
    if (!node || watched.has(node)) return;
    watched.add(node);
    let previous = node.textContent;
    new MutationObserver(() => {
      const next = node.textContent;
      if (next === previous) return;
      previous = next;
      if (!next.trim()) return;
      play(node, numeric ? [{opacity:.72, translate:'0 3px'}, {opacity:1, translate:'0 0'}]
        : [{opacity:.7}, {opacity:1}], {duration:140}, 'text');
    }).observe(node, {childList:true, characterData:true, subtree:true});
  }

  const numeric = ['role-timer','meeting-timer','voting-timer','reactor-countdown','mission-task-count',
    'task-summary-count','alive-count','clue-feed-count','evidence-trigger-count','voting-progress'];
  const statuses = ['action-feedback','vote-selection-status','modal-task-info','chat-link-status',
    'create-feedback','join-feedback','lobby-hint','start-hint'];
  numeric.forEach(id => watchText(document.getElementById(id), true));
  statuses.forEach(id => watchText(document.getElementById(id)));
  const instruments = document.getElementById('minigame-content');
  if (instruments) new MutationObserver(() => {
    instruments.querySelectorAll('#code-disp,#stab-val,#mem-status').forEach(node => watchText(node));
  }).observe(instruments, {childList:true, subtree:true});

  const stop = () => {
    if (reduced.matches || !desktop.matches || document.hidden) cancel();
  };
  reduced.addEventListener('change', stop);
  desktop.addEventListener('change', stop);
  document.addEventListener('visibilitychange', stop);
  window.addEventListener('pagehide', () => cancel());
  window.GameMotion = {play, enter, capture, cancel};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enter(document.querySelector('.screen.active:not(.fade-out)')), {once:true});
  else enter(document.querySelector('.screen.active:not(.fade-out)'));
})();
