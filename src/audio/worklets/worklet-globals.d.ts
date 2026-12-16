// Copyright (c) 2026 KOLAB. All rights reserved.
// Минимальные объявления глобального окружения AudioWorklet.
declare const sampleRate: number
declare const currentTime: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  constructor(options?: unknown)
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean
}
declare function registerProcessor(name: string, ctor: new (options?: unknown) => AudioWorkletProcessor): void
interface MessagePort {
  postMessage(message: unknown): void
  onmessage: ((ev: { data: unknown }) => void) | null
}
