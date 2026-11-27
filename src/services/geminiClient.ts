import type {
  BeaconModelInfo,
  CitationItem,
  DatasetResult,
  ServerMetrics,
} from '../types.ts';
import type { ToolDefinition } from '../constants.ts';

async function parseJsonSafe<T>(res: Response, fallbackMsg: string): Promise<T> {
  const raw = await res.text();
  let parsed: Record<string, unknown> | null = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const errText =
      (parsed && typeof parsed.error === 'string' && parsed.error) ||
      raw.slice(0, 200) ||
      `${fallbackMsg} (${res.status})`;
    throw new Error(errText);
  }
  if (!parsed) {
    throw new Error(`${fallbackMsg}: invalid server response.`);
  }
  return parsed as unknown as T;
}

export async function fetchServerHealth(): Promise<{
  status: string;
  service: string;
  geminiConfigured: boolean;
  models: BeaconModelInfo[];
  tools: ToolDefinition[];
}> {
  const res = await fetch('/api/v1/health');
  return parseJsonSafe(res, 'Health check failed');
}

export async function fetchServerMetrics(): Promise<ServerMetrics> {
  const res = await fetch('/api/v1/analytics/server');
  return parseJsonSafe(res, 'Metrics fetch failed');
}

export async function streamChatCompletion(params: {
  messages: Array<{ role: string; content: string }>;
  model: string;
  systemInstruction?: string;
  useSearch?: boolean;
  highThinking?: boolean;
  ragContext?: string;
  attachment?: { data: string; mimeType: string } | null;
  signal?: AbortSignal;
  onDelta: (text: string) => void;
  onCitations?: (citations: CitationItem[]) => void;
}): Promise<void> {
  const res = await fetch('/api/v1/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      messages: params.messages,
      model: params.model,
      systemInstruction: params.systemInstruction,
      useSearch: params.useSearch,
      highThinking: params.highThinking,
      ragContext: params.ragContext,
      attachment: params.attachment,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    let msg = `Chat stream request failed (${res.status})`;
    try {
      const json = JSON.parse(errText) as { error?: string };
      if (json.error) msg = json.error;
    } catch {
      if (errText) msg = errText.slice(0, 200);
    }
    throw new Error(msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
    if (!dataLine) return;
    let payload: {
      type: string;
      text?: string;
      citations?: CitationItem[];
      error?: string;
    };
    try {
      payload = JSON.parse(dataLine.slice(6));
    } catch {
      return;
    }
    if (payload.type === 'delta' && payload.text) {
      params.onDelta(payload.text);
    } else if (payload.type === 'citations' && payload.citations) {
      params.onCitations?.(payload.citations);
    } else if (payload.type === 'error') {
      throw new Error(payload.error || 'Chat streaming error');
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';
    for (const block of lines) {
      processBlock(block);
    }
  }
  if (buffer.trim()) {
    processBlock(buffer);
  }
}

export async function generateAgentConfig(goal: string): Promise<{
  name: string;
  category: string;
  description: string;
  instructions: string;
  recommendedTools: string[];
}> {
  const res = await fetch('/api/v1/agents/generate-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ goal }),
  });
  return parseJsonSafe(res, 'Failed to generate agent configuration');
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const res = await fetch('/api/v1/rag/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texts }),
  });
  const data = await parseJsonSafe<{ embeddings?: number[][] }>(res, 'Embedding failed');
  return data.embeddings ?? [];
}

export async function runCrawlJob(params: {
  url: string;
  allowedDomain?: string;
  respectRobots?: boolean;
  maxDepth?: number;
  maxPages?: number;
}): Promise<{
  allowedDomain: string;
  pages: Array<{
    originalUrl: string;
    finalUrl: string;
    title: string;
    text: string;
    httpStatus: number;
    contentType: string;
    contentHash: string;
    fetchedAt: number;
  }>;
}> {
  const res = await fetch('/api/v1/crawler/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res, 'Crawl failed');
}

export async function searchPublicDatasets(
  query: string,
  source = 'all'
): Promise<{ query: string; results: DatasetResult[] }> {
  const res = await fetch(
    `/api/v1/datasets/search?q=${encodeURIComponent(query)}&source=${encodeURIComponent(source)}`
  );
  return parseJsonSafe(res, 'Dataset search failed');
}

export async function runResearchQuery(params: {
  prompt: string;
  urls?: string[];
  depth?: 'standard' | 'deep';
}): Promise<{ report: string; citations: CitationItem[] }> {
  const res = await fetch('/api/v1/research/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res, 'Research query failed');
}

export async function synthesizeSpeech(params: {
  text: string;
  voiceName?: string;
  style?: string;
  model?: string;
}): Promise<{ audioDataUrl: string }> {
  const res = await fetch('/api/v1/media/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res, 'TTS failed');
}

export async function transcribeAudio(
  audioBase64: string,
  mimeType: string
): Promise<{ transcript: string }> {
  const res = await fetch('/api/v1/media/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType }),
  });
  return parseJsonSafe(res, 'Transcription failed');
}

export async function generateOrEditImage(params: {
  prompt: string;
  aspectRatio: string;
  model: string;
  imageBase64?: string | null;
  imageMimeType?: string;
}): Promise<{ imageUrl: string; textNote?: string }> {
  const res = await fetch('/api/v1/media/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res, 'Image generation failed');
}

export async function animateImageToVideo(params: {
  prompt: string;
  imageBase64: string;
  imageMimeType: string;
  aspectRatio: '16:9' | '9:16';
}): Promise<{ videoUrl: string }> {
  const res = await fetch('/api/v1/media/video-animate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res, 'Video animation failed');
}

export async function analyzeVideoContent(params: {
  videoBase64: string;
  mimeType: string;
  prompt: string;
}): Promise<{ analysis: string }> {
  const res = await fetch('/api/v1/media/video-analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res, 'Video analysis failed');
}

export async function generateMusicTrack(params: {
  prompt: string;
  model: string;
}): Promise<{ audioDataUrl: string; lyrics?: string }> {
  const res = await fetch('/api/v1/media/music', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res, 'Music generation failed');
}

export async function checkLocalOllama(): Promise<{
  available: boolean;
  models: Array<{ name: string; size?: number }>;
  reason?: string;
}> {
  const res = await fetch('/api/v1/providers/ollama-check');
  return parseJsonSafe(res, 'Ollama probe failed');
}
