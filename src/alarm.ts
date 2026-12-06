import { AlertItem } from './types';

class AlarmManager {
  private context: AudioContext | null = null;
  private loop: number | null = null;
  private seen = new Set<string>();
  private active = new Set<string>();
  private snoozedUntil = 0;
  enabled = false;
  muted = false;
  volume = 0.25;
  blocked = false;

  async enable() {
    try {
      this.context ??= new AudioContext();
      await this.context.resume();
      this.enabled = true;
      this.blocked = false;
      this.test();
    } catch { this.blocked = true; }
  }

  private beep(frequency: number, delay: number, duration: number) {
    if (!this.context || !this.enabled || this.muted || Date.now() < this.snoozedUntil) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    const at = this.context.currentTime + delay;
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(this.volume, at + 0.02);
    gain.gain.linearRampToValueAtTime(0, at + duration);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.02);
  }

  test() { this.beep(660, 0, 0.12); this.beep(660, 0.22, 0.12); }
  snooze(minutes = 5) { this.snoozedUntil = Date.now() + minutes * 60000; this.stopLoop(); }
  setMuted(value: boolean) { this.muted = value; if (value) this.stopLoop(); else this.refreshLoop(); }
  private stopLoop() { if (this.loop !== null) window.clearInterval(this.loop); this.loop = null; }
  private refreshLoop() {
    if (!this.enabled || this.muted || Date.now() < this.snoozedUntil || this.active.size === 0) { this.stopLoop(); return; }
    if (this.loop !== null) return;
    this.beep(880, 0, 0.17); this.beep(620, 0.23, 0.2);
    this.loop = window.setInterval(() => { if (this.active.size) { this.beep(880, 0, 0.17); this.beep(620, 0.23, 0.2); } else this.stopLoop(); }, 4500);
  }

  update(alerts: AlertItem[]) {
    const critical = new Set<string>();
    for (const alert of alerts) {
      if (alert.resolved || alert.acknowledged) continue;
      const key = `${alert.id}:${alert.severity}`;
      if (!this.seen.has(key) && this.enabled && alert.severity === 'warning') this.test();
      this.seen.add(key);
      if (alert.severity === 'critical') critical.add(alert.id);
    }
    this.active = critical;
    this.refreshLoop();
  }
}

export const alarm = new AlarmManager();
