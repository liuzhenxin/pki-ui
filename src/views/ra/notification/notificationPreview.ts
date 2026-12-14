import DOMPurify from 'dompurify';
import { marked } from 'marked';

// Historical rows carry a body but often have no stored format.
function looksLikeHtml(content: string) {
  return (
    /<!doctype\s+html\b|<(?:html|body)\b[^>]*>|<(?:br|hr|img)\b[^>]*>/i.test(content) ||
    /<(table|div|p|span|font|h[1-6]|ul|ol|li|strong|em|b|i|pre|blockquote|a|style)\b[^>]*>[\s\S]*?<\/\1\s*>/i.test(content)
  );
}

export function notificationPreview(content: string, messageType?: string): string | undefined {
  const type = messageType?.toLowerCase().split(';')[0].trim();
  if (!content.trim() || (type && !['html', 'text/html', 'mixed', 'markdown', 'text/markdown'].includes(type))) return;

  const htmlFragment = looksLikeHtml(content);
  let html: string;
  if (type === 'markdown' || type === 'text/markdown') {
    html = marked.parse(content, { async: false, breaks: true });
  } else if (type === 'html' || type === 'text/html' || (htmlFragment && (type === 'mixed' || content.trimStart().startsWith('<')))) {
    html = content;
  } else {
    if (type === 'mixed') return;
    const tokens = marked.lexer(content, { gfm: true, breaks: true });
    let hasMarkdown = false;
    marked.walkTokens(tokens, (token) => {
      if (
        ['heading', 'table', 'blockquote', 'list', 'code', 'strong', 'em', 'del', 'codespan'].includes(token.type) ||
        (token.type === 'link' && token.raw.startsWith('[')) ||
        token.type === 'image'
      ) {
        hasMarkdown = true;
      }
    });
    if (!hasMarkdown && !htmlFragment) return;
    html = hasMarkdown ? marked.parser(tokens) : content;
  }

  const clean = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORCE_BODY: true,
    ADD_TAGS: ['style'],
    FORBID_TAGS: ['base', 'meta', 'link', 'iframe', 'frame', 'object', 'embed', 'template', 'form', 'input', 'button', 'video', 'audio', 'source'],
    FORBID_ATTR: ['href', 'src', 'srcset', 'action', 'formaction', 'poster', 'background', 'ping', 'xlink:href', 'name', 'id']
  });
  if (!clean.trim()) return;

  // Keep mail CSS inside the frame. Use CSP and the frame sandbox to block network loads and script execution.
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;; form-action &apos;none&apos;">' +
    '<style>html,body{margin:0;padding:0}body{font:14px/1.55 system-ui,sans-serif;color:#303133}main{display:flow-root;padding:12px;overflow-wrap:anywhere}pre{white-space:pre-wrap}img{max-width:100%}</style>' +
    '</head><body><main id="notification-body">' +
    clean +
    '</main></body></html>'
  );
}
