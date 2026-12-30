This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Bloomora room backgrounds and moderation

Custom study-room media is opt-in: the owner uploads a photo or short, muted video. Unapproved media is never shared with other room members. The owner can preview their submission while it is queued. Accepted formats: JPEG, PNG, WebP (up to 3 MiB input) and MP4/WebM (up to 30 MiB, stored in bounded chunks, for short loops up to 30 seconds; the browser trims longer source videos to the first 30 seconds). User-supplied remote URLs are not accepted.

Place these server-only settings in .env.local for development or secret environment variables in the production host. Never commit secrets or use a NEXT_PUBLIC_ prefix.

~~~env
# Optional dedicated project key for OpenAI image moderation.
BLOOMORA_MODERATION_API_KEY=
# Comma-separated email addresses of trusted human room-media moderators.
BLOOMORA_MODERATOR_EMAILS=
# Absolute paths to trusted FFmpeg / FFprobe installations for automatic video review.
FFMPEG_PATH=
FFPROBE_PATH=
~~~

Create a key at https://platform.openai.com/api-keys and review the official image moderation guide at https://developers.openai.com/api/docs/guides/moderation. The moderation key is only used on the server, never returned to clients. AI flags are imperfect; when a service or required video checker is unavailable, do not treat unreviewed uploads as safe. Short videos are checked by the server at two frames per second plus detected scene changes. Exact duplicate frames are checked once. Clean complete samples may be approved automatically; flagged, uncertain, incomplete or failed checks stay pending for human review. This is an imperfect safety filter, not a guarantee of harmlessness; enable complaint and review processes before public launch. For a pending video the host can retry automatic review. Moderator decisions should follow clear rules: reject sexual or violent explicit content, harassment, privacy violations, or content the uploader has no right to share; a repeated violation may lead to a manual upload restriction, not an automatic account ban.

Trusted moderators can review pending media from Settings. For public launch configure the approved moderator accounts, moderation service, storage monitoring, and a complaint/review process. The small media limits are intended for the MVP; use a dedicated object store and controlled downloads for larger-scale deployment.