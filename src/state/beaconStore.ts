import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import { STARTER_AGENT_TEMPLATES } from '../constants.ts';
import type {
  AgentConfig,
  AuditLogItem,
  ChatMessage,
  CitationItem,
  Conversation,
  CrawlJob,
  KnowledgeChunk,
  KnowledgeDoc,
  KnowledgeFolder,
  NavSectionId,
  ProjectItem,
  TaskWorkflow,
  ThemeMode,
} from '../types.ts';
import {
  appendAuditLog,
  deleteAgentDoc,
  deleteConversationDoc,
  deleteKnowledgeDoc,
  deleteProjectDoc,
  deleteTaskDoc,
  getWorkspaceAccessToken,
  initFirebaseAuth,
  loadConversationMessages,
  loadKnowledgeChunks,
  makeSafeId,
  mapAgent,
  mapAuditLog,
  mapConversation,
  mapCrawlJob,
  mapFolder,
  mapKnowledgeDoc,
  mapProject,
  mapTask,
  saveAgent,
  saveChatMessage,
  saveConversation,
  saveCrawlJob,
  saveKnowledgeDocWithChunks,
  saveKnowledgeFolder,
  saveProject,
  saveTaskWorkflow,
  signInWithGoogle,
  signOutUser,
  subscribeOwnerCollection,
  testFirestoreConnection,
  toggleAgentActive,
  updateConversationMeta,
  updateTaskStatus,
  upsertUserProfile,
} from '../services/firebaseService.ts';
import { fetchServerHealth, streamChatCompletion } from '../services/geminiClient.ts';
import { buildDocumentChunks, hybridRetrieveKnowledge } from '../services/ragService.ts';
import { loadLocalSnapshot, saveLocalSnapshot } from '../utils/localDb.ts';

export type UiMode = 'workspace' | 'spatial';

export interface ToastNotice {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface BeaconState {
  user: User | null;
  hasWorkspaceToken: boolean;
  firestoreReady: boolean;
  geminiConfigured: boolean;
  syncError: string | null;
  uiMode: UiMode;
  activeNav: NavSectionId;
  sidebarCollapsed: boolean;
  inspectorOpen: boolean;
  commandPaletteOpen: boolean;
  theme: ThemeMode;
  defaultModel: string;

  projects: ProjectItem[];
  activeProjectId: string;

  customAgents: AgentConfig[];
  activeAgentId: string;

  conversations: Conversation[];
  activeConversationId: string;
  messagesByConv: Map<string, ChatMessage[]>;
  isStreaming: boolean;

  folders: KnowledgeFolder[];
  knowledgeDocs: KnowledgeDoc[];
  chunksByDoc: Map<string, KnowledgeChunk[]>;

