import { randomUUID } from 'node:crypto';
import { Firestore } from '@google-cloud/firestore';
import { expect, test, type Page } from '@playwright/test';
import type { PublishedBook, PublishedChapter } from '../src/app/curriculum/curriculum.model.ts';
import { signInWithGoogle, startCourse } from './support.ts';

const matching = '/a1/chapter-2/family-matching';

async function openMatching(page: Page): Promise<void> {
  await page.goto(matching);
  await signInWithGoogle(page);
  await startCourse(page);
  await page.getByRole('button', { name: /Suivant/ }).click();
  await expect(page.locator('app-activity-player .matching-board')).toBeVisible();
}

async function link(page: Page, eu: string, fr: string): Promise<void> {
  const board = page.locator('.matching-board');
  await board.getByRole('button', { name: eu, exact: true }).click();
  await board.getByRole('button', { name: fr, exact: true }).click();
}

test('authored endings remain bold in matching, corrections and vocabulary rush', async ({
  page,
}) => {
  const bookId = `suffix-${randomUUID()}`;
  const title = { eu: 'Proba', fr: 'Test' };
  const book: PublishedBook = {
    title,
    chapters: [{ id: 'chapter-1', number: 1, title }],
  };
  const chapter: PublishedChapter = {
    bookId,
    number: 1,
    title,
    objectives: [],
    sequences: [
      {
        id: 'matching',
        letter: 'A',
        title,
        contents: [
          {
            type: 'activity',
            kind: 'matching',
            id: 'pairs',
            title,
            instructions: title,
            items: [
              {
                id: 'pairs-1',
                objectiveIds: [],
                pairs: [
                  { eu: 'liburua', fr: 'livre', euSuffix: 'a' },
                  { eu: 'liburuak', fr: 'livres', euSuffix: 'ak' },
                  { eu: 'ama', fr: 'mère' },
                  { eu: 'aita', fr: 'père' },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const db = new Firestore({ projectId: 'demo-ikasbide' });
  try {
    await Promise.all([
      db.doc(`books/${bookId}`).set(book),
      db.doc(`books/${bookId}/chapters/chapter-1`).set(chapter),
    ]);
    await page.clock.install();
    await page.goto(`/${bookId}/chapter-1/matching`);
    await signInWithGoogle(page);
    await startCourse(page);

    const board = page.locator('.matching-board');
    await expect(board.getByRole('button', { name: 'liburua', exact: true })).toHaveText('liburua');
    await expect(
      board.getByRole('button', { name: 'liburua', exact: true }).locator('strong'),
    ).toHaveText('a');
    await expect(
      board.getByRole('button', { name: 'liburuak', exact: true }).locator('strong'),
    ).toHaveText('ak');
    await expect(
      board.getByRole('button', { name: 'ama', exact: true }).locator('strong'),
    ).toHaveCount(0);
    await expect(
      board.getByRole('button', { name: 'aita', exact: true }).locator('strong'),
    ).toHaveCount(0);
    await link(page, 'liburua', 'livre');
    await link(page, 'liburuak', 'livres');
    await link(page, 'ama', 'père');
    await link(page, 'aita', 'mère');
    await page.getByRole('button', { name: /Vérifier/ }).click();
    const correction = page.locator('.matching-result app-matching-word');
    await expect(correction).toHaveText(['liburua', 'liburuak', 'ama', 'aita']);
    await expect(correction.nth(0).locator('strong')).toHaveText('a');
    await expect(correction.nth(1).locator('strong')).toHaveText('ak');
    await expect(correction.nth(2).locator('strong')).toHaveCount(0);

    await page.goto(`/${bookId}/chapter-1/vocabulary-rush`);
    await page.getByRole('button', { name: /Commencer/ }).click();
    await page.clock.fastForward(3_000);
    const rush = page.locator('.rush-board');
    const word = rush.getByRole('button', { name: 'liburua', exact: true });
    await expect(word).toHaveText('liburua');
    await expect(word.locator('strong')).toHaveText('a');
    await expect(word.locator('strong')).toHaveCSS('font-weight', '700');
    await expect(
      rush.getByRole('button', { name: 'liburuak', exact: true }).locator('strong'),
    ).toHaveText('ak');
    await expect(
      rush.getByRole('button', { name: 'ama', exact: true }).locator('strong'),
    ).toHaveCount(0);
    await word.click();
    await rush.getByRole('button', { name: 'livre', exact: true }).click();
    await expect(page.locator('.score strong')).toHaveText('1');
  } finally {
    await db.terminate();
  }
});

test('a Markdown note renders formatted content without running scripts', async ({ page }) => {
  await page.goto(matching);
  await signInWithGoogle(page);
  await startCourse(page);

  const note = page.locator('app-reading-player .markdown-note');
  await expect(note.getByRole('table')).toBeVisible();
  await expect(note.getByRole('cell', { name: 'mère' })).toBeVisible();
  await expect(note.locator('strong').first()).toHaveText('ama');
  await expect(note.locator('blockquote')).toContainText('les parents');
  await expect(note.locator('script')).toHaveCount(0);
  expect(await page.evaluate(() => 'injected' in window)).toBe(false);
});

test('linking every Basque expression to its French translation is correct', async ({ page }) => {
  await page.clock.install();
  await openMatching(page);

  const verify = page.getByRole('button', { name: /Vérifier/ });
  await link(page, 'ama', 'mère');
  await expect(verify).toBeDisabled();
  await link(page, 'aita', 'père');
  await link(page, 'anaia', 'frère');
  await expect(page.locator('.matching-badge')).toHaveCount(6);
  await verify.click();

  await expect(page.getByRole('status').filter({ hasText: /Correct/ })).toBeVisible();
});

test('a wrong link is unlinked by picking it again and corrected after checking', async ({
  page,
}) => {
  await openMatching(page);
  const board = page.locator('.matching-board');

  await link(page, 'ama', 'père');
  await board.getByRole('button', { name: /père/ }).click();
  await expect(page.locator('.matching-badge')).toHaveCount(0);
  await expect(board.getByRole('button', { name: 'père', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await board.getByRole('button', { name: 'père', exact: true }).click();

  await link(page, 'ama', 'père');
  await link(page, 'aita', 'mère');
  await link(page, 'anaia', 'frère');
  await page.getByRole('button', { name: /Vérifier/ }).click();

  await expect(page.getByRole('status').filter({ hasText: /Incorrect/ })).toBeVisible();
  const rows = page.locator('.matching-result li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveClass(/answer-error/);
  await expect(rows.nth(0).locator('s')).toHaveText('père');
  await expect(rows.nth(0).locator('strong')).toHaveText('mère');
  await expect(rows.nth(2)).not.toHaveClass(/answer-error/);
  await expect(page.locator('.correction')).toHaveCount(0);
});
