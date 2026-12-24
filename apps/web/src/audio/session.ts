/**
 * On an iPhone or iPad, sound from a web page is "ambient" unless the page says otherwise:
 * the ring/silent switch mutes it, though music and video apps go on playing. A practice
 * app is not a ringtone. This asks for the page's sound to be treated as media playback.
 *
 * Newer systems have a setting for exactly this (navigator.audioSession). Older ones do
 * not, but there a media element that is playing, even one playing silence, puts all of
 * the page's sound in the playback class; so one is kept going while the app may sound.
 */

interface AudioSessionLike {
  type: string;
}

const session = (): AudioSessionLike | undefined => (navigator as unknown as { audioSession?: AudioSessionLike }).audioSession;

const appleTouchDevice = (): boolean =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Half a second of silence as a WAV file, small enough to carry in the page. */
function silence(): string {
  const rate = 8000;
  const samples = rate / 2;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true); // 8-bit
  text(36, "data");
  view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8-bit silence is the middle value
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

let carrier: HTMLAudioElement | null = null;

/** Ask for media playback. Safe to call often; call it from a tap, before starting the audio clock. */
export function claimPlayback(): void {
  try {
    const s = session();
    if (s) {
      if (s.type !== "playback") s.type = "playback";
      return;
    }
    if (!appleTouchDevice()) return;
    if (!carrier) {
      carrier = new Audio(silence());
      carrier.loop = true;
      carrier.setAttribute("playsinline", "");
      carrier.preload = "auto";
    }
    void carrier.play().catch(() => undefined);
  } catch {
    /* the sound then stays as the system gives it */
  }
}

/** The app has gone quiet (put away, or closed): stop holding the playback class. */
export function releasePlayback(): void {
  try {
    carrier?.pause();
  } catch {
    /* nothing to release */
  }
}
