/**
 * The privacy policy, as one markdown document.
 *
 * Kept as prose rather than JSX so it can be read, diffed and handed to a
 * lawyer as-is. Bracketed values are unfilled and are listed in
 * docs/legal-placeholders.md.
 */
export const PRIVACY_MARKDOWN = String.raw`# Privacy Policy

**Effective: [EFFECTIVE DATE]**

This policy explains what Agent Launchpad ("the Service") collects about you, why, who else receives it, how long it is kept, and what happens when you delete your account.

The Service is operated by **[COMPANY]**, **[COMPANY REGISTERED ADDRESS]**. For anything in this policy, write to **[CONTACT EMAIL]**.

The Service has two parts: a Mini App that runs inside Telegram, and character bots you chat with in Telegram. Both are covered here.

---

## 1. The short version

- **We do not store the text of your chat messages in our database.** Our message table has no column that can hold message text. It records only that a message happened, of what kind, what it cost and how long it took.
- **We do keep the text briefly in a temporary cache** so a character can follow the conversation — currently the last 20 messages per character, yours and the character's combined, which is roughly ten exchanges. It disappears 24 hours after your last message to that character.
- **Your messages are sent to an outside AI company** to generate each reply. There is no way to run this service without that. Section 5 says who and what they get.
- **We do not need, ask for, or hold** your email address, phone number, real name, postal address, card number or bank details. Telegram collects payment; we never see a payment instrument.
- **Payment and earnings records are kept after you delete your account.** In that case deletion anonymises your account rather than erasing it. Section 7 explains exactly what stays.
- **Nothing in our database is deleted automatically after a period of time.** We keep it until you delete your account, and we keep financial records beyond that.
- Some of what you do here is public to other users. Section 2.13.
- This is an 18+ service and the age check is a question you answer yourself. Section 9.

---

## 2. What we collect

### 2.1 From Telegram, without you typing anything

When you open the Mini App, Telegram passes us a signed block of data about your account. We store from it:

- your Telegram user ID (a permanent number that identifies your Telegram account)
- your Telegram username, if you have one
- your first name, and last name if set
- the address of your Telegram profile photo
- your Telegram language code

Your username, first name and last name are overwritten with Telegram's current values **every time you sign in**. Your profile photo and language are updated whenever Telegram supplies them, and otherwise we keep the value we already hold. You do not type any of these and you cannot edit them here — they change when you change them in Telegram.

### 2.2 What you give us in the app

- your answer to "are you 18 or older?", and the date and time you answered
- your notification preference and your interface language
- a creator bio, if you write one (up to 500 characters)
- if you build a character: its name, tagline, description, the system prompt that defines its personality, its welcome message, a creativity setting, genres, languages, personality tags, an 18+ flag, topics to avoid, whether it can send voice and photos, its voice and art style, and its access and visibility settings
- character avatar images you upload (JPEG, PNG, WebP or GIF, up to 5 MB)
- a Telegram bot token, if you connect your own bot. It is stored encrypted (section 10)
- reviews you write (a 1–5 star rating and optional text) and helpful-votes you cast
- characters you favourite
- abuse reports you file: the category you pick and an optional description of up to 2,000 characters

### 2.3 What the Service generates about you

- whether you have Plus and when it expires
- your energy counters: daily energy used, when it resets, and your purchased balance
- whether you are a creator, and whether you are a verified creator
- whether your account is banned, and a free-text reason if it is
- when your account was created, when it was last changed, and when you were last active

### 2.4 Message records — metadata, not content

For every message in a chat with a character we write one row containing:

- which account and which character
- whether it was from you or from the character
- the type: text, voice, photo or command
- how many tokens went in and came out
- the AI, voice and image cost of that message
- how many milliseconds the reply took
- the date and time

There is no field for the message itself. In our database this table is headed "Analytics only — no content stored", and the field block carries the note "Message metadata (no content for privacy)".

Be aware of what this record still reveals: it shows **which characters you talked to and when**. If a character is an 18+ character, that record is sensitive on its own, even without the words you used. We treat it accordingly, but we want you to know it exists and that it is kept indefinitely while your account exists.

### 2.5 Conversation text — held for 24 hours

A character needs to remember what you just said. To do that we keep the most recent messages of each conversation — currently the last 20, yours and the character's combined — in a short-lived cache (Redis), under a key made from your account ID and the character ID.

That cache expires **24 hours after the last message in that conversation** and is then gone with no action from anyone. It is never written to the database. Every new message resets the 24 hours.

### 2.6 Sign-in sessions, including your IP address

When you sign in, we create a session record in the same short-lived cache. It holds your account ID, Telegram ID, username, first name, your Plus and creator flags, timestamps, and device information: platform, client version, browser user-agent string and **IP address**.

Sessions live only in that cache and expire after 7 days. They are never written to the database. You can list your own active sessions in the app and end them.

### 2.7 Usage counters

We keep short-lived counters of character views and messages per day and per hour, and a probabilistic set that takes your account ID as input in order to count distinct active users. These expire after 48 hours. They are rolled up into a daily per-character summary — message counts, unique and new user counts, revenue, energy sold, costs, ratings, favourites added and removed — and **that daily summary contains no user identifiers at all**.

We also keep short rate-limit counters keyed to IP address, which expire within their window.

### 2.8 Payments and earnings

Each Telegram Stars purchase writes a record containing: your account, Telegram's payment charge ID and invoice payload, the transaction type and status, the number of Stars, the energy granted, the related character, cost figures, a metadata field, and timestamps. You can see your own purchases in the app.

If you are a creator, we also store per character per day: gross revenue, AI costs, infrastructure costs, net revenue, your share and the platform's share, message count, unique users, and payout status.

We never see or hold your card, bank or wallet details. Telegram collects the payment; we receive a confirmation.

### 2.9 Operator actions

When a moderator acts, we write an audit record: who acted, the action, what it was applied to, the before and after values, and the time. That table has IP address and user-agent columns, but nothing in the Service ever writes to them, so **no IP address or user-agent string is ever saved to our database**. These records are not linked to your account record and are not removed when your account is.

### 2.10 Server logs

Our servers log every request: a request ID, the method, the path, the response status, how long it took, and **your account ID**. Because the path contains character IDs, that is a record of what you did and when. At more verbose logging levels, which we use for debugging, the same log line also includes your **IP address**, user-agent and query parameters.

Our logs do not contain message text, system prompts or image prompts. When an image prompt is refused, we log only the reason and the term that matched — never the prompt.

### 2.11 On your device

The Mini App stores in your browser's local storage: your access token, your chosen theme, your chosen language, and your notifications on/off preference. There are no tracking cookies and no advertising cookies. The app loads exactly one external script — Telegram's own \`telegram-web-app.js\` — and no analytics, error-reporting or advertising SDK of any kind.

### 2.12 What we deliberately do not take

- **Voice notes and photos you send to a character are not downloaded, transcribed or analysed.** We read the text or caption of your message; a voice note or photo is recorded only as a message type for billing and analytics, and the audio or image is never fetched from Telegram, sent anywhere, or stored.
- **Images a character generates for you are not stored by us.** They are produced, sent to Telegram as raw bytes, and never written to our storage. Telegram holds the only copy.
- We hold no email address, no phone number, no real name, no postal address and no payment instrument anywhere in the Service.

### 2.13 What other people can see

- Your Telegram **username** and **profile photo** are shown to anyone viewing a character you created, along with your creator bio and your verified-creator badge if you have one.
- Your Telegram **first name, username and profile photo** are shown next to every review you write, on the page of the character you reviewed — **including 18+ characters**, and to people who are not signed in.

If you do not want your Telegram identity publicly attached to a character or a review, do not publish one.

### 2.14 We message you in Telegram

We send messages to your Telegram account from our main bot: a confirmation after a purchase, a reminder before a Plus subscription expires, and — if you are a creator — an alert if your character's bot goes down. Character bots also send you a suspension notice or the age question where those apply.

**The notifications preference we store does not currently control any of these.** We record your setting, but nothing in the Service reads it before sending. If you want the messages to stop, block the relevant bot in Telegram.

---

## 3. Why we hold each category

| What | Why |
|---|---|
| Telegram profile data | To create and identify your account. It is the only sign-in method. |
| Age declaration and its timestamp | To decide whether to serve 18+ material to you, and to show that we asked. |
| Interface language and theme | To make the app behave the way you set it. |
| Notifications preference | Recorded at your request. It does not currently control anything (section 2.14). |
| Message metadata, tokens, costs | To meter energy, bill correctly, calculate creator earnings, and see how the product performs. |
| Conversation cache (24 h) | So the character can follow the thread of the conversation. |
| Session record including IP and user-agent | To keep you signed in, let you see and end your sessions, and to limit abuse and rate-limit requests. |
| Server logs | To operate, debug and secure the Service. |
| Characters, prompts, avatars | To run the characters you build and show them in the catalogue. |
| Reviews, votes, favourites | To operate the catalogue features you use. |
| Abuse reports | To review and act on complaints, and to keep a record of what was decided. |
| Payment and earnings records | To deliver what you bought, process refunds, pay creators, and keep accounting and tax records. |
| Ban flag and reason, audit records | To enforce the rules and keep an accountable record of moderation. |
| Aggregated daily analytics | To understand usage. Contains no user identifiers. |

We do not sell your data. We do not share it with advertisers. We do not use it to build advertising profiles.

---

## 4. Legal basis

This section applies if the choice of **[JURISDICTION]**, or where you live, brings the EU or UK GDPR into scope. If it does, **[COMPANY]** is the data controller and relies on:

- **Performance of a contract** — your account record, sign-in, preferences, the conversation cache, sending your message text to an AI provider so a reply can be produced, energy metering, and delivering what you purchased. Without these the Service cannot function.
- **Legal obligation** — payment and earnings records, kept for accounting and tax.
- **Legitimate interests** — security, rate limiting, abuse prevention, moderation, ban enforcement, server logging, cost and performance analytics, and creator earnings calculation. Our interest is running a service that is not overrun by abuse and that accounts accurately; we consider this proportionate because message content is not retained in our database and the analytics we keep long-term hold no user identifiers.
- **Consent** — for serving you adult content, which we do only after you have declared you are 18 or older. You can withdraw that at any time by switching it off in your profile, and we will stop serving you adult material. Withdrawing does not delete the message records already written about conversations you had; those go only when your account does (section 7).

---

## 5. Who else receives your data

These are the outside services the Service sends data to, and exactly what each receives.

### Telegram
Telegram is our identity provider, our delivery channel and our payment processor. Every conversation with a character physically happens inside Telegram: every message you send, every reply, every voice note and every generated image passes through Telegram's infrastructure. Telegram also collects all payments. Telegram's own privacy policy governs all of that independently of this policy.

If a creator's avatar is stored on our own server rather than on a content network, we also push it to Telegram as that bot's public profile photo.

### AI language model provider — **your message text goes here**
To generate each reply we send, over the internet, to an outside model provider:

- the character's system prompt,
- the recent messages of your conversation with that character, **verbatim, both sides**, and
- the message you just sent, **verbatim**.

The request carries no user identifier — no Telegram ID, no username, no account ID. The only identifying headers are our own site address and application name.

The primary provider is **OpenRouter**. OpenRouter is a router: it forwards the request to whichever model is selected, so a further model provider sees the same text. The deployment may also be configured to use a separate OpenAI-compatible endpoint or OpenAI directly. The providers configured for this deployment are: **[LLM PROVIDERS IN USE]**.

If you ask a character for a photo, your request text is sent to the same provider a second time, together with the character's name, tagline, description, tags, genres and 18+ flag, so that it can be rewritten into an image prompt.

**Treat a chat with a character as a message passing through other companies' systems.** Do not put payment details, passwords, government ID numbers or other people's private information into a chat.

### Replicate — image generation
When a character generates an image we send Replicate the scene prompt (derived from your request and the character's profile) and a publicly reachable address for the character's avatar, which Replicate fetches. The finished image is downloaded back and forwarded to Telegram; we do not keep a copy.

Because the avatar is used as a face reference at high strength, the face in the avatar is reproduced in the images that character generates. If a creator uploads a photograph of a real person as an avatar, that person's face appears in newly generated imagery. Do not upload a photograph of anyone who has not agreed to that, and never one of a person under 18.

### ElevenLabs — voice
When a character replies by voice, we send **the character's reply text** (up to 5,000 characters, formatting stripped) to ElevenLabs to be spoken. **Your own typed message is not sent to the voice provider.** No user identifier is sent. The audio comes back, is converted on our server and is sent to Telegram; it is not stored. If the deployment is configured with OpenAI text-to-speech as a fallback, the same reply text goes there instead.

Sample clips used in the character-building screens are cached on our own server. They contain fixed sample text or a creator's welcome message — never anything you have typed.

### Object storage and content network
Character avatars are the only user-supplied images we store. They are stripped of EXIF metadata, cropped square, resized and converted to WebP, then uploaded to an S3-compatible bucket (or, where no bucket is configured, written to our own server's disk) and served from a public address, optionally through a content network. Stored files carry a one-year cache header, so copies can persist in network and browser caches after the original is removed.

Our storage provider and its region: **[STORAGE PROVIDER AND REGION]**.

### Hosting and infrastructure
Our servers, our database and the cache that holds conversation text, sessions and IP addresses are hosted by **[HOSTING PROVIDER AND REGION]**. Everything described in section 2 that we store, we store there.

### Legal and safety disclosures
We may disclose account records, payment records, moderation records, logs and session data where we are legally required to, where we receive valid legal process, where we need to establish or defend a legal claim, or where we believe in good faith that it is necessary to prevent serious harm — including reports to law enforcement or another competent authority under section 4 of the Terms. Where we are allowed to tell you, we will; where we are not, we will not.

### Business transfers
If [COMPANY] is sold, merged or reorganised, or its assets are transferred, account and transaction records transfer with the business, subject to this policy.

### Nobody else
There is no advertising network, no analytics vendor, no tag manager, no error-reporting service and no data broker in this Service.

We cannot state in this policy what each provider retains internally or where it processes data; that depends on our contracts with them and on where they operate. Our transfer basis is at section 11.

---

## 6. How long we keep things

**Nothing in our database is deleted on a schedule.** There is no retention job, no expiry and no automatic pruning of any table. The honest summary is: we keep it until you delete your account, and we keep financial records beyond that.

| Category | Retention |
|---|---|
| Account record | Until you delete your account. If you have ever paid or earned, an anonymised version of the record is kept indefinitely (section 7). |
| Message metadata | Kept indefinitely while the account exists. Removed with the account only where the account is deleted outright. |
| Conversation text (cache) | 24 hours after your last message to that character. Not purged early when you delete your account — it expires on its own. |
| Session records including IP and user-agent (cache) | 7 days, or immediately when you sign out or delete your account — all sessions are invalidated then. |
| Usage counters (cache) | 48 hours. |
| Daily per-character analytics | Indefinitely. Contains no user identifiers. |
| Characters, system prompts, welcome messages | Indefinitely. Deleting a character does not remove it: we mark it deleted, rename it and clear its bot credentials, and the record including the system prompt is kept. It is removed only where your account is deleted outright. |
| Avatar image files | Removed from storage when you replace or remove the avatar on a live character. **Deleting a character does not delete its avatar files, and neither does deleting your account.** Copies in caches and content networks may persist for up to a year. |
| Reviews, votes, favourites | Until you delete them, or until your account is deleted outright. |
| Abuse reports you filed | Indefinitely. Removed if your own account is deleted outright, and also if the character you reported is removed because its creator's account was deleted outright. |
| Moderation audit records | Indefinitely. Not linked to your account record, so they survive either kind of deletion. |
| Payment records and creator earnings | Indefinitely. These survive account deletion by design. |
| Voice sample files on our server | No expiry. They contain no data about you. |
| Server logs | **[LOG RETENTION PERIOD]**. |
| Database backups | Full backups are taken on a schedule and kept for **[BACKUP RETENTION PERIOD]** (14 days by default). Anything you delete, or that we anonymise, still exists in a backup copy until the last backup containing it is pruned. |

---

## 7. What deleting your account actually does

You can delete your account from your profile in the Mini App. What happens depends on whether money has ever touched the account.

### If you have never made a purchase and never earned anything

Your account record is **deleted outright** from our live systems. The database removes with it: the characters you created, your reviews and votes, your favourites, your per-character energy balances, your message metadata rows, and the abuse reports you filed. Reports you resolved as a moderator have your name removed rather than being deleted.

Two things are not removed even here: **avatar image files** you uploaded stay in our storage and in network caches, and **moderation audit records**, which are not linked to your account record. Backups keep whatever existed until they are pruned.

After this kind of deletion you can sign up again with the same Telegram account as a new user.

### If you have ever bought Stars or earned as a creator

Your account is **anonymised, not deleted**, because payment and payout records must survive. Specifically:

- your first name is replaced with "Deleted user"
- your last name, username and profile photo address are erased
- your age declaration and adult-content setting are cleared
- notifications are switched off
- your account is marked as banned with the reason "Account deleted by user"
- all your sign-in sessions are invalidated immediately

What remains, attached to that record:

- **your Telegram user ID**, which is not cleared and still identifies your Telegram account
- your language code and creator bio
- your creator status and energy balances, and your account creation and last-active timestamps
- your characters, including their system prompts and avatars
- your reviews and their text, your votes, your favourites
- your message metadata history — which characters, when, and at what cost
- every Stars transaction and every creator earning record

We are telling you plainly: this is anonymisation of your display identity plus retention of the ledger. It is not erasure.

**Three further things you should know about this outcome:**

1. **You cannot sign in again with the same Telegram account.** The retained record is flagged and matched by your Telegram ID, so a later sign-in from that Telegram account is refused, and there is no self-service way back.
2. **Opening the Mini App again writes your current Telegram profile back onto the retained record before refusing you.** Sign-in reads your Telegram name, username, photo address and language and saves them, and only then checks whether the account is closed. If you do not want that, do not open the Mini App again from that Telegram account after deleting.
3. **Your characters keep running.** Deleting your account does not unpublish them and does not stop their bots. They stay in the catalogue, they keep answering other users, and earnings keep accruing to a closed account that cannot be paid out. If you want them gone, delete each character before you delete your account.

Your conversation caches are not wiped at the moment of deletion; they expire on their own within 24 hours of your last message. Backups keep whatever existed until they are pruned.

---

## 8. Your rights

Depending on where you live — see **[JURISDICTION]** — you may have the right to:

- **access** the data we hold about you,
- **correct** it (Telegram-sourced fields are corrected by changing them in Telegram; we overwrite ours from Telegram at each sign-in),
- **delete** your account, with the effects and limits described in section 7,
- **object to** or **restrict** processing based on legitimate interests,
- **receive a copy** of the data you gave us in a portable form, and
- **complain to your data protection authority**.

Some of this you can do yourself in the app: your profile, your energy and transaction history, your active sessions, and account deletion are all there.

To exercise any of these, write to **[CONTACT EMAIL]** from the Telegram account concerned, or contact us through the Mini App. We identify you by your Telegram account; we cannot answer a request about an account we cannot connect to the person asking.

Where the law gives you these rights, we will respond within the time that law requires — one month under the GDPR, extendable for a complex request, in which case we will tell you. Otherwise we will respond as soon as we reasonably can.

Two honest limits:

- We cannot give you your chat history, because we do not keep it. Beyond the 24-hour cache, it does not exist on our side.
- We cannot delete payment or earnings records on request; they are retained as described above.

### Automated decisions

Some things happen without a person looking:

- image prompts are checked against a fixed blocklist and refused automatically,
- a character that collects a small number of pending reports (currently three) is automatically taken out of the catalogue and taken offline pending review,
- a closed or banned account is refused automatically at sign-in, by the API and by the bots.

There is currently **no automated notice and no appeal procedure built into the product** for a rejection, suspension or ban. You can write to **[CONTACT EMAIL]**; we will give you a reason on request and we will review what you send. We do not promise a review timeframe or a particular outcome, and this is not a formal appeal procedure.

---

## 9. Age, and children

**This Service is for adults only. You must be 18 or older to use it.** It hosts characters that produce adult content.

Our age check is **a question you answer yourself**. We ask "are you 18 or older?", record your answer and the time you gave it, and require both before any 18+ imagery is served. That is the whole of it: there is no document check, no card check and no third-party age-estimation service anywhere in the Service. You can change your answer at any time from your profile.

We enforce the answer on our servers, not just in the interface: an 18+ character's images are withheld from the response entirely for anyone who has not declared, and a chat with an 18+ character is refused inside the bot itself, including through direct links and inline buttons.

We do not knowingly collect data from anyone under 18. If we learn that an account belongs to a minor we will close it and remove its content. If you believe a minor is using the Service, tell us at **[ABUSE EMAIL]**.

---

## 10. Security

What we actually do:

- Creator-supplied Telegram bot tokens are encrypted at rest with AES-256-GCM, under a key kept separate from our sign-in signing key, with versioned ciphertexts so the key can be rotated.
- Sign-in data from Telegram is rejected if it is more than one hour old, which limits the window in which a captured launch string could be replayed.
- Access tokens expire after 7 days, and all your sessions are invalidated when you delete your account or a moderator closes it.
- Uploaded avatars have their EXIF metadata, which can include location, stripped during processing.
- Our server logs do not include message text, system prompts or image prompts.
- The moderation console is restricted to a fixed list of operator Telegram accounts, and every moderation action writes an audit record.

No system is completely secure. If a breach occurs that is likely to result in a high risk to you, we will notify you where we are able to reach you — bear in mind that we hold no email address or phone number for anyone, so our only channel is a message through Telegram — and we will notify the relevant authority where the law requires it.

---

## 11. International transfers

Our infrastructure and our processors may be located outside your country. Where data leaves your region, we rely on **[INTERNATIONAL TRANSFER BASIS]**. Our hosting and storage locations are named in section 5.

---

## 12. Changes to this policy

We may update this policy. The date at the top changes when we do, and we will tell you about a material change in the Mini App before it takes effect. Changes to how we handle your data apply from the date shown at the top.

We do not currently record which version of this policy any individual user has seen.

---

## 13. Contact

**[COMPANY]**
**[COMPANY REGISTERED ADDRESS]**

- Privacy questions and rights requests: **[CONTACT EMAIL]**
- Abuse and content reports: **[ABUSE EMAIL]**
- Data protection officer, or EU/UK representative if appointed: **[DPO OR EU/UK REPRESENTATIVE]**`;
