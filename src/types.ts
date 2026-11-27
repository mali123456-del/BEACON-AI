export type ThemeMode = 'dark' | 'light' | 'system';

export type NavSectionId =
  | 'overview'
  | 'chat'
  | 'agents'
  | 'agent-studio'
  | 'knowledge'
  | 'crawler'
  | 'datasets'
  | 'research'
  | 'tasks'
  | 'projects'
  | 'integrations'
  | 'models'
  | 'media-studio'
  | 'api-docs'
  | 'analytics'
  | 'settings';

export type ModelTier = 'standard' | 'paid';

export interface BeaconModelInfo {
  id: string;
  label: string;
  provider: 'Google Gemini' | 'Local / Custom';
  category: 'text' | 'reasoning' | 'image' | 'video' | 'audio' | 'music' | 'embedding' | 'live';
  tier: ModelTier;
  description: string;
  capabilities: string[];
}

export interface CitationItem {
  title: string;
  url?: string;
  sourceType: 'web' | 'knowledge' | 'dataset' | 'drive' | 'gmail';
  snippet?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model: string;
  citations?: CitationItem[];
  toolSummary?: string[];
  createdAt: number;
}

export interface Conversation {
  id: string;
  projectId: string;
  agentId: string;
  title: string;
  model: string;
  pinned: boolean;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AgentConfig {
  id: string;
  name: string;
  category: string;
  description: string;
  instructions: string;
  model: string;
  tools: string[];
  knowledgeScope: string;
  isActive: boolean;
  version: number;
  isTemplate?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeFolder {
  id: string;
  name: string;
  folderType: 'personal' | 'workspace' | 'project' | 'agent' | 'crawled' | 'dataset' | 'shared';
  parentId: string;
  description: string;
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeDoc {
  id: string;
  folderId: string;
  title: string;
  sourceType: 'upload' | 'crawl' | 'dataset' | 'research' | 'drive';
  sourceUrl: string;
  mimeType: string;
  content: string;
  summary: string;
  chunkCount: number;
  status: 'indexed' | 'processing' | 'error';
  license: string;
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeChunk {
  id: string;
  docId: string;
  docTitle?: string;
  chunkIndex: number;
  text: string;
  embedding: number[];
}

export interface ProjectItem {
  id: string;
  title: string;
  description: string;
  instructions: string;
  status: 'active' | 'paused' | 'archived';
  createdAt: number;
  updatedAt: number;
}

export interface TaskWorkflow {
  id: string;
  projectId: string;
  agentId: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'draft' | 'pending_approval' | 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  requiresApproval: boolean;
  steps: string[];
  output: string;
  createdAt: number;
  updatedAt: number;
}

export interface CrawlJob {
  id: string;
  startUrl: string;
  allowedDomain: string;
  status: 'running' | 'completed' | 'failed' | 'blocked';
  pagesFetched: number;
  folderId: string;
  createdAt: number;
  updatedAt: number;
}

export interface DatasetResult {
  id: string;
  title: string;
  description: string;
  source: 'GitHub' | 'Hugging Face' | 'World Bank';
  url: string;
  publisher: string;
  license: string;
  format: string;
  sizeLabel: string;
  updatedAt: string;
  qualityScore: number;
}

export interface AuditLogItem {
  id: string;
  action: string;
  module: string;
  summary: string;
  status: 'success' | 'warning' | 'error';
  createdAt: number;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

export interface GmailMessageItem {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export interface ServerMetrics {
  totalRequests: number;
  totalErrors: number;
  avgLatencyMs: number;
  recentEndpoints: Array<{
    endpoint: string;
    model?: string;
    status: number;
    latencyMs: number;
    timestamp: number;
  }>;
}
