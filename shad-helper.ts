/**
 * Generates the self-contained local Shad Web automation helper bundle (Playwright + Python).
 * Runs strictly on the user's own computer so the user logs into official https://web.shad.ir/
 * directly in their own browser window; no credentials ever touch this server.
 */

export const SHAD_REQUIREMENTS_TXT = `playwright>=1.49.0
`;

export const SHAD_RUN_BAT = `@echo off
chcp 65001 >nul
title ارسال خودکار یادآوری حضور و غیاب - پیام‌رسان شاد وب
echo ================================================================
echo   ابزار محلی ارسال یادآوری از طریق پیام‌رسان شاد (web.shad.ir)
echo ================================================================
echo.

where python >nul 2>&1
if errorlevel 1 (
  echo [خطا] پایتون روی این سیستم نصب نیست.
  echo لطفاً ابتدا Python 3.10+ را از python.org نصب کنید و گزینه Add to PATH را بزنید.
  pause
  exit /b 1
)

if not exist ".venv" (
  echo [۱/۳] در حال ساخت محیط مجزای پایتون...
  python -m venv .venv
)

call .venv\\Scripts\\activate.bat

echo [۲/۳] در حال بررسی و نصب پیش‌نیازها (Playwright و مرورگر Chromium)...
python -m pip install --upgrade pip >nul 2>&1
python -m pip install -r requirements-shad.txt
python -m playwright install chromium

echo.
echo [۳/۳] در حال اجرای برنامه ارسال یادآوری شاد...
echo.
python shad_sender.py
echo.
pause
`;

export const SHAD_README_TXT = `راهنمای استفاده از ابزار محلی ارسال یادآوری پیام‌رسان شاد (web.shad.ir)
=======================================================================

چرا این ابزار به‌صورت محلی روی کامپیوتر شما اجرا می‌شود؟
- به دلیل قوانین امنیتی مرورگرها و حریم خصوصی شما، یک وب‌سایت دیگر نمی‌تواند
  مستقیماً داخل صفحه web.shad.ir کنترل داشته باشد یا به حساب شما دسترسی بگیرد.
- با اجرای این ابزار روی سیستم خودتان، مرورگر رسمی کرومیوم مستقیم سایت
  https://web.shad.ir/ را باز می‌کند و شما با حساب شخصی خودتان وارد می‌شوید.
  هیچ شماره تلفن، رمز عبور یا کد تأیید پیامکی به هیچ سرور دیگری ارسال نمی‌شود.

مراحل استفاده:
1. این فایل فشرده را در یک پوشه دلخواه (مثلاً Desktop\\shad-sender) اکسترکت کنید.
2. از تب «اطلاع‌رسانی و تست اتصال» در سامانه حضور و غیاب، دکمه
   «دانلود صف پیام‌های شاد (shad-queue.json)» را بزنید و فایل دانلودشده را
   در کنار همین فایل‌ها کپی کنید.
3. فایل run_shad.bat را دوبار کلیک کنید. (در لینوکس/مک: python3 shad_sender.py)
4. بار اول، پنجره مرورگر روی https://web.shad.ir/ باز می‌شود. با حساب شاد خودتان
   وارد شوید (شماره موبایل و کد تأیید)، سپس در پنجره مشکی کلید Enter را بزنید.
   نشست ورود شما داخل پوشه محلی shad-profile ذخیره می‌شود تا دفعات بعدی نیازی
   به لاگین مجدد نباشد.
5. برنامه از شما می‌پرسد حالت آزمایشی (Dry-Run بدون زدن دکمه ارسال) می‌خواهید یا ارسال واقعی.
6. پس از ارسال، گزارش کامل در فایل shad-results.json ذخیره می‌شود و می‌توانید آن را
   در سامانه حضور و غیاب بارگذاری کنید تا در «تاریخچه ارسال یادآوری‌ها» ثبت شود.

نکات مهم:
- برای ارسال دقیق‌تر، در فرم ویرایش هر پرسنل در سامانه، آیدی شاد (مثلاً @ali_rezaei)
  یا شماره تماس دقیق او را ثبت کنید.
- اگر برای یکی از مخاطبین چند نتیجه یا هیچ نتیجه‌ای پیدا نشد، برنامه از شما می‌خواهد
  به‌صورت دستی مخاطب را در مرورگر انتخاب کنید و Enter بزنید تا پیام ارسال شود.
- این ابزار صرفاً با تأیید خود شما و روی حساب شما اجرا می‌شود. برای جلوگیری از
  محدودیت ارسال، بین پیام‌ها مکث تصادفی ۴ تا ۸ ثانیه‌ای قرار داده شده است.
`;

