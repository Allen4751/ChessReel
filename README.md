# ChessReel

Convert chess games (PGN text, `.pgn` files, Lichess URLs, or Chess.com URLs) into shareable 30fps H.264 MP4 videos optimized for TikTok, YouTube Shorts, and Instagram Reels.

## Features

- **Game Import**: Paste raw PGN, upload `.pgn` files, or import directly from Lichess (`https://lichess.org/{id}`) and Chess.com (`https://www.chess.com/game/live/{id}` or `https://api.chess.com/pub/player/{user}/games/{YYYY}/{MM}`).
- **Deterministic Canvas Renderer**: Open-source Lichess `cburnett` SVG pieces, Classic Green & Dark Mode themes, smooth ease-in-out piece movement, last-move highlights, capture pulse rings, and check/checkmate alerts.
- **Client-Side MP4 Export**: Lazy-loaded `ffmpeg.wasm` encodes 1080×1920 (9:16) or 1920×1080 (16:9) H.264 MP4s with `yuv420p` and `+faststart` for mobile Safari/Chrome compatibility.
- **Synthesized Chess Audio**: Deterministic Web Audio / PCM WAV sound effects for moves, captures, castles, checks, and checkmates.
- **Extras**: Highlight Reel mode (auto-detects captures, checks, promotions, and checkmates), custom watermark handle, `localStorage` saved projects, and shareable replay URLs.

## Project Structure

- `server.ts` — Express server with `/api/fetch-game` importer and local `/ffmpeg` core asset serving
- `src/lib/chess/parser.ts` — PGN & URL parsing via `chess.js`
- `src/lib/render/pieces.ts` — Open-source `cburnett` SVG piece loader
- `src/lib/render/animator.ts` — Deterministic millisecond timeline & frame state resolver
- `src/lib/render/board.ts` — Deterministic HTML5 Canvas board & card renderer
- `src/lib/audio/sounds.ts` — Synthesized Web Audio & PCM WAV generator
- `src/lib/video/encoder.ts` — Lazy-loaded `@ffmpeg/ffmpeg` MP4 encoder wrapper
- `src/lib/storage/projects.ts` — `localStorage` project manager & share URL encoder

## Setup & Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Production Build

```bash
npm run build
npm start
```

### Android APK via GitHub Actions

Pushing to `main` (or triggering **Build Android APK** from the GitHub **Actions** tab) compiles `ChessReel.apk` using Capacitor 8, JDK 21, and Gradle, then attaches `ChessReel.apk` to both the workflow artifacts and the `latest` GitHub Release for direct download on an Android phone.

### Environment Variables

See `.env.example`:
- `PORT` (optional, defaults to `3000`)
- `APP_URL` (injected in hosted environments)
