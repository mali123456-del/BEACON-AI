import {
  renderAgentStudioPanel,
  renderAgentsPanel,
  renderKnowledgePanel,
} from '../panels/agentsKnowledgePanels.ts';
import {
  renderCrawlerPanel,
  renderDatasetsPanel,
  renderResearchPanel,
} from '../panels/crawlerDatasetResearchPanels.ts';
import { renderChatPanel, renderOverviewPanel } from '../panels/overviewChatPanels.ts';
import {
  renderAnalyticsPanel,
  renderApiDocsPanel,
  renderIntegrationsPanel,
  renderModelsPanel,
  renderProjectsPanel,
  renderSettingsPanel,
  renderTasksPanel,
  renderMediaStudioPanel,
} from '../panels/workspaceIntegrationsMediaPanels.ts';
import { beaconStore } from '../state/beaconStore.ts';
import type { NavSectionId } from '../types.ts';
import { escapeHtml, iconSvg, type IconName } from '../utils/dom.ts';

interface NavGroup {
  label: string;
  items: Array<{ id: NavSectionId; label: string; icon: IconName }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: 'LayoutDashboard' },
      { id: 'chat', label: 'BEACON Chat', icon: 'MessageSquare' },
      { id: 'projects', label: 'Projects', icon: 'FolderKanban' },
      { id: 'tasks', label: 'Tasks & Workflows', icon: 'Workflow' },
    ],
  },
  {
    label: 'Agents & Knowledge',
    items: [
      { id: 'agents', label: 'AI Agents', icon: 'Bot' },
      { id: 'agent-studio', label: 'Agent Studio', icon: 'Wrench' },
      { id: 'knowledge', label: 'Knowledge Hub', icon: 'BookOpen' },
      { id: 'research', label: 'Research', icon: 'Globe' },
    ],
  },
  {
    label: 'Ingestion & Studio',
    items: [
      { id: 'crawler', label: 'Web Crawler', icon: 'Radar' },
      { id: 'datasets', label: 'Dataset Hub', icon: 'Database' },
      { id: 'media-studio', label: 'Media & Voice', icon: 'Mic' },
      { id: 'integrations', label: 'Drive & Gmail', icon: 'Mail' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { id: 'models', label: 'Models & Providers', icon: 'Cpu' },
      { id: 'api-docs', label: 'API Docs', icon: 'CodeXml' },
      { id: 'analytics', label: 'Analytics & Logs', icon: 'Activity' },
      { id: 'settings', label: 'Settings', icon: 'Settings' },
    ],
  },
];

export class BeaconShell {
  private root: HTMLElement;
  private mobileMenuOpen = false;
  private commandFilter = '';
  private lastSignature = '';

