export interface LiveVoiceCallbacks {
  onStatus: (status: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onError: (err: string) => void;
  onStopped: () => void;
}

export class LiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private nextStartTime = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  public running = false;

  async start(callbacks: LiveVoiceCallbacks): Promise<void> {
    if (this.running) return;
    callbacks.onStatus('Connecting microphone & Gemini 3.8 Live…');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
    this.ws = ws;

    this.inputCtx = new AudioContext({ sampleRate: 16000 });
    this.outputCtx = new AudioContext({ sampleRate: 24000 });
    this.nextStartTime = this.outputCtx.currentTime;

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      this.stop();
      throw new Error(
        `Microphone access denied: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    ws.onopen = () => {
      this.running = true;
      callbacks.onStatus('Connected to Gemini 3.8 Live. Speak naturally.');
      if (!this.inputCtx || !this.stream) return;
      this.source = this.inputCtx.createMediaStreamSource(this.stream);
      this.processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
      this.source.connect(this.processor);
      this.processor.connect(this.inputCtx.destination);
      this.processor.onaudioprocess = (ev) => {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const float32 = ev.inputBuffer.getChannelData(0);
        const int16 = new Int16Array(float32.length);
        for (let i = 0; i < float32.length; i++) {
          const s = Math.max(-1, Math.min(1, float32[i]));
          int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        const bytes = new Uint8Array(int16.buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        this.ws.send(JSON.stringify({ audio: btoa(binary) }));
      };
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data) as {
        type: string;
        data?: string;
        text?: string;
        error?: string;
      };
      if (msg.type === 'audio' && msg.data) {
        this.playPcm24k(msg.data);
      } else if (msg.type === 'input_transcript' && msg.text) {
        callbacks.onInputTranscript(msg.text);
      } else if (msg.type === 'output_transcript' && msg.text) {
        callbacks.onOutputTranscript(msg.text);
      } else if (msg.type === 'interrupted') {
        this.clearPlaybackQueue();
      } else if (msg.type === 'error') {
        callbacks.onError(msg.error || 'Live voice error');
      } else if (msg.type === 'closed') {
        this.stop();
        callbacks.onStopped();
      }
    };

    ws.onerror = () => {
      callbacks.onError('WebSocket connection error.');
      this.stop();
      callbacks.onStopped();
    };

    ws.onclose = () => {
      if (this.running) {
        this.stop();
        callbacks.onStopped();
      }
    };
  }

  sendText(text: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ text }));
    }
  }

  private playPcm24k(base64: string): void {
    if (!this.outputCtx) return;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const buffer = this.outputCtx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);
    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now, this.nextStartTime);
    src.start(startAt);
    this.nextStartTime = startAt + buffer.duration;
    this.activeSources.push(src);
    src.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== src);
    };
  }

  private clearPlaybackQueue(): void {
    for (const s of this.activeSources) {
      try {
        s.stop();
      } catch {
        // ignore already stopped
      }
    }
    this.activeSources = [];
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }

  stop(): void {
    this.running = false;
    this.clearPlaybackQueue();
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
    } catch {
      // ignore
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ws?.close();
    this.inputCtx?.close().catch(() => undefined);
    this.outputCtx?.close().catch(() => undefined);
    this.ws = null;
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.inputCtx = null;
    this.outputCtx = null;
  }
}
