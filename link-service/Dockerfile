FROM node:20-alpine

WORKDIR /usr/src/app

# Layer 1: Copy dependency manifests first for Docker build cache reuse
COPY package*.json ./
RUN npm install --omit=dev

# Layer 2: Copy application source code
COPY src ./src

ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001

CMD ["node", "src/index.js"]
