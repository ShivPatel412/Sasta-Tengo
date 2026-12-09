'use client';
import { parseSafeMarkdownBlocks, tokenizeSafeInlineMarkdown } from '../../../lib/knowledge-text.mjs';

function InlineTokens({ text }) {
  const tokens = tokenizeSafeInlineMarkdown(text);
  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.type === 'code') return <code key={i}>{tok.value}</code>;
        if (tok.type === 'link') {
          return (
            <a key={i} href={tok.href} target="_blank" rel="noopener noreferrer">
              {tok.label}
            </a>
          );
        }
        return <span key={i}>{tok.value}</span>;
      })}
    </>
  );
}

export default function SafeMarkdown({ content }) {
  const blocks = parseSafeMarkdownBlocks(content || '');
  if (!blocks.length) {
    return <p className="su-muted">No Markdown content recorded.</p>;
  }
  return (
    <div className="safe-markdown">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          if (block.level === 1) return <h3 key={idx}><InlineTokens text={block.text} /></h3>;
          if (block.level === 2) return <h4 key={idx}><InlineTokens text={block.text} /></h4>;
          return <h5 key={idx}><InlineTokens text={block.text} /></h5>;
        }
        if (block.type === 'code') {
          return (
            <pre key={idx} className="safe-markdown-code">
              <code>{block.value}</code>
            </pre>
          );
        }
        if (block.type === 'quote') {
          return (
            <blockquote key={idx} className="safe-markdown-quote">
              <InlineTokens text={block.text} />
            </blockquote>
          );
        }
        if (block.type === 'list') {
          return (
            <ul key={idx} className="safe-markdown-list">
              {block.items.map((item, j) => (
                <li key={j}><InlineTokens text={item} /></li>
              ))}
            </ul>
          );
        }
        return <p key={idx}><InlineTokens text={block.text} /></p>;
      })}
    </div>
  );
}
