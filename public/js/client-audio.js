// Audio UI state, volume/mute controls, reduced-audio sync, and global audio panel toggles.
function sfx(name) {
  if(document.documentElement.dataset.captions==='on'&&name!=='footstep')window.dispatchEvent(new CustomEvent('local-cue',{detail:name}));
  if (window.ParasiteAudio?.sfx?.[name]) window.ParasiteAudio.sfx[name]();
}

function syncMuteIcons() {
  const muted = window.ParasiteAudio ? window.ParasiteAudio.isMuted() : false;
  const on = document.getElementById('icon-mute-on');
  const off = document.getElementById('icon-mute-off');
  if (on) on.classList.toggle('is-visible', muted);
  if (off) off.classList.toggle('is-visible', !muted);
  const btn = document.getElementById('btn-mute');
  if (btn) {
    btn.classList.toggle('muted', muted);
    btn.setAttribute('aria-pressed', String(muted));
    btn.setAttribute('aria-label', muted ? 'Sound muted. Activate to unmute (M)' : 'Sound on. Activate to mute (M)');
    btn.title = muted ? 'Unmute (M)' : 'Mute (M)';
  }
}
function syncVolumeUI() {
  if (!window.ParasiteAudio) return;
  const rawVolume = Number(window.ParasiteAudio.getVolume());
  const vol = Number.isFinite(rawVolume) ? Math.max(0, Math.min(1, rawVolume)) : 0;
  const fill = document.getElementById('volume-fill');
  const track = document.getElementById('volume-track');
  if (fill) fill.style.width = (vol * 100) + '%';
  if (track) {
    const percent = Math.round(vol * 100);
    track.style.setProperty('--volume-position', (vol * 100) + '%');
    track.setAttribute('aria-valuenow', String(percent));
    track.setAttribute('aria-valuetext', `Volume ${percent}%`);
  }
}
function setVolumeFromUI(v) {
  if (!window.ParasiteAudio) return;
  const volume = Number(v);
  if (!Number.isFinite(volume)) return;
  const clampedVolume = Math.max(0, Math.min(1, volume));
  window.ParasiteAudio.setVolume(clampedVolume);
  if (clampedVolume > 0 && window.ParasiteAudio.isMuted()) window.ParasiteAudio.setMuted(false);
  syncMuteIcons();
  syncVolumeUI();
  syncReactorAudioLoop();
}
function toggleMute() {
  if (!window.ParasiteAudio) return;
  const muted = !window.ParasiteAudio.isMuted();
  window.ParasiteAudio.setMuted(muted);
  syncMuteIcons();
  syncReactorAudioLoop();
  toast(muted ? 'Sound muted' : 'Sound on', 'info', 1500);
}

function syncReactorAudioLoop() {
  const reactorAudio = window.ParasiteAudio?.sfx;
  if (!reactorAudio) return;
  if (G.phase === 'gameplay' && G.activeSabotage?.type === 'reactor') reactorAudio.startReactorLoop?.();
  else reactorAudio.stopReactorLoop?.();
}

function prefersReducedMotion() {
  return document.documentElement.dataset.still === 'on' || document.documentElement.dataset.lowFx === 'on' || !!window.ParasiteAudio?.prefersReducedMotion?.() || !!window.ParasiteAudio?.isReducedAudio?.();
}
function crewInteractGesture() {
  return !!window.RoomExplorer?.interact?.();
}
function cancelCrewInteractGesture() {
  window.RoomExplorer?.cancelInteract?.();
}
function syncReducedAudioUI() {
  if (!window.ParasiteAudio) return;
  const on = window.ParasiteAudio.isReducedAudio();
  const btn = document.getElementById('btn-reduced-audio');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Reduced audio effects enabled. Activate to disable' : 'Reduced audio effects disabled. Activate to enable');
    btn.title = on ? 'Reduced Audio: On' : 'Reduced Audio: Off';
  }
}
function toggleReducedAudio() {
  if (!window.ParasiteAudio) return;
  const next = !window.ParasiteAudio.isReducedAudio();
  window.ParasiteAudio.setReducedAudio(next);
  syncReducedAudioUI();
  syncReactorAudioLoop();
  toast(next ? 'Reduced audio effects on' : 'Reduced audio effects off', 'info', 1500);
}
function toggleAudioSettingsPanel(force) {
  const panel = document.getElementById('audio-settings-panel');
  const btn = document.getElementById('btn-audio-settings');
  if (!panel || !btn) return;
  const willOpen = typeof force === 'boolean' ? force : panel.hasAttribute('hidden');
  panel.inert = !willOpen;
  if (willOpen) {
    panel.removeAttribute('hidden');
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onAudioSettingsOutsideClick, true);
    document.addEventListener('keydown', onAudioSettingsKeydown, true);
    window.dispatchEvent(new Event('settings-open'));
  } else {
    panel.setAttribute('hidden', '');
    window.dispatchEvent(new Event('settings-close'));
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onAudioSettingsOutsideClick, true);
    document.removeEventListener('keydown', onAudioSettingsKeydown, true);
  }
}
function onAudioSettingsOutsideClick(e) {
  const wrap = document.querySelector('.audio-settings-wrap');
  if (wrap && !wrap.contains(e.target) && !e.target.closest?.('#console-settings')) toggleAudioSettingsPanel(false);
}
function onAudioSettingsKeydown(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    toggleAudioSettingsPanel(false);
    document.getElementById('btn-audio-settings')?.focus();
  }
}
window.toggleAudioSettingsPanel = toggleAudioSettingsPanel;
window.toggleMute = toggleMute;
window.toggleReducedAudio = toggleReducedAudio;
window.prefersReducedMotion = prefersReducedMotion;
window.syncMuteIcons = syncMuteIcons;
window.syncReducedAudioUI = syncReducedAudioUI;
window.setVolumeFromUI = setVolumeFromUI;
window.syncVolumeUI = syncVolumeUI;

