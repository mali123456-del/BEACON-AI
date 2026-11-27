import { BEACON_MODELS } from '../constants.ts';
import { synthesizeSpeech } from '../services/geminiClient.ts';
import { beaconStore } from '../state/beaconStore.ts';
import {
  downloadTextFile,
  escapeHtml,
  formatRelativeTime,
  iconSvg,
  readFileAsBase64,
  readFileAsText,
  renderMarkdownSafe,
  sanitizeUrl,
} from '../utils/dom.ts';

export function renderOverviewPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  const agents = beaconStore.getAllAgents();
  const activeAgentsCount = agents.filter((a) => a.isActive).length;
  const recentAudit = s.auditLogs.slice(0, 8);
  const recentDocs = s.knowledgeDocs.slice(0, 4);

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-6">
      <div class="rounded-2xl border border-[var(--beacon-border)] bg-gradient-to-br from-[var(--beacon-surface)] to-[var(--beacon-bg-secondary)] p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div class="space-y-1.5">
          <div class="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
            ${iconSvg('Sparkles', 'w-3.5 h-3.5')} BEACON Command Overview
          </div>
          <h1 class="text-2xl font-bold tracking-tight">Your Business. Intelligently Connected.</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)] max-w-2xl">
            Unified AI conversation, least-privilege agent orchestration, hybrid RAG knowledge, controlled web research, and Google Workspace execution.
          </p>
        </div>
        <div class="flex flex-wrap gap-2.5">
          <button data-nav="chat" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition">
            ${iconSvg('MessageSquare', 'w-4 h-4')} Start Chat
          </button>
          <button data-nav="research" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-surface-elevated)] hover:border-sky-400/50 text-sm font-medium transition">
            ${iconSvg('Globe', 'w-4 h-4')} Run Research
          </button>
          <button data-nav="agent-studio" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-surface-elevated)] hover:border-violet-400/50 text-sm font-medium transition">
            ${iconSvg('Wrench', 'w-4 h-4')} Build Agent
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        ${[
          { label: 'Active Agents', val: String(activeAgentsCount), sub: `${s.customAgents.length} custom saved`, icon: 'Bot', color: 'text-sky-400', nav: 'agents' },
          { label: 'Knowledge Docs', val: String(s.knowledgeDocs.length), sub: `${s.folders.length} workspace folders`, icon: 'BookOpen', color: 'text-violet-400', nav: 'knowledge' },
          { label: 'Tasks & Workflows', val: String(s.tasks.length), sub: `${s.tasks.filter((t) => t.status === 'pending_approval').length} awaiting approval`, icon: 'Workflow', color: 'text-emerald-400', nav: 'tasks' },
          { label: 'Projects & Crawls', val: `${s.projects.length} / ${s.crawlJobs.length}`, sub: s.user ? 'Cloud synced' : 'Local session', icon: 'FolderKanban', color: 'text-amber-400', nav: 'projects' },
        ]
          .map(
            (card) => `
          <button data-nav="${card.nav}" class="text-left rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 hover:border-sky-400/50 transition group">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-[var(--beacon-text-secondary)]">${card.label}</span>
              <span class="${card.color} group-hover:scale-110 transition">${iconSvg(card.icon as never, 'w-4 h-4')}</span>
            </div>
            <div class="mt-2 text-2xl font-bold tracking-tight">${card.val}</div>
            <div class="mt-1 text-xs text-[var(--beacon-text-muted)]">${escapeHtml(card.sub)}</div>
          </button>`
          )
          .join('')}
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div class="lg:col-span-2 rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="text-base font-semibold flex items-center gap-2">
              ${iconSvg('Zap', 'w-4 h-4 text-sky-400')} Quick Workspace Launchers
            </h2>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${[
              { nav: 'knowledge', title: 'Upload & Index Documents', desc: 'Chunk files & embed with Gemini Embedding 2 for RAG.', icon: 'UploadCloud' },
              { nav: 'crawler', title: 'Controlled Web Crawler', desc: 'SSRF-safe fetch with robots.txt check & domain scoping.', icon: 'Radar' },
              { nav: 'datasets', title: 'Public Dataset Hub', desc: 'Inspect GitHub, Hugging Face, and World Bank licenses.', icon: 'Database' },
              { nav: 'integrations', title: 'Google Drive & Gmail', desc: 'Authorized workspace files & guarded email drafting.', icon: 'Mail' },
              { nav: 'media-studio', title: 'Media & Live Voice Studio', desc: 'TTS, Mic Transcribe, Gemini 3.8 Live PCM & Media.', icon: 'Mic' },
              { nav: 'tasks', title: 'Approval Workflows', desc: 'Run multi-step agent pipelines with human sign-off.', icon: 'CheckCircle2' },
            ]
              .map(
                (item) => `
              <button data-nav="${item.nav}" class="flex items-start gap-3 p-3.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] hover:border-sky-400/50 text-left transition">
                <div class="p-2 rounded-lg bg-sky-500/10 text-sky-400 shrink-0">${iconSvg(item.icon as never, 'w-4 h-4')}</div>
                <div>
                  <div class="text-sm font-semibold">${item.title}</div>
                  <div class="text-xs text-[var(--beacon-text-secondary)] mt-0.5">${item.desc}</div>
                </div>
              </button>`
              )
              .join('')}
          </div>

          <div class="pt-2 border-t border-[var(--beacon-border)]">
            <div class="flex items-center justify-between mb-2">
              <span class="text-xs font-semibold uppercase tracking-wider text-[var(--beacon-text-muted)]">Recently Indexed Knowledge</span>
              <button data-nav="knowledge" class="text-xs text-sky-400 hover:underline">Manage all</button>
            </div>
            ${
              recentDocs.length === 0
                ? `<div class="text-xs text-[var(--beacon-text-muted)] py-3">No documents indexed yet. Upload files, crawl a URL, or import a dataset to ground BEACON responses.</div>`
                : `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    ${recentDocs
                      .map(
                        (d) => `
                      <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3">
                        <div class="text-xs font-semibold truncate">${escapeHtml(d.title)}</div>
                        <div class="text-[11px] text-[var(--beacon-text-muted)] mt-0.5">${escapeHtml(d.sourceType)} · ${d.chunkCount} chunks</div>
                      </div>`
                      )
                      .join('')}
                   </div>`
            }
          </div>
        </div>

        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 flex flex-col">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-base font-semibold flex items-center gap-2">
              ${iconSvg('Activity', 'w-4 h-4 text-emerald-400')} Recent Activity
            </h2>
            <button data-nav="analytics" class="text-xs text-sky-400 hover:underline">Audit Log</button>
          </div>
          <div class="space-y-2.5 flex-1 overflow-y-auto max-h-80 pr-1">
            ${
              recentAudit.length === 0
                ? `<div class="text-xs text-[var(--beacon-text-muted)] py-6 text-center">Actions across Chat, Knowledge, Crawler, and Integrations appear here.</div>`
                : recentAudit
                    .map(
                      (log) => `
                    <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs">
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-semibold text-[var(--beacon-text)]">${escapeHtml(log.module)}</span>
                        <span class="text-[10px] text-[var(--beacon-text-muted)]">${formatRelativeTime(log.createdAt)}</span>
                      </div>
                      <div class="mt-1 text-[var(--beacon-text-secondary)] line-clamp-2">${escapeHtml(log.summary)}</div>
                    </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLElement>('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.nav as never;
      if (target) beaconStore.setNav(target);
    });
  });
}

let chatSearchQuery = '';
let chatUseSearch = true;
let chatUseRag = true;
let chatHighThinking = false;
let chatAttachment: { data: string; mimeType: string; name: string } | null = null;
let chatAudioPlayer: HTMLAudioElement | null = null;

beaconStore.onSignOut(() => {
  chatSearchQuery = '';
  chatAttachment = null;
  chatAudioPlayer?.pause();
  chatAudioPlayer = null;
});

function renderConversationListHtml(
  conversations: typeof beaconStore.state.conversations,
  activeConvId: string | undefined
): string {
  const filteredConvs = conversations
    .filter((c) => !c.archived)
    .filter((c) => !chatSearchQuery || c.title.toLowerCase().includes(chatSearchQuery.toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);

  if (filteredConvs.length === 0) {
    return `<div class="px-2.5 py-4 text-center text-xs text-[var(--beacon-text-muted)]">No matching conversations.</div>`;
  }

  return filteredConvs
    .map(
      (c) => `
    <div class="group flex items-center gap-1.5 rounded-xl px-2.5 py-2 border transition cursor-pointer ${
      c.id === activeConvId
        ? 'border-sky-400/60 bg-sky-500/10'
        : 'border-transparent hover:bg-[var(--beacon-surface-elevated)]'
    }" data-select-conv="${escapeHtml(c.id)}">
      <div class="flex-1 min-w-0">
        <div class="text-xs font-medium truncate flex items-center gap-1">
          ${c.pinned ? `<span class="text-amber-500 dark:text-amber-400">${iconSvg('Pin', 'w-3 h-3')}</span>` : ''}
          <span class="truncate">${escapeHtml(c.title)}</span>
        </div>
        <div class="text-[10px] text-[var(--beacon-text-muted)]">${escapeHtml(c.model)}</div>
      </div>
      <button data-pin-conv="${escapeHtml(c.id)}" aria-label="Pin conversation" title="Pin" class="opacity-60 hover:opacity-100 p-1 rounded">${iconSvg('Pin', 'w-3 h-3')}</button>
      <button data-del-conv="${escapeHtml(c.id)}" aria-label="Delete conversation" title="Delete" class="opacity-60 hover:text-red-500 hover:opacity-100 p-1 rounded">${iconSvg('Trash2', 'w-3 h-3')}</button>
    </div>`
    )
    .join('');
}

export function renderChatPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  const agents = beaconStore.getAllAgents();
  const activeConv =
    s.conversations.find((c) => c.id === s.activeConversationId) ?? s.conversations[0];
  const messages = activeConv ? s.messagesByConv.get(activeConv.id) ?? [] : [];
  const chatModels = BEACON_MODELS.filter((m) => m.category === 'text' || m.category === 'reasoning');

  container.innerHTML = `
    <div class="h-full flex flex-col lg:flex-row gap-4 min-h-0">
      <!-- Conversation Sidebar -->
      <aside class="w-full lg:w-72 shrink-0 rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-3 flex flex-col gap-3 max-h-60 lg:max-h-full">
        <div class="flex items-center gap-2">
          <button id="chat-new-btn" class="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition">
            ${iconSvg('Plus', 'w-4 h-4')} New Conversation
          </button>
        </div>
        <div class="relative">
          <input id="chat-filter-input" type="text" aria-label="Filter conversations" value="${escapeHtml(chatSearchQuery)}" placeholder="Filter chats..." class="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs focus:outline-none focus:border-sky-400" />
          <span class="absolute left-2.5 top-2 text-[var(--beacon-text-muted)]">${iconSvg('Search', 'w-3.5 h-3.5')}</span>
        </div>
        <div id="chat-conv-list" class="flex-1 overflow-y-auto space-y-1.5 pr-1">
          ${renderConversationListHtml(s.conversations, activeConv?.id)}
        </div>
      </aside>

      <!-- Main Chat Area -->
      <section class="flex-1 min-w-0 rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] flex flex-col min-h-0">
        <!-- Toolbar -->
        <div class="p-3.5 border-b border-[var(--beacon-border)] flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <select id="chat-agent-select" class="px-2.5 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs font-medium">
              ${agents
                .map(
                  (a) =>
                    `<option value="${escapeHtml(a.id)}" ${a.id === s.activeAgentId ? 'selected' : ''}>Agent: ${escapeHtml(a.name)}</option>`
                )
                .join('')}
            </select>
            <select id="chat-model-select" class="px-2.5 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs font-medium">
              ${chatModels
                .map(
                  (m) =>
                    `<option value="${escapeHtml(m.id)}" ${m.id === (activeConv?.model || s.defaultModel) ? 'selected' : ''}>${escapeHtml(m.label)} ${m.tier === 'paid' ? '(Paid Tier)' : '(Standard)'}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="flex flex-wrap items-center gap-2 text-xs">
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] cursor-pointer">
              <input id="toggle-search" type="checkbox" ${chatUseSearch ? 'checked' : ''} class="accent-sky-400" />
              <span>Web Search</span>
            </label>
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] cursor-pointer">
              <input id="toggle-rag" type="checkbox" ${chatUseRag ? 'checked' : ''} class="accent-violet-400" />
              <span>RAG (${s.knowledgeDocs.length})</span>
            </label>
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] cursor-pointer" title="Enables ThinkingLevel.HIGH deep reasoning (supports Gemini 4 Hydrogen &amp; Carbon)">
              <input id="toggle-thinking" type="checkbox" ${chatHighThinking ? 'checked' : ''} class="accent-amber-400" />
              <span>High Thinking</span>
            </label>
            <button id="chat-export-md" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] hover:bg-[var(--beacon-surface-elevated)]" title="Export conversation as Markdown">
              ${iconSvg('Download', 'w-3.5 h-3.5')} .md
            </button>
          </div>
        </div>

        <!-- Messages -->
        <div id="chat-messages-scroll" class="flex-1 overflow-y-auto p-4 space-y-4">
          ${messages
            .map((m) => {
              const isUser = m.role === 'user';
              return `
                <div class="flex ${isUser ? 'justify-end' : 'justify-start'}">
                  <div class="max-w-3xl w-full sm:w-auto rounded-2xl px-4 py-3 border ${
                    isUser
                      ? 'bg-sky-500/15 border-sky-400/40'
                      : 'bg-[var(--beacon-bg-secondary)] border-[var(--beacon-border)]'
                  }">
                    <div class="flex items-center justify-between gap-4 mb-1.5 text-[11px] text-[var(--beacon-text-muted)]">
                      <span class="font-semibold uppercase tracking-wider ${isUser ? 'text-sky-400' : 'text-violet-400'}">
                        ${isUser ? 'You' : `BEACON · ${escapeHtml(m.model)}`}
                      </span>
                      <div class="flex items-center gap-2">
                        ${
                          !isUser && m.content
                            ? `<button data-tts-msg="${escapeHtml(m.id)}" aria-label="Read aloud via Gemini TTS" title="Read aloud via Gemini TTS" class="hover:text-sky-600 dark:hover:text-sky-400">${iconSvg('Volume2', 'w-3.5 h-3.5')}</button>
                               <button data-copy-msg="${escapeHtml(m.id)}" aria-label="Copy message" title="Copy" class="hover:text-sky-600 dark:hover:text-sky-400">${iconSvg('Copy', 'w-3.5 h-3.5')}</button>`
                            : ''
                        }
                      </div>
                    </div>
                    <div class="beacon-prose text-sm break-words">
                      ${m.content ? renderMarkdownSafe(m.content) : '<span class="text-xs italic text-[var(--beacon-text-muted)]">Thinking & streaming response...</span>'}
                    </div>
                    ${
                      m.citations && m.citations.length > 0
                        ? `<div class="mt-3 pt-2 border-t border-[var(--beacon-border)] flex flex-wrap gap-1.5">
                            ${m.citations
                              .map((c) =>
                                c.url
                                  ? `<a href="${escapeHtml(sanitizeUrl(c.url))}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--beacon-surface)] border border-[var(--beacon-border)] text-[11px] text-sky-700 dark:text-sky-400 hover:border-sky-400">
                                      ${iconSvg(c.sourceType === 'knowledge' ? 'BookOpen' : 'ExternalLink', 'w-3 h-3')} ${escapeHtml(c.title)}
                                    </a>`
                                  : `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--beacon-surface)] border border-[var(--beacon-border)] text-[11px] text-violet-700 dark:text-violet-300">
                                      ${iconSvg('BookOpen', 'w-3 h-3')} ${escapeHtml(c.title)}
                                    </span>`
                              )
                              .join('')}
                           </div>`
                        : ''
                    }
                  </div>
                </div>`;
            })
            .join('')}
        </div>

        <!-- Composer -->
        <div class="p-3.5 border-t border-[var(--beacon-border)] space-y-2">
          ${
            chatAttachment
              ? `<div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-400/30 text-xs">
                  ${iconSvg('Paperclip', 'w-3.5 h-3.5 text-sky-400')}
                  <span>${escapeHtml(chatAttachment.name)}</span>
                  <button id="chat-clear-attach" class="text-red-400 hover:underline">Remove</button>
                 </div>`
              : ''
          }
          <div class="flex items-end gap-2">
            <label class="p-2.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] hover:border-sky-400/50 cursor-pointer shrink-0" title="Attach image, PDF, or text file">
              ${iconSvg('Paperclip', 'w-4 h-4')}
              <input id="chat-attach-input" type="file" class="hidden" accept="image/*,.txt,.md,.csv,.json,.pdf" />
            </label>
            <textarea id="chat-prompt-input" rows="2" placeholder="Ask BEACON to analyze, research, draft, or query your Knowledge Hub..." class="flex-1 resize-none rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] px-3.5 py-2.5 text-sm focus:outline-none focus:border-sky-400"></textarea>
            <button id="chat-send-btn" ${s.isStreaming ? 'disabled' : ''} class="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm inline-flex items-center gap-1.5 shrink-0 transition">
              ${iconSvg('Send', 'w-4 h-4')} ${s.isStreaming ? 'Streaming...' : 'Send'}
            </button>
          </div>
        </div>
      </section>
    </div>
  `;

  const scrollEl = container.querySelector<HTMLElement>('#chat-messages-scroll');
  if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;

  container.querySelector('#chat-new-btn')?.addEventListener('click', () => {
    void beaconStore.createConversation('New Conversation');
  });

  const filterInput = container.querySelector<HTMLInputElement>('#chat-filter-input');
  const convListEl = container.querySelector<HTMLElement>('#chat-conv-list');
  filterInput?.addEventListener('input', () => {
    chatSearchQuery = filterInput.value;
    if (convListEl) {
      convListEl.innerHTML = renderConversationListHtml(beaconStore.state.conversations, activeConv?.id);
    }
  });

  convListEl?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const pinBtn = target.closest<HTMLElement>('[data-pin-conv]');
    if (pinBtn?.dataset.pinConv) {
      void beaconStore.togglePinConversation(pinBtn.dataset.pinConv);
      return;
    }
    const delBtn = target.closest<HTMLElement>('[data-del-conv]');
    if (delBtn?.dataset.delConv) {
      void beaconStore.deleteConversation(delBtn.dataset.delConv);
      return;
    }
    const row = target.closest<HTMLElement>('[data-select-conv]');
    if (row?.dataset.selectConv) {
      void beaconStore.selectConversation(row.dataset.selectConv);
    }
  });

  container.querySelector<HTMLSelectElement>('#chat-agent-select')?.addEventListener('change', (e) => {
    beaconStore.setActiveAgent((e.target as HTMLSelectElement).value);
    beaconStore.pushToast(`Switched agent to ${beaconStore.getActiveAgent().name}`, 'info');
  });

  container.querySelector<HTMLSelectElement>('#chat-model-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (activeConv) activeConv.model = val;
    beaconStore.setDefaultModel(val);
  });

  container.querySelector<HTMLInputElement>('#toggle-search')?.addEventListener('change', (e) => {
    chatUseSearch = (e.target as HTMLInputElement).checked;
  });
  container.querySelector<HTMLInputElement>('#toggle-rag')?.addEventListener('change', (e) => {
    chatUseRag = (e.target as HTMLInputElement).checked;
  });
  container.querySelector<HTMLInputElement>('#toggle-thinking')?.addEventListener('change', (e) => {
    chatHighThinking = (e.target as HTMLInputElement).checked;
  });

  container.querySelector('#chat-export-md')?.addEventListener('click', () => {
    const md = messages
      .map((m) => `### ${m.role.toUpperCase()} (${m.model})\n\n${m.content}\n`)
      .join('\n---\n\n');
    downloadTextFile(`${(activeConv?.title || 'beacon-chat').replace(/\s+/g, '_')}.md`, md, 'text/markdown');
  });

  container.querySelectorAll<HTMLElement>('[data-copy-msg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const msg = messages.find((m) => m.id === btn.dataset.copyMsg);
      if (msg) {
        void navigator.clipboard.writeText(msg.content);
        beaconStore.pushToast('Copied response to clipboard.', 'success');
      }
    });
  });

  container.querySelectorAll<HTMLElement>('[data-tts-msg]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const msg = messages.find((m) => m.id === btn.dataset.ttsMsg);
      if (!msg) return;
      try {
        const { audioDataUrl } = await synthesizeSpeech({ text: msg.content.slice(0, 1500) });
        chatAudioPlayer?.pause();
        chatAudioPlayer = new Audio(audioDataUrl);
        await chatAudioPlayer.play();
      } catch (err) {
        beaconStore.pushToast(err instanceof Error ? err.message : 'TTS failed', 'error');
      }
    });
  });

  container.querySelector<HTMLInputElement>('#chat-attach-input')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.type.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(file.name)) {
      const txt = await readFileAsText(file);
      const input = container.querySelector<HTMLTextAreaElement>('#chat-prompt-input');
      if (input) input.value = `${input.value}\n\n[File: ${file.name}]\n${txt.slice(0, 6000)}`.trim();
    } else {
      const { base64, mimeType } = await readFileAsBase64(file);
      chatAttachment = { data: base64, mimeType, name: file.name };
      renderChatPanel(container);
    }
  });

  container.querySelector('#chat-clear-attach')?.addEventListener('click', () => {
    chatAttachment = null;
    renderChatPanel(container);
  });

  const submit = () => {
    const promptEl = container.querySelector<HTMLTextAreaElement>('#chat-prompt-input');
    const prompt = promptEl?.value.trim() || '';
    if (!prompt) return;
    const attach = chatAttachment;
    chatAttachment = null;
    if (promptEl) promptEl.value = '';
    void beaconStore.sendChatMessage({
      prompt,
      model: activeConv?.model || s.defaultModel,
      useSearch: chatUseSearch,
      useRag: chatUseRag,
      highThinking: chatHighThinking,
      attachment: attach,
    });
  };

  container.querySelector('#chat-send-btn')?.addEventListener('click', submit);
  container.querySelector<HTMLTextAreaElement>('#chat-prompt-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  });
}
