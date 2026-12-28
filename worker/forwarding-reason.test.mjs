import { test } from 'node:test';
import assert from 'node:assert/strict';
import { providerFailure, telegramReason, buttonNote, telegramSummary } from './forwarding-core.mjs';
const settings = { autoRetry: true, maxRetries: 3, stopOnError: false };
test('each failed group keeps the exact Telegram error code with a plain explanation', () => {
  assert.equal(telegramReason('CHAT_WRITE_FORBIDDEN'), 'This account cannot write in this group (CHAT_WRITE_FORBIDDEN)');
  assert.equal(telegramReason('SOMETHING_NEW'), 'Telegram rejected the message (SOMETHING_NEW)');
  assert.equal(telegramReason('free text with secrets'), 'Telegram forwarding attempt failed');
  const out = providerFailure({ errorMessage: 'CHAT_WRITE_FORBIDDEN' }, true, 1, settings);
  assert.equal(out.status, 'failed'); assert.equal(out.retryable, false); assert.match(out.message, /CHAT_WRITE_FORBIDDEN/);
});
test('FloodWait is waited out, never bypassed, and an uncertain submission is never resent', () => {
  assert.deepEqual(providerFailure({ seconds: 42 }, false, 1, settings).waitMs, 42000);
  assert.equal(providerFailure({ errorMessage: 'TIMEOUT' }, true, 1, settings).status, 'unknown');
});

test('the button report comes from the message Telegram returned, never from an assumption', () => {
  const source = { replyMarkup: { rows: [{ buttons: [{}] }] } };
  assert.equal(buttonNote({ message: 'plain' }, { updates: [] }, [9]), '');
  assert.equal(buttonNote(source, { updates: [{ message: { id: 9, replyMarkup: { rows: [{ buttons: [{}] }] } } }] }, [9]), 'Inline buttons kept · Other buttons: 1 of 1 kept');
  assert.match(buttonNote(source, { updates: [{ message: { id: 9 } }] }, [9]), /Telegram removed the inline buttons from this forward/);
  assert.match(buttonNote(source, { updates: [{ message: { id: 9 } }] }, [9], true), /copy/);
  assert.match(buttonNote(source, { updates: [{ id: 9 }] }, [9]), /did not report/);
});

test('partial keyboards, altered URL actions and changed callback data never claim preservation', () => {
  const url = { className: 'KeyboardButtonUrl', text: 'Open', url: 'https://example.com' };
  const action = { className: 'KeyboardButtonCallback', text: 'Details', data: Buffer.from('details') };
  const source = { replyMarkup: { rows: [{ buttons: [url, action] }] } };
  const report = buttons => buttonNote(source, { updates: [{ message: { id: 7, replyMarkup: { rows: [{ buttons }] } } }] }, [7]);
  assert.equal(report([url, action]), 'Inline buttons kept · Link buttons: 1 of 1 kept · Bot-action buttons: 1 of 1 kept · Press a bot-action button in the group to confirm the original bot answers it');
  assert.match(report([url]), /Link buttons: 1 of 1 kept · Bot-action buttons: 0 of 1 kept, 1 removed/);
  assert.match(report([{ ...url, url: 'https://example.org' }, action]), /Link buttons: 0 of 1 kept, 1 changed · Bot-action buttons: 1 of 1 kept/);
  assert.match(buttonNote(source, { updates: [{ message: { id: 7 } }] }, [7]), /Link buttons: 0 of 1 kept, 1 removed · Bot-action buttons: 0 of 1 kept, 1 removed · This keyboard has 1 button\(s\) that are not links/);
  assert.match(report([url]), /changed or removed some/);
  assert.match(report([{ ...url, url: 'https://example.org' }, action]), /does not match/);
  assert.match(report([url, { ...action, data: Buffer.from('other') }]), /does not match/);
  assert.match(report([{ ...url, text: 'Changed label' }, action]), /does not match/);
});
test('an explicit destination rejection does not stop other groups even with stopOnError enabled', () => {
  const out = providerFailure({ code: 403, errorMessage: 'CHAT_WRITE_FORBIDDEN' }, true, 1, { ...settings, stopOnError: true });
  assert.equal(out.status, 'failed'); assert.equal(out.pause, false); assert.match(out.message, /CHAT_WRITE_FORBIDDEN/);
  assert.equal(providerFailure({ code: 400, errorMessage: 'BUTTON_DATA_INVALID' }, true, 1, settings).status, 'failed');
});

test('a named access refusal fails only its destination and never pauses the task, even with Stop on Error', () => {
  const settings = { autoRetry: true, maxRetries: 3, stopOnError: true };
  const refused = providerFailure(Object.assign(new Error('Connected account cannot send to this chat'), { permissionError: true }), false, 1, settings);
  assert.deepEqual([refused.status, Boolean(refused.pause), refused.message], ['failed', false, 'Connected account cannot send to this chat']);
});

test("Telegram's reply summary carries only type names, message IDs and button counts", () => {
  const response = { className: 'Updates', updates: [{ className: 'UpdateMessageID', id: 7 }, { className: 'UpdateNewChannelMessage', message: { id: 7, message: 'secret text', fwdFrom: {}, replyMarkup: { rows: [{ buttons: [{}, {}] }] } } }] };
  const summary = telegramSummary(response, [7]);
  assert.equal(summary, 'Updates [UpdateMessageID, UpdateNewChannelMessage] · message IDs 7 · forward header present · 2 button(s) in the delivered message');
  assert.equal(summary.includes('secret'), false);
});
