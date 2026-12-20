# deepdesign-client-roadmap
DeepDesign Client Marketing Roadmap Dashboard


## Project + Dynamic Phase Builder

- Admin: `admin-dashboard.html` — create Projects, build Phases, assign owners and client reviewers, manage users and close/archive Projects.
- Client: `client-dashboard.html` — show progress, delivery dates and phase-by-phase client approvals.
- Legacy view: `dashboard-v5.html` — retained for existing links and also shows approval controls.

### Client phase approval workflow

1. In **Clients & Access**, grant a client email Viewer or Editor access to the Project.
2. In **Roadmap Builder**, set each Phase's **assignee**, optional assignee email, and **client reviewer email** (select the user who already has access). Set the planned delivery date if needed.
3. Save Roadmap. Admin creates or updates `projects/{projectId}/phaseReviews/{phaseId}` in **draft** status. When the work is ready, open the Project's **Progress** tab and select **Send to client for review** on that Phase. Assignments and review records remain separate from internal progress.
4. After Admin sends the Phase for review, the assigned client logs in to the Client Portal, checks the **client acceptance checklist**, then chooses **Approve Phase** or **Request changes** (with a comment). Other Project members can read the status but cannot approve for them.
5. If changes are requested, DeepDesign revises the work and Admin uses **Send for review again** in the Project progress tab to reset the acceptance checklist. A previously approved Phase can likewise be reopened for review by Admin.
6. Client approval is intentionally separate from DeepDesign's internal Phase status. Admin/Editor still manages production checklist and status; customer approval does not silently change internal progress.

Phase review data is synced in real time using Firestore listeners. Reviewer permissions are enforced on the server with Firebase Authentication UID and Firestore Security Rules, not only by disabled UI controls. Firestore rules must be deployed after a rules change.

### Deploy Firestore Security Rules (Mac Terminal)

This uses the separate Firebase project `deepdesign-client-roadmap`, not `dd-approveme`:

```bash
cd ~/deepdesign-roadmap-deploy
curl -fsSL https://raw.githubusercontent.com/deepdesign-tech/deepdesign-client-roadmap/main/firestore.rules -o firestore.rules
npx --yes firebase-tools deploy --only firestore:rules --project deepdesign-client-roadmap
```

Uses **GitHub Pages + Firebase Authentication Email/Password + Firestore** and works on the Firebase Spark no-cost plan within the applicable usage limits. Does not require Cloud Functions, a billing account, or a service account key.
