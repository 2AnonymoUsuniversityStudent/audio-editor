export type AudioEdit = 'normalize' | 'fadeIn' | 'fadeOut' | 'trim' | 'cut'

export function cloneBuffer(context: BaseAudioContext, source: AudioBuffer) {
  const copy = context.createBuffer(source.numberOfChannels, source.length, source.sampleRate)
  for (let channel = 0; channel < source.numberOfChannels; channel++) copy.copyToChannel(source.getChannelData(channel), channel)
  return copy
}

export function editBuffer(context: BaseAudioContext, source: AudioBuffer, edit: AudioEdit, from: number, to: number) {
  const start = Math.max(0, Math.floor(from * source.sampleRate))
  const end = Math.min(source.length, Math.max(start + 1, Math.floor(to * source.sampleRate)))
  if (edit === 'trim' || edit === 'cut') {
    const length = edit === 'trim' ? end - start : source.length - (end - start)
    const output = context.createBuffer(source.numberOfChannels, Math.max(1, length), source.sampleRate)
    for (let channel = 0; channel < source.numberOfChannels; channel++) {
      const input = source.getChannelData(channel)
      const data = output.getChannelData(channel)
      if (edit === 'trim') data.set(input.subarray(start, end))
      else { data.set(input.subarray(0, start)); data.set(input.subarray(end), start) }
    }
    return output
  }
  const output = cloneBuffer(context, source)
  let peak = 0
  if (edit === 'normalize') {
    for (let c = 0; c < output.numberOfChannels; c++) for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(output.getChannelData(c)[i]))
  }
  for (let c = 0; c < output.numberOfChannels; c++) {
    const data = output.getChannelData(c)
    for (let i = start; i < end; i++) {
      if (edit === 'normalize' && peak > 0) data[i] *= 0.95 / peak
      if (edit === 'fadeIn') data[i] *= (i - start) / (end - start)
      if (edit === 'fadeOut') data[i] *= 1 - (i - start) / (end - start)
    }
  }
  return output
}

export function audioBufferToWav(buffer: AudioBuffer) {
  const channels = buffer.numberOfChannels
  const bytes = new ArrayBuffer(44 + buffer.length * channels * 2)
  const view = new DataView(bytes)
  const text = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, bytes.byteLength - 44, true)
  let offset = 44
  for (let i = 0; i < buffer.length; i++) for (let c = 0; c < channels; c++) {
    const sample = Math.max(-1, Math.min(1, buffer.getChannelData(c)[i]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true); offset += 2
  }
  return new Blob([bytes], { type: 'audio/wav' })
}
