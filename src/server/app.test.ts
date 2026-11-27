import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBeaconApp } from '../../server.ts';

describe('BEACON Express API Validation & Safeguards', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createBeaconApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('serves /api/v1/health and /api/v1/analytics/metrics', async () => {
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; service: string; models: unknown[]; tools: unknown[] };
    expect(health.status).toBe('ok');
    expect(health.service).toBe('BEACON API v1');
    expect(Array.isArray(health.models)).toBe(true);
    expect(Array.isArray(health.tools)).toBe(true);

    const metricsRes = await fetch(`${baseUrl}/api/v1/analytics/server`);
    expect(metricsRes.status).toBe(200);
    const metrics = (await metricsRes.json()) as { totalRequests: number; totalErrors: number; avgLatencyMs: number };
    expect(typeof metrics.totalRequests).toBe('number');
    expect(metrics.totalRequests).toBeGreaterThanOrEqual(0);
  });

  it('validates chat, agent-config, and tts inputs before calling Gemini', async () => {
    const chatRes = await fetch(`${baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [] }),
    });
    expect(chatRes.status).toBe(400);
    const chatBody = (await chatRes.json()) as { error: string };
    expect(chatBody.error).toContain('messages');

    const agentRes = await fetch(`${baseUrl}/api/v1/agents/generate-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: '   ' }),
    });
    expect(agentRes.status).toBe(400);

    const ttsRes = await fetch(`${baseUrl}/api/v1/media/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '' }),
    });
    expect(ttsRes.status).toBe(400);
  });

  it('blocks SSRF targets on /api/v1/crawler/fetch and /api/v1/research/run', async () => {
    const ssrfTargets = [
      'http://127.0.0.1:3000/api/v1/health',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::ffff:7f00:1]/',
    ];
    for (const url of ssrfTargets) {
      const crawlRes = await fetch(`${baseUrl}/api/v1/crawler/fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      expect(crawlRes.status).toBe(400);
    }

    const researchRes = await fetch(`${baseUrl}/api/v1/research/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Inspect target',
        urls: ['http://169.254.169.254/latest/meta-data/'],
      }),
    });
    expect(researchRes.status).toBe(400);
  });

  it('handles /api/v1/providers/ollama-check gracefully when Ollama is absent', async () => {
    const res = await fetch(`${baseUrl}/api/v1/providers/ollama-check`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { available: boolean; models: unknown[] };
    expect(typeof body.available).toBe('boolean');
    expect(Array.isArray(body.models)).toBe(true);
  });
});
