import { describe, expect, it } from 'vitest';
import type { KnowledgeChunk, KnowledgeDoc } from '../types.ts';
import { chunkText, hybridRetrieveKnowledge } from './ragService.ts';

describe('BEACON Hybrid RAG Service', () => {
  it('chunks long text with overlap and handles empty text', () => {
    expect(chunkText('   ')).toEqual([]);
    expect(chunkText('Short brief.', 900, 150)).toEqual(['Short brief.']);

    const longText = 'Alpha '.repeat(260); // ~1560 chars
    const chunks = chunkText(longText, 500, 100);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0].length).toBeLessThanOrEqual(500);
    expect(chunks[1].startsWith(chunks[0].slice(-100))).toBe(true);
  });

  it('retrieves relevant chunks via keyword ranking when embeddings are absent', async () => {
    const docs: KnowledgeDoc[] = [
      {
        id: 'doc-1',
        folderId: 'folder-workspace-general',
        title: 'Q4 Vendor Renewal Policy',
        sourceType: 'upload',
        sourceUrl: '',
        mimeType: 'text/plain',
        content: 'All SaaS vendor contracts require finance approval 60 days before auto-renewal.',
        summary: 'SaaS vendor renewal policy',
        chunkCount: 1,
        status: 'indexed',
        license: 'Internal',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'doc-2',
        folderId: 'folder-workspace-general',
        title: 'Office Catering Menu',
        sourceType: 'upload',
        sourceUrl: '',
        mimeType: 'text/plain',
        content: 'Weekly lunch catering includes vegetarian pasta and salad.',
        summary: 'Office catering',
        chunkCount: 1,
        status: 'indexed',
        license: 'Internal',
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const chunkMap = new Map<string, KnowledgeChunk[]>([
      [
        'doc-1',
        [
          {
            id: 'doc-1-c0',
            docId: 'doc-1',
            chunkIndex: 0,
            text: docs[0].content,
            embedding: [],
          },
        ],
      ],
      [
        'doc-2',
        [
          {
            id: 'doc-2-c0',
            docId: 'doc-2',
            chunkIndex: 0,
            text: docs[1].content,
            embedding: [],
          },
        ],
      ],
    ]);

    const hits = await hybridRetrieveKnowledge('vendor contracts renewal approval', docs, chunkMap, 2);
    expect(hits.length).toBe(1);
    expect(hits[0].doc.id).toBe('doc-1');
    expect(hits[0].mode).toBe('keyword');
    expect(hits[0].score).toBeGreaterThan(0.5);
  });
});
