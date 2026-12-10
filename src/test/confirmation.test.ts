import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isConfirmationText, pathOf } from '../apply/confirmation.js';

test('the thank-you wordings the ATSes use are recognised, including Ashby\'s "successfully submitted" (the vCluster page that never closed the window)', () => {
  for (const text of [
    "Success\nYour application was successfully submitted. We'll contact you if there are next steps.",
    'Thank you for applying!',
    'Thanks for applying to Acme',
    'Your application has been submitted.',
    'Application submitted!',
    'Your application was received',
    'Thank you for your application',
    "We will be in touch soon. Thank you for applying.",
    'Success\nYour application was successfully submitted.',
  ]) assert.ok(isConfirmationText(text), text);
});

test('form copy, FAQ copy and failures are not a confirmation', () => {
  for (const text of [
    'Submit application',
    'By submitting this application you agree to our privacy policy.',
    'Your application will be submitted to the hiring team when you click submit.',
    'Application questions\nResume/CV *\nAttach',
    'Applications are reviewed within 5 days.',
    'Thank you for your patience while the form loads',
    'Thank you for your interest in joining Acme. Fill in the form below.',
    'Your application is complete once every required field is filled.',
    'Your application was not successfully submitted. Please try again.',
    'Your application could not be successfully submitted.',
    "Your application wasn't submitted because of an error.",
    'Once we have received your application we will review it.',
    '',
  ]) assert.ok(!isConfirmationText(text), text);
});

test('a phrase already on the page when the form opened (job ad or FAQ copy) is not a confirmation; a new one is', () => {
  const baseline = 'About the role. Thank you for applying. FAQ: your application has been submitted when you see a green banner.';
  assert.ok(!isConfirmationText(baseline, baseline));
  assert.ok(isConfirmationText(`${baseline}\nSuccess: your application was successfully submitted.`, baseline));
});

test('pathOf reads the path and survives a URL that is not one', () => {
  assert.equal(pathOf('https://boards.greenhouse.io/acme/jobs/1/confirmation?x=applied'), '/acme/jobs/1/confirmation');
  assert.equal(pathOf(''), '');
});
