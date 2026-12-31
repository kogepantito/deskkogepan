/**
 * Native Google Gemini Live API WebSocket Client (BidiGenerateContent)
 * - Model: gemini-live-1 (GA) or gemini-4-live
 * - Supports custom relay URL (e.g. Cloudflare Worker wss://)
 * - 3-stage Windows-friendly microphone acquisition:
 *     1) AEC/NS audio without rigid channelCount constraint
 *     2) Plain { audio: true } fallback for picky Windows drivers
 *     3) Graceful Text-to-Voice Live mode when no mic is available/busy
 * - Plays 24kHz 16-bit PCM model audio seamlessly with instant barge-in interruption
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

    let sumSq = 0;
    for (let i = 0; i < ch.length; i++) {
      sumSq += ch[i] * ch[i];
    }
    const rms = Math.sqrt(sumSq / ch.length);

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
      onStatusNotice: callbacks.onStatusNotice || (() => {}),
      onError: callbacks.onError || (() => {}),
    };

    this.ws = null;
    this.state = 'idle'; // idle | connecting | live
    this.muted = false;
    this.micAvailable = false;
    this.micWarning = '';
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
    this.cb.onStateChange(next, {
      micAvailable: this.micAvailable,
      micWarning: this.micWarning,
    });
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  async acquireMicrophone(preferredDeviceId = '') {
    this.micAvailable = false;
    this.micWarning = '';
    this.activeMicLabel = '';

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.micWarning = '系統未提供麥克風介面';
      return null;
    }

    const tryGet = async (constraints) => {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getAudioTracks()[0];
      this.activeMicLabel = track?.label || '';
      this.micAvailable = true;
      return stream;
    };

    let lastErrMsg = '';
    const pref = (preferredDeviceId || '').trim();

    // 1. If user explicitly picked a mic in Settings, try it first
    if (pref) {
      for (const constraints of [
        { audio: { deviceId: { exact: pref }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false },
        { audio: { deviceId: { exact: pref } }, video: false },
      ]) {
        try {
          return await tryGet(constraints);
        } catch (err) {
          lastErrMsg = err.message || String(err);
        }
      }
    }

    // 2. Try default device (AEC first, then plain)
    for (const constraints of [
      { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false },
      { audio: true, video: false },
    ]) {
      try {
        return await tryGet(constraints);
      } catch (err) {
        lastErrMsg = err.message || String(err);
      }
    }

    // 3. Scan every enumerated audioinput device in case Windows default device is invalid/unplugged
    try {
      if (navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices.filter(
          (d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && d.deviceId !== pref
        );
        for (const dev of inputs) {
          try {
            return await tryGet({ audio: { deviceId: { exact: dev.deviceId } }, video: false });
          } catch (err) {
            lastErrMsg = err.message || String(err);
          }
        }
      }
    } catch (_) {}

    console.warn('[DeskKogepan] All mic attempts failed, entering text-to-voice Live mode:', lastErrMsg);
    this.micAvailable = false;
    this.micWarning = lastErrMsg || '未能開啟麥克風';
    return null;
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

    // 1. Try acquiring microphone with device selection + full scan fallback
    this.mediaStream = await this.acquireMicrophone(settings.micDeviceId || '');

    // 2. Prepare 24kHz audio playback context
    this.playCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    if (this.playCtx.state === 'suspended') {
      await this.playCtx.resume().catch(() => {});
    }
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
            if (this.mediaStream) {
              await this.startMicStreaming();
            }
            this.setState('live');

            // In no-mic mode, send a short greeting prompt immediately so user hears Kogepan
            // right away and the 120s inactivity timer is cleanly satisfied.
            if (!this.micAvailable) {
              this.cb.onStatusNotice(
                `未偵測到可用麥克風（${this.micWarning}），已切換「打字＋語音回覆」模式！`
              );
              this.sendText('用一句簡短可愛嘅廣東話同我打個招呼，話我知可以直接打字俾你開聲答。');
            }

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

        if (sc.interrupted) {
          this.stopPlaybackQueue();
          this.cb.onModelSpeaking(false);
        }

        if (sc.inputTranscription && sc.inputTranscription.text) {
          this.currentUserText += sc.inputTranscription.text;
          this.cb.onUserTranscript(this.currentUserText.trim());
        }

        if (sc.outputTranscription && sc.outputTranscription.text) {
          this.currentModelText += sc.outputTranscription.text;
          this.cb.onModelTranscript(this.currentModelText.trim());
        }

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
        const err = new Error('無法連接 Gemini Live（請檢查 API Key、中轉網址或網絡）');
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
    this.micAvailable = false;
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
