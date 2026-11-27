import { BEACON_MODELS } from '../constants.ts';
import {
  analyzeVideoContent,
  animateImageToVideo,
  checkLocalOllama,
  fetchServerHealth,
  fetchServerMetrics,
  generateMusicTrack,
  generateOrEditImage,
  synthesizeSpeech,
  transcribeAudio,
} from '../services/geminiClient.ts';
import { LiveVoiceClient } from '../services/liveVoiceService.ts';
import {
  listGmailMessages,
  listGoogleDriveFiles,
  readDriveFileContent,
  saveFileToGoogleDrive,
  sendGmailMessage,
} from '../services/workspaceService.ts';
import { beaconStore } from '../state/beaconStore.ts';
import type { DriveFileItem, GmailMessageItem, ServerMetrics, TaskWorkflow } from '../types.ts';
import {
  downloadTextFile,
  escapeHtml,
  formatRelativeTime,
  iconSvg,
  readFileAsBase64,
  showConfirmDialog,
} from '../utils/dom.ts';

export function renderTasksPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  const agents = beaconStore.getAllAgents();

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div>
        <h1 class="text-xl font-bold">Tasks &amp; Approval Workflows</h1>
        <p class="text-sm text-[var(--beacon-text-secondary)]">
          Multi-step business pipelines with human-in-the-loop approval gates and live Gemini execution.
        </p>
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input id="task-title" type="text" placeholder="Workflow title (e.g., Q4 Vendor Risk Audit)..." class="sm:col-span-2 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
          <select id="task-priority" class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm">
            <option value="medium">Priority: Medium</option>
            <option value="high">Priority: High</option>
            <option value="urgent">Priority: Urgent</option>
            <option value="low">Priority: Low</option>
          </select>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <textarea id="task-desc" rows="2" placeholder="Objective & expected deliverable..." class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs"></textarea>
          <textarea id="task-steps" rows="2" placeholder="Pipeline steps (one per line)..." class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">Gather workspace context
Analyze risks and metrics
Draft executive summary</textarea>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <select id="task-agent" class="px-3 py-1.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
              ${agents.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join('')}
            </select>
            <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input id="task-approval" type="checkbox" checked class="accent-amber-400" />
              <span>Require Human Approval Gate</span>
            </label>
          </div>
          <button id="task-create-btn" class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm">
            Create Workflow
          </button>
        </div>
      </div>

      <div class="space-y-3">
        ${
          s.tasks.length === 0
            ? `<div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-8 text-center text-sm text-[var(--beacon-text-muted)]">No tasks or workflows created yet.</div>`
            : s.tasks
                .map(
                  (t) => `
                <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-3">
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="text-sm font-semibold">${escapeHtml(t.title)}</span>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          t.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : t.status === 'pending_approval'
                              ? 'bg-amber-500/15 text-amber-400'
                              : t.status === 'failed'
                                ? 'bg-red-500/15 text-red-400'
                                : 'bg-sky-500/15 text-sky-400'
                        }">${escapeHtml(t.status)}</span>
                      </div>
                      <div class="text-xs text-[var(--beacon-text-secondary)] mt-0.5">${escapeHtml(t.description)}</div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <button data-run-task="${escapeHtml(t.id)}" ${t.status === 'running' ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold">
                        ${t.status === 'pending_approval' ? 'Approve & Run' : t.status === 'running' ? 'Running...' : 'Run Pipeline'}
                      </button>
                      <button data-del-task="${escapeHtml(t.id)}" class="px-2.5 py-1.5 rounded-xl border border-[var(--beacon-border)] text-xs hover:text-red-400">Delete</button>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2 text-[11px]">
                    ${t.steps
                      .map(
                        (step, idx) =>
                          `<span class="px-2.5 py-1 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)]">${idx + 1}. ${escapeHtml(step)}</span>`
                      )
                      .join('')}
                  </div>
                  ${
                    t.output
                      ? `<div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs whitespace-pre-wrap max-h-56 overflow-y-auto">${escapeHtml(t.output)}</div>`
                      : ''
                  }
                </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;

  container.querySelector('#task-create-btn')?.addEventListener('click', async () => {
    const title = container.querySelector<HTMLInputElement>('#task-title')?.value.trim();
    if (!title) return;
    const description = container.querySelector<HTMLTextAreaElement>('#task-desc')?.value.trim() || '';
    const priority = (container.querySelector<HTMLSelectElement>('#task-priority')?.value as TaskWorkflow['priority']) || 'medium';
    const agentId = container.querySelector<HTMLSelectElement>('#task-agent')?.value;
    const requiresApproval = Boolean(container.querySelector<HTMLInputElement>('#task-approval')?.checked);
    const steps = (container.querySelector<HTMLTextAreaElement>('#task-steps')?.value || '')
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    await beaconStore.saveTaskItem({ title, description, priority, requiresApproval, steps, agentId });
  });

  container.querySelectorAll<HTMLElement>('[data-run-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.runTask;
      const task = beaconStore.state.tasks.find((t) => t.id === id);
      if (!task) return;
      if (task.status === 'pending_approval') {
        const ok = await showConfirmDialog({
          title: 'Approve Workflow Execution',
          description: `Authorize BEACON to execute "${task.title}"?`,
          details: task.steps.map((st, i) => `Step ${i + 1}: ${st}`),
          confirmLabel: 'Approve & Run',
        });
        if (!ok) return;
      }
      await beaconStore.executeWorkflowTask(task.id);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-del-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delTask;
      if (id) void beaconStore.removeTaskItem(id);
    });
  });
}

