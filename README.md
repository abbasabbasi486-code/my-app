# سامانه هوشمند حضور و غیاب ST-Face 130

این پروژه شامل نسخه کامل فرانت‌اند (React + Vite + Tailwind CSS)، سرور بک‌اند (Express + TypeScript)، خروجی اکسل A4 چندبرگه (`.xlsx`)، تقویم شمسی، بکاپ‌گیری کامل و **نسخه دسکتاپ مستقل (Electron)** با مرورگر داخلی پیام‌رسان شاد (`https://web.shad.ir/`) است.

## پیش‌نیازها
- **Node.js** نسخه ۲۰ یا بالاتر

## راه‌اندازی سریع در حالت دسکتاپ (Electron)
```bash
npm install
npm install -D electron electron-builder
npm run build
npm run build:electron-server
npm run electron:start
```

برای مشاهده راهنمای کامل اجرای حالت توسعه، ساخت فایل نصبی ویندوز (`.exe`) و آموزش ارسال خودکار یادآوری در شاد وب، فایل [`ELECTRON_SETUP.md`](./ELECTRON_SETUP.md) را مطالعه کنید.

## اجرای معمولی در مرورگر وب
```bash
npm install
npm run dev
```
سپس در مرورگر آدرس `http://localhost:3000` را باز کنید.

## ساخت نسخه نهایی سرور و فرانت‌اند
```bash
npm run build
npm start
```

## اجرای تست‌های واحد
```bash
node --import tsx --test src/lib/*.test.ts
```

## ساختار اطلاعات
- داده‌های سامانه در فایل `data/attendance-db.json` ذخیره می‌شوند.
- فایل‌های اکسل دارای ۶ شیت فارسی و راست‌به‌چپ با تنظیم چاپ A4 هستند.
- از بخش «تنظیمات و پشتیبان‌گیری» می‌توانید پوشه بکاپ اختصاصی تعریف کرده و از کل برنامه نسخه پشتیبان بگیرید.
