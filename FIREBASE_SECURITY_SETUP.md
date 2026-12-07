# Firebase Security & Migration Guide

This guide documents the authenticated Firebase Architecture, Realtime Database Security Rules, and migration steps for `MH Catering` (`schedule_app`).

## 1. Security Model Summary

All database access is protected by **Firebase Authentication** and **Firebase Realtime Database Security Rules** in [`database.rules.json`](./database.rules.json) (default-deny at root: `".read": false`, `".write": false`).

- **Real User Identity**: Users authenticate with Firebase Authentication (`Email/Password`). Every RTDB request passes the signed-in user's short-lived Firebase ID token (`?auth=<ID_TOKEN>`).
- **Zero Passwords in Database or Client**: No passwords, password hashes, Base64 credentials, or hardcoded admin logins exist in client code or Realtime Database.
- **Workspace Membership & Roles** under `/workspaces/{workspaceId}/members/{uid}`:
  - `viewer`: Can read `/events` and `/menu`. Cannot write any node except updating their own `lastLoginAt` timestamp.
  - `staff`: Can read `/events` and `/menu`, and create or update individual events at `/workspaces/{workspaceId}/events/{eventId}`. Cannot delete events, edit `/menu`, or read/modify `/members`.
  - `admin`: Can read/write/delete events, manage `/menu`, view/approve `/accessRequests`, and manage other workspace members' roles. Rules explicitly prevent any admin from changing their own role or removing their own membership (`$uid !== auth.uid` required for deletions and role changes).
- **Safe Self-Registration**: Public sign-up creates a Firebase Auth user and writes an unprivileged entry to `/workspaces/{workspaceId}/accessRequests/{uid}` (`role` is forbidden by Security Rules validation). Signed-in users remain on an approval gate until an existing workspace admin assigns their role.

---

## 2. Database Schema (`/workspaces/{workspaceId}`)

- `/workspaces/{workspaceId}/events/{eventId}` — Existing catering events (preserved as-is).
- `/workspaces/{workspaceId}/menu` — Existing `{ categories, foodItems, updatedAt, updatedBy }` (preserved as-is).
- `/workspaces/{workspaceId}/members/{uid}` — `{ uid, email, displayName, phoneNumber, role, createdAt, updatedAt?, lastLoginAt? }`.
- `/workspaces/{workspaceId}/accessRequests/{uid}` — `{ uid, email, displayName, phoneNumber?, requestedAt }`.
- `/workspaces/{workspaceId}/users` — **Blocked** by default-deny rules and no longer read or written by the app.

---

## 3. Public Firebase Web App Configuration (Environment Variables)

Firebase Web App values (`apiKey`, `authDomain`, `databaseURL`, `projectId`, `appId`) are public client configuration (never a service-account private key).

1. Copy `.env.example` to `.env` for local development:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
   VITE_FIREBASE_DATABASE_URL=https://your-project-default-rtdb.firebaseio.com
   VITE_FIREBASE_PROJECT_ID=your-project
   VITE_FIREBASE_APP_ID=...
   VITE_FIREBASE_WORKSPACE_ID=main-schedule
   ```
2. For GitHub Pages CI builds (`.github/workflows/deploy.yml`), add those 5–6 keys as **GitHub Repository Variables** under **Settings → Secrets and variables → Actions → Variables**.

---

## 4. First-Time Migration & Deployment Steps (Manual Review First)

Perform these steps in order before deploying client code to users:

### Step 1: Enable Firebase Authentication
1. Open [Firebase Console](https://console.firebase.google.com) → your project → **Authentication** → **Sign-in method**.
2. Enable **Email/Password**.

### Step 2: Create the First Admin Account & Bootstrap Membership
Because public self-registration cannot grant admin membership, bootstrap the very first admin in Firebase Console:
1. In **Authentication → Users**, click **Add user** and create the primary admin's email and password.
2. Copy the new user's **User UID** (e.g. `abc123XYZ...`).
3. Open **Realtime Database → Data**, and create:
   ```
   /workspaces/main-schedule/members/<ADMIN_UID>
   ```
   with value:
   ```json
   {
     "uid": "<ADMIN_UID>",
     "email": "admin@example.com",
     "displayName": "Admin Name",
     "phoneNumber": "",
     "role": "admin",
     "createdAt": "2026-12-02T00:00:00.000Z"
   }
   ```

### Step 3: Preserve Schedule/Menu & Clean Up Legacy `/users`
- Existing `/workspaces/main-schedule/events` and `/workspaces/main-schedule/menu` data can remain **as-is** in Realtime Database.
  - Ensure any existing `/menu` object has an `updatedAt` string before future menu writes (the client automatically sets `updatedAt` when saving menus).
- **Delete the legacy node** `/workspaces/main-schedule/users` in Realtime Database Data Console after verifying your admin UID works, because it held old Base64 credentials (`passwordHash`) from the previous version.

### Step 4: Deploy `database.rules.json`
Either via Firebase Console (**Realtime Database → Rules**, paste contents of `database.rules.json`, review, and **Publish**) OR via Firebase CLI:
```bash
firebase login
firebase use <your-project-id>
firebase deploy --only database
```

### Step 5: Provision Existing Staff Accounts
Once the admin signs in to the app:
- Open the **Admin Panel** in the app and either:
  1. Use **Add Staff Member → Create Login** (provisions a Firebase Auth login + assigns `staff`/`viewer`/`admin` membership without signing the admin out), OR
  2. Have staff sign up via **Sign Up** on the login screen and approve them from **Pending Access Requests**.

*(Optional note: If you later want removing a member in the Admin Panel to also delete/disable their underlying Firebase Authentication login automatically, add a Firebase Cloud Function using `firebase-admin` `auth().deleteUser(uid)` triggered on `/workspaces/{ws}/members/{uid}` deletion. Until then, deleting `/members/{uid}` immediately revokes all database access under Security Rules.)*