export function renderProjectsPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div>
        <h1 class="text-xl font-bold">Projects &amp; Workspace</h1>
        <p class="text-sm text-[var(--beacon-text-secondary)]">
          Group conversations, custom instructions, and deliverables into structured business initiatives.
        </p>
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input id="proj-title" type="text" placeholder="Project name..." class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
          <input id="proj-desc" type="text" placeholder="Short business summary..." class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
        </div>
        <textarea id="proj-inst" rows="2" placeholder="Project-scoped instructions and goals..." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs"></textarea>
        <div class="flex justify-end">
          <button id="proj-save-btn" class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm">
            Create Project
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${
          s.projects.length === 0
            ? `<div class="md:col-span-2 rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-8 text-center text-sm text-[var(--beacon-text-muted)]">No projects created yet.</div>`
            : s.projects
                .map(
                  (p) => `
                <div class="rounded-2xl border ${s.activeProjectId === p.id ? 'border-sky-400' : 'border-[var(--beacon-border)]'} bg-[var(--beacon-surface)] p-4 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <h3 class="text-sm font-semibold">${escapeHtml(p.title)}</h3>
                    <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-semibold">${escapeHtml(p.status)}</span>
                  </div>
                  <p class="text-xs text-[var(--beacon-text-secondary)]">${escapeHtml(p.description)}</p>
                  <div class="text-[11px] text-[var(--beacon-text-muted)] bg-[var(--beacon-bg-secondary)] p-2.5 rounded-xl">${escapeHtml(p.instructions || 'No custom instructions.')}</div>
                  <div class="flex items-center justify-end gap-2 pt-2">
                    <button data-select-proj="${escapeHtml(p.id)}" class="px-3 py-1 rounded-lg bg-sky-500/15 text-sky-400 text-xs font-semibold">Set Active</button>
                    <button data-del-proj="${escapeHtml(p.id)}" class="px-3 py-1 rounded-lg border border-[var(--beacon-border)] text-xs hover:text-red-400">Delete</button>
                  </div>
                </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;

  container.querySelector('#proj-save-btn')?.addEventListener('click', async () => {
    const title = container.querySelector<HTMLInputElement>('#proj-title')?.value.trim();
    if (!title) return;
    const description = container.querySelector<HTMLInputElement>('#proj-desc')?.value.trim() || '';
    const instructions = container.querySelector<HTMLTextAreaElement>('#proj-inst')?.value.trim() || '';
    await beaconStore.saveProjectItem({ title, description, instructions });
  });

  container.querySelectorAll<HTMLElement>('[data-select-proj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      beaconStore.setActiveProject(btn.dataset.selectProj || '');
      beaconStore.pushToast('Active project updated.', 'info');
    });
  });

  container.querySelectorAll<HTMLElement>('[data-del-proj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delProj;
      if (id) void beaconStore.removeProjectItem(id);
    });
  });
}

let driveFiles: DriveFileItem[] = [];
let gmailMessages: GmailMessageItem[] = [];
let wsBusy = false;

beaconStore.onSignOut(() => {
  driveFiles = [];
  gmailMessages = [];
  liveVoice.stop();
  liveStatus = 'Idle. Click Start Live Voice for bidirectional PCM conversation with Gemini 3.8 Live.';
  liveTranscriptLines = [];
  ttsAudioUrl = '';
  micTranscript = '';
  generatedImageUrl = '';
  generatedVideoUrl = '';
  videoAnalysisText = '';
  generatedMusicUrl = '';
  generatedMusicLyrics = '';
});

export function renderIntegrationsPanel(container: HTMLElement): void {
  const s = beaconStore.state;

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">Google Workspace Integrations</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">
            Live Google Drive &amp; Gmail APIs using in-memory session OAuth tokens with mandatory user confirmation before exports or sending emails.
          </p>
        </div>
        ${
          !s.hasWorkspaceToken
            ? `<button id="ws-signin-btn" class="gsi-material-button">
                <span class="gsi-material-button-content-wrapper">
                  <span class="gsi-material-button-icon">
                    <svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                  </span>
                  <span>Authorize Google Workspace</span>
                </span>
              </button>`
            : `<span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-semibold">
                ${iconSvg('CheckCircle2', 'w-4 h-4')} Workspace OAuth Connected
               </span>`
        }
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <!-- Google Drive -->
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="text-base font-semibold flex items-center gap-2">${iconSvg('HardDrive', 'w-4 h-4 text-sky-400')} Google Drive</h2>
            <button id="drive-list-btn" ${wsBusy ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold">
              Load Files
            </button>
          </div>
          <div class="space-y-2 max-h-60 overflow-y-auto">
            ${
              driveFiles.length === 0
                ? `<div class="text-xs text-[var(--beacon-text-muted)] py-4">Click "Load Files" after signing in with Google to inspect Drive documents.</div>`
                : driveFiles
                    .map(
                      (f, idx) => `
                    <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-2.5 flex items-center justify-between gap-2 text-xs">
                      <div class="min-w-0">
                        <div class="font-medium truncate">${escapeHtml(f.name)}</div>
                        <div class="text-[10px] text-[var(--beacon-text-muted)] truncate">${escapeHtml(f.mimeType)}</div>
                      </div>
                      <button data-import-drive="${idx}" class="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold shrink-0">
                        Import RAG
                      </button>
                    </div>`
                    )
                    .join('')
            }
          </div>
          <div class="pt-3 border-t border-[var(--beacon-border)] space-y-2">
            <div class="text-xs font-semibold">Save Document to Google Drive (Confirmation Required)</div>
            <input id="drive-save-name" type="text" placeholder="Filename (e.g., BEACON_Brief.md)" class="w-full px-3 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
            <textarea id="drive-save-content" rows="2" placeholder="Document markdown/text content..." class="w-full px-3 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs"></textarea>
            <button id="drive-save-btn" class="px-3.5 py-1.5 rounded-xl border border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-xs font-semibold">
              Save to Drive…
            </button>
          </div>
        </div>

        <!-- Gmail -->
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="text-base font-semibold flex items-center gap-2">${iconSvg('Mail', 'w-4 h-4 text-violet-400')} Gmail</h2>
            <button id="gmail-list-btn" ${wsBusy ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">
              Load Inbox
            </button>
          </div>
          <div class="space-y-2 max-h-60 overflow-y-auto">
            ${
              gmailMessages.length === 0
                ? `<div class="text-xs text-[var(--beacon-text-muted)] py-4">Click "Load Inbox" after authorizing Google Workspace to view recent threads.</div>`
                : gmailMessages
                    .map(
                      (m) => `
                    <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-2.5 text-xs space-y-1">
                      <div class="font-semibold truncate">${escapeHtml(m.subject)}</div>
                      <div class="text-[10px] text-[var(--beacon-text-muted)] truncate">${escapeHtml(m.from)}</div>
                      <div class="text-[11px] text-[var(--beacon-text-secondary)] line-clamp-2">${escapeHtml(m.snippet)}</div>
                    </div>`
                    )
                    .join('')
            }
          </div>
          <div class="pt-3 border-t border-[var(--beacon-border)] space-y-2">
            <div class="text-xs font-semibold">Compose &amp; Send Email (Confirmation Required)</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input id="gmail-to" type="email" placeholder="Recipient email..." class="px-3 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
              <input id="gmail-sub" type="text" placeholder="Subject..." class="px-3 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
            </div>
            <textarea id="gmail-body" rows="2" placeholder="Email message body..." class="w-full px-3 py-1.5 rounded-lg border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs"></textarea>
            <button id="gmail-send-btn" class="px-3.5 py-1.5 rounded-xl border border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-xs font-semibold">
              Review &amp; Send Email…
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#ws-signin-btn')?.addEventListener('click', () => void beaconStore.signIn());

  container.querySelector('#drive-list-btn')?.addEventListener('click', async () => {
    wsBusy = true;
    renderIntegrationsPanel(container);
    try {
      driveFiles = await listGoogleDriveFiles();
      beaconStore.pushToast(`Loaded ${driveFiles.length} Google Drive file(s).`, 'success');
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Drive error', 'error');
    } finally {
      wsBusy = false;
      renderIntegrationsPanel(container);
    }
  });

  container.querySelectorAll<HTMLElement>('[data-import-drive]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const f = driveFiles[Number(btn.dataset.importDrive)];
      if (!f) return;
      try {
        const text = await readDriveFileContent(f);
        await beaconStore.ingestKnowledgeDocument({
          title: `Drive: ${f.name}`,
          content: text,
          folderId: 'folder-workspace-general',
          sourceType: 'drive',
          sourceUrl: f.webViewLink || '',
          mimeType: f.mimeType,
          license: 'Google Drive Authorized',
        });
      } catch (err) {
        beaconStore.pushToast(err instanceof Error ? err.message : 'Unable to read Drive file', 'error');
      }
    });
  });

  container.querySelector('#drive-save-btn')?.addEventListener('click', async () => {
    const fileName = container.querySelector<HTMLInputElement>('#drive-save-name')?.value.trim() || 'BEACON_Note.md';
    const content = container.querySelector<HTMLTextAreaElement>('#drive-save-content')?.value.trim() || '';
    if (!content) return;
    const confirmed = await showConfirmDialog({
      title: 'Confirm Google Drive Upload',
      description: 'BEACON will create a new file in your authorized Google Drive.',
      details: [`File Name: ${fileName}`, `Size: ${content.length} characters`],
      confirmLabel: 'Save to Google Drive',
    });
    if (!confirmed) return;
    try {
      const created = await saveFileToGoogleDrive(fileName, content);
      await beaconStore.logAudit('drive.save', 'Integrations', `Saved "${created.name}" to Google Drive`, 'success');
      beaconStore.pushToast(`Saved "${created.name}" to Google Drive.`, 'success');
      driveFiles = [created, ...driveFiles];
      renderIntegrationsPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Drive save failed', 'error');
    }
  });

  container.querySelector('#gmail-list-btn')?.addEventListener('click', async () => {
    wsBusy = true;
    renderIntegrationsPanel(container);
    try {
      gmailMessages = await listGmailMessages(10);
      beaconStore.pushToast(`Loaded ${gmailMessages.length} Gmail thread(s).`, 'success');
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Gmail error', 'error');
    } finally {
      wsBusy = false;
      renderIntegrationsPanel(container);
    }
  });

  container.querySelector('#gmail-send-btn')?.addEventListener('click', async () => {
    const to = container.querySelector<HTMLInputElement>('#gmail-to')?.value.trim() || '';
    const subject = container.querySelector<HTMLInputElement>('#gmail-sub')?.value.trim() || '';
    const body = container.querySelector<HTMLTextAreaElement>('#gmail-body')?.value.trim() || '';
    if (!to || !subject || !body) {
      beaconStore.pushToast('Recipient, subject, and body are required.', 'warning');
      return;
    }
    const confirmed = await showConfirmDialog({
      title: 'Confirm Sending Email via Gmail',
      description: 'Review recipient and message before BEACON sends this email from your Gmail account.',
      details: [`To: ${to}`, `Subject: ${subject}`, `Preview: ${body.slice(0, 120)}`],
      confirmLabel: 'Send Email',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await sendGmailMessage(to, subject, body);
      await beaconStore.logAudit('gmail.send', 'Integrations', `Sent email to ${to} ("${subject}")`, 'success');
      beaconStore.pushToast(`Email sent to ${to}.`, 'success');
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Gmail send failed', 'error');
    }
  });
}

let ollamaStatus = 'Click Check Ollama to probe optional local runtime at 127.0.0.1:11434.';

export function renderModelsPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">Models &amp; Providers</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">
            Capability matrix across Google Gemini models and optional local provider detection.
          </p>
        </div>
        <button id="ollama-probe-btn" class="px-4 py-2 rounded-xl border border-[var(--beacon-border)] hover:border-sky-400/50 text-xs font-semibold">
          Check Local Ollama
        </button>
      </div>

      <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] px-4 py-3 text-xs flex items-center justify-between gap-3">
        <span>${escapeHtml(ollamaStatus)}</span>
        <span class="text-[var(--beacon-text-muted)]">Server Gemini Key: ${s.geminiConfigured ? 'Configured' : 'Check Settings > Secrets'}</span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        ${BEACON_MODELS.map(
          (m) => `
          <div class="rounded-2xl border ${
            s.defaultModel === m.id ? 'border-sky-400/70' : 'border-[var(--beacon-border)]'
          } bg-[var(--beacon-surface)] p-4 flex flex-col justify-between gap-3">
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="text-sm font-semibold">${escapeHtml(m.label)}</div>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  m.tier === 'paid' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                }">${m.tier === 'paid' ? 'Paid Tier' : 'Standard'}</span>
              </div>
              <div class="text-[11px] font-mono text-sky-400">${escapeHtml(m.id)} · ${escapeHtml(m.category)}</div>
              <p class="text-xs text-[var(--beacon-text-secondary)]">${escapeHtml(m.description)}</p>
              <div class="flex flex-wrap gap-1">
                ${m.capabilities
                  .map((c) => `<span class="px-2 py-0.5 rounded bg-[var(--beacon-bg-secondary)] text-[10px]">${escapeHtml(c)}</span>`)
                  .join('')}
              </div>
            </div>
            ${
              m.category === 'text'
                ? `<button data-set-model="${escapeHtml(m.id)}" class="w-full py-1.5 rounded-lg border border-[var(--beacon-border)] hover:border-sky-400 text-xs font-semibold">
                    ${s.defaultModel === m.id ? 'Active Default Model' : 'Set as Default Chat Model'}
                   </button>`
                : ''
            }
          </div>`
        ).join('')}
      </div>
    </div>
  `;

  container.querySelector('#ollama-probe-btn')?.addEventListener('click', async () => {
    const res = await checkLocalOllama();
    ollamaStatus = res.available
      ? `Ollama detected with ${res.models.length} local model(s): ${res.models.map((m) => m.name).join(', ')}`
      : res.reason || 'Local Ollama unavailable.';
    renderModelsPanel(container);
  });

  container.querySelectorAll<HTMLElement>('[data-set-model]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.setModel;
      if (id) beaconStore.setDefaultModel(id);
    });
  });
}