  tasks: TaskWorkflow[];
  crawlJobs: CrawlJob[];
  auditLogs: AuditLogItem[];
  toasts: ToastNotice[];
}

const DEFAULT_FOLDERS: KnowledgeFolder[] = [
  {
    id: 'folder-workspace-general',
    name: 'Workspace Knowledge',
    folderType: 'workspace',
    parentId: '',
    description: 'Shared business intelligence, SOPs, and executive briefs.',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'folder-crawled-web',
    name: 'Crawled Web Sources',
    folderType: 'crawled',
    parentId: '',
    description: 'Verified web pages captured via BEACON SSRF-safe Crawler.',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'folder-datasets-approved',
    name: 'Approved Datasets',
    folderType: 'dataset',
    parentId: '',
    description: 'Reviewed public datasets indexed into Knowledge Hub RAG.',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
];

type StoreListener = (state: BeaconState) => void;

class BeaconStore {
  public state: BeaconState = {
    user: null,
    hasWorkspaceToken: false,
    firestoreReady: false,
    geminiConfigured: true,
    syncError: null,
    uiMode: 'workspace',
    activeNav: 'overview',
    sidebarCollapsed: false,
    inspectorOpen: false,
    commandPaletteOpen: false,
    theme: (localStorage.getItem('beacon_theme') as ThemeMode) || 'dark',
    defaultModel: localStorage.getItem('beacon_default_model') || 'gemini-4-hydrogen',

    projects: [],
    activeProjectId: '',

    customAgents: [],
    activeAgentId: STARTER_AGENT_TEMPLATES[0].id,

    conversations: [],
    activeConversationId: '',
    messagesByConv: new Map(),
    isStreaming: false,

    folders: [...DEFAULT_FOLDERS],
    knowledgeDocs: [],
    chunksByDoc: new Map(),

    tasks: [],
    crawlJobs: [],
    auditLogs: [],
    toasts: [],
  };

  private listeners = new Set<StoreListener>();
  private signOutHooks = new Set<() => void>();
  private firestoreUnsubs: Unsubscribe[] = [];
  private authUnsub: Unsubscribe | null = null;
  private initialized = false;
  private hydratedKey: string | null = null;
  private persistTimer: number | null = null;

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onSignOut(hook: () => void): () => void {
    this.signOutHooks.add(hook);
    return () => this.signOutHooks.delete(hook);
  }

  private runSignOutHooks(): void {
    for (const hook of this.signOutHooks) {
      try {
        hook();
      } catch {
        // ignore isolated cleanup failures
      }
    }
  }

  private emit(): void {
    for (const fn of this.listeners) {
      fn(this.state);
    }
    if (this.hydratedKey && !this.state.isStreaming) {
      this.scheduleLocalSave();
    }
  }

  private async hydrateFromLocal(key: string): Promise<boolean> {
    const snap = await loadLocalSnapshot(key);
    this.hydratedKey = key;
    if (!snap) return false;

    this.state.projects = Array.isArray(snap.projects) ? snap.projects : [];
    this.state.customAgents = Array.isArray(snap.customAgents) ? snap.customAgents : [];
    this.state.conversations = Array.isArray(snap.conversations) ? snap.conversations : [];
    this.state.messagesByConv = new Map(Array.isArray(snap.messagesByConv) ? snap.messagesByConv : []);

    const mergedFolders = [...DEFAULT_FOLDERS];
    if (Array.isArray(snap.folders)) {
      for (const item of snap.folders) {
        if (!mergedFolders.some((f) => f.id === item.id)) {
          mergedFolders.push(item);
        }
      }
    }
    this.state.folders = mergedFolders;
    this.state.knowledgeDocs = Array.isArray(snap.knowledgeDocs) ? snap.knowledgeDocs : [];
    this.state.chunksByDoc = new Map(Array.isArray(snap.chunksByDoc) ? snap.chunksByDoc : []);
    this.state.tasks = Array.isArray(snap.tasks) ? snap.tasks : [];
    this.state.crawlJobs = Array.isArray(snap.crawlJobs) ? snap.crawlJobs : [];
    this.state.auditLogs = Array.isArray(snap.auditLogs) ? snap.auditLogs : [];

    if (
      this.state.conversations.length > 0 &&
      !this.state.conversations.some((c) => c.id === this.state.activeConversationId)
    ) {
      this.state.activeConversationId = this.state.conversations[0].id;
    }
    return true;
  }

  private scheduleLocalSave(): void {
    const targetKey = `beacon_${this.state.user?.uid || 'guest'}`;
    if (this.persistTimer !== null) {
      window.clearTimeout(this.persistTimer);
    }
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      void saveLocalSnapshot(targetKey, {
        projects: this.state.projects,
        customAgents: this.state.customAgents,
        conversations: this.state.conversations,
        messagesByConv: Array.from(this.state.messagesByConv.entries()),
        folders: this.state.folders,
        knowledgeDocs: this.state.knowledgeDocs,
        chunksByDoc: Array.from(this.state.chunksByDoc.entries()),
        tasks: this.state.tasks,
        crawlJobs: this.state.crawlJobs,
        auditLogs: this.state.auditLogs,
        updatedAt: Date.now(),
      });
    }, 200);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.applyTheme(this.state.theme);

    await this.hydrateFromLocal('beacon_guest');
    if (this.state.conversations.length === 0) {
      this.ensureLocalStarterConversation();
    }
    this.emit();

    void fetchServerHealth()
      .then((h) => {
        this.state.geminiConfigured = h.geminiConfigured;
        this.emit();
      })
      .catch(() => {
        this.state.geminiConfigured = false;
        this.emit();
      });

    this.state.firestoreReady = await testFirestoreConnection();
    this.emit();

    this.authUnsub = initFirebaseAuth(
      (user, hasToken) => {
        void (async () => {
          this.state.user = user;
          this.state.hasWorkspaceToken = hasToken || Boolean(getWorkspaceAccessToken());
          this.state.syncError = null;

          const userKey = `beacon_${user.uid}`;
          const hadUserSnap = await this.hydrateFromLocal(userKey);
          if (this.state.conversations.length === 0) {
            this.ensureLocalStarterConversation();
          }
          if (!hadUserSnap) {
            this.scheduleLocalSave();
          }

          if (this.state.firestoreReady) {
            this.startFirestoreSubscriptions(user.uid);
            void upsertUserProfile(
              user.uid,
              user.displayName || user.email || 'BEACON User',
              this.state.theme,
              this.state.defaultModel
            ).catch((err) => {
              this.handleCloudError('Profile sync', err);
            });
          }
          this.emit();
        })();
      },
      () => {
        this.stopFirestoreSubscriptions();
        this.state.user = null;
        this.state.hasWorkspaceToken = false;
        this.state.activeProjectId = '';
        this.state.syncError = null;
        this.state.isStreaming = false;
        this.runSignOutHooks();
        void this.hydrateFromLocal('beacon_guest').then(() => {
          if (this.state.conversations.length === 0) {
            this.ensureLocalStarterConversation();
          }
          this.emit();
        });
      }
    );
  }

