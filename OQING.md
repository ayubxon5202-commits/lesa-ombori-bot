# LESA OMBORI — Telegram bot

Botda: 📋 ochiq shartnomalar, 📥 qaytdi, ➕ qo'shimcha, 📤 yangi shartnoma. Pul hisobi — faqat ilovada.
Botdan faqat **admin** va **omborchi** foydalanadi. Har bir yozuv ilovaning o'z funksiyalari bilan,
xodimning o'z nomidan yoziladi (ombor qoldig'i, rollar, o'zgarishlar tarixi — ilovadagidek).

## Yozish namunalari
- Qaytdi (har bir ega alohida so'raladi): `3 kom 12 dona lesa 23 taxta` · `0` · `hammasi`
- Berish / qo'shimcha: `o'zim lesa 18 padon 10 sherbek lesa 12` (ega yozilmasa — o'zim)
- Lesa: `3 kom` = 3 komplekt, `12 dona` = 12 dona, faqat son (`lesa 20`) = komplekt.

## Render sozlamalari (Environment)
| Nomi | Qiymati |
|---|---|
| `TG_TOKEN` | BotFather bergan token |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase → Project settings → Service accounts → Generate new private key — JSON faylning **butun matni** |
| `FIREBASE_WEB_API_KEY` | `D:\lesa-ombori\.env` dagi `VITE_FIREBASE_API_KEY` |

Build command: `npm install` · Start command: `npm start` · Instance: Free.
Webhook o'zi o'rnatiladi (Render manzili orqali). Kalitlarni hech kimga yubormang va rasmga olmang.

## Bilish kerak
- Bepul Render 15 daqiqa ishlatilmasa uxlaydi: birinchi xabarga javob ~1 daqiqa kechikishi mumkin.
- Yangi shartnomada narx mahsulotning standart kunlik narxi bilan yoziladi — kerak bo'lsa ilovada tuzating.
- Qaytarish bir mahsulotning bir nechta qatori bo'lsa (masalan qo'shimcha berilgan), eski qatordan boshlab ayiriladi.
- Ta'minotchidan olish va egasiga qaytarish (narx kerak) — ilovada.
- Ilovadagi `src/lib/db.ts` yoki `src/core/calc.ts` o'zgarsa: `npm run copy-app` va botni qayta joylang.
