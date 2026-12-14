# Interpath Results PWA

Secure mobile-first MERN PWA for Interpath result access, PDF downloads, WhatsApp sharing, Covid certificates, sample collection notifications, and employee reports.

## WhatsApp provider

The backend supports two interchangeable delivery providers. Direct Meta Cloud API remains the default. To route approved result notifications through a WhatChimp Webhook Workflow, configure Render with:

```env
WHATSAPP_PROVIDER=whatchimp
WHATCHIMP_WEBHOOK_URL=https://your-generated-whatchimp-callback-url
```

Create the workflow in WhatChimp under **Bot Manager → Webhook Workflow**, select the approved result template, and map these incoming fields:

- `phone` (or `phone_number`) → recipient phone number
- `doctor_name` (or `recipient_name`) → `body_1`
- `patient_name` → `name`
- `ioh_number` → `body_2`
- `report_url` → `body_3`

The approved Meta template uses this exact message structure:

```text
Hello {{body_1}}, an Interpath laboratory report for {{name}} with lab number {{body_2}} is now available.

View the secure report here: {{body_3}} .

Thank you!
```

Patient details and the IOH number are deliberately kept out of the secure URL.

Configure the approved template name in `WHATSAPP_TEMPLATE_NAME` and set `WHATSAPP_TEMPLATE_VERSION=patient_ioh` on the backend.

Keep the generated callback URL private. Set `WHATSAPP_PROVIDER=meta` to return to the direct Meta integration.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create server environment:

```bash
cp server/.env.example server/.env
```

3. Update `server/.env` with the MongoDB URI and secrets.

4. Start both apps:

```bash
npm run dev:server
npm run dev:client
```

Default URLs:

- API: `http://localhost:5001`
- Client: `http://localhost:5173`

## Security Notes

- SLIS tokens are kept in HTTP-only cookies.
- Medical results are not permanently stored in browser storage.
- Result views, PDF downloads, and WhatsApp shares are logged in MongoDB audit logs.
- All role access is enforced server-side.
