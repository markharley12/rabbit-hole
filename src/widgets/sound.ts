// The one place the app makes a sound: sustained notes through the browser's own synthesiser, so
// there are no sound files and it works offline.

export interface Voice {
  id: string
  hz: number
}

/** Whichever player sounded last. Only one sounds at a time. */
let current: Player | null = null

export class Player {
  private context: AudioContext | null = null
  private voices = new Map<string, { osc: OscillatorNode; gain: GainNode }>()
  private overtones = 0
  private onTaken: () => void

  /** `onTaken` is called when another player starts and this one has to stop. */
  constructor(onTaken: () => void) {
    this.onTaken = onTaken
  }

  static get possible() {
    return typeof AudioContext !== 'undefined'
  }

  /** Sound exactly these notes. The first call that sounds one must come from a tap, or the browser stays silent. */
  play(notes: readonly Voice[], overtones: number) {
    if (!Player.possible || (!notes.length && !this.voices.size)) return
    if (notes.length && current !== this) {
      current?.onTaken()
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      current = this
    }
    const context = (this.context ??= new AudioContext())
    if (context.state === 'suspended') void context.resume()
    const now = context.currentTime
    // Level and pitch glide over a few hundredths of a second: a jump is heard as a click.
    for (const [id, voice] of this.voices) {
      if (notes.some((n) => n.id === id)) continue
      voice.gain.gain.setTargetAtTime(0, now, 0.03)
      voice.osc.stop(now + 0.3)
      this.voices.delete(id)
    }
    const retuned = overtones !== this.overtones
    this.overtones = overtones
    const shape = () => context.createPeriodicWave(new Float32Array(overtones + 1), Float32Array.from({ length: overtones + 1 }, (_, n) => (n ? 1 / n : 0)))
    const level = 0.8 / Math.max(2, notes.length) // the sum never passes full scale, which would add tones that are not there
    for (const { id, hz } of notes) {
      let voice = this.voices.get(id)
      if (!voice) {
        voice = { osc: context.createOscillator(), gain: context.createGain() }
        voice.osc.setPeriodicWave(shape())
        voice.osc.frequency.value = hz
        voice.gain.gain.value = 0
        voice.osc.connect(voice.gain).connect(context.destination)
        voice.osc.start()
        this.voices.set(id, voice)
      } else {
        if (retuned) voice.osc.setPeriodicWave(shape())
        voice.osc.frequency.setTargetAtTime(hz, now, 0.01)
      }
      voice.gain.gain.setTargetAtTime(level, now, 0.02)
    }
  }

  close() {
    if (current === this) current = null
    this.voices.clear()
    void this.context?.close()
    this.context = null
  }
}
