import { richTextToPlain, type ContentBlock } from '@luminai/contracts';

/** Plain text for one lesson content block (for prompts, chunking and search). */
export function blockText(block: ContentBlock): string {
  switch (block.type) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${block.text}`;
    case 'paragraph':
      return richTextToPlain(block.content);
    case 'list':
      return block.items
        .map(
          (item, index) =>
            `${block.style === 'numbered' ? `${index + 1}.` : '-'} ${richTextToPlain(item)}`,
        )
        .join('\n');
    case 'callout':
      return `${block.title ? `${block.title}: ` : ''}${richTextToPlain(block.content)}`;
    case 'quote':
      return `"${richTextToPlain(block.content)}"${block.attribution ? ` (${block.attribution})` : ''}`;
    case 'example':
      return `Example${block.title ? ` (${block.title})` : ''}: ${richTextToPlain(block.content)}`;
    case 'reflection':
      return `Reflection: ${block.prompt}`;
    case 'divider':
      return '';
  }
}
