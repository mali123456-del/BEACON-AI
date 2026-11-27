import { createElement, icons } from 'lucide';
import { marked } from 'marked';

export function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeUrl(rawUrl: string): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '#';
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return trimmed;
  return '#';
}

export const BLOCKED_HTML_TAGS = [
  'script',
  'iframe',
  'object',
  'embed',
  'style',
  'form',
  'input',
  'textarea',
  'button',
  'select',
  'option',
  'svg',
  'math',
  'meta',
  'link',
  'base',
];

export function sanitizeRenderedHtmlFragment(root: ParentNode): void {
  for (const tag of BLOCKED_HTML_TAGS) {
    root.querySelectorAll(tag).forEach((el) => el.remove());
  }

  const all = root.querySelectorAll('*');
  all.forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith('on') ||
        name === 'srcdoc' ||
        name === 'formaction' ||
        name === 'action' ||
        name === 'xlink:href' ||
        name === 'style'
      ) {
        el.removeAttribute(attr.name);
      } else if (name === 'href' || name === 'src' || name === 'poster') {
        const safe = sanitizeUrl(attr.value);
        el.setAttribute(attr.name, safe);
        if (name === 'href' && safe.startsWith('http')) {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      }
    }
  });
}

export function renderMarkdownSafe(markdown: string): string {
  const parsed = marked.parse(String(markdown ?? ''), {
    async: false,
    gfm: true,
    breaks: true,
  }) as string;

  if (typeof document === 'undefined') {
    return parsed
      .replace(/<(script|iframe|object|embed|style|svg|math|form|meta|link|base)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }

  // Strip dangerous tags, inline event handlers, and unsafe URIs
  const template = document.createElement('template');
  template.innerHTML = parsed;
  sanitizeRenderedHtmlFragment(template.content);
  return template.innerHTML;
}

export type IconName = keyof typeof icons;

export function iconSvg(name: IconName, className = 'w-4 h-4'): string {
  const node = icons[name];
  if (!node) return '';
  const el = createElement(node, { class: className });
  return el.outerHTML;
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read file as text.'));
    reader.readAsText(file);
  });
}

export function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({ base64, mimeType: file.type || 'application/octet-stream' });
    };
    reader.onerror = () => reject(new Error('Failed to read file as base64.'));
    reader.readAsDataURL(file);
  });
}

export function formatRelativeTime(ts: number): string {
  if (!ts) return 'Just now';
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return new Date(ts).toLocaleDateString();
}

export interface ConfirmDialogOptions {
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  danger?: boolean;
}

export function showConfirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className =
      'fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4';
    backdrop.innerHTML = `
      <div role="dialog" aria-modal="true" class="w-full max-w-md rounded-2xl border border-[var(--beacon-border)] bg-[var(--beacon-surface)] p-6 shadow-2xl text-[var(--beacon-text)]">
        <div class="flex items-start gap-3">
          <div class="p-2.5 rounded-xl ${options.danger ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'}">
            ${iconSvg('ShieldAlert', 'w-5 h-5')}
          </div>
          <div class="flex-1">
            <h3 class="text-base font-semibold">${escapeHtml(options.title)}</h3>
            <p class="mt-1.5 text-sm text-[var(--beacon-text-secondary)]">${escapeHtml(options.description)}</p>
          </div>
        </div>
        ${
          options.details && options.details.length > 0
            ? `<div class="mt-4 rounded-xl border border-[var(--beacon-border)] bg-[var(--beacon-bg-secondary)] p-3 text-xs space-y-1 text-[var(--beacon-text-secondary)]">
                ${options.details.map((d) => `<div>${escapeHtml(d)}</div>`).join('')}
              </div>`
            : ''
        }
        <div class="mt-5 flex items-center justify-end gap-2.5">
          <button type="button" data-action="cancel" class="px-4 py-2 rounded-lg text-sm font-medium border border-[var(--beacon-border)] hover:bg-[var(--beacon-surface-elevated)] transition">
            Cancel
          </button>
          <button type="button" data-action="confirm" class="px-4 py-2 rounded-lg text-sm font-semibold text-white transition ${
            options.danger ? 'bg-red-600 hover:bg-red-500' : 'bg-sky-600 hover:bg-sky-500'
          }">
            ${escapeHtml(options.confirmLabel || 'Approve & Continue')}
          </button>
        </div>
      </div>
    `;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cleanup(false);
    };

    const cleanup = (result: boolean) => {
      window.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      resolve(result);
    };

    window.addEventListener('keydown', onKeyDown);
    backdrop.querySelector('[data-action="cancel"]')?.addEventListener('click', () => cleanup(false));
    backdrop.querySelector('[data-action="confirm"]')?.addEventListener('click', () => cleanup(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) cleanup(false);
    });

    document.body.appendChild(backdrop);
  });
}
