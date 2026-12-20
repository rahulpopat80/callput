# Deploying

Two things decide everything else here.

1. One process has to serve both the app and the API. `server/index.ts` serves the built client from `./dist` and the `/api` and `/ws` endpoints on the same port. Every call the client makes is a relative `/api/...` path, so a static host has nothing to answer it. That is why the Netlify deploy says "Unable to reach server": Netlify only serves files.
2. `server/auth.ts` must be in the repo first. The server imports it at startup, and without it `npm start` stops immediately with `ERR_MODULE_NOT_FOUND` on `./auth.ts`.

## Environment variables

`PORT` only. The server reads no other variable and needs no API keys; it fetches the public market feeds itself.

Cloud Run and Render both set `PORT` for you. The Dockerfile falls back to `8080`.

## Route 1: Cloud Run, using the Dockerfile

```sh
gcloud run deploy rahul-callput --source . --region us-west1 --allow-unauthenticated
```

Cloud Run builds the Dockerfile, sets `PORT`, and returns a URL. WebSocket connections to `/ws` work there.

## Route 2: Render, straight from the repo

New > Web Service, pick `rahulpopat80/callput`, then:

- Runtime: Node
- Build command: `npm ci && npm run build`
- Start command: `npm start`
- Health check path: `/api/health`

## Check it locally first

```sh
npm ci
npm run build
npm start
```

Then open `http://localhost:8080`, or whichever `PORT` you set.

## Runtime data

The server writes its state into `data/` (`auth.json`, `store.json`, lifetime stats) and creates that folder itself. It is gitignored and not needed in the repo. On both hosts the disk is wiped on redeploy or restart, so the store resets unless you attach a persistent disk on Render or a volume on Cloud Run.
