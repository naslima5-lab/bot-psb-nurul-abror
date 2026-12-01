# Wadah untuk Hugging Face Spaces (Docker). Port wajib 7860.
FROM node:20-slim

ENV NODE_ENV=production
ENV PORT=7860
WORKDIR /app

# Pasang dependensi lebih dulu agar lapisan cache tidak dibuang saat kode berubah.
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

# Patch kecil agar WhatsApp (Baileys) mau menautkan perangkat dari server.
RUN node skrip/patch-baileys.mjs || true

EXPOSE 7860

CMD ["node", "index.js"]
