import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_RATE } from '../shared/contract'
import files from './model-files.json'
import type { SpeechRequest, SpeechResult } from './speech-process'

interface Wave {
  samples: Float32Array
  sampleRate: number
}

interface RecognitionStream {
  acceptWaveform(wave: Wave): void
}

interface Recognizer {
  createStream(): RecognitionStream
  decode(stream: RecognitionStream): void
  getResult(stream: RecognitionStream): { text: string }
}

interface Synthesizer {
  generate(options: { text: string; generationConfig: object }): Wave
}

const sherpa = createRequire(import.meta.url)('sherpa-onnx-node') as {
  OfflineRecognizer: new (config: object) => Recognizer
  OfflineTts: new (config: object) => Synthesizer
  GenerationConfig: new (config: object) => object
}

const root = process.argv[2]
const asr = join(root, files.asr.folder)
const tts = join(root, files.tts.folder)
let recognizer: Recognizer | undefined
let synthesizer: Synthesizer | undefined

process.on('disconnect', () => process.exit(0))
process.on('message', (request: SpeechRequest) => {
  let result: SpeechResult
  try {
    result = { value: request.operation === 'asr' ? transcribe(request.audio) : speak(request.text) }
  } catch (error) {
    result = { error: error instanceof Error ? error.message : '语音推理失败。' }
  }
  process.send?.(result)
})

function transcribe(audio: string): string {
  const pcm = Buffer.from(audio, 'base64')
  const samples = new Float32Array(pcm.length / 2)
  let squared = 0
  for (let i = 0; i < samples.length; i++) {
    samples[i] = pcm.readInt16LE(i * 2) / 32768
    squared += samples[i] * samples[i]
  }
  if (Math.sqrt(squared / samples.length) < 0.002) return ''

  recognizer ??= new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      senseVoice: { model: join(asr, 'model.int8.onnx'), useInverseTextNormalization: 1 },
      tokens: join(asr, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
    },
  })
  const stream = recognizer.createStream()
  stream.acceptWaveform({ samples, sampleRate: SAMPLE_RATE })
  recognizer.decode(stream)
  return recognizer.getResult(stream).text.trim()
}

function speak(text: string): string {
  const dictionaries = ['lexicon-us-en.txt', 'lexicon-zh.txt'].map((name) => join(tts, name))
  const ruleFsts = ['date-zh.fst', 'phone-zh.fst', 'number-zh.fst']
    .map((name) => join(tts, name)).filter(existsSync).join(',')
  synthesizer ??= new sherpa.OfflineTts({
    model: {
      kokoro: {
        model: join(tts, 'model.int8.onnx'),
        voices: join(tts, 'voices.bin'),
        tokens: join(tts, 'tokens.txt'),
        lexicon: dictionaries.join(','),
      },
      numThreads: 2,
      provider: 'cpu',
    },
    ruleFsts,
    maxNumSentences: 1,
  })

  const audio = synthesizer.generate({
    text,
    generationConfig: new sherpa.GenerationConfig({ sid: 48, speed: 1, silenceScale: 0.35 }),
  })
  if (!audio.samples.length || audio.samples.length > audio.sampleRate * 90) {
    throw new Error('语音合成输出为空或过长。')
  }
  return toWav(audio).toString('base64')
}

function toWav({ samples, sampleRate }: Wave): Buffer {
  const dataLength = samples.length * 2
  const wav = Buffer.alloc(44 + dataLength)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(sampleRate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(dataLength, 40)
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767)
    wav.writeInt16LE(sample, 44 + i * 2)
  }
  return wav
}
