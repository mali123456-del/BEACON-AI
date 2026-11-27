import { runCrawlJob, runResearchQuery, searchPublicDatasets } from '../services/geminiClient.ts';
import { beaconStore } from '../state/beaconStore.ts';
import type { CitationItem, DatasetResult } from '../types.ts';
import {
  downloadTextFile,
  escapeHtml,
  formatRelativeTime,
  iconSvg,
  renderMarkdownSafe,
  sanitizeUrl,
} from '../utils/dom.ts';

let crawledPages: Array<{
  originalUrl: string;
  finalUrl: string;
  title: string;
  text: string;
  httpStatus: number;
  contentType: string;
  contentHash: string;
  fetchedAt: number;
}> = [];
let crawlBusy = false;
let crawlError = '';

beaconStore.onSignOut(() => {
  crawledPages = [];
  crawlError = '';
  datasetResults = [];
  researchPrompt = '';
  researchUrls = '';
  researchReport = '';
  researchCitations = [];
});

export function renderCrawlerPanel(container: HTMLElement): void {
  const s = beaconStore.state;

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div>
        <h1 class="text-xl font-bold">Controlled Web Crawler</h1>
        <p class="text-sm text-[var(--beacon-text-secondary)]">
          SSRF-protected public HTTP/HTTPS fetcher with DNS/IP blocking, redirect revalidation, optional <span class="font-mono text-xs">robots.txt</span> enforcement, and direct Knowledge Hub indexing.
        </p>
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
        <div class="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div class="md:col-span-2">
            <label class="block text-xs font-medium mb-1">Target URL (http/https)</label>
            <input id="crawl-url" type="url" placeholder="https://example.org/docs" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
          </div>
          <div>
            <label class="block text-xs font-medium mb-1">Allowed Domain (optional)</label>
            <input id="crawl-domain" type="text" placeholder="example.org" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-xs font-medium mb-1">Depth (0-2)</label>
              <input id="crawl-depth" type="number" min="0" max="2" value="1" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Max Pages (1-5)</label>
              <input id="crawl-pages" type="number" min="1" max="5" value="2" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <label class="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input id="crawl-robots" type="checkbox" checked class="accent-sky-400" />
            <span>Respect <span class="font-mono">robots.txt</span> policy</span>
          </label>
          <button id="crawl-start-btn" ${crawlBusy ? 'disabled' : ''} class="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm">
            ${iconSvg('Radar', 'w-4 h-4')} ${crawlBusy ? 'Crawling...' : 'Fetch & Inspect'}
          </button>
        </div>

        ${
          crawlError
            ? `<div class="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">${escapeHtml(crawlError)}</div>`
            : ''
        }
      </div>

      ${
        crawledPages.length > 0
          ? `<div class="space-y-3">
              <h2 class="text-sm font-semibold">Extracted Pages (${crawledPages.length})</h2>
              ${crawledPages
                .map(
                  (p, idx) => `
                <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-2">
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div class="min-w-0">
                      <div class="text-sm font-semibold truncate">${escapeHtml(p.title)}</div>
                      <div class="text-[11px] text-[var(--beacon-text-muted)] truncate">${escapeHtml(p.finalUrl)} · HTTP ${p.httpStatus} · SHA256 ${escapeHtml(p.contentHash)}</div>
                    </div>
                    <button data-save-crawl="${idx}" class="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold shrink-0">
                      Save to Knowledge Hub
                    </button>
                  </div>
                  <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs text-[var(--beacon-text-secondary)] max-h-40 overflow-y-auto whitespace-pre-wrap">${escapeHtml(p.text.slice(0, 1500))}</div>
                </div>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-2">
        <h2 class="text-sm font-semibold">Recent Crawl Jobs (${s.crawlJobs.length})</h2>
        ${
          s.crawlJobs.length === 0
            ? `<div class="text-xs text-[var(--beacon-text-muted)] py-3">No crawl jobs recorded yet.</div>`
            : `<div class="space-y-2">
                ${s.crawlJobs
                  .slice(0, 8)
                  .map(
                    (j) => `
                  <div class="flex items-center justify-between text-xs rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] px-3 py-2">
                    <div class="truncate font-medium">${escapeHtml(j.startUrl)}</div>
                    <div class="text-[11px] text-[var(--beacon-text-muted)] shrink-0 ml-2">${j.pagesFetched} pages · ${j.status} · ${formatRelativeTime(j.createdAt)}</div>
                  </div>`
                  )
                  .join('')}
               </div>`
        }
      </div>
    </div>
  `;

  const startCrawl = async () => {
    const url = container.querySelector<HTMLInputElement>('#crawl-url')?.value.trim() || '';
    const allowedDomain = container.querySelector<HTMLInputElement>('#crawl-domain')?.value.trim() || '';
    const maxDepth = Number(container.querySelector<HTMLInputElement>('#crawl-depth')?.value || 1);
    const maxPages = Number(container.querySelector<HTMLInputElement>('#crawl-pages')?.value || 2);
    const respectRobots = Boolean(container.querySelector<HTMLInputElement>('#crawl-robots')?.checked);
    if (!url) return;

    crawlBusy = true;
    crawlError = '';
    renderCrawlerPanel(container);

    try {
      const res = await runCrawlJob({ url, allowedDomain: allowedDomain || undefined, respectRobots, maxDepth, maxPages });
      crawledPages = res.pages;
      await beaconStore.recordCrawlJob({
        startUrl: url,
        allowedDomain: res.allowedDomain,
        status: 'completed',
        pagesFetched: res.pages.length,
        folderId: 'folder-crawled-web',
      });
      beaconStore.pushToast(`Fetched ${res.pages.length} page(s) safely.`, 'success');
    } catch (err) {
      crawlError = err instanceof Error ? err.message : String(err);
      await beaconStore.recordCrawlJob({
        startUrl: url,
        allowedDomain: allowedDomain || url,
        status: 'blocked',
        pagesFetched: 0,
        folderId: 'folder-crawled-web',
      });
    } finally {
      crawlBusy = false;
      renderCrawlerPanel(container);
    }
  };

  container.querySelector('#crawl-start-btn')?.addEventListener('click', () => void startCrawl());
  ['#crawl-url', '#crawl-domain'].forEach((sel) => {
    container.querySelector<HTMLInputElement>(sel)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void startCrawl();
      }
    });
  });

  container.querySelectorAll<HTMLElement>('[data-save-crawl]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const page = crawledPages[Number(btn.dataset.saveCrawl)];
      if (!page) return;
      await beaconStore.ingestKnowledgeDocument({
        title: page.title || page.finalUrl,
        content: `Source URL: ${page.finalUrl}\nFetched: ${new Date(page.fetchedAt).toISOString()}\n\n${page.text}`,
        folderId: 'folder-crawled-web',
        sourceType: 'crawl',
        sourceUrl: page.finalUrl,
        mimeType: page.contentType,
        license: 'Public Web (Verify Rights)',
      });
    });
  });
}

let datasetQuery = 'enterprise finance analytics';
let datasetSource = 'all';
let datasetResults: DatasetResult[] = [];
let datasetBusy = false;

export function renderDatasetsPanel(container: HTMLElement): void {
  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 class="text-xl font-bold">Public Dataset Hub</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">
            Live discovery across GitHub, Hugging Face Hub, and World Bank Open Data with licence &amp; quality inspection.
          </p>
        </div>
        <span class="px-3 py-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs">
          Imported datasets are indexed for RAG retrieval (not foundation-model training).
        </span>
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 flex flex-col sm:flex-row gap-3">
        <input id="ds-query" type="text" value="${escapeHtml(datasetQuery)}" placeholder="Search datasets (e.g., supply chain, retail sales, climate, financial)..." class="flex-1 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
        <select id="ds-source" class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm">
          <option value="all" ${datasetSource === 'all' ? 'selected' : ''}>All Sources</option>
          <option value="huggingface" ${datasetSource === 'huggingface' ? 'selected' : ''}>Hugging Face</option>
          <option value="github" ${datasetSource === 'github' ? 'selected' : ''}>GitHub</option>
          <option value="worldbank" ${datasetSource === 'worldbank' ? 'selected' : ''}>World Bank</option>
        </select>
        <button id="ds-search-btn" ${datasetBusy ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm">
          ${datasetBusy ? 'Searching...' : 'Search Datasets'}
        </button>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${
          datasetResults.length === 0
            ? `<div class="md:col-span-2 rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-8 text-center text-sm text-[var(--beacon-text-muted)]">
                Enter a topic and click <strong>Search Datasets</strong> to query live public registries.
               </div>`
            : datasetResults
                .map(
                  (d, idx) => `
                <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 flex flex-col justify-between gap-3">
                  <div class="space-y-2">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-semibold">${escapeHtml(d.source)}</span>
                        <h3 class="text-sm font-semibold mt-1">${escapeHtml(d.title)}</h3>
                      </div>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        d.qualityScore >= 85 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                      }">Quality ${d.qualityScore}/100</span>
                    </div>
                    <p class="text-xs text-[var(--beacon-text-secondary)]">${escapeHtml(d.description)}</p>
                    <div class="grid grid-cols-2 gap-2 text-[11px] text-[var(--beacon-text-muted)] pt-1">
                      <div>Publisher: <strong class="text-[var(--beacon-text)]">${escapeHtml(d.publisher)}</strong></div>
                      <div>License: <strong class="text-[var(--beacon-text)]">${escapeHtml(d.license)}</strong></div>
                      <div>Format: ${escapeHtml(d.format)}</div>
                      <div>Size: ${escapeHtml(d.sizeLabel)}</div>
                    </div>
                  </div>
                  <div class="pt-3 border-t border-[var(--beacon-border)] flex items-center justify-between gap-2 text-xs">
                    <a href="${escapeHtml(sanitizeUrl(d.url))}" target="_blank" rel="noopener noreferrer" class="text-sky-400 hover:underline inline-flex items-center gap-1">
                      Inspect Source ${iconSvg('ExternalLink', 'w-3 h-3')}
                    </a>
                    <button data-import-ds="${idx}" class="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold">
                      Approve &amp; Index (RAG)
                    </button>
                  </div>
                </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;

  const runSearch = async () => {
    datasetQuery = container.querySelector<HTMLInputElement>('#ds-query')?.value.trim() || 'analytics';
    datasetSource = container.querySelector<HTMLSelectElement>('#ds-source')?.value || 'all';
    datasetBusy = true;
    renderDatasetsPanel(container);
    try {
      const res = await searchPublicDatasets(datasetQuery, datasetSource);
      datasetResults = res.results;
      void beaconStore.logAudit('datasets.search', 'Dataset Hub', `Searched "${datasetQuery}" (${res.results.length} results)`, 'success');
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Dataset search failed', 'error');
    } finally {
      datasetBusy = false;
      renderDatasetsPanel(container);
    }
  };

  container.querySelector('#ds-search-btn')?.addEventListener('click', () => void runSearch());
  container.querySelector<HTMLInputElement>('#ds-query')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runSearch();
    }
  });

  container.querySelectorAll<HTMLElement>('[data-import-ds]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ds = datasetResults[Number(btn.dataset.importDs)];
      if (!ds) return;
      await beaconStore.ingestKnowledgeDocument({
        title: `Dataset: ${ds.title}`,
        content: [
          `Title: ${ds.title}`,
          `Source: ${ds.source}`,
          `Publisher: ${ds.publisher}`,
          `License: ${ds.license}`,
          `Format: ${ds.format}`,
          `URL: ${ds.url}`,
          `Quality Score: ${ds.qualityScore}/100`,
          '',
          `Description: ${ds.description}`,
          '',
          'Note: Indexed into BEACON Knowledge Hub for RAG reference only.',
        ].join('\n'),
        folderId: 'folder-datasets-approved',
        sourceType: 'dataset',
        sourceUrl: ds.url,
        license: ds.license,
      });
    });
  });
}