  dispose(): void {
    if (this.persistTimer !== null) {
      window.clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.stopFirestoreSubscriptions();
    this.authUnsub?.();
    this.authUnsub = null;
  }

  private ensureLocalStarterConversation(): void {
    const conv: Conversation = {
      id: makeSafeId('conv'),
      projectId: '',
      agentId: this.state.activeAgentId,
      title: 'Executive Briefing Session',
      model: this.state.defaultModel,
      pinned: false,
      archived: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.conversations = [conv];
    this.state.activeConversationId = conv.id;
    this.state.messagesByConv.set(conv.id, [
      {
        id: makeSafeId('msg'),
        role: 'assistant',
        content:
          'Welcome to **BEACON** — *Your Business. Intelligently Connected.*\n\nAsk me to research a market, summarize Knowledge Hub documents, design a specialized agent, or plan a workflow. Toggle **Web Search** for live citations or **RAG Context** to ground responses in your uploaded workspace files.',
        model: this.state.defaultModel,
        createdAt: Date.now(),
      },
    ]);
  }

  private handleCloudError(label: string, err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err);
    this.state.syncError = `${label}: ${msg.slice(0, 140)}`;
    this.emit();
  }

  private startFirestoreSubscriptions(uid: string): void {
    this.stopFirestoreSubscriptions();

    this.firestoreUnsubs.push(
      subscribeOwnerCollection('projects', uid, mapProject, (items) => {
        this.state.projects = items;
        this.emit();
      }, (e) => this.handleCloudError('Projects sync', e)),

      subscribeOwnerCollection('agents', uid, mapAgent, (items) => {
        this.state.customAgents = items;
        this.emit();
      }, (e) => this.handleCloudError('Agents sync', e)),

      subscribeOwnerCollection('conversations', uid, mapConversation, (items) => {
        if (items.length > 0) {
          this.state.conversations = items;
          if (!items.some((c) => c.id === this.state.activeConversationId)) {
            this.state.activeConversationId = items[0].id;
          }
          if (this.state.activeConversationId) {
            void this.loadMessagesForConversation(this.state.activeConversationId);
          }
        }
        this.emit();
      }, (e) => this.handleCloudError('Conversations sync', e)),

      subscribeOwnerCollection('knowledge_folders', uid, mapFolder, (items) => {
        const merged = [...DEFAULT_FOLDERS];
        for (const item of items) {
          if (!merged.some((f) => f.id === item.id)) {
            merged.push(item);
          }
        }
        this.state.folders = merged;
        this.emit();
      }, (e) => this.handleCloudError('Folders sync', e)),

      subscribeOwnerCollection('knowledge_docs', uid, mapKnowledgeDoc, (items) => {
        this.state.knowledgeDocs = items;
        for (const d of items) {
          if (!this.state.chunksByDoc.has(d.id)) {
            void loadKnowledgeChunks(uid, d.id)
              .then((chunks) => {
                this.state.chunksByDoc.set(d.id, chunks);
                this.emit();
              })
              .catch(() => undefined);
          }
        }
        this.emit();
      }, (e) => this.handleCloudError('Knowledge sync', e)),

      subscribeOwnerCollection('tasks', uid, mapTask, (items) => {
        this.state.tasks = items;
        this.emit();
      }, (e) => this.handleCloudError('Tasks sync', e)),

      subscribeOwnerCollection('crawl_jobs', uid, mapCrawlJob, (items) => {
        this.state.crawlJobs = items;
        this.emit();
      }, (e) => this.handleCloudError('Crawl jobs sync', e)),

      subscribeOwnerCollection('audit_logs', uid, mapAuditLog, (items) => {
        this.state.auditLogs = items.slice(0, 60);
        this.emit();
      }, (e) => this.handleCloudError('Audit log sync', e))
    );
  }

  private stopFirestoreSubscriptions(): void {
    for (const unsub of this.firestoreUnsubs) {
      unsub();
    }
    this.firestoreUnsubs = [];
  }

  getAllAgents(): AgentConfig[] {
    const customIds = new Set(this.state.customAgents.map((a) => a.id));
    const templates = STARTER_AGENT_TEMPLATES.filter((t) => !customIds.has(t.id));
    return [...this.state.customAgents, ...templates];
  }

  getActiveAgent(): AgentConfig {
    return (
      this.getAllAgents().find((a) => a.id === this.state.activeAgentId) ??
      STARTER_AGENT_TEMPLATES[0]
    );
  }

  setNav(nav: NavSectionId): void {
    this.state.activeNav = nav;
    this.state.commandPaletteOpen = false;
    this.emit();
  }

  setActiveAgent(agentId: string): void {
    this.state.activeAgentId = agentId;
    this.emit();
  }

  setActiveProject(projectId: string): void {
    this.state.activeProjectId = projectId;
    this.emit();
  }

  setUiMode(mode: UiMode): void {
    this.state.uiMode = mode;
    const root = document.getElementById('beacon-root');
    if (root) {
      root.classList.toggle('beacon-active', mode === 'workspace');
    }
    this.emit();
  }

  toggleSidebar(): void {
    this.state.sidebarCollapsed = !this.state.sidebarCollapsed;
    this.emit();
  }

  toggleInspector(open?: boolean): void {
    this.state.inspectorOpen = open ?? !this.state.inspectorOpen;
    this.emit();
  }

  toggleCommandPalette(open?: boolean): void {
    this.state.commandPaletteOpen = open ?? !this.state.commandPaletteOpen;
    this.emit();
  }

  setTheme(theme: ThemeMode): void {
    this.state.theme = theme;
    localStorage.setItem('beacon_theme', theme);
    this.applyTheme(theme);
    if (this.state.user && this.state.firestoreReady) {
      void upsertUserProfile(
        this.state.user.uid,
        this.state.user.displayName || 'BEACON User',
        theme,
        this.state.defaultModel
      ).catch(() => undefined);
    }
    this.emit();
  }

  applyTheme(theme: ThemeMode): void {
    const html = document.documentElement;
    const resolved =
      theme === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : theme;
    html.classList.remove('dark', 'light');
    html.classList.add(resolved);
  }

  setDefaultModel(model: string): void {
    this.state.defaultModel = model;
    localStorage.setItem('beacon_default_model', model);
    if (this.state.user && this.state.firestoreReady) {
      void upsertUserProfile(
        this.state.user.uid,
        this.state.user.displayName || 'BEACON User',
        this.state.theme,
        model
      ).catch(() => undefined);
    }
    this.pushToast(`Default model set to ${model}`, 'info');
    this.emit();
  }

  pushToast(message: string, tone: ToastNotice['tone'] = 'info'): void {
    const id = makeSafeId('toast');
    this.state.toasts = [...this.state.toasts, { id, message, tone }];
    this.emit();
    setTimeout(() => {
      this.state.toasts = this.state.toasts.filter((t) => t.id !== id);
      this.emit();
    }, 4200);
  }

  async signIn(): Promise<void> {
    try {
      const res = await signInWithGoogle();
      this.state.hasWorkspaceToken = Boolean(res.accessToken);
      this.pushToast(`Signed in as ${res.user.email || res.user.displayName}`, 'success');
      await this.logAudit('auth.signin', 'Auth', `Signed in with Google (${res.user.email})`, 'success');
      this.emit();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.pushToast(`Sign-in cancelled or failed: ${msg}`, 'error');
    }
  }

  async signOut(): Promise<void> {
    await signOutUser();
    this.state.hasWorkspaceToken = false;
    this.state.activeProjectId = '';
    this.state.syncError = null;
    this.state.isStreaming = false;
    this.runSignOutHooks();
    this.pushToast('Signed out of Google & Workspace session cleared.', 'info');
    this.emit();
  }

  async logAudit(
    action: string,
    module: string,
    summary: string,
    status: AuditLogItem['status'] = 'success'
  ): Promise<void> {
    const item: AuditLogItem = {
      id: makeSafeId('audit'),
      action,
      module,
      summary,
      status,
      createdAt: Date.now(),
    };
    this.state.auditLogs = [item, ...this.state.auditLogs].slice(0, 60);
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await appendAuditLog(this.state.user.uid, item).catch(() => undefined);
    }
  }