let mediaTab: 'voice' | 'image' | 'video' | 'music' = 'voice';
const liveVoice = new LiveVoiceClient();
let liveStatus = 'Idle. Click Start Live Voice for bidirectional PCM conversation with Gemini 3.8 Live.';
let liveTranscriptLines: string[] = [];
let ttsAudioUrl = '';
let ttsDraftText = 'Welcome to BEACON. All systems, agents, and knowledge pipelines are operational.';
let ttsSelectedVoice = 'Kore';
let micTranscript = '';
let mediaRecorder: MediaRecorder | null = null;
let micRecording = false;
let generatedImageUrl = '';
let generatedVideoUrl = '';
let videoAnalysisText = '';
let generatedMusicUrl = '';
let generatedMusicLyrics = '';

export function renderMediaStudioPanel(container: HTMLElement): void {
  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">Media &amp; Voice Studio</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">
            Text-to-Speech, Mic Transcription, Real-Time 16kHz/24kHz Gemini Live Voice, Image Studio, Omni Video, and Lyria Music.
          </p>
        </div>
        <div class="flex flex-wrap gap-1.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-1 text-xs">
          ${(['voice', 'image', 'video', 'music'] as const)
            .map(
              (tab) => `
            <button data-media-tab="${tab}" class="px-3 py-1.5 rounded-lg font-medium capitalize ${
              mediaTab === tab ? 'bg-sky-500 text-slate-950 font-semibold' : 'hover:bg-[var(--beacon-surface-elevated)]'
            }">${tab}</button>`
            )
            .join('')}
        </div>
      </div>

      ${mediaTab === 'voice' ? renderVoiceTabHtml() : ''}
      ${mediaTab === 'image' ? renderImageTabHtml() : ''}
      ${mediaTab === 'video' ? renderVideoTabHtml() : ''}
      ${mediaTab === 'music' ? renderMusicTabHtml() : ''}
    </div>
  `;

  container.querySelectorAll<HTMLElement>('[data-media-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mediaTab = btn.dataset.mediaTab as typeof mediaTab;
      renderMediaStudioPanel(container);
    });
  });

  if (mediaTab === 'voice') wireVoiceTab(container);
  if (mediaTab === 'image') wireImageTab(container);
  if (mediaTab === 'video') wireVideoTab(container);
  if (mediaTab === 'music') wireMusicTab(container);
}

function renderVoiceTabHtml(): string {
  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <!-- Live Voice -->
      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold flex items-center gap-2">${iconSvg('Radio', 'w-4 h-4 text-sky-400')} Gemini 3.8 Live Voice</h2>
          <button id="live-toggle-btn" class="px-3.5 py-1.5 rounded-xl ${liveVoice.running ? 'bg-red-600 hover:bg-red-500 text-white' : 'bg-sky-500 hover:bg-sky-400 text-slate-950'} text-xs font-semibold">
            ${liveVoice.running ? 'Stop Live Voice' : 'Start Live Voice'}
          </button>
        </div>
        <div id="live-status" class="text-xs text-[var(--beacon-text-secondary)]">${escapeHtml(liveStatus)}</div>
        <div id="live-transcript" class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs h-44 overflow-y-auto whitespace-pre-wrap">
          ${liveTranscriptLines.length ? escapeHtml(liveTranscriptLines.join('\n')) : 'Live input & assistant audio transcripts appear here...'}
        </div>
      </div>

      <!-- TTS & Transcription -->
      <div class="space-y-4">
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
          <h2 class="text-sm font-semibold flex items-center gap-2">${iconSvg('Volume2', 'w-4 h-4 text-violet-400')} Executive TTS (gemini-3.8-flash-tts)</h2>
          <textarea id="tts-text" rows="2" placeholder="Enter briefing text to synthesize..." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">${escapeHtml(ttsDraftText)}</textarea>
          <div class="flex items-center justify-between gap-2">
            <select id="tts-voice" class="px-3 py-1.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
              ${(['Kore', 'Zephyr', 'Puck', 'Aoede'] as const)
                .map((v) => `<option value="${v}" ${ttsSelectedVoice === v ? 'selected' : ''}>Voice: ${v}</option>`)
                .join('')}
            </select>
            <button id="tts-run-btn" class="px-4 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">Generate Speech</button>
          </div>
          ${ttsAudioUrl ? `<audio controls src="${escapeHtml(ttsAudioUrl)}" class="w-full h-9"></audio>` : ''}
        </div>

        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold flex items-center gap-2">${iconSvg('Mic', 'w-4 h-4 text-emerald-400')} Mic Transcription (gemini-3.5-transcribe)</h2>
            <button id="mic-record-btn" class="px-3.5 py-1.5 rounded-xl ${micRecording ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'} text-xs font-semibold">
              ${micRecording ? 'Stop & Transcribe' : 'Record Mic'}
            </button>
          </div>
          <div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs min-h-16 whitespace-pre-wrap">
            ${micTranscript ? escapeHtml(micTranscript) : 'Recorded speech transcript appears here...'}
          </div>
        </div>
      </div>
    </div>
  `;
}

