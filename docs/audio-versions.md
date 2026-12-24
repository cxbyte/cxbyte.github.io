# Audio versions of posts: options and cost

Research for #55, before anything is switched on. No audio has been made, no account opened, nothing paid. Prices are
from the providers' own pages, looked up on 2026-12-24.

## Recommendation

**Start with Kokoro-82M, a free open model, run in GitHub Actions.** It needs no account, no key and no money, and no
provider can shut it down: OpenAI switches off all three of its text-to-speech models on January 6, 2027.

What no page tells is how it sounds on these posts and how long it takes on a runner without a graphics card.
So the first step is one post, listened to by Andrey, before any player goes on the site.

**If the voice isn't good enough: Google Chirp 3 HD.** Six posts are 5% of its free monthly allowance, so it would also
cost $0, but it needs a Google Cloud project with billing switched on and access for the workflow.

## What there is to read

Six posts are published. Code blocks, tables, link addresses and markup are left out of the count.

| Post | Characters | Minutes, at 150 words a minute |
| --- | ---: | ---: |
| `private-mcp-hub` | 14,896 | 17 |
| `claude-code-sessions-and-flows` | 9,076 | 11 |
| `agent-review-bottleneck` | 7,902 | 9 |
| `agent-readable-site` | 7,853 | 10 |
| `agents-that-act-for-you` | 7,736 | 9 |
| `mac-server-lid-closed` | 7,480 | 9 |
| **All six** | **54,943** | **66** |
| Average | 9,157 | 11 |

## Cost

List price, before any free allowance. One post is the average of 9,157 characters.

| Option | Price | One post | All six | Free allowance | Needs from Andrey |
| --- | --- | ---: | ---: | --- | --- |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) in GitHub Actions | free, Apache 2.0 | $0 | $0 | Actions minutes are free for a public repository | nothing |
| [Google Chirp 3 HD](https://cloud.google.com/text-to-speech/pricing) | $30 per 1M characters | $0.27 | $1.65 | 1M characters a month | Google Cloud with billing |
| [Google Neural2](https://cloud.google.com/text-to-speech/pricing) (older voices) | $16 per 1M | $0.15 | $0.88 | 1M characters a month | the same |
| [Amazon Polly Generative](https://aws.amazon.com/polly/pricing/) | $30 per 1M | $0.27 | $1.65 | 100,000 a month, first 12 months | AWS account |
| [Cloudflare Aura-2](https://developers.cloudflare.com/workers-ai/platform/pricing/) | $0.030 per 1,000 | $0.27 | $1.65 | 10,000 neurons a day, about 3,700 characters: less than one post | Cloudflare token; the paid Workers plan for a whole post in one day |
| [Cloudflare MeloTTS](https://developers.cloudflare.com/workers-ai/platform/pricing/) | $0.0002 per minute of audio | under $0.01 | $0.01 | the same 10,000 neurons, about 9 hours of audio | Cloudflare token |
| [ElevenLabs v4 Turbo or Flash](https://elevenlabs.io/pricing/api) | $0.04 per 1,000 | $0.37 | $2.20 | 20,000 characters, about 20 minutes; [non-commercial, with "elevenlabs.io" in the title](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform) | account and key |
| [ElevenLabs v4 or v3](https://elevenlabs.io/pricing/api) | $0.08 per 1,000 | $0.73 | $4.40 | 10,000 characters, about 10 minutes; the same terms | account and key |

A new post every week is about 476,000 characters a year: $0 with Kokoro or inside Google's allowance, about $38 at
ElevenLabs' price for v4. Money doesn't decide this. The voice, and one more account to look after, do.

Left out:

- **OpenAI** (`tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`): [shut down on January 6, 2027](https://developers.openai.com/api/docs/deprecations).
  The suggested replacement is a conversation model, and the page warns that it may not say the text word for word.
- **Azure**: 0.5M characters a month are free, but [its page](https://azure.microsoft.com/en-us/pricing/details/speech/)
  did not show the price when it was read here.
- **The browser's own voice** (Web Speech API): free and without files, but there is nothing to put in a feed.

## Where the files live

At 64 kbps mono a post is about 5 MB, all six about 31 MB, and a year of weekly posts about 270 MB.

| Place | For | Against |
| --- | --- | --- |
| **A GitHub release, copied into the site at build time** (pick) | No new account; the repository stays small; the address is `cxbyte.com/audio/<slug>.mp3` | One more step in the build |
| Files in the repository | Simplest | Every new version stays in the history for good |
| Cloudflare R2 | 10 GB and all downloads [free](https://developers.cloudflare.com/r2/pricing/) | Another token and a public bucket to look after |

GitHub Pages allows [a 1 GB site and about 100 GB of traffic a month](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits):
over three years of weekly posts, and about 20,000 full listens a month. Release files have
[no total size or traffic limit](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). If
the site gets near either Pages limit, the files move to R2 and only the address changes.

## How it would work

1. **Text.** A script turns the post into plain text: title, headings and paragraphs. A code block becomes "There is a
   code example here in the post", a table "There is a table here". A short list says how to pronounce names such as MCP,
   launchd and pmset.
2. **Audio.** When a post is merged, the deploy build makes an MP3 only if the text is new: its hash is part of the file
   name in the release. Uploading there needs `contents: write`, which the deploy workflow does not have, so this is a
   separate job with that right only. If that step fails, the site is published anyway and the post has no player.
3. **Player.** `<audio controls preload="none">` under the date line, labelled "Listen (AI voice), 11 min". It needs no
   script, and nothing is downloaded until someone presses play. The label stays whichever voice is used.
4. **RSS.** `@astrojs/rss` takes `enclosure: { url, length, type: 'audio/mpeg' }` on an item, with `length` in bytes.
5. **JSON Feed.** `attachments: [{ url, mime_type, size_in_bytes, duration_in_seconds }]`.
6. **Checks.** `check:feeds` compares every enclosure with a real file and its size. A post without audio is a warning.

Not included: a podcast listing, which needs its own feed tags and cover image. It can come later from the same files.

## Decisions for Andrey

1. Try Kokoro on one post, `mac-server-lid-closed`, and listen? That needs a yes to installing, in a workflow, the `kokoro` Python
   package with its model, the system package `espeak-ng` it uses for unknown words, and `ffmpeg` to write the MP3. Nothing is published.
2. If it sounds good: switch it on for all posts, or only for new ones?

## Not checked

- No voice has been listened to. Nothing above is a judgement of quality.
- Kokoro's speed on a GitHub runner: its pages give no figure.
- The Google and Azure prices and the GitHub limits come from copies of their pages saved in October 2026. Look again
  before relying on them.
- Whether ElevenLabs renews its free allowance every month for API use.
- Seeking in long files on GitHub Pages, in Safari above all: try it with the first file.
