# Arreu

*Arreu* means "everywhere" in Catalan. Mark the countries you have visited on a globe, keep your routes and memories, and share a digital passport.

![Arreu](public/og.png)

- **Globe**: drag, zoom and tap to mark a country as visited, lived in or on your wish list. Switch to "What's left" to see the rest of the world.
- **Countries**: rating, "would you go back?", must-sees, highlights, notes and a photo.
- **Trips**: dates, company and places, with the route animated on the globe.
- **Passport**: a booklet that stamps itself, exported as an image or an MP4 for WhatsApp and X. The full passport puts every stamp and trip in one image.
- **Public link**: with an account, publish a copy of the passport at `/p/…`, with a preview in chats. Update it or withdraw it whenever you like.
- **Ultraviolet light**: the dark theme, as border police would see it.
- **Optional account**: sign in with an email code to keep your phone and your computer in sync.
- Catalan, Spanish and English. Works offline and without an account.

The count uses 195 countries: 193 UN members plus Palestine and the Vatican. Territories such as Greenland or Taiwan can be marked, but count apart.

## Development

```sh
bun install
bun run dev      # http://localhost:5173
bun run test
bun run typecheck
bun run build    # static site in dist/
bun run data     # rebuild the map, country and city data from its sources
```

## How it works

| Path | What it does |
|---|---|
| `src/globe` | WebGL2 globe. Countries are triangulated ahead of time; the engraving and the holographic ink are shaders. Routes and labels go on a 2D canvas on top. |
| `src/passport` | Stamps, pages and the shareable story, drawn on canvas. The video is encoded in the browser with WebCodecs. |
| `src/store` | Data in IndexedDB. Every record has `updatedAt` and deletions are kept, so copies merge by "last write wins". `sync.ts` keeps the account up to date. |
| `api` | Sign-in, sync, photos and the public page of a shared passport, in one Vercel Function. |
| `db/schema.sql` | Tables and the functions the API may call. |
| `src/ui` | React interface. |
| `scripts` | Builds the data in `public/geo` and `src/data`. |

The app always works from the browser's own copy. With an account, it sends what changed and receives what other devices changed when it opens, after each edit and when the network comes back.

## Accounts

They run on [Neon](https://neon.com): Postgres, Neon Auth for the email codes and Object Storage for the photos. Without these variables the app still works, just without accounts.

1. Create a Neon project, turn on Auth and create a private bucket called `photos`.
2. Run `psql "$OWNER_URL" -f db/schema.sql`, then give the API's role a password: `alter role arreu_api password '…'`.
3. Set these variables in `.env.local` for development and in Vercel for production:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Pooled connection string of the `arreu_api` role |
| `NEON_AUTH_BASE_URL` | Auth URL of the branch. Keep it private: the API limits how many codes can be requested. |
| `STORAGE_ENDPOINT`, `STORAGE_REGION` | S3 endpoint and region of the branch |
| `STORAGE_KEY_ID`, `STORAGE_SECRET` | Credential with `storage:read` and `storage:write` |
| `RESEND_API_KEY` | Optional, with a sending-only key of [Resend](https://resend.com). See below. |

Without `RESEND_API_KEY`, Neon sends the codes itself, in English. To send our own email in the user's language, set the key, verify the domain in Resend, change the sender in `api/index.ts` and point the branch's Neon Auth webhook to `https://<your-site>/api/webhook` with the `send.otp` event and a 7 second timeout. Production works this way; the `dev` branch uses Neon's sender, because the webhook can't reach `localhost`.

## Data

Map from [Natural Earth](https://www.naturalearthdata.com) (public domain). Cities from [GeoNames](https://www.geonames.org) (CC BY 4.0) with names from [Wikidata](https://www.wikidata.org) (CC0). Countries from [mledoze/countries](https://github.com/mledoze/countries) (ODbL 1.0).

The code is under the [MIT licence](LICENSE).