function updateLiveVoiceDom(container: HTMLElement): void {
  const statusEl = container.querySelector<HTMLElement>('#live-status');
  const transcriptEl = container.querySelector<HTMLElement>('#live-transcript');
  const toggleBtn = container.querySelector<HTMLButtonElement>('#live-toggle-btn');
  if (statusEl) statusEl.textContent = liveStatus;
  if (transcriptEl) {
    transcriptEl.textContent = liveTranscriptLines.length
      ? liveTranscriptLines.join('\n')
      : 'Live input & assistant audio transcripts appear here...';
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }
  if (toggleBtn) {
    toggleBtn.textContent = liveVoice.running ? 'Stop Live Voice' : 'Start Live Voice';
    toggleBtn.className = `px-3.5 py-1.5 rounded-xl ${
      liveVoice.running ? 'bg-red-600 hover:bg-red-500 text-white' : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
    } text-xs font-semibold`;
  }
}

function wireVoiceTab(container: HTMLElement): void {
  container.querySelector('#live-toggle-btn')?.addEventListener('click', async () => {
    if (liveVoice.running) {
      liveVoice.stop();
      liveStatus = 'Live session stopped.';
      updateLiveVoiceDom(container);
      return;
    }
    try {
      liveTranscriptLines = [];
      updateLiveVoiceDom(container);
      await liveVoice.start({
        onStatus: (st) => {
          liveStatus = st;
          updateLiveVoiceDom(container);
        },
        onInputTranscript: (t) => {
          liveTranscriptLines.push(`You: ${t}`);
          updateLiveVoiceDom(container);
        },
        onOutputTranscript: (t) => {
          liveTranscriptLines.push(`BEACON: ${t}`);
          updateLiveVoiceDom(container);
        },
        onError: (err) => {
          liveStatus = `Error: ${err}`;
          beaconStore.pushToast(err, 'error');
          updateLiveVoiceDom(container);
        },
        onStopped: () => {
          liveStatus = 'Live session disconnected.';
          updateLiveVoiceDom(container);
        },
      });
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Unable to start mic', 'error');
    }
  });

  container.querySelector<HTMLTextAreaElement>('#tts-text')?.addEventListener('input', (e) => {
    ttsDraftText = (e.target as HTMLTextAreaElement).value;
  });
  container.querySelector<HTMLSelectElement>('#tts-voice')?.addEventListener('change', (e) => {
    ttsSelectedVoice = (e.target as HTMLSelectElement).value;
  });

  container.querySelector('#tts-run-btn')?.addEventListener('click', async () => {
    const text = container.querySelector<HTMLTextAreaElement>('#tts-text')?.value.trim();
    const voiceName = container.querySelector<HTMLSelectElement>('#tts-voice')?.value || 'Kore';
    if (!text) return;
    ttsDraftText = text;
    ttsSelectedVoice = voiceName;
    try {
      const res = await synthesizeSpeech({ text, voiceName });
      ttsAudioUrl = res.audioDataUrl;
      renderMediaStudioPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'TTS failed', 'error');
    }
  });

  container.querySelector('#mic-record-btn')?.addEventListener('click', async () => {
    if (micRecording && mediaRecorder) {
      mediaRecorder.stop();
      micRecording = false;
      renderMediaStudioPanel(container);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: BlobPart[] = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mediaRecorder?.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          const resStr = String(reader.result || '');
          const b64 = resStr.slice(resStr.indexOf(',') + 1);
          try {
            const tr = await transcribeAudio(b64, blob.type || 'audio/webm');
            micTranscript = tr.transcript;
          } catch (err) {
            micTranscript = `Error: ${err instanceof Error ? err.message : String(err)}`;
          }
          renderMediaStudioPanel(container);
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorder.start();
      micRecording = true;
      renderMediaStudioPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Mic access denied', 'error');
    }
  });
}

