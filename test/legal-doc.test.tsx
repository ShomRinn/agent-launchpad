import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LegalDoc, parseMarkdown } from '@/components/legal-doc';
import { TERMS_MARKDOWN } from '@/lib/legal/terms';
import { PRIVACY_MARKDOWN } from '@/lib/legal/privacy';

/**
 * The legal pages were placeholder prose that described a different product.
 * They are real documents now, written against what the code actually does, so
 * two things need locking down: the renderer does not silently drop text, and
 * the documents do not drift back into claiming things the code contradicts.
 */

describe('the legal document renderer', () => {
  it('groups consecutive bullets into one list', () => {
    const blocks = parseMarkdown('intro\n\n- one\n- two\n- three\n\nafter');

    expect(blocks.map((b) => b.kind)).toEqual(['p', 'ul', 'p']);
    expect((blocks[1] as { items: string[] }).items).toHaveLength(3);
  });

  it('joins a wrapped paragraph rather than breaking it into fragments', () => {
    const blocks = parseMarkdown('one line\nand its continuation');

    expect(blocks).toHaveLength(1);
    expect((blocks[0] as { text: string }).text).toBe('one line and its continuation');
  });

  it('renders bold without leaving the asterisks on screen', () => {
    render(<LegalDoc source="You **must** be 18." />);

    expect(screen.getByText('must')).toBeTruthy();
    expect(document.body.textContent).not.toContain('**');
  });

  it('keeps every heading level distinct', () => {
    const blocks = parseMarkdown('# one\n## two\n### three');
    expect(blocks.map((b) => b.kind)).toEqual(['h1', 'h2', 'h3']);
  });

  it('renders both documents without dropping their headings', () => {
    const { unmount } = render(<LegalDoc source={TERMS_MARKDOWN} />);
    expect(screen.getByText('Terms of Service')).toBeTruthy();
    unmount();

    render(<LegalDoc source={PRIVACY_MARKDOWN} />);
    expect(screen.getByText('Privacy Policy')).toBeTruthy();
  });
});

describe('the documents describe this product', () => {
  const both = `${TERMS_MARKDOWN}\n${PRIVACY_MARKDOWN}`;

  it('never claims nothing is stored', () => {
    // The single most damaging thing either document could say, because it is
    // checkable and false: financial records are deliberately retained and
    // account deletion anonymises rather than deletes.
    expect(both.toLowerCase()).not.toContain('we do not store any');
    expect(both.toLowerCase()).not.toContain('we store nothing');
  });

  it('says conversation text reaches a model provider', () => {
    // A user cannot consent to what they are not told, and this is the
    // disclosure most easily left out.
    expect(PRIVACY_MARKDOWN.toLowerCase()).toContain('openrouter');
  });

  it('describes the age check as self-declared rather than verified', () => {
    expect(TERMS_MARKDOWN.toLowerCase()).toContain('self-declaration');
    expect(TERMS_MARKDOWN.toLowerCase()).toContain('we do not verify your age');
  });

  it('states the absolute prohibition without an exception', () => {
    expect(TERMS_MARKDOWN.toLowerCase()).toContain('sexual content involving minors');
  });

  it('explains that an avatar recurs in generated images', () => {
    // This is what makes uploading someone else's photo different from
    // posting a picture, and the terms have to say so.
    expect(TERMS_MARKDOWN.toLowerCase()).toContain('avatar');
    expect(TERMS_MARKDOWN).toMatch(/generated image/i);
  });

  it('leaves every unfilled value bracketed so none ship by accident', () => {
    const placeholders = [...both.matchAll(/\[([A-Z][A-Z /]+)\]/g)].map((m) => m[1]);
    expect(placeholders.length).toBeGreaterThan(0);
    expect(new Set(placeholders)).toContain('COMPANY');
    expect(new Set(placeholders)).toContain('JURISDICTION');
  });
});
