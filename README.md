# MH Catering

Event scheduling, menu management, and cost tracking web application for MH Catering.

## Features

- **Schedule Calendar**: View, add, edit, and manage catering events with recurring event support.
- **Upcoming Events**: Chronological view of scheduled events and total order values.
- **Food Menu**: Organize menu items by category with drag-and-drop ordering, search, and bundle/unit pricing in INR.
- **Analysis**: Revenue summaries, top menu items, category breakdown charts, and business highlights.
- **Authenticated Team Sync**: Firebase Authentication + Realtime Database Security Rules supporting Admin, Staff, and Viewer roles per workspace (`main-schedule` by default).

## Firebase Setup

1. Copy `.env.example` to `.env` and fill in your public Firebase Web App configuration (`VITE_FIREBASE_*`).
2. Enable **Email/Password** sign-in in Firebase Authentication Console.
3. Review and deploy [`database.rules.json`](./database.rules.json) (`firebase deploy --only database`).
4. Follow [`FIREBASE_SECURITY_SETUP.md`](./FIREBASE_SECURITY_SETUP.md) for creating the initial admin user and migrating away from legacy `/users` records.

## Development

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev` - Start the local development server
- `npm run build` - Type-check and build the production bundle into `dist/`
- `npm run lint` - Run `oxlint` across the codebase
- `npm run preview` - Preview the production build locally