function renderImageTabHtml(): string {
  return `
    <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold">Image Studio (Nano Banana 2.1 / Gemini 3 Pro Image — Paid Tier)</h2>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <input id="img-prompt" type="text" placeholder="Describe an executive visual or edit instruction..." class="sm:col-span-2 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
        <div class="flex gap-2">
          <select id="img-ratio" class="px-2.5 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
            <option value="1:1">1:1</option>
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="4:3">4:3</option>
          </select>
          <select id="img-model" class="flex-1 px-2.5 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
            <option value="gemini-nano-banana-2.1">Nano Banana 2.1</option>
            <option value="gemini-3-pro-image">Gemini 3 Pro Image</option>
          </select>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <label class="text-xs text-[var(--beacon-text-secondary)]">
          Optional base image to edit: <input id="img-edit-file" type="file" accept="image/*" class="ml-2 text-xs" />
        </label>
        <button id="img-run-btn" class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm">Generate Image</button>
      </div>
      ${
        generatedImageUrl
          ? `<div class="pt-2"><img src="${escapeHtml(generatedImageUrl)}" alt="Generated visual" referrerpolicy="no-referrer" class="max-h-96 rounded-xl border border-[var(--beacon-border)]" /></div>`
          : ''
      }
    </div>
  `;
}

