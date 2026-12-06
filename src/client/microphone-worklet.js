import { SAMPLE_RATE, VAD_FRAME_SAMPLES } from '../shared/contract'

class MicrophoneProcessor extends AudioWorkletProcessor {
  ratio = sampleRate / SAMPLE_RATE
  phase = 0
  total = 0
  offset = 0
  buffer = new ArrayBuffer(VAD_FRAME_SAMPLES * 2)
  samples = new DataView(this.buffer)

  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (const sample of channel) {
      let remaining = 1
      while (remaining > 0) {
        const weight = Math.min(remaining, this.ratio - this.phase)
        this.total += sample * weight
        this.phase += weight
        remaining -= weight
        if (this.phase + 1e-8 >= this.ratio) {
          const pcm = Math.max(-1, Math.min(1, this.total / this.ratio))
          this.samples.setInt16(this.offset * 2, Math.round(pcm * 32767), true)
          this.phase = 0
          this.total = 0
          if (++this.offset === VAD_FRAME_SAMPLES) {
            this.port.postMessage(this.buffer, [this.buffer])
            this.buffer = new ArrayBuffer(VAD_FRAME_SAMPLES * 2)
            this.samples = new DataView(this.buffer)
            this.offset = 0
          }
        }
      }
    }
    return true
  }
}

registerProcessor('dsh-voice-pet-microphone', MicrophoneProcessor)
