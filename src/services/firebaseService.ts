import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AgentConfig,
  AuditLogItem,
  ChatMessage,
  Conversation,
  CrawlJob,
  KnowledgeChunk,
  KnowledgeDoc,
  KnowledgeFolder,
  ProjectItem,
  TaskWorkflow,
  ThemeMode,
} from '../types.ts';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

const app = initializeApp(firebaseConfig);
const dbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = dbId ? getFirestore(app, dbId) : getFirestore(app);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}

let isSigningIn = false;
// Strictly in-memory OAuth access token cache (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{ providerId?: string | null; email?: string | null }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let firestoreAvailable = false;

export function isFirestoreAvailable(): boolean {
  return firestoreAvailable;
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    if (!dbId) {
      const probe = await fetch(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/(default)/documents/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`
      );
      if (probe.status === 404) {
        const text = await probe.text();
        if (text.includes('does not exist')) {
          console.info(
            `BEACON: Firestore database is not provisioned on project "${firebaseConfig.projectId}". Using local IndexedDB persistence while keeping Google Auth & Workspace OAuth active.`
          );
          firestoreAvailable = false;
          return false;
        }
      }
    }

    await getDocFromServer(doc(db, 'test', 'connection'));
    firestoreAvailable = true;
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('BEACON: Firestore unreachable or offline; falling back to local IndexedDB persistence.');
      firestoreAvailable = false;
      return false;
    }
    // Permission denied or missing test doc means Firestore backend IS online and reachable
    firestoreAvailable = true;
    return true;
  }
}

export function initFirebaseAuth(
  onSignedIn: (user: User, hasWorkspaceToken: boolean) => void,
  onSignedOut: () => void
): Unsubscribe {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onSignedIn(user, Boolean(cachedAccessToken));
    } else {
      cachedAccessToken = null;
      onSignedOut();
    }
  });
}

export async function signInWithGoogle(): Promise<{ user: User; accessToken: string | null }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken ?? null;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

export function isSignInPending(): boolean {
  return isSigningIn;
}

export async function signOutUser(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export function makeSafeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '');
  return `${prefix}-${rand}`.slice(0, 64);
}

function toMillis(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function clampStr(val: string, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

// --- User Profile ---
export async function upsertUserProfile(
  uid: string,
  displayName: string,
  theme: ThemeMode,
  defaultModel: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      uid: clampStr(uid, 128),
      displayName: clampStr(displayName || 'BEACON User', 120),
      theme,
      defaultModel: clampStr(defaultModel, 80),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    try {
      await updateDoc(doc(db, 'users', uid), {
        displayName: clampStr(displayName || 'BEACON User', 120),
        theme,
        defaultModel: clampStr(defaultModel, 80),
        updatedAt: serverTimestamp(),
      });
    } catch {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}

// --- Collection Subscriptions (ownerId-enforced) ---
export function subscribeOwnerCollection<T extends { createdAt?: number }>(
  collectionName: string,
  uid: string,
  mapDoc: (id: string, data: Record<string, unknown>) => T,
  onData: (items: T[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, collectionName),
    where('ownerId', '==', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, collectionName);
      } catch {
        // surfaced to caller
      }
    }
  );
}

// --- Projects ---
export function mapProject(id: string, d: Record<string, unknown>): ProjectItem {
  return {
    id,
    title: String(d.title ?? ''),
    description: String(d.description ?? ''),
    instructions: String(d.instructions ?? ''),
    status: (d.status as ProjectItem['status']) ?? 'active',
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function saveProject(uid: string, project: ProjectItem): Promise<void> {
  const path = `projects/${project.id}`;
  try {
    await setDoc(doc(db, 'projects', project.id), {
      ownerId: uid,
      title: clampStr(project.title, 160),
      description: clampStr(project.description, 2000),
      instructions: clampStr(project.instructions, 8000),
      status: project.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteProjectDoc(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Agents ---
export function mapAgent(id: string, d: Record<string, unknown>): AgentConfig {
  return {
    id,
    name: String(d.name ?? ''),
    category: String(d.category ?? 'Business Assistant'),
    description: String(d.description ?? ''),
    instructions: String(d.instructions ?? ''),
    model: String(d.model ?? 'gemini-4-hydrogen'),
    tools: Array.isArray(d.tools) ? (d.tools as string[]) : [],
    knowledgeScope: String(d.knowledgeScope ?? 'all'),
    isActive: Boolean(d.isActive),
    version: Number(d.version ?? 1),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function saveAgent(uid: string, agent: AgentConfig): Promise<void> {
  const path = `agents/${agent.id}`;
  try {
    await setDoc(doc(db, 'agents', agent.id), {
      ownerId: uid,
      name: clampStr(agent.name, 120),
      category: clampStr(agent.category, 80),
      description: clampStr(agent.description, 1000),
      instructions: clampStr(agent.instructions, 12000),
      model: clampStr(agent.model, 80),
      tools: agent.tools.slice(0, 25).map((t) => clampStr(t, 64)),
      knowledgeScope: clampStr(agent.knowledgeScope, 128),
      isActive: Boolean(agent.isActive),
      version: Math.max(1, Math.min(1000, Math.round(agent.version || 1))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleAgentActive(agentId: string, isActive: boolean): Promise<void> {
  const path = `agents/${agentId}`;
  try {
    await updateDoc(doc(db, 'agents', agentId), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAgentDoc(agentId: string): Promise<void> {
  const path = `agents/${agentId}`;
  try {
    await deleteDoc(doc(db, 'agents', agentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Conversations & Messages ---
export function mapConversation(id: string, d: Record<string, unknown>): Conversation {
  return {
    id,
    projectId: String(d.projectId ?? ''),
    agentId: String(d.agentId ?? ''),
    title: String(d.title ?? 'New Conversation'),
    model: String(d.model ?? 'gemini-4-hydrogen'),
    pinned: Boolean(d.pinned),
    archived: Boolean(d.archived),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function saveConversation(uid: string, conv: Conversation): Promise<void> {
  const path = `conversations/${conv.id}`;
  try {
    await setDoc(doc(db, 'conversations', conv.id), {
      ownerId: uid,
      projectId: clampStr(conv.projectId, 128),
      agentId: clampStr(conv.agentId, 128),
      title: clampStr(conv.title || 'New Conversation', 200),
      model: clampStr(conv.model, 80),
      pinned: Boolean(conv.pinned),
      archived: Boolean(conv.archived),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateConversationMeta(
  convId: string,
  updates: Partial<Pick<Conversation, 'title' | 'pinned' | 'archived' | 'model'>>
): Promise<void> {
  const path = `conversations/${convId}`;
  try {
    await updateDoc(doc(db, 'conversations', convId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteConversationDoc(convId: string): Promise<void> {
  const path = `conversations/${convId}`;
  try {
    await deleteDoc(doc(db, 'conversations', convId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveChatMessage(
  uid: string,
  convId: string,
  msg: ChatMessage
): Promise<void> {
  const path = `conversations/${convId}/messages/${msg.id}`;
  try {
    await setDoc(doc(db, 'conversations', convId, 'messages', msg.id), {
      ownerId: uid,
      role: msg.role,
      content: clampStr(msg.content || ' ', 64000),
      model: clampStr(msg.model, 80),
      citationsCount: Math.min(100, msg.citations?.length ?? 0),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadConversationMessages(uid: string, convId: string): Promise<ChatMessage[]> {
  const path = `conversations/${convId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', convId, 'messages'),
      where('ownerId', '==', uid)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          role: data.role as ChatMessage['role'],
          content: String(data.content ?? ''),
          model: String(data.model ?? ''),
          createdAt: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Knowledge Hub ---
export function mapFolder(id: string, d: Record<string, unknown>): KnowledgeFolder {
  return {
    id,
    name: String(d.name ?? ''),
    folderType: (d.folderType as KnowledgeFolder['folderType']) ?? 'workspace',
    parentId: String(d.parentId ?? ''),
    description: String(d.description ?? ''),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function saveKnowledgeFolder(uid: string, folder: KnowledgeFolder): Promise<void> {
  const path = `knowledge_folders/${folder.id}`;
  try {
    await setDoc(doc(db, 'knowledge_folders', folder.id), {
      ownerId: uid,
      name: clampStr(folder.name, 120),
      folderType: folder.folderType,
      parentId: clampStr(folder.parentId, 128),
      description: clampStr(folder.description, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function mapKnowledgeDoc(id: string, d: Record<string, unknown>): KnowledgeDoc {
  return {
    id,
    folderId: String(d.folderId ?? ''),
    title: String(d.title ?? ''),
    sourceType: (d.sourceType as KnowledgeDoc['sourceType']) ?? 'upload',
    sourceUrl: String(d.sourceUrl ?? ''),
    mimeType: String(d.mimeType ?? 'text/plain'),
    content: String(d.content ?? ''),
    summary: String(d.summary ?? ''),
    chunkCount: Number(d.chunkCount ?? 0),
    status: (d.status as KnowledgeDoc['status']) ?? 'indexed',
    license: String(d.license ?? 'Internal'),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function saveKnowledgeDocWithChunks(
  uid: string,
  docItem: KnowledgeDoc,
  chunks: KnowledgeChunk[]
): Promise<void> {
  const path = `knowledge_docs/${docItem.id}`;
  try {
    await setDoc(doc(db, 'knowledge_docs', docItem.id), {
      ownerId: uid,
      folderId: clampStr(docItem.folderId, 128),
      title: clampStr(docItem.title, 240),
      sourceType: docItem.sourceType,
      sourceUrl: clampStr(docItem.sourceUrl, 1000),
      mimeType: clampStr(docItem.mimeType, 120),
      content: clampStr(docItem.content, 120000),
      summary: clampStr(docItem.summary, 2000),
      chunkCount: Math.min(500, chunks.length),
      status: docItem.status,
      license: clampStr(docItem.license, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const chunk of chunks.slice(0, 50)) {
      await setDoc(doc(db, 'knowledge_docs', docItem.id, 'chunks', chunk.id), {
        ownerId: uid,
        docId: docItem.id,
        chunkIndex: chunk.chunkIndex,
        text: clampStr(chunk.text, 8000),
        embedding: chunk.embedding.slice(0, 3072),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteKnowledgeDoc(docId: string): Promise<void> {
  const path = `knowledge_docs/${docId}`;
  try {
    await deleteDoc(doc(db, 'knowledge_docs', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadKnowledgeChunks(uid: string, docId: string): Promise<KnowledgeChunk[]> {
  const path = `knowledge_docs/${docId}/chunks`;
  try {
    const q = query(
      collection(db, 'knowledge_docs', docId, 'chunks'),
      where('ownerId', '==', uid)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          docId: String(data.docId ?? docId),
          chunkIndex: Number(data.chunkIndex ?? 0),
          text: String(data.text ?? ''),
          embedding: Array.isArray(data.embedding) ? (data.embedding as number[]) : [],
        };
      })
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Tasks & Workflows ---
export function mapTask(id: string, d: Record<string, unknown>): TaskWorkflow {
  return {
    id,
    projectId: String(d.projectId ?? ''),
    agentId: String(d.agentId ?? ''),
    title: String(d.title ?? ''),
    description: String(d.description ?? ''),
    priority: (d.priority as TaskWorkflow['priority']) ?? 'medium',
    status: (d.status as TaskWorkflow['status']) ?? 'draft',
    requiresApproval: Boolean(d.requiresApproval),
    steps: Array.isArray(d.steps) ? (d.steps as string[]) : [],
    output: String(d.output ?? ''),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function saveTaskWorkflow(uid: string, task: TaskWorkflow): Promise<void> {
  const path = `tasks/${task.id}`;
  try {
    await setDoc(doc(db, 'tasks', task.id), {
      ownerId: uid,
      projectId: clampStr(task.projectId, 128),
      agentId: clampStr(task.agentId, 128),
      title: clampStr(task.title, 200),
      description: clampStr(task.description, 2000),
      priority: task.priority,
      status: task.status,
      requiresApproval: Boolean(task.requiresApproval),
      steps: task.steps.slice(0, 20).map((s) => clampStr(s, 200)),
      output: clampStr(task.output, 32000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTaskStatus(
  taskId: string,
  status: TaskWorkflow['status'],
  output?: string
): Promise<void> {
  const path = `tasks/${taskId}`;
  try {
    const payload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (output !== undefined) {
      payload.output = clampStr(output, 32000);
    }
    await updateDoc(doc(db, 'tasks', taskId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTaskDoc(taskId: string): Promise<void> {
  const path = `tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'tasks', taskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Crawl Jobs ---
export function mapCrawlJob(id: string, d: Record<string, unknown>): CrawlJob {
  return {
    id,
    startUrl: String(d.startUrl ?? ''),
    allowedDomain: String(d.allowedDomain ?? ''),
    status: (d.status as CrawlJob['status']) ?? 'completed',
    pagesFetched: Number(d.pagesFetched ?? 0),
    folderId: String(d.folderId ?? ''),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function saveCrawlJob(uid: string, job: CrawlJob): Promise<void> {
  const path = `crawl_jobs/${job.id}`;
  try {
    await setDoc(doc(db, 'crawl_jobs', job.id), {
      ownerId: uid,
      startUrl: clampStr(job.startUrl, 1000),
      allowedDomain: clampStr(job.allowedDomain, 255),
      status: job.status,
      pagesFetched: Math.max(0, Math.min(500, job.pagesFetched)),
      folderId: clampStr(job.folderId, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Audit Logs (Append-Only) ---
export function mapAuditLog(id: string, d: Record<string, unknown>): AuditLogItem {
  return {
    id,
    action: String(d.action ?? ''),
    module: String(d.module ?? ''),
    summary: String(d.summary ?? ''),
    status: (d.status as AuditLogItem['status']) ?? 'success',
    createdAt: toMillis(d.createdAt),
  };
}

export async function appendAuditLog(uid: string, item: AuditLogItem): Promise<void> {
  const path = `audit_logs/${item.id}`;
  try {
    await setDoc(doc(db, 'audit_logs', item.id), {
      ownerId: uid,
      action: clampStr(item.action, 120),
      module: clampStr(item.module, 80),
      summary: clampStr(item.summary, 1000),
      status: item.status,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