function wireImageTab(container: HTMLElement): void {
  const runImage = async () => {
    const prompt = container.querySelector<HTMLInputElement>('#img-prompt')?.value.trim();
    const aspectRatio = container.querySelector<HTMLSelectElement>('#img-ratio')?.value || '1:1';
    const model = container.querySelector<HTMLSelectElement>('#img-model')?.value || 'gemini-nano-banana-2.1';
    const file = container.querySelector<HTMLInputElement>('#img-edit-file')?.files?.[0];
    if (!prompt) return;
    try {
      const ref = file ? await readFileAsBase64(file) : null;
      const res = await generateOrEditImage({
        prompt,
        aspectRatio,
        model,
        imageBase64: ref?.base64 ?? null,
        imageMimeType: ref?.mimeType,
      });
      generatedImageUrl = res.imageUrl;
      renderMediaStudioPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Image generation failed', 'error');
    }
  };
  container.querySelector('#img-run-btn')?.addEventListener('click', () => void runImage());
  container.querySelector<HTMLInputElement>('#img-prompt')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runImage();
    }
  });
}

function renderVideoTabHtml(): string {
  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
        <h2 class="text-sm font-semibold">Image-to-Video Animation (Gemini Omni 1.2 Flash — Paid Tier)</h2>
        <input id="vid-anim-file" type="file" accept="image/*" class="text-xs" />
        <input id="vid-anim-prompt" type="text" placeholder="Motion prompt (e.g., Smooth orbital camera pan)..." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
        <div class="flex justify-between items-center">
          <select id="vid-anim-ratio" class="px-3 py-1.5 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
            <option value="16:9">16:9 Landscape</option>
            <option value="9:16">9:16 Portrait</option>
          </select>
          <button id="vid-anim-btn" class="px-4 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold">Animate Video</button>
        </div>
        ${generatedVideoUrl ? `<video controls src="${escapeHtml(generatedVideoUrl)}" class="w-full rounded-xl"></video>` : ''}
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-3">
        <h2 class="text-sm font-semibold">Video Understanding (Gemini 4 Neon — Paid Tier)</h2>
        <input id="vid-analyze-file" type="file" accept="video/*" class="text-xs" />
        <input id="vid-analyze-prompt" type="text" value="Summarize key events, spoken topics, and business insights." class="w-full px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs" />
        <div class="flex justify-end">
          <button id="vid-analyze-btn" class="px-4 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">Analyze Video</button>
        </div>
        ${videoAnalysisText ? `<div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs whitespace-pre-wrap">${escapeHtml(videoAnalysisText)}</div>` : ''}
      </div>
    </div>
  `;
}

function wireVideoTab(container: HTMLElement): void {
  container.querySelector('#vid-anim-btn')?.addEventListener('click', async () => {
    const file = container.querySelector<HTMLInputElement>('#vid-anim-file')?.files?.[0];
    const prompt = container.querySelector<HTMLInputElement>('#vid-anim-prompt')?.value.trim();
    const aspectRatio = (container.querySelector<HTMLSelectElement>('#vid-anim-ratio')?.value as '16:9' | '9:16') || '16:9';
    if (!file || !prompt) return;
    try {
      const { base64, mimeType } = await readFileAsBase64(file);
      const res = await animateImageToVideo({ prompt, imageBase64: base64, imageMimeType: mimeType, aspectRatio });
      generatedVideoUrl = res.videoUrl;
      renderMediaStudioPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Video animation failed', 'error');
    }
  });

  container.querySelector('#vid-analyze-btn')?.addEventListener('click', async () => {
    const file = container.querySelector<HTMLInputElement>('#vid-analyze-file')?.files?.[0];
    const prompt = container.querySelector<HTMLInputElement>('#vid-analyze-prompt')?.value.trim() || 'Analyze this video.';
    if (!file) return;
    try {
      const { base64, mimeType } = await readFileAsBase64(file);
      const res = await analyzeVideoContent({ videoBase64: base64, mimeType, prompt });
      videoAnalysisText = res.analysis;
      renderMediaStudioPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Video analysis failed', 'error');
    }
  });
}

function renderMusicTabHtml(): string {
  return `
    <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-4">
      <h2 class="text-sm font-semibold">Music Composition (Lyria 3 — Paid Tier)</h2>
      <div class="flex flex-col sm:flex-row gap-3">
        <input id="music-prompt" type="text" placeholder="Describe track genre, mood, instruments, or lyrics..." class="flex-1 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm" />
        <select id="music-model" class="px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
          <option value="lyria-3-clip-preview">Lyria 3 Clip (30s)</option>
          <option value="lyria-3-pro-preview">Lyria 3 Pro (Full)</option>
        </select>
        <button id="music-run-btn" class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm">Compose</button>
      </div>
      ${generatedMusicUrl ? `<audio controls src="${escapeHtml(generatedMusicUrl)}" class="w-full"></audio>` : ''}
      ${generatedMusicLyrics ? `<div class="rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs whitespace-pre-wrap">${escapeHtml(generatedMusicLyrics)}</div>` : ''}
    </div>
  `;
}

function wireMusicTab(container: HTMLElement): void {
  const runMusic = async () => {
    const prompt = container.querySelector<HTMLInputElement>('#music-prompt')?.value.trim();
    const model = container.querySelector<HTMLSelectElement>('#music-model')?.value || 'lyria-3-clip-preview';
    if (!prompt) return;
    try {
      const res = await generateMusicTrack({ prompt, model });
      generatedMusicUrl = res.audioDataUrl;
      generatedMusicLyrics = res.lyrics || '';
      renderMediaStudioPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Music generation failed', 'error');
    }
  };
  container.querySelector('#music-run-btn')?.addEventListener('click', () => void runMusic());
  container.querySelector<HTMLInputElement>('#music-prompt')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runMusic();
    }
  });
}

let apiHealthSnapshot = '';

export function renderApiDocsPanel(container: HTMLElement): void {
  const endpoints = [
    ['GET', '/api/v1/health', 'Service readiness, Gemini server availability, and model/tool catalog'],
    ['POST', '/api/v1/chat/stream', 'SSE streaming chat with Search Grounding, High Thinking, and RAG context'],
    ['POST', '/api/v1/agents/generate-config', 'Structured JSON schema generation for custom BEACON agents'],
    ['POST', '/api/v1/rag/embed', 'Batch vector embeddings via gemini-embedding-2'],
    ['POST', '/api/v1/crawler/fetch', 'SSRF-protected public web fetcher with robots.txt policy'],
    ['GET', '/api/v1/datasets/search', 'Live Hugging Face, GitHub, and World Bank dataset discovery'],
    ['POST', '/api/v1/research/run', 'Grounded Google Search + URL Context executive research report'],
    ['POST', '/api/v1/media/tts', 'Text-to-speech synthesis via gemini-3.8-flash-tts'],
    ['POST', '/api/v1/media/transcribe', 'Audio speech-to-text via gemini-3.5-transcribe'],
    ['POST', '/api/v1/media/image', 'Image generation & editing via Nano Banana 2.1 / Gemini 3 Pro Image'],
    ['POST', '/api/v1/media/video-animate', 'Image-to-video via gemini-omni-1.2-flash Interactions API'],
    ['POST', '/api/v1/media/video-analyze', 'Video understanding via gemini-4-neon'],
    ['POST', '/api/v1/media/music', 'Audio composition via lyria-3-clip-preview / lyria-3-pro-preview'],
    ['WS', '/ws/live', 'Bidirectional 16kHz/24kHz PCM voice stream via gemini-3.8-live'],
  ];

  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">API &amp; Documentation</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">Versioned server endpoints powering BEACON Web &amp; Spatial XR clients.</p>
        </div>
        <button id="api-ping-btn" class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs">Test /api/v1/health</button>
      </div>
      ${apiHealthSnapshot ? `<pre class="p-4 rounded-2xl bg-[#090d18] border border-[var(--beacon-border)] text-xs font-mono text-emerald-300 overflow-x-auto max-h-56">${escapeHtml(apiHealthSnapshot)}</pre>` : ''}
      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] divide-y divide-[var(--beacon-border)]">
        ${endpoints
          .map(
            ([method, path, desc]) => `
          <div class="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div class="flex items-center gap-2.5">
              <span class="px-2 py-0.5 rounded font-mono font-semibold ${method === 'GET' ? 'bg-emerald-500/15 text-emerald-400' : method === 'WS' ? 'bg-violet-500/15 text-violet-400' : 'bg-sky-500/15 text-sky-400'}">${method}</span>
              <span class="font-mono font-semibold">${path}</span>
            </div>
            <span class="text-[var(--beacon-text-secondary)]">${desc}</span>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  container.querySelector('#api-ping-btn')?.addEventListener('click', async () => {
    try {
      const h = await fetchServerHealth();
      apiHealthSnapshot = JSON.stringify({ status: h.status, service: h.service, geminiConfigured: h.geminiConfigured, modelsCount: h.models.length, toolsCount: h.tools.length }, null, 2);
      renderApiDocsPanel(container);
    } catch (err) {
      apiHealthSnapshot = err instanceof Error ? err.message : String(err);
      renderApiDocsPanel(container);
    }
  });
}

