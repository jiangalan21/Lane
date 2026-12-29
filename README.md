<p align="center">
  <img src="docs/lane-banner.png" alt="Lane" width="720" />
</p>

<p align="center">
  <em>Start strolling.</em><br />
  A private diary that finds you in the moment, so you can find the moment again later.
</p>

<p align="center"><strong><a href="https://d3nk3nft0zyqdc.cloudfront.net">Try Lane</a></strong> · free · works best on your phone</p>

---

## Try it

1. Open **[Lane](https://d3nk3nft0zyqdc.cloudfront.net)** on your phone and create an account (you'll get a 6-digit code by email).
2. Add it to your Home Screen: on iPhone, tap Share → **Add to Home Screen**. On Android, tap the menu (⋮) → **Install app**.
3. Open Lane from your Home Screen and turn on **Daily prompt** in Profile. On iPhone, prompts only work from the Home Screen app.

Ideas or bugs? Use **Send feedback** on the Profile page.

## Why Lane

Most apps that ask you to capture your life are really asking you to perform it for someone else. Lane is built for an audience of one.

It exists to help you notice the moments that matter as they happen, and to bring them back to you, in detail, long after they've passed. Lane never asks you to step out of your life to document it. It asks for just enough, at just the right time.

## How it works

**A gentle nudge, at an unexpected time.**
Once a day, at a moment you can't predict, Lane sends a quiet prompt to write an entry. There's no streak to protect and no feed to keep up with. It's simply a reminder to look up and notice where you are.

**Capture without leaving the moment.**
An entry takes seconds: a title, how you're feeling, a photo or a short video, and answers to a couple of guided prompts. Lane collects enough detail to bring a memory back to life without pulling you out of it.

**A museum of your own story.**
Every entry becomes its own exhibit: the photo, the title, and your words laid out with room to breathe. The Collection shows every day you kept, month by month, like a photo library.

**Reflection, on its own schedule.**
Tonight is a feed of your past memories in a shuffled order. Scroll down and older ones keep coming, so the small moments get a second life. Swipe sideways anywhere to move between tabs.

## Principles

- **Private by default.** There are no followers, likes or public profiles. Your entries are yours alone.
- **Present over performative.** Lane is designed to give you time back, not take it.
- **Detail worth revisiting.** Each memory keeps enough texture (mood, media and your own words) to be worth reliving.

## Where Lane is going

These are ideas, not promises, and they'll change as people use it.

**Next features**
- **Special days.** Mark anniversaries, birthdays and events on the calendar, recurring every year.
- **Lane Wrapped.** A yearly, lighthearted recap in the spirit of Spotify Wrapped: an AI read of your entries that gives you a Lane-specific superlative and a few stats about your year.
- **Daily streaks.** Count the days you answered that day's prompt.
- **Calendar-aware prompts.** Connect Google Calendar so the daily prompt avoids your meetings, and optionally offers a short entry right after an event.
- **Photo-optional entries.** A more traditional journal page with a free-writing space, for the days without a picture.
- **Smart albums.** AI tags each entry when it's saved (an LLM reads your words, image recognition labels your photos), so the Albums tab fills itself by theme: friends, food, school, trips.
- A native iPhone app.

**The bigger picture.** Lane started as a counterweight to a work-hard life: a space for reflection at the end of the day. Long term, I'd like it to grow into a *minimalist* social space within my brand, BURNOUT: a virtual museum where each person builds rooms that reflect who they are, with private reflection always at the core and sharing as an optional second layer. It could connect with a desktop project I'm exploring, identity spaces built around the music playlists people make.

**A note on pen and paper.** If you already journal by hand, Lane isn't trying to replace that. A handwritten journal is its own art form: it's original, offline, and the only copy of those thoughts. Lane is for the moments you want to capture with a photo before they pass.

## Privacy

- Your entries, photos and videos are visible only to your account in the app. Nobody else can browse them, and there's nothing public.
- They're stored on AWS (DynamoDB and S3), encrypted at rest and sent over HTTPS. Photos are only reachable through short-lived signed links.
- Lane is **not end-to-end encrypted**. As the person running it, I could technically access the database, but I don't read entries. Don't store anything you couldn't risk someone seeing.
- **Delete account** on the Profile page permanently erases your entries, every copy of your photos and videos, your prompt subscriptions, and your account.
- No ads, no tracking, and no selling of data. Feedback you send includes your account id so I can follow up on bugs.

## Architecture

Lane is a serverless app on AWS, installed on your phone as a progressive web app:

| Layer | Service |
| --- | --- |
| App | React + Vite, installable on your phone as a progressive web app |
| Sign-in | Amazon Cognito |
| API | API Gateway (HTTP API) and AWS Lambda, in TypeScript |
| Entries | Amazon DynamoDB |
| Photos and video | Amazon S3, uploaded directly from the phone with presigned URLs and served through CloudFront |
| Spontaneous prompts | Amazon EventBridge Scheduler and Lambda, delivered as push notifications |
| Infrastructure | AWS CDK, deployed from GitHub Actions with OIDC (no stored keys) |
| Monitoring | CloudWatch alarms and a monthly budget, emailed through SNS |

**Status:** live as a personal app: sign-in, entries with photos and video, daily prompts by push, and automatic deploys from `main`. How it's built, deployed and run: [infra/README.md](infra/README.md).

## Running locally

```bash
npm install
npm run dev
```

Then open the local URL Vite prints (usually http://localhost:5173).

## Design

The original interface was designed in [Figma](https://www.figma.com/design/vJoWfvnUXpCelAd9O0x0EA/Lane). Third-party component credits are listed in [ATTRIBUTIONS.md](ATTRIBUTIONS.md).
