# WhatsApp

Owners and managers ask their shop by WhatsApp and get the numbers of the portal. Who may ask what, and the rules of sending: `docs/api.md`. Everything here is off until the five keys below are set.

**Not checked yet.** The shapes of Meta's requests, its error codes and the steps below were written from memory. They were tested only against a stand-in on our own machine, never against Meta's documentation of today or its service. Names of buttons may have changed. Go through the list at the end before owners use it.

## Going live

1. **Business.** At business.facebook.com make a business portfolio and verify it. Verification can take days, so begin with it.
2. **App.** At developers.facebook.com make an app of type Business in that portfolio and add the product WhatsApp. This makes a WhatsApp Business Account.
3. **Phone.** In WhatsApp > API Setup add the number that owners will write to. It must not be in use in the WhatsApp app. Copy its *Phone number ID*, which is not the number itself, and the number. Add a way to pay: Meta charges for template messages.
4. **Token.** In the settings of the portfolio make a system user, give it the app and the WhatsApp account, and generate a token without an end, with the permissions `whatsapp_business_messaging` and `whatsapp_business_management`. The token on the API Setup page ends after about a day.
5. **Secret.** In the app, Settings > Basic, copy the *App secret*.
6. **Settings.** Write in `.env`, which is never committed, and start the server again with `docker compose up -d --wait`:

   | Setting | What |
   | --- | --- |
   | `WHATSAPP_PHONE_NUMBER_ID` | from step 3 |
   | `WHATSAPP_PHONE_NUMBER` | the number itself, from step 3, with its country: `+961 1 000 000`. The portal opens WhatsApp on it |
   | `WHATSAPP_TOKEN` | from step 4 |
   | `WHATSAPP_APP_SECRET` | from step 5 |
   | `WHATSAPP_VERIFY_TOKEN` | make one up: `openssl rand -hex 24` |
   | `WHATSAPP_API_VERSION` | the version of the Graph API that the app shows; `v24.0` when left out |
   | `WHATSAPP_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE` | only if the template below got another name or language; `daily_summary` and `ar` when left out |
   | `ANTHROPIC_API_KEY`, `ASSISTANT_MODEL` | optional, see below |

   One of the five keys without the others stops the server, which names what is missing.
7. **Webhook.** In WhatsApp > Configuration set the callback URL `https://your.domain/api/v1/webhook/whatsapp` and the verify token from step 6. Meta calls at once, so the server must be running. Then subscribe to the field `messages`, and to nothing else.
8. **Template.** In WhatsApp Manager > Message templates make the one below and wait for its approval.
9. **Live.** Switch the app from development to live. Before that it speaks only with the test phones you list.

## The template

Name `daily_summary`, category *Utility*, language *Arabic* (`ar`), body only:

```
مرحبا {{1}}، هيدا ملخّص يوم {{2}}
المبيعات: {{3}}
الفواتير: {{4}}
كل فرع لحالو: {{5}}
ابعتلنا 1 لليوم، 2 لمبارح، 3 للي قرّب يخلص.
```

Meta asks for an example of each: `سامي`, `2026-01-31`, `$1,250.00`, `48`, `الفرع الأول: $900.00، فرع البحر: $350.00`. The server fills the places in this order (`summary` in `backend/crates/api/src/whatsapp/answer.rs`), so a change to one is a change to both.

Nobody gets it before they chose an hour (`PATCH /me/summary`) and wrote to our number from their phone, any word will do. Meta wants people to have asked for what they are sent, and nobody can make us write to the phone of someone else. A user whose phone changes writes again from the new one. The portal asks for both under «حسابي», and opens WhatsApp with the message ready.

## The assistant

It is asked only when a digit or our own words do not do. It gets the text that the owner wrote, and nothing of the shop, and may only name one of our reports; the server writes the answer. Without `ANTHROPIC_API_KEY` such a text gets the menu. With it, what owners write goes to that company, so tell them first. No test has ever called the real one.

## When something is wrong

- The logs say `a whatsapp message did not go` with the status and the code of Meta, never a phone or a text. `select tries, error, next_try_at from whatsapp_outbox where error is not null` shows the same.
- Status 401 from Meta: the token is wrong or ended. Set a new one; what waited goes within an hour, if it is not a day old.
- Calls of Meta that we answer with 401: `WHATSAPP_APP_SECRET` is not the one of this app.
- **Sent twice.** A message is sent until Meta says that it took it, and then no more. But when Meta took one and its answer never reached us, because it needed more than 10 seconds or the server died at that moment, the message goes one more time. If that ends the same way it is given up, so nobody gets it more than twice, and someone may get nothing on a day when Meta is reached and does not answer. We know of nothing at Meta that would prevent the repeat.
- Meta can take a message and fail to deliver it. It tells the webhook later; we do not read that yet.

## To check with real keys

Use a test phone, and an account of ours with made up sales.

- [ ] The handshake of step 7 works.
- [ ] `1` from the phone of an owner is answered. Then `X-Hub-Signature-256`, `metadata.phone_number_id` and `messages[]` with `id`, `from`, `type` and `text.body` are as we read them.
- [ ] `from` is always the phone, also of someone who uses a WhatsApp user name. A message without it gets no answer from us.
- [ ] A text and the template arrive as written, and look right from right to left.
- [ ] The version of the API in the settings is one that Meta still serves, and when it ends.
- [ ] A wrong token gives 401, and an unknown template an error that is not tried again.
- [ ] The codes in `PASSING` (`backend/crates/whatsapp/src/meta.rs`) are those that pass by themselves.
- [ ] What costs money, the 24 hours after a question, and people having to ask for a summary are as above.
