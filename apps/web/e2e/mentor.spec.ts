import { expect, test, type Page } from '@playwright/test';
import { createVerifiedAccount, signIn } from './support/accounts';
import { uniqueEmail } from './support/mail';

// The API runs with the built-in mock provider (AI_PROVIDER defaults to mock outside production).
// `[[mock:fail]]` in a message makes the mock fail, so the failure state can be tested.

const visible = (page: Page, text: string) => page.getByText(text).filter({ visible: true });

async function newLearner(page: Page, label: string, project: string) {
  const email = uniqueEmail(label, project);
  await createVerifiedAccount(page.request, email);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/(dashboard|onboarding)/);
}

test('a learner chats with the mentor, retries a failed reply, renames and deletes the conversation', async ({
  page,
}, testInfo) => {
  await newLearner(page, 'mentor', testInfo.project.name);

  // Name the mentor in Settings first.
  await page.goto('/settings/mentor');
  await page.getByLabel('Mentor name').fill('Ada');
  await page.getByRole('radio', { name: /Step by step/ }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(/Saved\. Your mentor will use these/)).toBeVisible();

  await page.goto('/mentor/new');
  await expect(
    page.getByRole('heading', { name: 'How can I help you learn today?' }),
  ).toBeVisible();
  const box = page.getByLabel('Message the mentor');
  await box.fill('How do I open a meeting?');
  await box.press('Enter');

  const log = page.getByRole('log', { name: 'Conversation' });
  await expect(log).toContainText('How do I open a meeting?');
  await expect(log).toContainText('practice reply from the built-in mentor');
  await expect(log).toContainText('Ada · AI-generated');
  await expect(page).toHaveURL(/\/mentor\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole('heading', { name: 'How do I open a meeting?', level: 1 }),
  ).toBeVisible();

  // A failed reply shows an error and can be retried in place.
  await box.fill('[[mock:fail]] Another question');
  await box.press('Enter');
  await expect(log.getByRole('alert')).toBeVisible();
  await expect(log.getByRole('button', { name: 'Try again' })).toBeVisible();

  // The conversation survives a reload.
  const url = page.url();
  await page.reload();
  await expect(log).toContainText('practice reply from the built-in mentor');

  // Rename and delete from the conversation list (its own view on small screens).
  await page.goto('/mentor');
  const list = page.getByRole('region', { name: 'Conversations' });
  await list.getByRole('button', { name: 'More actions for How do I open a meeting?' }).click();
  await list.getByRole('menuitem', { name: 'Rename' }).click();
  const title = list.getByLabel('Conversation title');
  await title.fill('Opening a meeting');
  await title.press('Enter');
  await expect(list.getByRole('link', { name: 'Opening a meeting' })).toBeVisible();
  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'Opening a meeting', level: 1 })).toBeVisible();

  await page.goto('/mentor');
  await list.getByRole('button', { name: 'More actions for Opening a meeting' }).click();
  await list.getByRole('menuitem', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this conversation?' });
  await dialog.getByRole('button', { name: 'Delete conversation' }).click();
  await expect(list.getByRole('link', { name: 'Opening a meeting' })).toHaveCount(0);
  await expect(visible(page, 'No conversations yet.')).toBeVisible();

  // A deleted conversation is gone for good.
  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'Conversation not found' })).toBeVisible();
});

test('the lesson panel answers with the lesson as context and opens on the mentor page', async ({
  page,
}, testInfo) => {
  await newLearner(page, 'mentor-lesson', testInfo.project.name);
  await page.goto('/courses/negotiation-basics');
  await page.getByRole('button', { name: 'Enrol and start' }).click();
  await expect(
    page.getByRole('heading', { name: 'Know your walk-away point', level: 1 }),
  ).toBeVisible();

  const panel = page.getByRole('complementary', { name: 'AI mentor' });
  if (testInfo.project.name === 'mobile')
    await panel.getByRole('button', { name: 'Ask the mentor' }).click();
  await expect(panel.getByText(/Stuck on something in “Know your walk-away point”/)).toBeVisible();
  await panel.getByRole('button', { name: 'Quiz me' }).click();
  await expect(panel.getByRole('log')).toContainText('Know your walk-away point');
  // The reply cites the lesson it came from.
  await expect(
    panel.getByRole('link', { name: 'From: Know your walk-away point, lesson 1.1' }),
  ).toBeVisible();

  // The same conversation resumes on the next visit and opens on the full page.
  await page.reload();
  if (testInfo.project.name === 'mobile')
    await panel.getByRole('button', { name: 'Ask the mentor' }).click();
  await expect(panel.getByRole('log')).toContainText('Quiz me');
  await visible(
    page,
    testInfo.project.name === 'mobile' ? 'Open on the mentor page' : 'Expand',
  ).click();
  await expect(page).toHaveURL(/\/mentor\/[0-9a-f-]{36}$/);
  await expect(
    page.getByText(/Context: Negotiation basics · Know your walk-away point/),
  ).toBeVisible();
});

test('the mentor answers from enrolled courses with sources, and says when they have nothing', async ({
  page,
}, testInfo) => {
  await newLearner(page, 'mentor-rag', testInfo.project.name);
  await page.goto('/courses/public-speaking-essentials');
  await page.getByRole('button', { name: 'Enrol and start' }).click();
  await expect(
    page.getByRole('heading', { name: 'Start with one message', level: 1 }),
  ).toBeVisible();

  await page.goto('/mentor/new');
  const box = page.getByLabel('Message the mentor');
  await box.fill('Why should my talk have only one message?');
  await box.press('Enter');
  const log = page.getByRole('log', { name: 'Conversation' });
  const source = log.getByRole('link', { name: 'Source 1: Lesson 1.1 · Start with one message' });
  // The inline badge and the source chip both open the lesson.
  await expect(source.first()).toBeVisible();
  await expect(log.getByText('Sources', { exact: true })).toBeVisible();

  await box.fill('How do I bake sourdough bread?');
  await box.press('Enter');
  await expect(log.getByText('General guidance · not from your courses')).toBeVisible();

  await source.last().click();
  await expect(page).toHaveURL(/\/learn\/public-speaking-essentials\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole('heading', { name: 'Start with one message', level: 1 }),
  ).toBeVisible();
});