  async createConversation(title = 'New Conversation', agentId?: string): Promise<Conversation> {
    const conv: Conversation = {
      id: makeSafeId('conv'),
      projectId: this.state.activeProjectId,
      agentId: agentId || this.state.activeAgentId,
      title,
      model: this.state.defaultModel,
      pinned: false,
      archived: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.conversations = [conv, ...this.state.conversations];
    this.state.activeConversationId = conv.id;
    this.state.messagesByConv.set(conv.id, []);
    this.emit();

    if (this.state.user && this.state.firestoreReady) {
      await saveConversation(this.state.user.uid, conv).catch((e) =>
        this.handleCloudError('Save conversation', e)
      );
    }
    return conv;
  }

  async selectConversation(convId: string): Promise<void> {
    this.state.activeConversationId = convId;
    this.emit();
    await this.loadMessagesForConversation(convId);
  }

  async loadMessagesForConversation(convId: string): Promise<void> {
    if (!this.state.user || !this.state.firestoreReady) return;
    try {
      const loaded = await loadConversationMessages(this.state.user.uid, convId);
      if (loaded.length > 0) {
        this.state.messagesByConv.set(convId, loaded);
        this.emit();
      }
    } catch {
      // keep local messages if offline
    }
  }

  async togglePinConversation(convId: string): Promise<void> {
    const conv = this.state.conversations.find((c) => c.id === convId);
    if (!conv) return;
    conv.pinned = !conv.pinned;
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await updateConversationMeta(convId, { pinned: conv.pinned }).catch(() => undefined);
    }
  }

