# One Node process serves the built client and the /api and /ws endpoints.
FROM node:22-alpine

WORKDIR /app

# Every dependency is installed, dev dependencies included: "npm start" runs the
# TypeScript server through tsx, which is a dev dependency.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
# Cloud Run and Render pass their own PORT. 8080 is the Cloud Run default.
ENV PORT=8080
EXPOSE 8080

CMD ["npm", "start"]