export const SHAD_SENDER_PY = `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ابزار محلی ارسال یادآوری حضور و غیاب از طریق پیام‌رسان شاد وب (https://web.shad.ir/)
- با مرورگر واقعی Chromium و پروفایل ماندگار محلی (shad-profile) اجرا می‌شود.
- ورود به حساب شاد فقط توسط خود کاربر و روی سایت رسمی https://web.shad.ir/ انجام می‌شود.
- پس از پایان ارسال، فایل shad-results.json را برای ثبت در تاریخچه سامانه تولید می‌کند.
"""

from __future__ import annotations

import json
import random
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

SHAD_URL = "https://web.shad.ir/"
BASE_DIR = Path(__file__).resolve().parent
PROFILE_DIR = BASE_DIR / "shad-profile"
DEFAULT_QUEUE_FILE = BASE_DIR / "shad-queue.json"
DEFAULT_RESULTS_FILE = BASE_DIR / "shad-results.json"

SEARCH_SELECTORS = [
    'input[type="search"]',
    'input[placeholder*="جستجو"]',
    'input[placeholder*="جست‌وجو"]',
    'input[placeholder*="Search" i]',
    '.input-search input',
    '[contenteditable="true"][aria-label*="جستجو"]',
]

COMPOSER_SELECTORS = [
    'div.input-message-input[contenteditable="true"]',
    'div[contenteditable="true"][data-placeholder*="پیام"]',
    'div[contenteditable="true"][role="textbox"]',
    'textarea[placeholder*="پیام"]',
    'div[contenteditable="true"]',
]

SEND_BUTTON_SELECTORS = [
    'button.btn-send',
    'button[aria-label*="ارسال"]',
    'button[aria-label*="Send" i]',
    'button[title*="ارسال"]',
    'button[title*="Send" i]',
    '.btn-send-container button',
]

CHAT_RESULT_SELECTORS = [
    '.chatlist-chat',
    '.search-super-content-chats .row',
    '[role="listitem"]',
    'a.ListItem-button',
    '.chat-item',
    'li.chat',
]


def load_queue(path: Path) -> Dict[str, Any]:
    if not path.exists():
        print(f"[خطا] فایل صف پیام‌ها پیدا نشد: {path}")
        print("لطفاً از تب «اطلاع‌رسانی و تست اتصال» سامانه، فایل shad-queue.json را دانلود")
        print(f"و در این مسیر قرار دهید: {BASE_DIR}")
        sys.exit(1)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[خطا] فایل JSON معتبر نیست: {exc}")
        sys.exit(1)
    items = data.get("items")
    if not isinstance(items, list) or len(items) == 0:
        print("[هشدار] لیست پیام‌ها در فایل shad-queue.json خالی است.")
        sys.exit(0)
    return data


def first_visible(page, selectors: List[str], timeout_ms: int = 1200):
    for sel in selectors:
        try:
            loc = page.locator(sel).first
            if loc.count() > 0 and loc.is_visible(timeout=timeout_ms):
                return loc
        except Exception:
            continue
    return None


def wait_for_login(page) -> None:
    print()
    print("================================================================")
    print("  پنجره مرورگر روی پیام‌رسان شاد (web.shad.ir) باز شد.")
    print("  ۱) اگر هنوز وارد حساب خود نشده‌اید، لطفاً همین حالا داخل مرورگر")
    print("     با شماره موبایل و کد تأیید پیامکی خودتان لاگین کنید.")
    print("  ۲) صبر کنید لیست گفتگوهای شاد کاملاً نمایش داده شود.")
    print("================================================================")
    input("هر زمان وارد حساب شاد شدید و صفحه چت‌ها آماده بود، Enter را بزنید... ")

    # Give SPA a moment to settle
    page.wait_for_timeout(800)


def find_and_open_contact(page, queries: List[str], emp_name: str) -> bool:
    search_box = first_visible(page, SEARCH_SELECTORS, timeout_ms=2500)
    if search_box is None:
        print(f"  [!] کادر جستجوی شاد به‌صورت خودکار پیدا نشد برای «{emp_name}».")
        ans = input("      لطفاً چت این مخاطب را دستی در مرورگر باز کنید و Enter بزنید (یا s برای رد شدن): ").strip().lower()
        return ans != "s"

    for q in queries:
        clean_q = (q or "").strip()
        if not clean_q:
            continue
        try:
            search_box.click()
            search_box.fill("")
            page.wait_for_timeout(200)
            search_box.fill(clean_q)
            page.wait_for_timeout(1600)

            # Look for visible search result rows
            for res_sel in CHAT_RESULT_SELECTORS:
                items = page.locator(res_sel)
                count = items.count()
                if count == 0:
                    continue
                for idx in range(min(count, 6)):
                    cand = items.nth(idx)
                    try:
                        if not cand.is_visible(timeout=500):
                            continue
                        txt = (cand.inner_text(timeout=500) or "").strip()
                        if not txt:
                            continue
                        q_low = clean_q.lstrip("@").lower()
                        name_low = emp_name.strip().lower()
                        if q_low in txt.lower() or (name_low and name_low in txt.lower()):
                            cand.click()
                            page.wait_for_timeout(900)
                            return True
                    except Exception:
                        continue
        except Exception:
            continue

    print(f"  [!] مخاطب «{emp_name}» با جستجوی خودکار ({', '.join(q for q in queries if q)}) پیدا نشد.")
    ans = input("      لطفاً چت این مخاطب را دستی در مرورگر باز کنید و Enter بزنید (یا s برای رد شدن): ").strip().lower()
    return ans != "s"


def send_message_in_open_chat(page, text: str, dry_run: bool) -> Dict[str, Any]:
    composer = first_visible(page, COMPOSER_SELECTORS, timeout_ms=2500)
    if composer is None:
        return {"ok": False, "detail": "کادر تایپ پیام در چت بازشده پیدا نشد."}

    try:
        composer.click()
        page.wait_for_timeout(200)

        # Clear any existing draft safely
        page.keyboard.press("Control+A")
        page.keyboard.press("Backspace")

        lines = text.split("\\n")
        for i, line in enumerate(lines):
            if line:
                page.keyboard.insert_text(line)
            if i < len(lines) - 1:
                page.keyboard.press("Shift+Enter")
            page.wait_for_timeout(60)

        page.wait_for_timeout(350)

        if dry_run:
            return {"ok": True, "detail": "حالت آزمایشی (Dry-Run): متن تایپ شد ولی ارسال نشد."}

        send_btn = first_visible(page, SEND_BUTTON_SELECTORS, timeout_ms=1000)
        if send_btn is not None:
            send_btn.click()
        else:
            page.keyboard.press("Enter")

        page.wait_for_timeout(700)
        return {"ok": True, "detail": "پیام با موفقیت در شاد وب ارسال شد."}
    except Exception as exc:
        return {"ok": False, "detail": f"خطا هنگام تایپ یا ارسال پیام: {exc}"}


def main() -> None:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("[خطا] کتابخانه Playwright نصب نیست.")
        print("دستور نصب: pip install -r requirements-shad.txt && playwright install chromium")
        sys.exit(1)

    queue_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_QUEUE_FILE
    queue_data = load_queue(queue_path)
    items: List[Dict[str, Any]] = queue_data["items"]

    print(f"تعداد پیام‌های آماده در صف: {len(items)} مورد")
    mode = input("حالت اجرا: [1] ارسال واقعی (پیش‌فرض)  |  [2] حالت آزمایشی فقط تایپ: ").strip()
    dry_run = mode == "2"
    if dry_run:
        print("» حالت آزمایشی فعال است: پیام‌ها فقط در کادر چت تایپ می‌شوند و ارسال نمی‌شوند.")
    else:
        print("» حالت ارسال واقعی فعال است: پیام‌ها به مخاطبین انتخاب‌شده ارسال می‌شوند.")
        confirm = input("آیا از ارسال واقعی این پیام‌ها اطمینان دارید؟ (بنویسید yes): ").strip().lower()
        if confirm != "yes":
            print("عملیات لغو شد.")
            sys.exit(0)

    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    results: List[Dict[str, Any]] = []

    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            user_data_dir=str(PROFILE_DIR),
            headless=False,
            viewport={"width": 1280, "height": 820},
            args=["--disable-blink-features=AutomationControlled"],
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto(SHAD_URL, wait_until="domcontentloaded", timeout=60000)

        wait_for_login(page)

        for idx, item in enumerate(items, start=1):
            emp_id = str(item.get("emp_id", "")).strip()
            emp_name = str(item.get("emp_name", emp_id)).strip()
            date_iso = str(item.get("date", "")).strip()
            status = str(item.get("status", "تردد ناقص")).strip()
            message = str(item.get("message", "")).strip()
            chat_id = str(item.get("chat_id", "")).strip()
            phone = str(item.get("phone", "")).strip()

            print(f"\\n[{idx}/{len(items)}] در حال پردازش: {emp_name} (کد {emp_id})")
            if not message:
                results.append({
                    "emp_id": emp_id,
                    "emp_name": emp_name,
                    "date": date_iso,
                    "status": status,
                    "chat_id": chat_id or phone or "—",
                    "message": "",
                    "ok": False,
                    "detail": "متن پیام خالی بود.",
                })
                continue

            search_queries: List[str] = []
            if chat_id:
                search_queries.append(chat_id)
                if not chat_id.startswith("@"):
                    search_queries.append(f"@{chat_id}")
            if phone:
                search_queries.append(phone)
            if emp_name:
                search_queries.append(emp_name)

            opened = find_and_open_contact(page, search_queries, emp_name)
            if not opened:
                print("  [-] رد شد.")
                results.append({
                    "emp_id": emp_id,
                    "emp_name": emp_name,
                    "date": date_iso,
                    "status": status,
                    "chat_id": chat_id or phone or "—",
                    "message": message,
                    "ok": False,
                    "detail": "توسط کاربر رد شد یا مخاطب یافت نشد.",
                })
                continue

            send_res = send_message_in_open_chat(page, message, dry_run=dry_run)
            flag = "✓" if send_res["ok"] else "✗"
            print(f"  [{flag}] {send_res['detail']}")
            results.append({
                "emp_id": emp_id,
                "emp_name": emp_name,
                "date": date_iso,
                "status": status,
                "chat_id": chat_id or phone or "—",
                "message": message,
                "ok": send_res["ok"],
                "detail": send_res["detail"],
            })

            if idx < len(items):
                delay = random.uniform(4.0, 7.5) if not dry_run else 1.5
                print(f"  ... مکث {delay:.1f} ثانیه‌ای قبل از مخاطب بعدی")
                time.sleep(delay)

        report = {
            "finished_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "provider": "shad",
            "dry_run": dry_run,
            "results": results,
        }
        DEFAULT_RESULTS_FILE.write_text(
            json.dumps(report, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        ok_count = sum(1 for r in results if r["ok"])
        print("\\n================================================================")
        print(f"پایان عملیات: {ok_count} موفق از {len(results)} مورد.")
        print(f"گزارش خروجی ذخیره شد در: {DEFAULT_RESULTS_FILE}")
        print("می‌توانید این فایل را در تب «اطلاع‌رسانی و تست اتصال» بارگذاری کنید.")
        print("================================================================")

        input("برای بستن مرورگر Enter را بزنید... ")
        context.close()


if __name__ == "__main__":
    main()
`;
