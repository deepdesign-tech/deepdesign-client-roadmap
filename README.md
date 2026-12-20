# deepdesign-client-roadmap
DeepDesign Client Marketing Roadmap Dashboard


## Multi-project Roadmap, DeepDesign approvals & optional client finance

- Admin UI: `admin-dashboard.html` — Projects, per-Phase Roadmap Builder, progress, **DeepDesign-only approvals**, and the new **ตรวจงาน & การเงิน** tab.
- Client UI: `client-dashboard.html` — view project stages, assignees, checklist progress and **read-only approval status**. A finance tab is visible only when that Project explicitly enables finance sharing.
- Legacy V5: `dashboard-v5.html` — retained for previous links. The builder now includes assignee name/email. A new finance panel appears for Admin.

### Workflow

1. Admin creates a Project and designs its Phases. Under each Phase, set **ผู้รับผิดชอบงาน (ชื่อ/ทีม)**, optional owner email, `durationDays`, due date and internal checklist.
2. Admin updates production progress in **ความคืบหน้า**. A separate **ตรวจงาน & การเงิน** workspace lets DeepDesign set status `pending`, `approved`, or `changes_requested`, plus internal review notes. **Clients never press Approve**.
3. For each Phase, Admin enters amount (THB), paid amount, payment status (`unpaid`, `partial`, `paid`), and optional payment note. These records live in `projects/{projectId}/phaseFinances/{phaseId}` rather than the client-readable Project document.
4. In **Project → ตั้งค่า**, choose **แสดงค่าใช้จ่ายและสถานะชำระเงินให้ลูกค้า** per Project, default OFF. Turning it ON allows authorized members of *that Project* to view the finance tab; other Projects are unaffected.
5. Firestore Rules enforce client financial privacy and restrict **all review writes and all finance writes to DeepDesign Admin**. Disabling the per-project switch revokes future client Firestore reads. The UI clears previously displayed finance amounts after revocation.
6. Completed Projects retain their history; permanent deletion also removes finance/review subcollection documents when executed from the latest Admin UI.

### Security / limitations

- Login is required for client access. No public unauthenticated billing view.
- Approval outcomes are in `projects/{projectId}/phaseReviews/{phaseId}`, with `reviewedByRole: 'admin'` distinguishing newly admin-approved work from historical client review records.
- Finance is stored in a separate collection; UI-only hiding would not be sufficient. Security Rules must be deployed after the code change, otherwise new finance writes/reads may fail.
- Authenticated users who already viewed or copied financial data before access was revoked may retain their own copies or screenshots. Revoking a permission cannot erase existing copies.
- Spark no-cost plan applies **within Firebase free quotas**, not as an unlimited-use guarantee.

### Deploy Firestore Security Rules (Mac Terminal)

This uses the separate Firebase project `deepdesign-client-roadmap`, not `dd-approveme`:

```bash
cd ~/deepdesign-roadmap-deploy
curl -fsSL https://raw.githubusercontent.com/deepdesign-tech/deepdesign-client-roadmap/main/firestore.rules -o firestore.rules
npx --yes firebase-tools deploy --only firestore:rules --project deepdesign-client-roadmap
```

Uses **GitHub Pages + Firebase Authentication Email/Password + Firestore** and works on the Firebase Spark no-cost plan within the applicable usage limits. Does not require Cloud Functions, a billing account, or a service account key.
