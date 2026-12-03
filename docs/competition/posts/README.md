# Blog posts

Three different posts, not three copies: each has its own angle, so cross-posting doesn't read as spam.
Every fact in them is backed by the repo (evaluation records, tests, commits).

| File | Platform | Angle | Length |
|---|---|---|---|
| [01-devto.md](01-devto.md) | dev.to | The full build: blind investigation, citation checks, approval binding, how Kiro built it | ~10 min |
| [02-hashnode.md](02-hashnode.md) | Hashnode | Post-mortem: fourteen bugs that passed every test | ~8 min |
| [03-medium.md](03-medium.md) | Medium | Why the best feature is the AI saying no | ~5 min |

## Order

1. **Push the repo first.** The cover image uses `raw.githubusercontent.com/.../main/docs/assets/incident-room.png`.
2. **dev.to**: New post → paste `01-devto.md` as is (the front matter sets title, tags and cover;
   `{% embed %}` renders the video). Change `published: false` to `true`, or press Publish. Copy the URL.
3. **Hashnode**: paste the body of `02-hashnode.md` (delete the comment block), set the fields listed in
   the comment. `%[url]` renders the video.
4. **Medium**: paste the rendered text of `03-medium.md`; put the YouTube link on its own line. Set the
   canonical link to the dev.to URL (Settings → Advanced).
5. Put the dev.to URL in Devpost's Blog field. Any one qualifying post is enough for the bonus; the
   others are for reach.

All three say "Written for the Kiroween 2026 hackathon", which the Blog bonus requires, and must be
published **before Fri 4 Dec 2026, 2:00 PM PT**.

## Before you publish

- Read each one aloud once and change anything that doesn't sound like you. Judges and readers can tell.
- Keep the numbers as they are; they match the evaluation records.

## Social Blitz

Write that post yourself, starting with `#KiroweenHackathon26`. It is judged on original thoughts versus
AI writing. Ideas are in [../BLOG_DRAFT.md](../BLOG_DRAFT.md#social-blitz-notes-write-the-post-yourself).