let researchPrompt = '';
let researchUrls = '';
let researchDepth: 'standard' | 'deep' = 'standard';
let researchReport = '';
let researchCitations: CitationItem[] = [];
let researchBusy = false;

export function renderResearchPanel(container: HTMLElement): void {
  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div>
        <h1 class="text-xl font-bold">Research Workspace</h1>
        <p class="text-sm text-[var(--beacon-text-secondary)]">
          Grounded multi-source research combining Google Search and URL Context verification with Knowledge Hub saving.
        </p>
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
        <div>
          <label class="block text-xs font-medium mb-1">Research Question or Executive Brief Prompt</label>
          <textarea id="res-prompt" rows="3" placeholder="Compare enterprise adoption trends for multimodal AI agents in 2026 with verified sources..." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm">${escapeHtml(researchPrompt)}</textarea>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div class="sm:col-span-2">
            <label class="block text-xs font-medium mb-1">Specific URLs to Inspect (optional, one per line)</label>
            <textarea id="res-urls" rows="2" placeholder="https://example.org/report" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs font-mono">${escapeHtml(researchUrls)}</textarea>
          </div>
          <div class="flex flex-col justify-between gap-2">
            <div>
              <label class="block text-xs font-medium mb-1">Research Depth</label>
              <select id="res-depth" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
                <option value="standard" ${researchDepth === 'standard' ? 'selected' : ''}>Standard (Gemini 4 Hydrogen)</option>
                <option value="deep" ${researchDepth === 'deep' ? 'selected' : ''}>Deep Thinking</option>
              </select>
            </div>
            <button id="res-run-btn" ${researchBusy ? 'disabled' : ''} class="w-full px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm">
              ${researchBusy ? 'Researching...' : 'Run Grounded Research'}
            </button>
          </div>
        </div>
      </div>

      ${
        researchReport
          ? `<div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-sm font-semibold">Research Report</h2>
                <div class="flex gap-2">
                  <button id="res-export-md" class="px-3 py-1.5 rounded-xl border border-[var(--beacon-border)] text-xs hover:bg-[var(--beacon-surface-elevated)]">Export .md</button>
                  <button id="res-save-kb" class="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">Save to Knowledge Hub</button>
                </div>
              </div>
              <div class="beacon-prose text-sm">${renderMarkdownSafe(researchReport)}</div>
              ${
                researchCitations.length > 0
                  ? `<div class="pt-3 border-t border-[var(--beacon-border)] space-y-2">
                      <div class="text-xs font-semibold uppercase tracking-wider text-[var(--beacon-text-muted)]">Verified Sources</div>
                      <div class="flex flex-wrap gap-2">
                        ${researchCitations
                          .map(
                            (c) => `
                          <a href="${escapeHtml(sanitizeUrl(c.url || '#'))}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs text-sky-400 hover:border-sky-400">
                            ${iconSvg('ExternalLink', 'w-3 h-3')} ${escapeHtml(c.title)}
                          </a>`
                          )
                          .join('')}
                      </div>
                     </div>`
                  : ''
              }
             </div>`
          : ''
      }
    </div>
  `;

  container.querySelector('#res-run-btn')?.addEventListener('click', async () => {
    researchPrompt = container.querySelector<HTMLTextAreaElement>('#res-prompt')?.value.trim() || '';
    researchUrls = container.querySelector<HTMLTextAreaElement>('#res-urls')?.value.trim() || '';
    researchDepth = (container.querySelector<HTMLSelectElement>('#res-depth')?.value as 'standard' | 'deep') || 'standard';
    if (!researchPrompt) return;

    const urls = researchUrls
      .split(/\n+/)
      .map((u) => u.trim())
      .filter((u) => /^https?:\/\//i.test(u));

    researchBusy = true;
    renderResearchPanel(container);
    try {
      const res = await runResearchQuery({ prompt: researchPrompt, urls, depth: researchDepth });
      researchReport = res.report;
      researchCitations = res.citations;
      void beaconStore.logAudit('research.run', 'Research', `Completed research query (${res.citations.length} sources)`, 'success');
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Research failed', 'error');
    } finally {
      researchBusy = false;
      renderResearchPanel(container);
    }
  });

  container.querySelector('#res-export-md')?.addEventListener('click', () => {
    downloadTextFile('beacon_research_report.md', researchReport, 'text/markdown');
  });

  container.querySelector('#res-save-kb')?.addEventListener('click', async () => {
    if (!researchReport) return;
    await beaconStore.ingestKnowledgeDocument({
      title: `Research: ${researchPrompt.slice(0, 60)}`,
      content: `${researchReport}\n\nSources:\n${researchCitations.map((c) => `- ${c.title}: ${c.url || ''}`).join('\n')}`,
      folderId: 'folder-workspace-general',
      sourceType: 'research',
      license: 'Research Synthesis',
    });
  });
}
