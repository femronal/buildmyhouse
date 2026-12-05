# BuildMyHouse Job Chat V1 — UI/UX handoff

Canonical Job Chat V1 design, together with `BMH_JOB_CHAT_V1_WIREFRAME.html` in this folder. Point at this pair. Do not copy the layout, states, or fees into another plan or prompt.

Source: founder's latest Job Chat specification and the ChatGPT flowchart/wireframes. This handoff is a design reference, not production code. The latest founder instructions supersede earlier Silo Chat proposals wherever they conflict (notably 20% contingency, not 30%).

## Cursor instruction
Read this document and open `BMH_JOB_CHAT_V1_WIREFRAME.html` in a browser. Use the interactive examples as the visual/interaction reference. Inspect the existing repository and reuse the existing chat, authentication, verification, project, stage, payment declaration and admin confirmation mechanisms. Implement the business rules server-side. Keep the existing intake route intact during the pilot. Do not create a second project system, payment system, or multi-artisan room. The HTML is a local demonstration, not a backend implementation or a pixel-perfect production requirement.

## One room, two surfaces
- Homeowner: buildmyhouse.app. Artisan: gc.buildmyhouse.app. Same job/conversation identifier; role-scoped views, not separate chats. One active artisan at a time.
- Homeowner keeps their original conversation URL across reassignment; replacement artisan receives their own secure invitation. Former artisan loses active access; replacement cannot read previous private negotiations/quotes. Homeowner and authorised admin retain history. Share only an authorised job brief and relevant homeowner attachments with replacement.
- A permanent room URL is not a permanent bearer credential; use existing authenticated access and secure participant-specific invitations.

## Mobile layout (top to bottom)
1. One-line header: other person's first name · role · area.
2. Collapsed job line: title · area · urgency · photo count. Tap to reveal homeowner's own words, photos, and a short reported-problem brief. Never portray that brief as a diagnosis; no long letter on first view.
3. Messages: scrollable, all remaining viewport height.
4. At most one active next-step card immediately above composer. One primary action; second action only for a genuine alternative. No action card merely for waiting; show compact status instead. Sent appointment/quote cards belong to the thread; the active quote may be presented at the bottom of the thread as the next-step card, never duplicate it.
5. Single composer: plus, message, send. Keep it above the software keyboard. Use a flex layout with a shrinkable/scrolling message region; account for safe areas and visual viewport/keyboard. No WhatsApp support button. Sheets overlay the chat, not standalone pages.

## State flow
```mermaid
flowchart TD
  H[Homeowner: buildmyhouse.app] --> R[1. Same job room]
  A[Artisan: gc.buildmyhouse.app] --> R
  R --> M[2. First message: next step available]
  M --> T[3. Suggest a time: sheet]
  M --> Q[4. Send a quote: sheet]
  T --> C[Appointment card in thread]
  C -->|Ask for another time| T
  C -->|Accept time; reuse inspection details| Q
  Q --> V[Versioned quote card]
  V -->|Request changes; new version resets approvals| Q
  V -->|Both approve same version| G{Artisan verified?}
  G -->|No| K[5. Complete existing verification; chat open]
  K -->|Verified| D[Create existing project as draft once]
  G -->|Yes| D
  D --> P[Homeowner declares first-stage payment]
  P --> F[6. Admin confirms payment once]
  F --> O[Active project; unlock contacts; both Open the project]
  M -->|Explicit confirmed decline| X[Find replacement; same homeowner link]
  X -->|New artisan invited| R
```

| State | Who sees it | Copy | Primary action | Other participant sees |
|---|---|---|---|---|
| 1 Invite opened | Artisan | You can message the homeowner now. | Send (composer) | Artisan has joined. |
| 2 First message either way | Artisan | Ready to arrange the next step? | Suggest a time; Send a quote is the real alternative (or primary if direct booking is appropriate) | Normal conversation |
| 3 Appointment sheet | Proposer | Suggest a time. | Send | Normal conversation until sent |
| 3 Appointment received | Recipient | Your artisan has suggested a time. (role-adjust if homeowner proposed it) | Accept time; alternative: Suggest another time | Waiting for acceptance |
| 3 Appointment accepted | Both; action for artisan | Your appointment time is agreed. | Send a quote | Agreed appointment card |
| 4 Quote sheet | Artisan | Review your quotation before sending. | Send quote | Normal conversation until sent |
| 4 Quote sent | Both | Review and approve the quotation. | Approve; alternative: Request changes | Other party's approval status |
| 4 New quote version | Both | The quotation has been updated. | Approve updated quote | Previous approvals cleared |
| 5 Unverified | Artisan | Complete verification before work can begin. | Complete verification | Waiting for artisan verification |
| 5 Verified + both approved | Homeowner | Your first stage is ready for funding. | Declare payment | Waiting for homeowner payment |
| 5 Payment declared | Admin | First-stage payment requires confirmation. | Confirm payment | Both see payment awaiting confirmation |
| 6 Payment confirmed | Both | Your project is ready. | Open the project | Same confirmation |

## Appointment and quotation
- Suggest a time sheet: day, window, address, inspection fee. Send one card into thread. Recipient accepts or asks for another time. Reuse the accepted inspection details in the quote/project; never create a second inspection stage or charge twice. If only inspection is priced, do not invent repair scope/prices; subsequent work follows the existing project workflow.
- Send a quote sheet: scope, exclusions, materials buyer, stages, price. Quote card uses versioned explicit approvals by both parties. “Okay” in chat is not approval. New version resets both approvals; do not silently carry them over. A request for changes alone is not a new quote; authorised revision must be sent.
- Homeowner only: 10% fee and 20% contingency. Artisan never receives the private breakdown or contingency via API, notifications, files, or sockets. Illustrative base ₦20,000 + ₦2,000 fee + ₦4,000 contingency = ₦26,000 budget; use approved existing calculation and first-stage funding rules in production. Do not mistake total project budget for amount due now.
- Both approve same version → check verification → create existing project as draft once → homeowner declares first-stage payment → admin confirms once → existing project activates; both Open the project. Chat stays open during verification/funding. Later stages remain on existing project screens. Use idempotency and server-side authorisation, not AI, for transitions.

## Other controls and rules
- Availability: one control on artisan's existing job screen (not chat), choices Available, Available today, By appointment, Busy, Unavailable. Mark saved value.
- Before verified + first-stage confirmed: block obvious phone/email/contact link and let sender edit. Prices and measurements pass. Ambiguous “call me” passes and is flagged to authorised admin. After both conditions, contact sharing unlocks.
- Apparent decline prompts “Decline this job?” with explicit confirmation and Continue chatting. Do not automatically remove a participant based on inferred intent. Confirmed decline closes active assignment; same homeowner room, new replacement invitation; no concurrent artisans. Stop ordinary reassignment once payment is in progress; use existing cancellation/replacement workflow.
- AI optional for short reported-problem brief or draft quote; user reviews; no AI authority over approvals, verification or payment.
- Use existing design system. No WhatsApp support on chat screen. No second page of forms. No new payment software. No later-stage controls in chat.

## Handoff notes
The HTML recreates the previous visual wireframes in portable HTML/CSS/JS, not the original ChatGPT widget runtime. The phone frame, mock names, dates, amounts and placeholder photos are illustrative. State 2 demonstrates sheets and message rules; State 4 demonstrates role-specific amounts, approvals and revised versions. These are local simulations only; no data leaves the browser. The state table and rules above are authoritative when a mock interaction is simplified. Actual project schema, fee basis, verification and payment gates must be checked in the live repository. Do not deploy without existing tests and policy review.