  constructor(root: HTMLElement) {
    this.root = root;
    window.addEventListener('keydown', this.onKeyDown);
    beaconStore.subscribe(() => this.render());
    this.render();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      beaconStore.toggleCommandPalette();
    } else if (e.key === 'Escape' && beaconStore.state.commandPaletteOpen) {
      beaconStore.toggleCommandPalette(false);
    }
  };

  private render(): void {
    const s = beaconStore.state;
    this.root.classList.toggle('beacon-active', s.uiMode === 'workspace');

    if (s.uiMode === 'spatial') {
      this.renderSpatialHud();
      return;
    }

    // Preserve active input state across live updates
    const activeEl = document.activeElement as (HTMLInputElement | HTMLTextAreaElement) | null;
    const activeId = activeEl?.id || '';
    const activeVal = activeEl && 'value' in activeEl ? activeEl.value : undefined;
    const selStart = activeEl && 'selectionStart' in activeEl ? activeEl.selectionStart : null;
    const selEnd = activeEl && 'selectionEnd' in activeEl ? activeEl.selectionEnd : null;

    const sig = [
      s.activeNav,
      s.uiMode,
      s.sidebarCollapsed,
      s.inspectorOpen,
      s.commandPaletteOpen,
      s.theme,
      s.defaultModel,
      s.user?.uid || '',
      s.hasWorkspaceToken,
      s.firestoreReady,
      s.geminiConfigured,
      s.activeAgentId,
      s.activeProjectId,
      s.syncError || '',
      s.activeConversationId,
      s.isStreaming,
      s.conversations.length,
      s.knowledgeDocs.length,
      s.projects.length,
      s.tasks.length,
      s.customAgents.length,
      s.crawlJobs.length,
      s.auditLogs.length,
      (s.messagesByConv.get(s.activeConversationId) || []).map((m) => m.content.length).join(','),
      this.mobileMenuOpen,
    ].join('|');

    // Always refresh toasts container even if main content signature unchanged
    if (sig === this.lastSignature && this.root.querySelector('#beacon-main')) {
      this.renderToastsOnly();
      return;
    }
    this.lastSignature = sig;

    const activeAgent = beaconStore.getActiveAgent();

    this.root.innerHTML = `
      <div class="h-full w-full flex bg-[var(--beacon-bg)] text-[var(--beacon-text)] overflow-hidden">
        <!-- Sidebar -->
        <aside class="${
          this.mobileMenuOpen ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden md:flex'
        } ${
          s.sidebarCollapsed ? 'w-16' : 'w-64'
        } shrink-0 flex-col border-r border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] transition-all duration-150">
          <div class="h-14 px-3.5 border-b border-[var(--beacon-border)] flex items-center justify-between gap-2">
            <button id="brand-home-btn" class="flex items-center gap-2.5 min-w-0">
              <img src="/brand/beacon-symbol.svg" alt="BEACON" class="w-7 h-7 shrink-0" />
              ${
                s.sidebarCollapsed
                  ? ''
                  : `<div class="text-left leading-tight truncate">
                      <div class="text-sm font-bold tracking-wider">BEACON</div>
                      <div class="text-[10px] text-[var(--beacon-text-muted)] truncate">AI Business Workspace</div>
                    </div>`
              }
            </button>
            <button id="sidebar-collapse-btn" aria-label="Toggle sidebar" title="Toggle sidebar" class="hidden md:inline-flex p-1.5 rounded-lg hover:bg-[var(--beacon-surface)] text-[var(--beacon-text-secondary)]">
              ${iconSvg(s.sidebarCollapsed ? 'PanelLeftOpen' : 'PanelLeftClose', 'w-4 h-4')}
            </button>
          </div>

          <nav aria-label="Primary workspace navigation" class="flex-1 overflow-y-auto p-2.5 space-y-4">
            ${NAV_GROUPS.map(
              (group) => `
              <div>
                ${
                  s.sidebarCollapsed
                    ? ''
                    : `<div class="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--beacon-text-muted)]">${group.label}</div>`
                }
                <div class="space-y-0.5">
                  ${group.items
                    .map((item) => {
                      const active = s.activeNav === item.id;
                      return `
                        <button data-nav-item="${item.id}" ${active ? 'aria-current="page"' : ''} title="${item.label}" class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition ${
                          active
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border border-sky-400/30'
                            : 'text-[var(--beacon-text-secondary)] hover:bg-[var(--beacon-surface)] hover:text-[var(--beacon-text)] border border-transparent'
                        }">
                          <span class="shrink-0">${iconSvg(item.icon, 'w-4 h-4')}</span>
                          ${s.sidebarCollapsed ? '' : `<span class="truncate">${item.label}</span>`}
                        </button>`;
                    })
                    .join('')}
                </div>
              </div>`
            ).join('')}
          </nav>

          <div class="p-2.5 border-t border-[var(--beacon-border)]">
            <button id="enter-spatial-sidebar" class="w-full flex items-center justify-center gap-2 px-2.5 py-2 rounded-xl bg-gradient-to-r from-sky-500/20 to-violet-500/20 border border-sky-400/30 hover:border-sky-400 text-xs font-semibold text-sky-700 dark:text-sky-300 transition">
              ${iconSvg('Orbit', 'w-4 h-4')}
              ${s.sidebarCollapsed ? '' : '<span>Spatial XR View</span>'}
            </button>
          </div>
        </aside>

        <!-- Workspace Body -->
        <div class="flex-1 min-w-0 flex flex-col">
          <!-- Top Bar -->
          <header class="h-14 px-4 border-b border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] flex items-center justify-between gap-3 shrink-0">
            <div class="flex items-center gap-2.5 min-w-0">
              <button id="mobile-menu-btn" aria-label="Open workspace menu" class="md:hidden p-2 rounded-lg border border-[var(--beacon-border)]">
                ${iconSvg('Menu', 'w-4 h-4')}
              </button>
              <button id="cmd-palette-trigger" class="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] hover:border-sky-400/50 text-xs text-[var(--beacon-text-secondary)] transition">
                ${iconSvg('Search', 'w-3.5 h-3.5')}
                <span>Search BEACON…</span>
                <kbd class="ml-2 px-1.5 py-0.5 rounded bg-[var(--beacon-bg-secondary)] text-[10px]">Ctrl+K</kbd>
              </button>
              <span class="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--beacon-surface)] border border-[var(--beacon-border)] text-[11px] text-[var(--beacon-text-secondary)]">
                <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
                ${escapeHtml(activeAgent.name)} · ${escapeHtml(s.defaultModel)}
              </span>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <button id="topbar-spatial-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-400/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-400 text-xs font-semibold transition">
                ${iconSvg('Orbit', 'w-3.5 h-3.5')}
                <span class="hidden sm:inline">Spatial XR</span>
              </button>
              <button id="topbar-theme-btn" aria-label="Toggle Light/Dark theme" title="Toggle Light/Dark theme" class="p-2 rounded-xl border border-[var(--beacon-border)] hover:bg-[var(--beacon-surface)]">
                ${iconSvg(s.theme === 'light' ? 'Moon' : 'Sun', 'w-4 h-4')}
              </button>
              <button id="topbar-inspector-btn" aria-label="Toggle Context Inspector" title="Toggle Context Inspector" class="p-2 rounded-xl border ${
                s.inspectorOpen ? 'border-sky-400 text-sky-700 dark:text-sky-400' : 'border-[var(--beacon-border)]'
              } hover:bg-[var(--beacon-surface)]">
                ${iconSvg('PanelRight', 'w-4 h-4')}
              </button>
              ${
                s.user
                  ? `<div class="flex items-center gap-2 pl-1">
                      <span class="hidden md:inline text-xs font-medium truncate max-w-36">${escapeHtml(s.user.displayName || s.user.email || 'User')}</span>
                      <button id="topbar-signout" class="px-2.5 py-1.5 rounded-xl border border-[var(--beacon-border)] hover:text-red-400 text-xs font-medium">Sign Out</button>
                     </div>`
                  : `<button id="topbar-signin" class="gsi-material-button">
                      <span class="gsi-material-button-content-wrapper">
                        <span class="gsi-material-button-icon">
                          <svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                        </span>
                        <span>Sign in with Google</span>
                      </span>
                     </button>`
              }
            </div>
          </header>

          <!-- Main + Inspector -->
          <div class="flex-1 min-h-0 flex">
            <main id="beacon-main" class="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6"></main>
            ${s.inspectorOpen ? this.renderInspectorHtml() : ''}
          </div>
        </div>
      </div>
      ${s.commandPaletteOpen ? this.renderCommandPaletteHtml() : ''}
      <div id="beacon-toasts" class="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm pointer-events-none"></div>
    `;

    this.wireShellEvents();
    const mainEl = this.root.querySelector<HTMLElement>('#beacon-main');
    if (mainEl) {
      this.renderActivePanel(mainEl);
      if (s.commandPaletteOpen) {
        this.root.querySelector<HTMLInputElement>('#cmd-input')?.focus();
      } else if (activeId) {
        const restored = mainEl.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${CSS.escape(activeId)}`);
        if (restored) {
          if (activeVal !== undefined && !s.isStreaming) {
            restored.value = activeVal;
          }
          restored.focus();
          if (selStart !== null && selEnd !== null && restored.setSelectionRange) {
            try {
              restored.setSelectionRange(selStart, selEnd);
            } catch {
              // ignore non-text input
            }
          }
        }
      }
    }
    this.renderToastsOnly();
  }

  private renderSpatialHud(): void {
    this.root.innerHTML = `
      <div class="fixed top-4 left-4 z-30 flex items-center gap-2 pointer-events-auto">
        <button id="exit-spatial-hud" class="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#111A2E]/90 backdrop-blur border border-sky-400/50 text-sky-300 hover:bg-sky-500 hover:text-slate-950 text-xs font-semibold shadow-xl transition">
          ${iconSvg('LayoutDashboard', 'w-4 h-4')}
          <span>Return to BEACON 2D Workspace</span>
        </button>
      </div>
      <div id="beacon-toasts" class="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm pointer-events-none"></div>
    `;
    this.root.querySelector('#exit-spatial-hud')?.addEventListener('click', () => {
      beaconStore.setUiMode('workspace');
    });
    this.renderToastsOnly();
  }

  private renderInspectorHtml(): string {
    const s = beaconStore.state;
    const agent = beaconStore.getActiveAgent();
    return `
      <aside class="hidden xl:flex w-80 shrink-0 flex-col border-l border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-4 space-y-4 overflow-y-auto text-xs">
        <div class="flex items-center justify-between">
          <span class="font-semibold uppercase tracking-wider text-[11px] text-[var(--beacon-text-muted)]">Context Inspector</span>
          <button id="close-inspector-btn" aria-label="Close Context Inspector" class="p-1 rounded hover:bg-[var(--beacon-surface)]">${iconSvg('X', 'w-4 h-4')}</button>
        </div>
        <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-3 space-y-1.5">
          <div class="text-[11px] text-[var(--beacon-text-muted)]">Active Agent</div>
          <div class="font-semibold">${escapeHtml(agent.name)}</div>
          <div class="text-[11px] text-[var(--beacon-text-secondary)]">${escapeHtml(agent.instructions.slice(0, 180))}...</div>
          <div class="flex flex-wrap gap-1 pt-1">
            ${agent.tools.map((t) => `<span class="px-1.5 py-0.5 rounded bg-[var(--beacon-bg-secondary)] text-[10px]">${escapeHtml(t)}</span>`).join('')}
          </div>
        </div>
        <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-3 space-y-1">
          <div class="text-[11px] text-[var(--beacon-text-muted)]">Workspace Connectivity</div>
          <div>Google Account: <strong>${s.user ? 'Connected' : 'Local'}</strong></div>
          <div>Drive &amp; Gmail OAuth: <strong>${s.hasWorkspaceToken ? 'Authorized' : 'Not Connected'}</strong></div>
          <div>Persistence: <strong>${s.firestoreReady ? 'Cloud Firestore' : 'Local IndexedDB'}</strong></div>
          <div>Knowledge Corpus: <strong>${s.knowledgeDocs.length} docs</strong></div>
          <div>Gemini Server API: <strong>${s.geminiConfigured ? 'Ready' : 'Missing Key'}</strong></div>
        </div>
      </aside>
    `;
  }

  private renderCommandListHtml(): string {
    const allItems = NAV_GROUPS.flatMap((g) => g.items).filter(
      (i) => !this.commandFilter || i.label.toLowerCase().includes(this.commandFilter.toLowerCase())
    );
    if (allItems.length === 0) {
      return `<div class="px-3 py-4 text-center text-xs text-[var(--beacon-text-muted)]">No matching workspace modules.</div>`;
    }
    return allItems
      .map(
        (i) => `
      <button data-cmd-nav="${i.id}" class="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[var(--beacon-surface-elevated)] text-left text-xs font-medium">
        ${iconSvg(i.icon, 'w-4 h-4 text-sky-600 dark:text-sky-400')}
        <span>${i.label}</span>
      </button>`
      )
      .join('');
  }

  private renderCommandPaletteHtml(): string {
    return `
      <div id="cmd-backdrop" class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-20 p-4">
        <div role="dialog" aria-modal="true" aria-label="Workspace Command Palette" class="w-full max-w-lg rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] shadow-2xl overflow-hidden">
          <div class="p-3 border-b border-[var(--beacon-border)] flex items-center gap-2">
            ${iconSvg('Search', 'w-4 h-4 text-[var(--beacon-text-muted)]')}
            <input id="cmd-input" type="text" aria-label="Filter workspace modules" value="${escapeHtml(this.commandFilter)}" placeholder="Jump to any BEACON workspace module..." class="flex-1 bg-transparent text-sm focus:outline-none" autofocus />
            <button id="cmd-close" aria-label="Close command palette" class="text-xs text-[var(--beacon-text-muted)]">ESC</button>
          </div>
          <div id="cmd-list" class="max-h-72 overflow-y-auto p-2 space-y-1">
            ${this.renderCommandListHtml()}
          </div>
        </div>
      </div>
    `;
  }

  private renderToastsOnly(): void {
    const el = this.root.querySelector<HTMLElement>('#beacon-toasts');
    if (!el) return;
    el.innerHTML = beaconStore.state.toasts
      .map((t) => {
        const cls =
          t.tone === 'error'
            ? 'border-red-500/50 bg-red-950/90 text-red-200'
            : t.tone === 'success'
              ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-200'
              : t.tone === 'warning'
                ? 'border-amber-500/50 bg-amber-950/90 text-amber-200'
                : 'border-sky-500/50 bg-[#111A2E]/95 text-sky-100';
        return `<div class="pointer-events-auto rounded-xl border ${cls} px-3.5 py-2.5 text-xs shadow-xl backdrop-blur">${escapeHtml(t.message)}</div>`;
      })
      .join('');
  }

  private wireShellEvents(): void {
    this.root.querySelectorAll<HTMLElement>('[data-nav-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mobileMenuOpen = false;
        beaconStore.setNav(btn.dataset.navItem as NavSectionId);
      });
    });

    this.root.querySelector('#brand-home-btn')?.addEventListener('click', () => beaconStore.setNav('overview'));
    this.root.querySelector('#sidebar-collapse-btn')?.addEventListener('click', () => beaconStore.toggleSidebar());
    this.root.querySelector('#mobile-menu-btn')?.addEventListener('click', () => {
      this.mobileMenuOpen = !this.mobileMenuOpen;
      this.render();
    });

    this.root.querySelector('#enter-spatial-sidebar')?.addEventListener('click', () => beaconStore.setUiMode('spatial'));
    this.root.querySelector('#topbar-spatial-btn')?.addEventListener('click', () => beaconStore.setUiMode('spatial'));
    this.root.querySelector('#topbar-inspector-btn')?.addEventListener('click', () => beaconStore.toggleInspector());
    this.root.querySelector('#close-inspector-btn')?.addEventListener('click', () => beaconStore.toggleInspector(false));
    this.root.querySelector('#topbar-theme-btn')?.addEventListener('click', () => {
      beaconStore.setTheme(beaconStore.state.theme === 'light' ? 'dark' : 'light');
    });

    this.root.querySelector('#topbar-signin')?.addEventListener('click', () => void beaconStore.signIn());
    this.root.querySelector('#topbar-signout')?.addEventListener('click', () => void beaconStore.signOut());
    this.root.querySelector('#cmd-palette-trigger')?.addEventListener('click', () => beaconStore.toggleCommandPalette(true));

    this.root.querySelector('#cmd-close')?.addEventListener('click', () => beaconStore.toggleCommandPalette(false));
    this.root.querySelector('#cmd-backdrop')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'cmd-backdrop') beaconStore.toggleCommandPalette(false);
    });
    this.root.querySelector<HTMLInputElement>('#cmd-input')?.addEventListener('input', (e) => {
      this.commandFilter = (e.target as HTMLInputElement).value;
      const listEl = this.root.querySelector<HTMLElement>('#cmd-list');
      if (listEl) {
        listEl.innerHTML = this.renderCommandListHtml();
      }
    });
    this.root.querySelector('#cmd-list')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd-nav]');
      const target = btn?.dataset.cmdNav as NavSectionId | undefined;
      if (target) {
        this.commandFilter = '';
        beaconStore.setNav(target);
      }
    });
  }

  private renderActivePanel(container: HTMLElement): void {
    switch (beaconStore.state.activeNav) {
      case 'overview':
        renderOverviewPanel(container);
        break;
      case 'chat':
        renderChatPanel(container);
        break;
      case 'agents':
        renderAgentsPanel(container);
        break;
      case 'agent-studio':
        renderAgentStudioPanel(container);
        break;
      case 'knowledge':
        renderKnowledgePanel(container);
        break;
      case 'crawler':
        renderCrawlerPanel(container);
        break;
      case 'datasets':
        renderDatasetsPanel(container);
        break;
      case 'research':
        renderResearchPanel(container);
        break;
      case 'tasks':
        renderTasksPanel(container);
        break;
      case 'projects':
        renderProjectsPanel(container);
        break;
      case 'integrations':
        renderIntegrationsPanel(container);
        break;
      case 'models':
        renderModelsPanel(container);
        break;
      case 'media-studio':
        renderMediaStudioPanel(container);
        break;
      case 'api-docs':
        renderApiDocsPanel(container);
        break;
      case 'analytics':
        renderAnalyticsPanel(container);
        break;
      case 'settings':
        renderSettingsPanel(container);
        break;
    }
  }
}
