import { BEACON_MODELS, BEACON_TOOL_REGISTRY } from '../constants.ts';
import { generateAgentConfig, streamChatCompletion } from '../services/geminiClient.ts';
import { hybridRetrieveKnowledge } from '../services/ragService.ts';
import { beaconStore } from '../state/beaconStore.ts';
import type { AgentConfig, KnowledgeFolder } from '../types.ts';
import { downloadTextFile, escapeHtml, iconSvg, readFileAsText } from '../utils/dom.ts';

let editingAgentDraft: AgentConfig | null = null;
let studioTestOutput = '';
let studioJsonView = false;

export function setStudioDraftAgent(agent: AgentConfig): void {
  editingAgentDraft = { ...agent, tools: [...agent.tools] };
  studioTestOutput = '';
}

export function renderAgentsPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  const agents = beaconStore.getAllAgents();

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">AI Agents Registry</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">
            10 business starter templates plus your custom Firestore-persisted agents with least-privilege tool scopes.
          </p>
        </div>
        <button id="agents-open-studio" class="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition">
          ${iconSvg('Plus', 'w-4 h-4')} Create Custom Agent
        </button>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        ${agents
          .map(
            (a) => `
          <div class="rounded-2xl border ${
            s.activeAgentId === a.id ? 'border-sky-400/70' : 'border-[var(--beacon-border)]'
          } bg-[var(--beacon-surface)] p-4 flex flex-col justify-between gap-3">
            <div class="space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="text-sm font-semibold flex items-center gap-2">
                    ${escapeHtml(a.name)}
                    ${a.isTemplate ? '<span class="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-medium">Starter</span>' : '<span class="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-400 text-[10px] font-medium">Custom</span>'}
                  </div>
                  <div class="text-[11px] text-[var(--beacon-text-muted)]">${escapeHtml(a.category)} · ${escapeHtml(a.model)}</div>
                </div>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${a.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-500/15 text-slate-400'}">
                  ${a.isActive ? 'Active' : 'Paused'}
                </span>
              </div>
              <p class="text-xs text-[var(--beacon-text-secondary)]">${escapeHtml(a.description)}</p>
              <div class="flex flex-wrap gap-1 pt-1">
                ${a.tools
                  .map(
                    (t) => `<span class="px-2 py-0.5 rounded bg-[var(--beacon-bg-secondary)] border border-[var(--beacon-border)] text-[10px]">${escapeHtml(t)}</span>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="pt-3 border-t border-[var(--beacon-border)] flex items-center gap-2 text-xs">
              <button data-use-agent="${escapeHtml(a.id)}" class="flex-1 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 font-semibold transition">
                Chat with Agent
              </button>
              <button data-edit-agent="${escapeHtml(a.id)}" class="px-3 py-1.5 rounded-lg border border-[var(--beacon-border)] hover:bg-[var(--beacon-surface-elevated)] transition">
                ${a.isTemplate ? 'Clone & Edit' : 'Edit'}
              </button>
              ${
                !a.isTemplate
                  ? `<button data-del-agent="${escapeHtml(a.id)}" class="p-1.5 rounded-lg border border-[var(--beacon-border)] hover:text-red-400 transition" title="Delete custom agent">${iconSvg('Trash2', 'w-3.5 h-3.5')}</button>`
                  : ''
              }
            </div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  container.querySelector('#agents-open-studio')?.addEventListener('click', () => {
    editingAgentDraft = null;
    beaconStore.setNav('agent-studio');
  });

  container.querySelectorAll<HTMLElement>('[data-use-agent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.useAgent;
      if (!id) return;
      beaconStore.setActiveAgent(id);
      beaconStore.setNav('chat');
    });
  });

  container.querySelectorAll<HTMLElement>('[data-edit-agent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = agents.find((a) => a.id === btn.dataset.editAgent);
      if (!found) return;
      setStudioDraftAgent({
        ...found,
        id: found.isTemplate ? '' : found.id,
        name: found.isTemplate ? `${found.name} (Custom)` : found.name,
        isTemplate: false,
      });
      beaconStore.setNav('agent-studio');
    });
  });

  container.querySelectorAll<HTMLElement>('[data-del-agent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delAgent;
      if (id) void beaconStore.removeAgent(id);
    });
  });
}

