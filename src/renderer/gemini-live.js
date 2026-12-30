/**
 * Native Google Gemini Live API WebSocket Client (BidiGenerateContent)
 * - Model: gemini-live-1 (GA) or gemini-4-live
 * - Streams 16kHz 16-bit PCM microphone audio via AudioWorklet with browser echo cancellation
 * - Plays 24kHz 16-bit PCM model audio seamlessly with instant barge-in interruption
 * - Surfaces live user & model transcriptions for the compact 2-line display
 * - Supports optional desktop screenshot frame injection & text turns mid-call
 */

const WORKLET_CODE = `
class Pcm16DownsamplerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.buffer = [];
    this.chunkSamples = 1600; // 100ms chunks at 16kHz
    this.ratio = sampleRate / this.targetRate;
    this.readPos = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const ch = input[0];

    // Compute RMS for UI meter
    let sumSq = 0;
    for (let i = 0; i < ch.length; i++) {
      sumSq += ch[i] * ch[i];
    }
    const rms = Math.sqrt(sumSq / ch.length);

    // Linear-interpolation resample to 16kHz
    while (this.readPos < ch.length) {
      const idx = Math.floor(this.readPos);
      const frac = this.readPos - idx;
      const s0 = ch[idx];
      const s1 = idx + 1 < ch.length ? ch[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.buffer.push(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
      this.readPos += this.ratio;
    }
    this.readPos -= ch.length;

    if (this.buffer.length >= this.chunkSamples) {
      const pcm = new Int16Array(this.buffer.splice(0, this.chunkSamples));
      this.port.postMessage({ pcm: pcm.buffer, rms }, [pcm.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm16-downsampler', Pcm16DownsamplerProcessor);
`;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToInt16Array(b64) {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

class GeminiLiveClient {
  constructor(callbacks = {}) {
    this.cb = {
      onStateChange: callbacks.onStateChange || (() => {}),
      onUserTranscript: callbacks.onUserTranscript || (() => {}),
      onModelTranscript: callbacks.onModelTranscript || (() => {}),
      onAudioLevel: callbacks.onAudioLevel || (() => {}),
      onModelSpeaking: callbacks.onModelSpeaking || (() => {}),
      onError: callbacks.onError || (() => {}),
    };

    this.ws = null;
    this.state = 'idle'; // idle | connecting | live
    this.muted = false;
    this.setupDone = false;

    this.mediaStream = null;
    this.captureCtx = null;
    this.workletNode = null;
    this.workletUrl = null;

    this.playCtx = null;
    this.nextPlayTime = 0;
    this.activeSources = new Set();

    this.currentUserText = '';
    this.currentModelText = '';
  }

  get isActive() {
    return this.state === 'connecting' || this.state === 'live';
  }

  setState(next) {
    this.state = next;
    this.cb.onStateChange(next);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  async connect(settings) {
    const apiKey = (settings.apiKey || '').trim();
    if (!apiKey) {
      throw new Error('請先喺設定 ⚙ 填入免費 Gemini API Key 就可以啟動 Gemini Live 語音！');
    }

    await this.disconnect();
    this.setState('connecting');
    this.setupDone = false;
    this.currentUserText = '';
    this.currentModelText = '';

    // 1. Prepare microphone capture first so user grants permission cleanly
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      this.setState('idle');
      throw new Error(`未能開啟麥克風：${err.message}`);
    }

    // 2. Prepare 24kHz audio playback context
    this.playCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    this.nextPlayTime = this.playCtx.currentTime;

    // 3. Open BidiGenerateContent WebSocket (supports custom relay like Cloudflare Worker!)
    const model = (settings.liveModel || 'gemini-live-1').trim();
    const voiceName = settings.voiceName || 'Puck';
    const rawBase = (settings.geminiBaseUrl || '').trim().replace(/\/+$/, '');
    let wsBase = 'wss://generativelanguage.googleapis.com';
    if (rawBase) {
      if (/^wss?:\/\//i.test(rawBase)) {
        wsBase = rawBase;
      } else if (/^https:\/\//i.test(rawBase)) {
        wsBase = rawBase.replace(/^https:\/\//i, 'wss://');
      } else if (/^http:\/\//i.test(rawBase)) {
        wsBase = rawBase.replace(/^http:\/\//i, 'ws://');
      } else {
        wsBase = `wss://${rawBase}`;
      }
    }
    const wsUrl = `${wsBase}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        const systemText = window.buildKogepanSystemInstruction(settings.persona, true);
        const setupMsg = {
          setup: {
            model: `models/${model}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: systemText }],
            },
          },
        };
        ws.send(JSON.stringify(setupMsg));
      };

      ws.onmessage = async (event) => {
        let raw = event.data;
        if (raw instanceof Blob) {
          raw = await raw.text();
        }
        let msg;
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }

        if (msg.setupComplete && !this.setupDone) {
          this.setupDone = true;
          try {
            await this.startMicStreaming();
            this.setState('live');
            if (!settled) {
              settled = true;
              resolve();
            }
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err);
            }
            this.disconnect();
          }
          return;
        }

        if (msg.goAway) {
          this.cb.onError('Gemini Live 連線即將重置，請再按一次 Live 重新連線');
          this.disconnect();
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        // Handle user barge-in interruption
        if (sc.interrupted) {
          this.stopPlaybackQueue();
          this.cb.onModelSpeaking(false);
        }

        // User live speech transcript
        if (sc.inputTranscription && sc.inputTranscription.text) {
          this.currentUserText += sc.inputTranscription.text;
          this.cb.onUserTranscript(this.currentUserText.trim());
        }

        // Model live speech transcript
        if (sc.outputTranscription && sc.outputTranscription.text) {
          if (this.currentUserText) {
            // New model reply started after user spoke
          }
          this.currentModelText += sc.outputTranscription.text;
          this.cb.onModelTranscript(this.currentModelText.trim());
        }

        // Model native audio PCM chunks (24kHz 16-bit LE)
        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
          for (const part of sc.modelTurn.parts) {
            if (part.inlineData && part.inlineData.data) {
              this.enqueuePcm24k(part.inlineData.data);
            }
          }
        }

        if (sc.turnComplete) {
          this.currentUserText = '';
          this.currentModelText = '';
        }
      };

      ws.onerror = () => {
        const err = new Error('無法連接 Gemini Live（請檢查 API Key 或網絡）');
        if (!settled) {
          settled = true;
          reject(err);
        } else {
          this.cb.onError(err.message);
        }
        this.disconnect();
      };

      ws.onclose = (ev) => {
        if (!settled) {
          settled = true;
          reject(new Error(`Gemini Live 連線已關閉 (${ev.code}${ev.reason ? ': ' + ev.reason : ''})`));
        }
        this.cleanupResources();
        if (this.state !== 'idle') {
          this.setState('idle');
        }
      };
    });
  }

  async startMicStreaming() {
    this.captureCtx = new (window.AudioContext || window.webkitAudioContext)();
    const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
    this.workletUrl = URL.createObjectURL(blob);
    await this.captureCtx.audioWorklet.addModule(this.workletUrl);

    const source = this.captureCtx.createMediaStreamSource(this.mediaStream);
    this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm16-downsampler');

    this.workletNode.port.onmessage = (event) => {
      const { pcm, rms } = event.data;
      this.cb.onAudioLevel(this.muted ? 0 : rms);
      if (this.muted || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupDone) {
        return;
      }
      const b64 = arrayBufferToBase64(pcm);
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data: b64,
              mimeType: 'audio/pcm;rate=16000',
            },
          },
        })
      );
    };

    source.connect(this.workletNode);
    // Keep graph alive silently without feedback
    const silentGain = this.captureCtx.createGain();
    silentGain.gain.value = 0;
    this.workletNode.connect(silentGain);
    silentGain.connect(this.captureCtx.destination);
  }

  enqueuePcm24k(base64Data) {
    if (!this.playCtx) return;
    if (this.playCtx.state === 'suspended') {
      this.playCtx.resume().catch(() => {});
    }

    const int16 = base64ToInt16Array(base64Data);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const audioBuffer = this.playCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const src = this.playCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(this.playCtx.destination);

    const now = this.playCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    this.nextPlayTime = startAt + audioBuffer.duration;

    this.activeSources.add(src);
    this.cb.onModelSpeaking(true);

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        this.cb.onModelSpeaking(false);
      }
    };
    src.start(startAt);
  }

  stopPlaybackQueue() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch (_) {}
    }
    this.activeSources.clear();
    if (this.playCtx) {
      this.nextPlayTime = this.playCtx.currentTime;
    }
  }

  sendText(text) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupDone) return false;
    this.currentUserText = '';
    this.currentModelText = '';
    this.ws.send(JSON.stringify({ realtimeInput: { text } }));
    return true;
  }

  sendScreenFrame(jpegBase64) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupDone || !jpegBase64) {
      return false;
    }
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          video: {
            data: jpegBase64,
            mimeType: 'image/jpeg',
          },
        },
      })
    );
    return true;
  }

  cleanupResources() {
    this.stopPlaybackQueue();
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch (_) {}
      this.workletNode = null;
    }
    if (this.captureCtx) {
      this.captureCtx.close().catch(() => {});
      this.captureCtx = null;
    }
    if (this.playCtx) {
      this.playCtx.close().catch(() => {});
      this.playCtx = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }
    this.setupDone = false;
    this.cb.onAudioLevel(0);
    this.cb.onModelSpeaking(false);
  }

  async disconnect() {
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close(1000, 'User ended live session');
      } catch (_) {}
    }
    this.cleanupResources();
    this.setState('idle');
  }
}

window.GeminiLiveClient = GeminiLiveClient;
