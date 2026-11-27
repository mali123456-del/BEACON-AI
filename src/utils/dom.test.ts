import { describe, expect, it } from 'vitest';
import { escapeHtml, renderMarkdownSafe, sanitizeUrl } from './dom.ts';

describe('DOM Escaping, URL Sanitization, and Safe Markdown', () => {
  it('escapes HTML special characters properly', () => {
    expect(escapeHtml(`<script>alert("xss") & 'test'</script>`)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;) &amp; &#39;test&#39;&lt;/script&gt;'
    );
  });

  it('allows safe URLs and blocks javascript or SVG data URLs', () => {
    expect(sanitizeUrl('https://beacon.example.com/docs')).toBe('https://beacon.example.com/docs');
    expect(sanitizeUrl('mailto:team@example.com')).toBe('mailto:team@example.com');
    expect(sanitizeUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(sanitizeUrl('javascript:alert(1)')).toBe('#');
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBe('#');
    expect(sanitizeUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe('#');
  });

  it('strips dangerous tags and inline event handlers from rendered markdown', () => {
    const dirty = [
      '# Briefing',
      '<script>alert(1)</script>',
      '<svg onload="alert(2)"><circle /></svg>',
      '<iframe src="https://evil.example"></iframe>',
      '<img src="https://example.com/a.png" onerror="alert(3)" />',
    ].join('\n\n');

    const rendered = renderMarkdownSafe(dirty);
    expect(rendered).toContain('<h1>Briefing</h1>');
    expect(rendered.toLowerCase()).not.toContain('<script');
    expect(rendered.toLowerCase()).not.toContain('<svg');
    expect(rendered.toLowerCase()).not.toContain('<iframe');
    expect(rendered.toLowerCase()).not.toContain('onerror');
    expect(rendered.toLowerCase()).not.toContain('onload');
  });
});