  async toggleArchiveConversation(convId: string): Promise<void> {
    const conv = this.state.conversations.find((c) => c.id === convId);
    if (!conv) return;
    conv.archived = !conv.archived;
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await updateConversationMeta(convId, { archived: conv.archived }).catch(() => undefined);
    }
  }

  async deleteConversation(convId: string): Promise<void> {
    this.state.conversations = this.state.conversations.filter((c) => c.id !== convId);
    this.state.messagesByConv.delete(convId);
    if (this.state.activeConversationId === convId) {
      this.state.activeConversationId = this.state.conversations[0]?.id || '';
      if (!this.state.activeConversationId) {
        this.ensureLocalStarterConversation();
      }
    }
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await deleteConversationDoc(convId).catch(() => undefined);
    }
  }

  async sendChatMessage(params: {
    prompt: string;
    model?: string;
    useSearch?: boolean;
    useRag?: boolean;
    highThinking?: boolean;
    attachment?: { data: string; mimeType: string; name?: string } | null;
  }): Promise<void> {
    if (this.state.isStreaming || !params.prompt.trim()) return;
    if (!this.state.activeConversationId) {
      await this.createConversation(params.prompt.slice(0, 48));
    }
    const convId = this.state.activeConversationId;
    const conv = this.state.conversations.find((c) => c.id === convId);
    const agent = this.getActiveAgent();
    const modelToUse = params.model || conv?.model || this.state.defaultModel;

    const history = this.state.messagesByConv.get(convId) ?? [];
    const userMsg: ChatMessage = {
      id: makeSafeId('msg'),
      role: 'user',
      content: params.attachment?.name
        ? `${params.prompt}\n\n[Attachment: ${params.attachment.name}]`
        : params.prompt,
      model: modelToUse,
      createdAt: Date.now(),
    };
    const assistantMsg: ChatMessage = {
      id: makeSafeId('msg'),
      role: 'assistant',
      content: '',
      model: modelToUse,
      citations: [],
      createdAt: Date.now() + 1,
    };

    const nextMessages = [...history, userMsg, assistantMsg];
    this.state.messagesByConv.set(convId, nextMessages);
    this.state.isStreaming = true;
    if (conv) {
      conv.updatedAt = Date.now();
    }

    if (conv && (conv.title === 'New Conversation' || conv.title === 'Executive Briefing Session') && history.length <= 1) {
      conv.title = params.prompt.slice(0, 48);
      if (this.state.user && this.state.firestoreReady) {
        void updateConversationMeta(convId, { title: conv.title }).catch(() => undefined);
      }
    }
    this.emit();

    if (this.state.user && this.state.firestoreReady) {
      void saveChatMessage(this.state.user.uid, convId, userMsg).catch(() => undefined);
    }

    let ragContext = '';
    const ragCitations: CitationItem[] = [];
    if (params.useRag !== false && this.state.knowledgeDocs.length > 0) {
      const hits = await hybridRetrieveKnowledge(
        params.prompt,
        this.state.knowledgeDocs,
        this.state.chunksByDoc,
        4
      );
      if (hits.length > 0) {
        ragContext = hits
          .map((h, i) => `[Doc ${i + 1}: ${h.doc.title} (${h.mode})]\n${h.snippet}`)
          .join('\n\n');
        for (const h of hits) {
          ragCitations.push({
            title: h.doc.title,
            url: h.doc.sourceUrl || undefined,
            sourceType: 'knowledge',
            snippet: h.snippet.slice(0, 140),
          });
        }
      }
    }

    try {
      const apiMessages = nextMessages
        .filter((m) => m.id !== assistantMsg.id)
        .slice(-14)
        .map((m) => ({ role: m.role, content: m.content }));

      await streamChatCompletion({
        messages: apiMessages,
        model: modelToUse,
        systemInstruction: `${agent.instructions}\nActive Agent: ${agent.name} (${agent.category}).`,
        useSearch: Boolean(params.useSearch),
        highThinking: Boolean(params.highThinking),
        ragContext,
        attachment: params.attachment ? { data: params.attachment.data, mimeType: params.attachment.mimeType } : null,
        onDelta: (delta) => {
          assistantMsg.content += delta;
          this.emit();
        },
        onCitations: (webCitations) => {
          assistantMsg.citations = [...ragCitations, ...webCitations];
          this.emit();
        },
      });

      if (ragCitations.length > 0 && (!assistantMsg.citations || assistantMsg.citations.length === 0)) {
        assistantMsg.citations = ragCitations;
      }

      if (this.state.user && this.state.firestoreReady) {
        await saveChatMessage(this.state.user.uid, convId, assistantMsg).catch(() => undefined);
      }
      await this.logAudit('chat.stream', 'Chat', `Completed response via ${modelToUse}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      assistantMsg.content = `**Request Error:** ${msg}`;
      this.pushToast(msg, 'error');
      await this.logAudit('chat.stream', 'Chat', msg, 'error');
    } finally {
      this.state.isStreaming = false;
      this.emit();
    }
  }

  async saveCustomAgent(agent: Omit<AgentConfig, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<AgentConfig> {
    const full: AgentConfig = {
      id: agent.id || makeSafeId('agent'),
      name: agent.name,
      category: agent.category,
      description: agent.description,
      instructions: agent.instructions,
      model: agent.model || 'gemini-4-hydrogen',
      tools: agent.tools,
      knowledgeScope: agent.knowledgeScope || 'all',
      isActive: agent.isActive ?? true,
      version: agent.version ?? 1,
      isTemplate: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const existingIdx = this.state.customAgents.findIndex((a) => a.id === full.id);
    if (existingIdx >= 0) {
      this.state.customAgents[existingIdx] = full;
    } else {
      this.state.customAgents = [full, ...this.state.customAgents];
    }
    this.state.activeAgentId = full.id;
    this.emit();

    if (this.state.user && this.state.firestoreReady) {
      await saveAgent(this.state.user.uid, full).catch((e) => this.handleCloudError('Save agent', e));
    }
    await this.logAudit('agent.save', 'Agents', `Saved agent "${full.name}"`, 'success');
    this.pushToast(`Agent "${full.name}" saved.`, 'success');
    return full;
  }

  async setAgentEnabled(agentId: string, isActive: boolean): Promise<void> {
    const custom = this.state.customAgents.find((a) => a.id === agentId);
    if (custom) {
      custom.isActive = isActive;
      this.emit();
      if (this.state.user && this.state.firestoreReady) {
        await toggleAgentActive(agentId, isActive).catch(() => undefined);
      }
    }
  }

  async removeAgent(agentId: string): Promise<void> {
    this.state.customAgents = this.state.customAgents.filter((a) => a.id !== agentId);
    if (this.state.activeAgentId === agentId) {
      this.state.activeAgentId = STARTER_AGENT_TEMPLATES[0].id;
    }
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await deleteAgentDoc(agentId).catch(() => undefined);
    }
    this.pushToast('Agent deleted.', 'info');
  }

  async createKnowledgeFolder(name: string, folderType: KnowledgeFolder['folderType'], description: string): Promise<void> {
    const folder: KnowledgeFolder = {
      id: makeSafeId('folder'),
      name,
      folderType,
      parentId: '',
      description,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.folders = [...this.state.folders, folder];
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await saveKnowledgeFolder(this.state.user.uid, folder).catch((e) =>
        this.handleCloudError('Create folder', e)
      );
    }
    this.pushToast(`Folder "${name}" created.`, 'success');
  }

  async ingestKnowledgeDocument(params: {
    title: string;
    content: string;
    folderId?: string;
    sourceType: KnowledgeDoc['sourceType'];
    sourceUrl?: string;
    mimeType?: string;
    license?: string;
  }): Promise<KnowledgeDoc> {
    const docId = makeSafeId('doc');
    const chunks = await buildDocumentChunks(docId, params.content);
    const docItem: KnowledgeDoc = {
      id: docId,
      folderId: params.folderId || 'folder-workspace-general',
      title: params.title,
      sourceType: params.sourceType,
      sourceUrl: params.sourceUrl || '',
      mimeType: params.mimeType || 'text/plain',
      content: params.content.slice(0, 120000),
      summary: params.content.slice(0, 240).replace(/\s+/g, ' ').trim(),
      chunkCount: chunks.length,
      status: 'indexed',
      license: params.license || 'Internal',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.state.knowledgeDocs = [docItem, ...this.state.knowledgeDocs];
    this.state.chunksByDoc.set(docId, chunks);
    this.emit();

    if (this.state.user && this.state.firestoreReady) {
      await saveKnowledgeDocWithChunks(this.state.user.uid, docItem, chunks).catch((e) =>
        this.handleCloudError('Save Knowledge doc', e)
      );
    }
    await this.logAudit(
      'knowledge.ingest',
      'Knowledge Hub',
      `Indexed "${docItem.title}" (${chunks.length} chunks, RAG only)`,
      'success'
    );
    this.pushToast(`Indexed "${docItem.title}" into Knowledge Hub (${chunks.length} chunks).`, 'success');
    return docItem;
  }

  async removeKnowledgeDoc(docId: string): Promise<void> {
    this.state.knowledgeDocs = this.state.knowledgeDocs.filter((d) => d.id !== docId);
    this.state.chunksByDoc.delete(docId);
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await deleteKnowledgeDoc(docId).catch(() => undefined);
    }
    this.pushToast('Document removed from Knowledge Hub.', 'info');
  }

  async saveProjectItem(input: {
    id?: string;
    title: string;
    description: string;
    instructions: string;
    status?: ProjectItem['status'];
  }): Promise<void> {
    const project: ProjectItem = {
      id: input.id || makeSafeId('proj'),
      title: input.title,
      description: input.description,
      instructions: input.instructions,
      status: input.status || 'active',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const idx = this.state.projects.findIndex((p) => p.id === project.id);
    if (idx >= 0) this.state.projects[idx] = project;
    else this.state.projects = [project, ...this.state.projects];
    this.state.activeProjectId = project.id;
    this.emit();

    if (this.state.user && this.state.firestoreReady) {
      await saveProject(this.state.user.uid, project).catch((e) => this.handleCloudError('Save project', e));
    }
    await this.logAudit('project.save', 'Projects', `Saved project "${project.title}"`, 'success');
    this.pushToast(`Project "${project.title}" saved.`, 'success');
  }

  async removeProjectItem(projectId: string): Promise<void> {
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId);
    if (this.state.activeProjectId === projectId) this.state.activeProjectId = '';
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await deleteProjectDoc(projectId).catch(() => undefined);
    }
  }

  async saveTaskItem(input: {
    id?: string;
    title: string;
    description: string;
    priority: TaskWorkflow['priority'];
    requiresApproval: boolean;
    steps: string[];
    agentId?: string;
  }): Promise<TaskWorkflow> {
    const task: TaskWorkflow = {
      id: input.id || makeSafeId('task'),
      projectId: this.state.activeProjectId,
      agentId: input.agentId || this.state.activeAgentId,
      title: input.title,
      description: input.description,
      priority: input.priority,
      status: input.requiresApproval ? 'pending_approval' : 'queued',
      requiresApproval: input.requiresApproval,
      steps: input.steps,
      output: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.tasks = [task, ...this.state.tasks];
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await saveTaskWorkflow(this.state.user.uid, task).catch((e) => this.handleCloudError('Save task', e));
    }
    await this.logAudit('task.create', 'Tasks & Workflows', `Created "${task.title}"`, 'success');
    this.pushToast(`Workflow "${task.title}" created.`, 'success');
    return task;
  }

  async executeWorkflowTask(taskId: string): Promise<void> {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    task.status = 'running';
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await updateTaskStatus(taskId, 'running').catch(() => undefined);
    }

    const agent = this.getAllAgents().find((a) => a.id === task.agentId) ?? this.getActiveAgent();
    let collected = '';
    try {
      await streamChatCompletion({
        messages: [
          {
            role: 'user',
            content: `Execute the following business workflow task step-by-step and produce a clear deliverable:\n\nTitle: ${task.title}\nDescription: ${task.description}\nSteps:\n${task.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
          },
        ],
        model: agent.model || 'gemini-4-hydrogen',
        systemInstruction: agent.instructions,
        useSearch: true,
        onDelta: (delta) => {
          collected += delta;
          task.output = collected;
          this.emit();
        },
      });
      task.status = 'completed';
      if (this.state.user && this.state.firestoreReady) {
        await updateTaskStatus(taskId, 'completed', collected).catch(() => undefined);
      }
      await this.logAudit('workflow.execute', 'Tasks & Workflows', `Completed "${task.title}"`, 'success');
      this.pushToast(`Workflow "${task.title}" completed.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      task.status = 'failed';
      task.output = `Error: ${msg}`;
      if (this.state.user && this.state.firestoreReady) {
        await updateTaskStatus(taskId, 'failed', task.output).catch(() => undefined);
      }
      await this.logAudit('workflow.execute', 'Tasks & Workflows', msg, 'error');
      this.pushToast(msg, 'error');
    } finally {
      this.emit();
    }
  }

  async removeTaskItem(taskId: string): Promise<void> {
    this.state.tasks = this.state.tasks.filter((t) => t.id !== taskId);
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await deleteTaskDoc(taskId).catch(() => undefined);
    }
  }

  async recordCrawlJob(jobInput: Omit<CrawlJob, 'id' | 'createdAt' | 'updatedAt'>): Promise<void> {
    const job: CrawlJob = {
      ...jobInput,
      id: makeSafeId('crawl'),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.crawlJobs = [job, ...this.state.crawlJobs];
    this.emit();
    if (this.state.user && this.state.firestoreReady) {
      await saveCrawlJob(this.state.user.uid, job).catch(() => undefined);
    }
    await this.logAudit(
      'crawler.run',
      'Web Crawler',
      `Fetched ${job.pagesFetched} page(s) from ${job.allowedDomain}`,
      job.status === 'completed' ? 'success' : 'warning'
    );
  }
}

export const beaconStore = new BeaconStore();
