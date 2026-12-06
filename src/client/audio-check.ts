export async function checkMicrophone(signal: AbortSignal): Promise<string> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('当前 DSH 页面无法请求麦克风，请检查宿主权限。')
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  try {
    signal.throwIfAborted()
    const track = stream.getAudioTracks()[0]
    if (!track || track.readyState !== 'live') {
      throw new Error('已得到授权，但麦克风轨道不可用。')
    }
    return '已打开并释放麦克风' + (track.label ? '（' + track.label + '）' : '')
  } finally {
    // 即使用户在授权弹窗出现时离开了页面，授权返回后也要释放设备。
    stream.getTracks().forEach((track) => track.stop())
  }
}

export async function playTestTone(signal: AbortSignal): Promise<string> {
  if (typeof AudioContext === 'undefined') {
    throw new Error('当前 DSH 页面无法使用 Web Audio。')
  }

  const playback = AbortSignal.any([signal, AbortSignal.timeout(3000)])
  playback.throwIfAborted()
  const context = new AudioContext()
  let cancel = () => {}
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(playback.reason)
  })
  playback.addEventListener('abort', cancel, { once: true })

  try {
    await Promise.race([context.resume(), cancelled])
    playback.throwIfAborted()

    const tone = context.createOscillator()
    const volume = context.createGain()
    const start = context.currentTime
    const end = start + 0.22

    tone.frequency.value = 440
    volume.gain.setValueAtTime(0, start)
    volume.gain.linearRampToValueAtTime(0.12, start + 0.02)
    volume.gain.linearRampToValueAtTime(0, end)
    tone.connect(volume).connect(context.destination)

    const ended = new Promise<void>((resolve) => {
      tone.onended = () => resolve()
      tone.start(start)
      tone.stop(end)
    })
    await Promise.race([ended, cancelled])

    return '已播放测试音，请以实际听到为准。'
  } finally {
    playback.removeEventListener('abort', cancel)
    await context.close()
  }
}
