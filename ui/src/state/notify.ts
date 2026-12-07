/**
 * Desktop notifications and the optional chime (Settings → Notifications).
 * Uses the web Notification API, which Electron routes to Windows' own toast centre.
 */

export async function notificationsAllowed(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission().catch(() => 'denied')) === 'granted';
}

let audio: AudioContext | null = null;

/** Two soft sine notes; no audio file to ship. */
export function chime() {
  try {
    audio ??= new AudioContext();
    const now = audio.currentTime;
    [660, 880].forEach((freq, i) => {
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, now + i * 0.12);
      gain.gain.linearRampToValueAtTime(0.12, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.32);
      osc.connect(gain).connect(audio!.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.34);
    });
  } catch {
    // audio unavailable: silent
  }
}

/** Shows a system notification; clicking it focuses the window and runs `onClick`. */
export async function notify(title: string, body: string, { sound = false, onClick }: { sound?: boolean; onClick?: () => void } = {}) {
  if (sound) chime();
  if (!(await notificationsAllowed())) return false;
  try {
    const n = new Notification(title, { body: body.slice(0, 180), silent: true });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

/** Notify only when the user is not already looking at this window. */
export const windowIsBackground = () => document.hidden || !document.hasFocus();