let latestMetrics: ServerMetrics | null = null;
let metricsLoadedOnce = false;
let metricsBusy = false;

export function renderAnalyticsPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  container.innerHTML = `
    <div class="max-w-7xl mx-auto space-y-5">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold">Analytics &amp; Audit Logs</h1>
          <p class="text-sm text-[var(--beacon-text-secondary)]">Live server telemetry and immutable append-only workspace audit records.</p>
        </div>
        <div class="flex gap-2">
          <button id="refresh-metrics-btn" class="px-3.5 py-2 rounded-xl border border-[var(--beacon-border)] text-xs font-semibold">Refresh Server Metrics</button>
          <button id="export-audit-btn" class="px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-semibold">Export Audit JSON</button>
        </div>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4">
          <div class="text-xs text-[var(--beacon-text-secondary)]">API Requests</div>
          <div class="text-2xl font-bold mt-1">${latestMetrics?.totalRequests ?? 0}</div>
        </div>
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4">
          <div class="text-xs text-[var(--beacon-text-secondary)]">API Errors</div>
          <div class="text-2xl font-bold mt-1 text-red-500 dark:text-red-400">${latestMetrics?.totalErrors ?? 0}</div>
        </div>
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4">
          <div class="text-xs text-[var(--beacon-text-secondary)]">Avg Latency</div>
          <div class="text-2xl font-bold mt-1">${latestMetrics?.avgLatencyMs ?? 0} ms</div>
        </div>
        <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4">
          <div class="text-xs text-[var(--beacon-text-secondary)]">Audit Events</div>
          <div class="text-2xl font-bold mt-1">${s.auditLogs.length}</div>
        </div>
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-4 space-y-2">
        <h2 class="text-sm font-semibold">Audit Log Stream</h2>
        <div class="space-y-1.5 max-h-96 overflow-y-auto">
          ${
            s.auditLogs.length === 0
              ? `<div class="text-xs text-[var(--beacon-text-muted)] py-6 text-center">No audit events recorded yet.</div>`
              : s.auditLogs
                  .map(
                    (l) => `
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-xs">
                    <div class="flex items-center gap-2 min-w-0">
                      <span class="px-2 py-0.5 rounded text-[10px] font-semibold ${l.status === 'error' ? 'bg-red-500/15 text-red-700 dark:text-red-400' : l.status === 'warning' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-400' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'}">${escapeHtml(l.module)}</span>
                      <span class="font-mono text-[11px]">${escapeHtml(l.action)}</span>
                      <span class="text-[var(--beacon-text-secondary)] truncate">${escapeHtml(l.summary)}</span>
                    </div>
                    <span class="text-[11px] text-[var(--beacon-text-muted)] shrink-0">${formatRelativeTime(l.createdAt)}</span>
                  </div>`
                  )
                  .join('')
          }
        </div>
      </div>
    </div>
  `;

  if (!metricsLoadedOnce && !metricsBusy) {
    metricsLoadedOnce = true;
    metricsBusy = true;
    void fetchServerMetrics()
      .then((m) => {
        latestMetrics = m;
        renderAnalyticsPanel(container);
      })
      .catch(() => undefined)
      .finally(() => {
        metricsBusy = false;
      });
  }

  container.querySelector('#refresh-metrics-btn')?.addEventListener('click', async () => {
    if (metricsBusy) return;
    metricsBusy = true;
    try {
      latestMetrics = await fetchServerMetrics();
      renderAnalyticsPanel(container);
    } catch (err) {
      beaconStore.pushToast(err instanceof Error ? err.message : 'Unable to fetch metrics', 'error');
    } finally {
      metricsBusy = false;
    }
  });

  container.querySelector('#export-audit-btn')?.addEventListener('click', () => {
    downloadTextFile('beacon_audit_logs.json', JSON.stringify(beaconStore.state.auditLogs, null, 2), 'application/json');
  });
}

