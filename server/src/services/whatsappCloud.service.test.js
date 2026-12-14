import assert from 'node:assert/strict';
import test from 'node:test';
import axios from 'axios';
import { buildResultTemplateComponents, sendWhatsAppResultTemplate } from './whatsappCloud.service.js';

test('sends the result fields expected by a WhatChimp webhook workflow', async () => {
  const originalPost = axios.post;
  const originalEnvironment = {
    provider: process.env.WHATSAPP_PROVIDER,
    webhookUrl: process.env.WHATCHIMP_WEBHOOK_URL,
    webhookToken: process.env.WHATCHIMP_WEBHOOK_TOKEN,
    templateVersion: process.env.WHATSAPP_TEMPLATE_VERSION
  };
  let captured;

  process.env.WHATSAPP_PROVIDER = 'whatchimp';
  process.env.WHATCHIMP_WEBHOOK_URL = 'https://example.test/whatchimp-hook';
  process.env.WHATCHIMP_WEBHOOK_TOKEN = 'test-token';
  process.env.WHATSAPP_TEMPLATE_VERSION = 'patient_ioh';
  axios.post = async (...args) => {
    captured = args;
    return { data: { message_id: 'wc-message-1' } };
  };

  try {
    const result = await sendWhatsAppResultTemplate({
      to: '+263 77 123 4567',
      recipientName: 'Harare Clinic',
      patientName: 'Jane Doe',
      labNumber: 'ILH260924001',
      iohNumber: 'IOH260924001',
      shareUrl: 'https://inter-8puh.onrender.com/api/results/share/token/pdf#report'
    });

    assert.equal(captured[0], 'https://example.test/whatchimp-hook');
    assert.deepEqual(captured[1], {
      phone: '263771234567',
      phone_number: '263771234567',
      recipient_name: 'Harare Clinic',
      doctor_name: 'Harare Clinic',
      patient_name: 'Jane Doe',
      lab_number: 'ILH260924001',
      ioh_number: 'IOH260924001',
      report_url: 'https://inter-8puh.onrender.com/api/results/share/token/pdf#report',
      template_name: 'interpath_result_ready',
      template_language: 'en'
    });
    assert.equal(captured[2].headers.Authorization, 'Bearer test-token');
    assert.equal(result.messageId, 'wc-message-1');
    assert.equal(result.contactWaId, '263771234567');
    assert.equal(result.provider, 'whatchimp-webhook');
  } finally {
    axios.post = originalPost;
    restoreEnvironment('WHATSAPP_PROVIDER', originalEnvironment.provider);
    restoreEnvironment('WHATCHIMP_WEBHOOK_URL', originalEnvironment.webhookUrl);
    restoreEnvironment('WHATCHIMP_WEBHOOK_TOKEN', originalEnvironment.webhookToken);
    restoreEnvironment('WHATSAPP_TEMPLATE_VERSION', originalEnvironment.templateVersion);
  }
});

test('rejects a result send when the patient name or IOH number is missing', async () => {
  assert.throws(
    () => buildResultTemplateComponents({
      recipientName: 'Harare Clinic',
      patientName: '',
      labNumber: 'ILH260924001',
      iohNumber: 'IOH260924001',
      shareUrl: 'https://example.test/report',
      templateVersion: 'patient_ioh'
    }),
    (error) => error.code === 'WHATSAPP_TEMPLATE_DATA_MISSING'
  );
});

test('builds the revised Meta template with patient and IOH details outside the link', () => {
  const components = buildResultTemplateComponents({
    recipientName: 'Harare Clinic',
    patientName: 'Jane Doe',
    labNumber: 'ILH260924001',
    iohNumber: 'IOH260924001',
    shareUrl: 'https://interpath.example/api/results/share/random-token/pdf#report',
    templateVersion: 'patient_ioh'
  });

  assert.deepEqual(components, [
    {
      type: 'body',
      parameters: [
        { type: 'text', parameter_name: 'body_1', text: 'Harare Clinic' },
        { type: 'text', parameter_name: 'name', text: 'Jane Doe' },
        { type: 'text', parameter_name: 'body_2', text: 'IOH260924001' },
        { type: 'text', parameter_name: 'body_3', text: 'https://interpath.example/api/results/share/random-token/pdf#report' }
      ]
    }
  ]);
});

test('still supports the legacy positional template when explicitly configured', () => {
  const components = buildResultTemplateComponents({
    recipientName: 'Harare Clinic',
    patientName: 'Jane Doe',
    labNumber: 'ILH260924001',
    iohNumber: 'IOH260924001',
    shareUrl: 'https://interpath.example/api/results/share/random-token/pdf#report',
    templateVersion: 'legacy'
  });

  assert.deepEqual(components[1].parameters, [
    { type: 'text', text: 'Harare Clinic' },
    { type: 'text', text: 'ILH260924001' },
    { type: 'text', text: 'https://interpath.example/api/results/share/random-token/pdf#report' }
  ]);
});

test('rejects an insecure WhatChimp webhook URL', async () => {
  const originalProvider = process.env.WHATSAPP_PROVIDER;
  const originalWebhookUrl = process.env.WHATCHIMP_WEBHOOK_URL;
  process.env.WHATSAPP_PROVIDER = 'whatchimp';
  process.env.WHATCHIMP_WEBHOOK_URL = 'http://example.test/whatchimp-hook';

  try {
    await assert.rejects(
      sendWhatsAppResultTemplate({ to: '263771234567' }),
      (error) => error.code === 'WHATSAPP_NOT_CONFIGURED' && /HTTPS/.test(error.message)
    );
  } finally {
    restoreEnvironment('WHATSAPP_PROVIDER', originalProvider);
    restoreEnvironment('WHATCHIMP_WEBHOOK_URL', originalWebhookUrl);
  }
});

function restoreEnvironment(key, value) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
