import type { KnowledgeChunk, KnowledgeDoc } from '../types.ts';
import { embedTexts } from './geminiClient.ts';

export function chunkText(text: string, chunkSize = 900, overlap = 150): string[] {
  const clean = text.replace(/\r/g, '').trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length && chunks.length < 40) {
    const end = Math.min(clean.length, start + chunkSize);
    chunks.push(clean.slice(start, end));
    if (end === clean.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks;
}

export async function buildDocumentChunks(docId: string, content: string): Promise<KnowledgeChunk[]> {
  const textParts = chunkText(content);
  let embeddings: number[][] = textParts.map(() => []);

  try {
    if (textParts.length > 0) {
      embeddings = await embedTexts(textParts);
    }
  } catch (err) {
    console.warn('Vector embedding unavailable, falling back to keyword-only chunk indexing:', err);
  }

  return textParts.map((text, idx) => ({
    id: `${docId}-c${idx}`,
    docId,
    chunkIndex: idx,
    text,
    embedding: embeddings[idx] ?? [],
  }));
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function keywordScore(queryText: string, targetText: string): number {
  const qTerms = queryText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);
  if (!qTerms.length) return 0;
  const tLower = targetText.toLowerCase();
  let hits = 0;
  for (const term of qTerms) {
    if (tLower.includes(term)) hits += 1;
  }
  return hits / qTerms.length;
}

export interface RetrievedHit {
  doc: KnowledgeDoc;
  snippet: string;
  score: number;
  mode: 'hybrid' | 'keyword';
}

export async function hybridRetrieveKnowledge(
  queryText: string,
  docs: KnowledgeDoc[],
  chunkMap: Map<string, KnowledgeChunk[]>,
  topK = 4
): Promise<RetrievedHit[]> {
  if (!queryText.trim() || docs.length === 0) return [];

  let queryEmbedding: number[] = [];
  try {
    const res = await embedTexts([queryText]);
    queryEmbedding = res[0] ?? [];
  } catch {
    queryEmbedding = [];
  }

  const candidates: RetrievedHit[] = [];

  for (const doc of docs) {
    const chunks = chunkMap.get(doc.id);
    if (chunks && chunks.length > 0) {
      for (const chunk of chunks) {
        const kw = keywordScore(queryText, `${doc.title} ${chunk.text}`);
        const vec = queryEmbedding.length && chunk.embedding.length
          ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
          : 0;
        const combined = queryEmbedding.length && chunk.embedding.length ? vec * 0.68 + kw * 0.32 : kw;
        if (combined > 0.08) {
          candidates.push({
            doc,
            snippet: chunk.text,
            score: combined,
            mode: vec > 0 ? 'hybrid' : 'keyword',
          });
        }
      }
    } else {
      const kw = keywordScore(queryText, `${doc.title} ${doc.content}`);
      if (kw > 0.05) {
        candidates.push({
          doc,
          snippet: doc.content.slice(0, 700),
          score: kw,
          mode: 'keyword',
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, topK);
}
