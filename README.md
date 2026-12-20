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
4. In **Project → ตั้งค่า**, choose **แสดงค่าใช้จ่ายและสถานะชำระเงินให้ลูกค้า** per Project, default OFF. When ON, authorized clients and the no-login share viewer (if enabled) see only the **Phase amount (THB) and payment status**. Other Projects remain hidden.
5. Firestore Rules make the full `phaseFinances` records **Admin-only**. `clientPaymentOverview/{phaseId}` is updated atomically with the Admin finance record and contains only `phaseId`, `amount`, `paymentStatus`, and `updatedAt`. Unauthorized Projects cannot read it. Disabling the per-project switch revokes future client reads; the UI clears displayed payment data. New Admin sessions automatically backfill existing finance records into the sanitized collection.
6. Completed Projects retain history. Permanent deletion removes private finance, sanitized client payment overview, review, and public share documents.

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


## Link-only public Roadmap viewer (no email, no login)

- Admin: open a Project in `admin-dashboard.html` and use **ตั้งค่า → แชร์ Roadmap แบบไม่ต้องล็อกอิน**, or use the corresponding sharing card in `dashboard-v5.html`.
- Choose **เปิดลิงก์ดูอย่างเดียว** to generate a cryptographically random 256-bit URL token. Use **คัดลอกลิงก์** and send it to the customer. Anyone who has the full URL can view the public snapshot; do not post it openly.
- The public viewer `public-view.html#key=...` uses **individual Firestore document reads** (never a collection query) without login. It displays Project name, stages, due dates, assignees, and checklist progress; optional Phase amount and payment status appear when Admin enables finance sharing. All information is read-only.
- Public shares use a **sanitized Roadmap projection** at `publicRoadmaps/{randomToken}` and a separately protected `publicRoadmapPayments/{randomToken}` with only `amount` and `paymentStatus` per Phase (no paidAmount, billing notes, bank or transfer details). Financial data is displayed only while the Project finance-sharing switch is ON and the share token remains enabled.
- `projectShares/{projectId}` stores the Admin-only secret token configuration; Firestore Security Rules check both the public document and this configuration on reads. Collection listing is denied.
- **ยกเลิกการแชร์** revokes the URL; **เปลี่ยนลิงก์ใหม่** invalidates the previous URL.
- Public Roadmap and payment snapshots are published **while an Admin has the Project open**. When no Admin is connected, the public snapshot may lag behind direct Firestore edits; use **อัปเดตข้อมูลลิงก์** after major changes. This is NOT server-driven 24/7 mirroring. Logged-in Client Portal amounts and statuses are updated atomically by Admin and synchronized via Firestore listeners.
- Admin permanent Project deletion also deletes its share metadata and public snapshot.
- Deploy the updated `firestore.rules` before creating the first share. Existing authenticated Client Portal access remains available separately.