export function renderAgentStudioPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  const draft: AgentConfig = editingAgentDraft ?? {
    id: '',
    name: 'Operations Strategist',
    category: 'Business Assistant',
    description: 'Analyzes internal KPIs, drafts executive briefs, and coordinates workflows.',
    instructions: 'You are a concise, data-grounded BEACON Operations Strategist. Never fabricate sources.',
    model: 'gemini-4-hydrogen',
    tools: ['search_knowledge', 'search_web', 'generate_report'],
    knowledgeScope: 'all',
    isActive: true,
    version: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  editingAgentDraft = draft;

  const textModels = BEACON_MODELS.filter((m) => m.category === 'text' || m.category === 'reasoning');

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">BEACON Agent Studio</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">
            Visual Builder, AI-assisted schema architect, JSON inspector, and isolated Test Playground.
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button id="studio-toggle-json" class="px-3 py-1.5 rounded-xl border border-[var(--beacon-border)] text-xs font-medium hover:bg-[var(--beacon-surface-elevated)]">
            ${studioJsonView ? 'Visual Builder' : 'JSON Mode'}
          </button>
          <button id="studio-save-btn" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm">
            ${iconSvg('Save', 'w-4 h-4')} Save Agent
          </button>
        </div>
      </div>

      <!-- AI-Assisted Config Generator -->
      <div class="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div class="flex-1">
          <label for="studio-goal-input" class="text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-1.5 mb-1">
            ${iconSvg('Sparkles', 'w-3.5 h-3.5')} AI-Assisted Agent Generator
          </label>
          <input id="studio-goal-input" type="text" placeholder="Describe your business goal (e.g., Audit vendor contracts and flag renewal risks)..." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm focus:outline-none focus:border-violet-400" />
        </div>
        <button id="studio-generate-btn" class="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold shrink-0 self-end">
          Generate Draft Config
        </button>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <!-- Builder / JSON Panel -->
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
          ${
            studioJsonView
              ? `<div class="space-y-2">
                  <div class="text-xs font-semibold uppercase tracking-wider text-[var(--beacon-text-muted)]">Agent JSON Schema</div>
                  <pre class="p-4 rounded-xl bg-[#090d18] border border-[var(--beacon-border)] text-xs font-mono overflow-x-auto text-sky-300">${escapeHtml(JSON.stringify(draft, null, 2))}</pre>
                 </div>`
              : `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium mb-1">Agent Name</label>
                <input id="studio-name" type="text" value="${escapeHtml(draft.name)}" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
              </div>
              <div>
                <label class="block text-xs font-medium mb-1">Category</label>
                <input id="studio-category" type="text" value="${escapeHtml(draft.category)}" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium mb-1">Default Model</label>
                <select id="studio-model" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm">
                  ${textModels
                    .map(
                      (m) =>
                        `<option value="${escapeHtml(m.id)}" ${m.id === draft.model ? 'selected' : ''}>${escapeHtml(m.label)} (${m.tier})</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium mb-1">Knowledge Scope</label>
                <select id="studio-scope" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm">
                  <option value="all" ${draft.knowledgeScope === 'all' ? 'selected' : ''}>All Authorized Folders</option>
                  ${s.folders
                    .map(
                      (f) =>
                        `<option value="${escapeHtml(f.id)}" ${draft.knowledgeScope === f.id ? 'selected' : ''}>Folder: ${escapeHtml(f.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Description</label>
              <input id="studio-desc" type="text" value="${escapeHtml(draft.description)}" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">System Instructions & Boundaries</label>
              <textarea id="studio-instructions" rows="5" class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm font-mono text-xs">${escapeHtml(draft.instructions)}</textarea>
            </div>
            <div>
              <label class="block text-xs font-medium mb-2">Least-Privilege Tool Allowlist</label>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                ${BEACON_TOOL_REGISTRY.map((t) => {
                  const checked = draft.tools.includes(t.id);
                  const badgeCls =
                    t.risk === 'approval-required'
                      ? 'bg-red-500/15 text-red-400'
                      : t.risk === 'external' || t.risk === 'write'
                        ? 'bg-amber-500/15 text-amber-400'
                        : 'bg-emerald-500/15 text-emerald-400';
                  return `
                    <label class="flex items-start gap-2 p-2.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] cursor-pointer text-xs">
                      <input type="checkbox" data-studio-tool="${escapeHtml(t.id)}" ${checked ? 'checked' : ''} class="mt-0.5 accent-sky-400" />
                      <div class="min-w-0">
                        <div class="font-medium flex items-center gap-1.5">
                          <span>${escapeHtml(t.name)}</span>
                          <span class="px-1.5 py-0.2 rounded text-[9px] ${badgeCls}">${t.risk}</span>
                        </div>
                        <div class="text-[11px] text-[var(--beacon-text-muted)]">${escapeHtml(t.description)}</div>
                      </div>
                    </label>`;
                }).join('')}
              </div>
            </div>`
          }
        </div>

        <!-- Test Playground -->
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 flex flex-col gap-3">
          <h2 class="text-sm font-semibold flex items-center gap-2">
            ${iconSvg('Play', 'w-4 h-4 text-emerald-400')} Agent Test Playground
          </h2>
          <p class="text-xs text-[var(--beacon-text-secondary)]">
            Test this draft agent's system prompt and Knowledge Hub grounding before publishing it to the registry.
          </p>
          <textarea id="studio-test-prompt" rows="3" placeholder="Enter a realistic business test prompt..." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm"></textarea>
          <div class="flex justify-end">
            <button id="studio-run-test" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">
              ${iconSvg('Zap', 'w-3.5 h-3.5')} Run Playground Test
            </button>
          </div>
          <div id="studio-test-result" class="flex-1 min-h-48 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3.5 text-xs whitespace-pre-wrap overflow-y-auto font-mono">
            ${studioTestOutput ? escapeHtml(studioTestOutput) : 'Playground output will stream here...'}
          </div>
        </div>
      </div>
    </div>
  `;

  const syncInputsToDraft = () => {
    const nameEl = container.querySelector<HTMLInputElement>('#studio-name');
    const catEl = container.querySelector<HTMLInputElement>('#studio-category');
    const modelEl = container.querySelector<HTMLSelectElement>('#studio-model');
    const scopeEl = container.querySelector<HTMLSelectElement>('#studio-scope');
    const descEl = container.querySelector<HTMLInputElement>('#studio-desc');
    const instEl = container.querySelector<HTMLTextAreaElement>('#studio-instructions');
    if (nameEl) draft.name = nameEl.value;
    if (catEl) draft.category = catEl.value;
    if (modelEl) draft.model = modelEl.value;
    if (scopeEl) draft.knowledgeScope = scopeEl.value;
    if (descEl) draft.description = descEl.value;
    if (instEl) draft.instructions = instEl.value;
  };

  container.querySelectorAll<HTMLInputElement>('[data-studio-tool]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const toolId = cb.dataset.studioTool!;
      if (cb.checked && !draft.tools.includes(toolId)) draft.tools.push(toolId);
      else if (!cb.checked) draft.tools = draft.tools.filter((t) => t !== toolId);
    });
  });

  container.querySelector('#studio-toggle-json')?.addEventListener('click', () => {
    syncInputsToDraft();
    studioJsonView = !studioJsonView;
    renderAgentStudioPanel(container);
  });

  container.querySelector('#studio-save-btn')?.addEventListener('click', async () => {
    syncInputsToDraft();
    if (!draft.name.trim()) {
      beaconStore.pushToast('Agent name is required.', 'warning');
      return;
    }
    await beaconStore.saveCustomAgent(draft);
    beaconStore.setNav('agents');
  });

  const runGenerate = async () => {
    const goal = container.querySelector<HTMLInputElement>('#studio-goal-input')?.value.trim();
    if (!goal) return;
    const btn = container.querySelector<HTMLButtonElement>('#studio-generate-btn');
    if (btn) btn.disabled = true;
    try {
      const generated = await generateAgentConfig(goal);
      editingAgentDraft = {
        ...draft,
        name: generated.name,
        category: generated.category,
        description: generated.description,
        instructions: generated.instructions,
        tools: generated.recommendedTools,
      };
      beaconStore.pushToast('AI draft configuration generated.', 'success');
      renderAgentStudioPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Generation failed', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  container.querySelector('#studio-generate-btn')?.addEventListener('click', () => void runGenerate());
  container.querySelector<HTMLInputElement>('#studio-goal-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runGenerate();
    }
  });

  container.querySelector('#studio-run-test')?.addEventListener('click', async () => {
    syncInputsToDraft();
    const prompt = container.querySelector<HTMLTextAreaElement>('#studio-test-prompt')?.value.trim();
    if (!prompt) return;
    studioTestOutput = 'Streaming test response...\n\n';
    const outEl = container.querySelector<HTMLElement>('#studio-test-result');
    if (outEl) outEl.textContent = studioTestOutput;
    let accumulated = '';
    try {
      await streamChatCompletion({
        model: draft.model || 'gemini-4-hydrogen',
        systemInstruction: `${draft.instructions}\nAllowed Tools: ${draft.tools.join(', ')}`,
        messages: [{ role: 'user', content: prompt }],
        onDelta: (delta) => {
          accumulated += delta;
          studioTestOutput = accumulated;
          if (outEl) outEl.textContent = accumulated;
        },
      });
    } catch (err) {
      studioTestOutput = `Error: ${err instanceof Error ? err.message : String(err)}`;
      if (outEl) outEl.textContent = studioTestOutput;
    }
  });
}

let activeFolderFilter = 'all';
let ragSearchQuery = '';
let ragSearchResultsText = '';

beaconStore.onSignOut(() => {
  editingAgentDraft = null;
  studioTestOutput = '';
  activeFolderFilter = 'all';
  ragSearchQuery = '';
  ragSearchResultsText = '';
});

export function renderKnowledgePanel(container: HTMLElement): void {
  const s = beaconStore.state;
  const docs =
    activeFolderFilter === 'all'
      ? s.knowledgeDocs
      : s.knowledgeDocs.filter((d) => d.folderId === activeFolderFilter);

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">Knowledge Hub (Hybrid RAG)</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">
            Organize documents into folders, chunk &amp; embed with <span class="font-mono text-xs text-sky-400">gemini-embedding-2</span>, and test semantic + keyword retrieval.
          </p>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-4 gap-5">
        <!-- Folders Sidebar -->
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-3">
          <div class="text-xs font-semibold uppercase tracking-wider text-[var(--beacon-text-muted)]">Folders</div>
          <div class="space-y-1">
            <button data-folder="all" class="w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between ${
              activeFolderFilter === 'all' ? 'bg-sky-500/15 text-sky-400' : 'hover:bg-[var(--beacon-surface-elevated)]'
            }">
              <span>All Documents</span><span>${s.knowledgeDocs.length}</span>
            </button>
            ${s.folders
              .map((f: KnowledgeFolder) => {
                const count = s.knowledgeDocs.filter((d) => d.folderId === f.id).length;
                return `
                <button data-folder="${escapeHtml(f.id)}" class="w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between ${
                  activeFolderFilter === f.id ? 'bg-sky-500/15 text-sky-400' : 'hover:bg-[var(--beacon-surface-elevated)]'
                }">
                  <span class="truncate">${escapeHtml(f.name)}</span><span>${count}</span>
                </button>`;
              })
              .join('')}
          </div>

          <div class="pt-3 border-t border-[var(--beacon-border)] space-y-2">
            <input id="new-folder-name" type="text" placeholder="New folder name..." class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
            <button id="create-folder-btn" class="w-full px-3 py-1.5 rounded-lg border border-[var(--beacon-border)] hover:border-sky-400/50 text-xs font-medium">
              + Create Folder
            </button>
          </div>
        </div>

        <!-- Main Knowledge Operations -->
        <div class="lg:col-span-3 space-y-5">
          <!-- Upload & Paste Ingestion -->
          <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">Ingest Business Knowledge</h2>
              <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer">
                ${iconSvg('UploadCloud', 'w-3.5 h-3.5')} Upload File (.txt, .md, .csv, .json, .html)
                <input id="kb-file-upload" type="file" accept=".txt,.md,.csv,.json,.html" class="hidden" />
              </label>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input id="kb-title" type="text" placeholder="Document title..." class="sm:col-span-2 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
              <select id="kb-folder-select" class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
                ${s.folders
                  .map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`)
                  .join('')}
              </select>
            </div>
            <textarea id="kb-content" rows="3" placeholder="Paste policy, SOP, notes, or JSON data to chunk & embed for RAG retrieval..." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs"></textarea>
            <div class="flex justify-end">
              <button id="kb-ingest-btn" class="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">
                Chunk &amp; Index into Knowledge Hub
              </button>
            </div>
          </div>

          <!-- Hybrid RAG Retrieval Test -->
          <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-3">
            <h2 class="text-sm font-semibold flex items-center gap-2">${iconSvg('Search', 'w-4 h-4 text-sky-400')} Hybrid RAG Search</h2>
            <div class="flex gap-2">
              <input id="kb-search-input" type="text" value="${escapeHtml(ragSearchQuery)}" placeholder="Search indexed chunks semantically & by keyword..." class="flex-1 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
              <button id="kb-search-btn" class="px-4 py-2 rounded-xl border border-[var(--beacon-border)] hover:border-sky-400/50 text-xs font-semibold">Search</button>
            </div>
            ${
              ragSearchResultsText
                ? `<div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs whitespace-pre-wrap">${escapeHtml(ragSearchResultsText)}</div>`
                : ''
            }
          </div>

          <!-- Documents List -->
          <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-3">
            <h2 class="text-sm font-semibold">Indexed Documents (${docs.length})</h2>
            ${
              docs.length === 0
                ? `<div class="text-xs text-[var(--beacon-text-muted)] py-6 text-center">No documents in this folder yet.</div>`
                : `<div class="space-y-2.5">
                    ${docs
                      .map(
                        (d) => `
                      <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div class="min-w-0">
                          <div class="text-xs font-semibold truncate">${escapeHtml(d.title)}</div>
                          <div class="text-[11px] text-[var(--beacon-text-muted)]">
                            Source: ${escapeHtml(d.sourceType)} · Chunks: ${d.chunkCount} · License: ${escapeHtml(d.license)}
                          </div>
                          <div class="text-xs text-[var(--beacon-text-secondary)] mt-1 line-clamp-2">${escapeHtml(d.summary)}</div>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                          <button data-export-doc="${escapeHtml(d.id)}" class="px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] text-[11px] hover:bg-[var(--beacon-surface-elevated)]">Export</button>
                          <button data-del-doc="${escapeHtml(d.id)}" class="px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] text-[11px] hover:text-red-400">Delete</button>
                        </div>
                      </div>`
                      )
                      .join('')}
                   </div>`
            }
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLElement>('[data-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFolderFilter = btn.dataset.folder || 'all';
      renderKnowledgePanel(container);
    });
  });

  const createFolder = () => {
    const name = container.querySelector<HTMLInputElement>('#new-folder-name')?.value.trim();
    if (!name) return;
    void beaconStore.createKnowledgeFolder(name, 'workspace', 'User-created workspace folder');
  };

  container.querySelector('#create-folder-btn')?.addEventListener('click', createFolder);
  container.querySelector<HTMLInputElement>('#new-folder-name')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      createFolder();
    }
  });

  container.querySelector<HTMLInputElement>('#kb-file-upload')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const text = await readFileAsText(file);
    const folderId = container.querySelector<HTMLSelectElement>('#kb-folder-select')?.value;
    await beaconStore.ingestKnowledgeDocument({
      title: file.name,
      content: text,
      folderId,
      sourceType: 'upload',
      mimeType: file.type || 'text/plain',
      license: 'Internal',
    });
  });

  container.querySelector('#kb-ingest-btn')?.addEventListener('click', async () => {
    const title = container.querySelector<HTMLInputElement>('#kb-title')?.value.trim() || 'Untitled Document';
    const content = container.querySelector<HTMLTextAreaElement>('#kb-content')?.value.trim() || '';
    const folderId = container.querySelector<HTMLSelectElement>('#kb-folder-select')?.value;
    if (!content) {
      beaconStore.pushToast('Please paste document text or upload a file.', 'warning');
      return;
    }
    await beaconStore.ingestKnowledgeDocument({
      title,
      content,
      folderId,
      sourceType: 'upload',
      license: 'Internal',
    });
  });

  const runRagSearch = async () => {
    const q = container.querySelector<HTMLInputElement>('#kb-search-input')?.value.trim() || '';
    ragSearchQuery = q;
    if (!q) return;
    const hits = await hybridRetrieveKnowledge(q, beaconStore.state.knowledgeDocs, beaconStore.state.chunksByDoc, 5);
    ragSearchResultsText =
      hits.length === 0
        ? 'No matching chunks found in Knowledge Hub.'
        : hits
            .map(
              (h, idx) =>
                `#${idx + 1} [${h.doc.title}] (${h.mode}, score ${(h.score * 100).toFixed(0)}%)\n${h.snippet}`
            )
            .join('\n\n---\n\n');
    renderKnowledgePanel(container);
  };

  container.querySelector('#kb-search-btn')?.addEventListener('click', () => void runRagSearch());
  container.querySelector<HTMLInputElement>('#kb-search-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runRagSearch();
    }
  });

  container.querySelectorAll<HTMLElement>('[data-export-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = beaconStore.state.knowledgeDocs.find((d) => d.id === btn.dataset.exportDoc);
      if (doc) downloadTextFile(`${doc.title.replace(/\s+/g, '_')}.txt`, doc.content);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-del-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delDoc;
      if (id) void beaconStore.removeKnowledgeDoc(id);
    });
  });
}