export function renderSettingsPanel(container: HTMLElement): void {
  const s = beaconStore.state;
  const textModels = BEACON_MODELS.filter((m) => m.category === 'text' || m.category === 'reasoning');

  container.innerHTML = `
    <div class="max-w-4xl mx-auto space-y-5">
      <div>
        <h1 class="text-xl font-bold">Workspace Settings</h1>
        <p class="text-sm text-[var(--beacon-text-secondary)]">Appearance, default model preferences, and Google account session controls.</p>
      </div>

      <div class="rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-5 space-y-5">
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-[var(--beacon-text-muted)] mb-2">Theme Appearance</label>
          <div class="flex flex-wrap gap-2">
            ${(['dark', 'light', 'system'] as const)
              .map(
                (t) => `
              <button data-set-theme="${t}" class="px-4 py-2 rounded-xl border text-xs font-semibold capitalize ${
                s.theme === t ? 'border-sky-400 bg-sky-500/15 text-sky-400' : 'border-[var(--beacon-border)] hover:bg-[var(--beacon-surface-elevated)]'
              }">${t}</button>`
              )
              .join('')}
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-[var(--beacon-text-muted)] mb-2">Default Chat Model</label>
          <select id="settings-model" class="w-full sm:w-80 px-3 py-2 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] text-sm">
            ${textModels
              .map(
                (m) =>
                  `<option value="${escapeHtml(m.id)}" ${s.defaultModel === m.id ? 'selected' : ''}>${escapeHtml(m.label)} (${m.tier})</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="pt-4 border-t border-[var(--beacon-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div class="text-sm font-semibold">Google Account &amp; Workspace Session</div>
            <div class="text-xs text-[var(--beacon-text-secondary)]">
              ${s.user ? `Signed in as ${escapeHtml(s.user.email || s.user.displayName || 'Google User')}` : 'Not signed in — running in local browser session.'}
              · Storage: <strong>${s.firestoreReady ? 'Cloud Firestore' : 'Local IndexedDB (Browser)'}</strong>
            </div>
          </div>
          ${
            s.user
              ? `<button id="settings-signout" class="px-4 py-2 rounded-xl border border-red-500/40 text-red-400 hover:bg-red-500/10 text-xs font-semibold">Sign Out</button>`
              : `<button id="settings-signin" class="gsi-material-button">Sign in with Google</button>`
          }
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLElement>('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      beaconStore.setTheme(btn.dataset.setTheme as never);
    });
  });

  container.querySelector<HTMLSelectElement>('#settings-model')?.addEventListener('change', (e) => {
    beaconStore.setDefaultModel((e.target as HTMLSelectElement).value);
  });

  container.querySelector('#settings-signin')?.addEventListener('click', () => void beaconStore.signIn());
  container.querySelector('#settings-signout')?.addEventListener('click', () => void beaconStore.signOut());
}
