# WhatsApp templates to create in the BhashSMS dashboard

Category: **Utility**, language: English. Variables are positional and must be sent in this order
(see `app/services/bhashWhatsappService.js`). After approval, put each template's `templateCode` (not its name) in the matching `BHASHSMS_TPL_*` env var.

| Env var | Default name | Body |
|---|---|---|
| `BHASHSMS_TPL_PAY_LINK` | `zinto_order_pay_link` | `Hi {{1}}, your order {{2}} of Rs.{{3}} is ready. Pay securely here: {{4}}. This link is valid for 30 minutes.` |
| `BHASHSMS_TPL_TRACKING` | `zinto_order_tracking` | `Hi {{1}}, track your order {{2}} live here: {{3}}` |
| `BHASHSMS_TPL_RIDER_TASK` | `zinto_rider_task` | `Hi {{1}}, you have a new {{2}} task for order {{3}}. Open it here: {{4}}` |

Notes: `{{2}}` in the rider template is `delivery` or `return pickup`. The rider link contains a `#token=` fragment,
so the URL must be a body variable (not a fixed-prefix button URL).

## Invoice (sent after delivery, all order types)

Create as **Utility**, header type **Document** (PDF; give any sample PDF for approval), env var `BHASHSMS_TPL_INVOICE`.

| Default name | Body |
|---|---|
| `zinto_order_invoice` | `Hi {{1}}, thank you for ordering with Zinto. Your invoice {{2}} for order {{3}} (Rs.{{4}}) is attached.` |

Variables: `{{1}}` name, `{{2}}` invoice number, `{{3}}` short order id, `{{4}}` invoice total.
The PDF is passed as the header document (a signed link valid for 2 hours). Sent once per order; leaving
`BHASHSMS_TPL_INVOICE` empty turns it off. Only orders delivered in the last 24h are sent.

