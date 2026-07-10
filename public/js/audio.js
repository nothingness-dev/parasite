const soundManager = {
  audioContext: null,
  enabled: true,

  init() {
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      console.log('Audio context not available');
    }
    // Resume context on first user interaction (browser autoplay policy)
    const resume = () => {
      if (this.audioContext?.state === 'suspended') this.audioContext.resume();
      document.removeEventListener('click', resume);
      document.removeEventListener('keydown', resume);
    };
    document.addEventListener('click', resume);
    document.addEventListener('keydown', resume);
  },

  playTone(frequency, duration = 100, type = 'sine', volume = 0.3) {
    if (!this.enabled || !this.audioContext) return;
    try {
      const now = this.audioContext.currentTime;
      const osc = this.audioContext.createOscillator();
      const gain = this.audioContext.createGain();
      osc.connect(gain);
      gain.connect(this.audioContext.destination);
      osc.type = type;
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration / 1000);
      osc.start(now);
      osc.stop(now + duration / 1000);
    } catch (e) {}
  },

  click()        { this.playTone(800, 50, 'sine', 0.15); },
  hover()        { this.playTone(600, 30, 'sine', 0.07); },
  success()      { this.playTone(900, 100, 'sine', 0.2); setTimeout(() => this.playTone(1100, 120, 'sine', 0.2), 90); },
  error()        { this.playTone(280, 180, 'sawtooth', 0.2); setTimeout(() => this.playTone(200, 180, 'sawtooth', 0.18), 110); },
  kill()         { this.playTone(120, 250, 'square', 0.25); setTimeout(() => this.playTone(80, 200, 'square', 0.2), 180); },
  meeting()      { [0,80,160].forEach((d,i) => setTimeout(() => this.playTone(600 + i*80, 120, 'sine', 0.25), d)); },
  taskComplete() { [0,100,200].forEach((d,i) => setTimeout(() => this.playTone(400 + i*200, 90, 'sine', 0.2), d)); },
  report()       { [0,70,140].forEach((d,i) => setTimeout(() => this.playTone(480 + i*160, 100, 'sine', 0.25), d)); },
  vote()         { this.playTone(850, 110, 'sine', 0.2); },
  notification() { this.playTone(1100, 55, 'sine', 0.1); },
};

soundManager.init();
