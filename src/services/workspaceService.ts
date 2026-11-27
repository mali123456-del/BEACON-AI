import type { DriveFileItem, GmailMessageItem } from '../types.ts';
import { getWorkspaceAccessToken } from './firebaseService.ts';

function requireToken(): string {
  const token = getWorkspaceAccessToken();
  if (!token) {
    throw new Error('Google Workspace authorization token unavailable. Please click "Sign in with Google" to grant permission.');
  }
  return token;
}

export async function listGoogleDriveFiles(searchQuery = ''): Promise<DriveFileItem[]> {
  const token = requireToken();
  const params = new URLSearchParams({
    pageSize: '20',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,size)',
    orderBy: 'modifiedTime desc',
  });
  if (searchQuery.trim()) {
    const safeQ = searchQuery.trim().replace(/'/g, "\\'");
    params.set('q', `trashed = false and name contains '${safeQ}'`);
  } else {
    params.set('q', 'trashed = false');
  }

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive API error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

export async function readDriveFileContent(file: DriveFileItem): Promise<string> {
  const token = requireToken();
  const isGoogleDoc = file.mimeType === 'application/vnd.google-apps.document';
  const isGoogleSheet = file.mimeType === 'application/vnd.google-apps.spreadsheet';
  let url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;
  if (isGoogleDoc) {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/plain`;
  } else if (isGoogleSheet) {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/csv`;
  }

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Unable to read Drive file (${res.status}). Binary files require export or download.`);
  }
  return (await res.text()).slice(0, 100000);
}

/**
 * Saves a BEACON document to Google Drive.
 * Callers MUST obtain explicit user confirmation in the UI before invoking.
 */
export async function saveFileToGoogleDrive(
  fileName: string,
  content: string,
  mimeType = 'text/markdown'
): Promise<DriveFileItem> {
  const token = requireToken();
  const metadata = { name: fileName, mimeType };
  const boundary = 'beacon_drive_boundary_' + Date.now();
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to save file to Google Drive (${res.status}): ${errText}`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function listGmailMessages(maxResults = 10): Promise<GmailMessageItem[]> {
  const token = requireToken();
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Gmail API error (${listRes.status}): ${errText}`);
  }
  const listData = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
  const ids = listData.messages ?? [];

  const details = await Promise.all(
    ids.slice(0, maxResults).map(async (m) => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!msgRes.ok) return null;
      const msg = (await msgRes.json()) as {
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      };
      const headers = msg.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        id: msg.id,
        threadId: msg.threadId,
        subject: getHeader('Subject') || '(No subject)',
        from: getHeader('From') || 'Unknown sender',
        date: getHeader('Date') || '',
        snippet: msg.snippet || '',
      } as GmailMessageItem;
    })
  );

  return details.filter((d): d is GmailMessageItem => d !== null);
}

/**
 * Sends an email via Gmail API.
 * Callers MUST obtain explicit user confirmation in the UI before invoking.
 */
export async function sendGmailMessage(
  to: string,
  subject: string,
  bodyText: string
): Promise<{ id: string }> {
  const token = requireToken();
  const rawEmail = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    bodyText,
  ].join('\r\n');

  const base64Url = btoa(unescape(encodeURIComponent(rawEmail)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: base64Url }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail send failed (${res.status}): ${errText}`);
  }
  return (await res.json()) as { id: string };
}
