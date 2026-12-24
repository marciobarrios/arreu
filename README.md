# Arreu

*Arreu* means "everywhere" in Catalan. Mark the countries you have visited on a globe, keep your routes and memories, and share a digital passport.

![Arreu](public/og.png)

- **Globe**: drag, zoom and tap to mark a country as visited, lived in or on your wish list. Switch to "What's left" to see the rest of the world.
- **Countries**: rating, "would you go back?", must-sees, highlights, notes and a photo.
- **Trips**: dates, company and places, with the route animated on the globe.
- **Passport**: a booklet that stamps itself, exported as an image or an MP4 for WhatsApp.
- **Ultraviolet light**: the dark theme, as border police would see it.
- Catalan, Spanish and English. Works offline and needs no account.

The count uses 195 countries: 193 UN members plus Palestine and the Vatican. Territories such as Greenland or Taiwan can be marked, but count apart.

## Development

```sh
bun install
bun run dev      # http://localhost:5173
bun run test
bun run build    # static site in dist/
bun run data     # rebuild the map, country and city data from its sources
```

## How it works

| Path | What it does |
|---|---|
| `src/globe` | WebGL2 globe. Countries are triangulated ahead of time; the engraving and the holographic ink are shaders. Routes and labels go on a 2D canvas on top. |
| `src/passport` | Stamps, pages and the shareable story, drawn on canvas. The video is encoded in the browser with WebCodecs. |
| `src/store` | Data in IndexedDB. Every record has `updatedAt` and deletions are kept, so copies merge by "last write wins". |
| `src/ui` | React interface. |
| `scripts` | Builds the data in `public/geo` and `src/data`. |

All data stays in the browser. There is no backend: accounts and sync can be added on top of the same merge that importing a copy uses.

## Data

Map from [Natural Earth](https://www.naturalearthdata.com) (public domain). Cities from [GeoNames](https://www.geonames.org) (CC BY 4.0) with names from [Wikidata](https://www.wikidata.org) (CC0). Countries from [mledoze/countries](https://github.com/mledoze/countries) (ODbL 1.0).

The code is under the [MIT licence](LICENSE).
