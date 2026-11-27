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
} from '../types.ts';

export interface LocalWorkspaceSnapshot {
  projects: ProjectItem[];
  customAgents: AgentConfig[];
  conversations: Conversation[];
  messagesByConv: Array<[string, ChatMessage[]]>;
  folders: KnowledgeFolder[];
  knowledgeDocs: KnowledgeDoc[];
  chunksByDoc: Array<[string, KnowledgeChunk[]]>;
  tasks: TaskWorkflow[];
  crawlJobs: CrawlJob[];
  auditLogs: AuditLogItem[];
  updatedAt: number;
}

const DB_NAME = 'beacon_workspace_db';
const STORE_NAME = 'workspace_snapshots';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalSnapshot(key: string, snapshot: LocalWorkspaceSnapshot): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // fallback silently if storage blocked
  }
}

export async function loadLocalSnapshot(key: string): Promise<LocalWorkspaceSnapshot | null> {
  try {
    const db = await openDb();
    const res = await new Promise<LocalWorkspaceSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as LocalWorkspaceSnapshot) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}
