# Agora Meeting Room

A React + Vite prototype for a lightweight Agora-powered meeting experience with automatic turn taking, guided prompts, and a browser shareable link structure (`/room/:roomId`). The app keeps the experience accountless—participants only provide a display name before joining.

## Key Features

- Shareable URLs such as `/room/abc123` using React Router.
- Up to 17 concurrent participants with host-side enforcement.
- Video tiles for everyone with active-speaker highlighting and countdown.
- Automatic 2-minute turns and a rotating set of prompts to guide discussion.
- Host election (lowest Agora UID) to manage the global queue and timing.
- Simple queue sidebar showing the current speaker and who is next.

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure Agora credentials**

   - Copy `.env.example` to `.env.local` (or `.env`) and fill in your Agora App ID.
   - If your Agora project disables the app certificate, you can leave the token blank. Otherwise, provide a temporary token and regenerate as needed.

   ```bash
   cp .env.example .env.local
   # edit .env.local
   ```

3. **Run locally**

   ```bash
   npm run dev
   ```

   Visit the printed URL (default `http://localhost:5173`). Create a room, share the link, and use multiple browser tabs to simulate participants.

## Deployment

The project is ready for zero-config deployment on Vercel:

1. Push the repository to GitHub/GitLab.
2. Create a new Vercel project and import the repo.
3. Add the `VITE_AGORA_APP_ID` (and optional `VITE_AGORA_TOKEN`) environment variables in the Vercel dashboard.
4. Deploy—Vercel detects Vite automatically (`npm run build` / `npm run preview`).

## Notes & Limitations

- The current security model assumes an Agora project without a mandatory token. For production, generate a token server-side and expose it via an API.
- The browser will prompt for microphone/camera access on join; the microphone is auto-muted until it is your turn.
- When the active speaker leaves, the host automatically advances to the next participant.
- Turn management messages travel through Agora RTM (no token required while the app certificate is disabled). Make sure RTM is enabled for your Agora project.

## Scripts

- `npm run dev` – start Vite dev server.
- `npm run build` – create a production build.
- `npm run preview` – locally preview the production build.
