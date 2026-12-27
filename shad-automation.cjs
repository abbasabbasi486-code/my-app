// Electron Shad Web automation helper (runs strictly inside the user's local desktop app).
// Controls the official https://web.shad.ir/ BrowserView using a persistent Chromium session.
const fs = require('fs');
const path = require('path');

let electronClipboard = null;
try {
  // Optional so Node-only mock tests can import this module without Electron runtime
  ({ clipboard: electronClipboard } = require('electron'));
} catch {
  electronClipboard = null;
}

const SEARCH_SELECTORS = [
  'input[type="search"]',
  'input[placeholder*="جستجو"]',
  'input[placeholder*="جست‌وجو"]',
  'input[placeholder*="جست و جو"]',
  'input[placeholder*="Search" i]',
  '.input-search input',
  'input.input-search-input',
  '[contenteditable="true"][aria-label*="جستجو"]',
  '[contenteditable="true"][data-placeholder*="جستجو"]',
];

const COMPOSER_SELECTORS = [
  'div.input-message-input[contenteditable="true"]',
  'div[contenteditable="true"][data-placeholder*="پیام"]',
  'div[contenteditable="true"][aria-label*="پیام"]',
  'div[contenteditable="true"][role="textbox"]',
  'textarea[placeholder*="پیام"]',
  'input[placeholder*="پیام"]',
  'div[contenteditable="true"]',
];

const SEND_BUTTON_SELECTORS = [
  'button.btn-send',
  '[class*="send-btn" i]',
  '[class*="btn-send" i]',
  '[class*="sendButton" i]',
  '[class*="send-button" i]',
  '[data-testid*="send" i]',
  'button[aria-label*="ارسال"]',
  'button[aria-label*="بفرست"]',
  'button[aria-label*="Send" i]',
  'button[title*="ارسال"]',
  'button[title*="بفرست"]',
  'button[title*="Send" i]',
  '[role="button"][aria-label*="ارسال"]',
  '[role="button"][aria-label*="Send" i]',
  '[role="button"][title*="ارسال"]',
  '[role="button"][title*="Send" i]',
  '.btn-send-container button',
  'button.send',
];

const CHAT_RESULT_SELECTORS = [
  '.chatlist-chat',
  '.search-super-content-chats .row',
  '.search-group-contacts .row',
  '[role="listitem"]',
  'a.ListItem-button',
  '.ListItem',
  '.chat-item',
  '.dialog-item',
  'li.chat',
  'div.user-item',
  '[class*="search-item"]',
  '[class*="chat-list"] > *',
  '[class*="chatlist"] > *',
  '[class*="result-item"]',
  '[class*="peer-item"]',
  '[class*="contact-item"]',
  '[class*="dialog-list"] > *',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeDigitsToAscii(str) {
  const map = {
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  };
  return String(str || '').replace(/[۰-۹٠-٩]/g, (ch) => map[ch] || ch);
}

function normalizePersianText(str) {
  return normalizeDigitsToAscii(String(str || ''))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanIdToken(raw) {
  return normalizePersianText(raw);
}

function isGenericEmployeeName(name) {
  const cleaned = cleanIdToken(name);
  return /^پرسنل\s*\d+$/.test(cleaned) || /^کاربر\s*\d+$/.test(cleaned);
}

function normalizeLengthText(raw) {
  return String(raw || '')
    .replace(/[\u200b\u200c\u200d\u200e\u200f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function detectShadLoginState(webContents) {
  if (!webContents || webContents.isDestroyed()) {
    return { ready: false, loggedIn: false, url: '' };
  }
  const url = webContents.getURL() || '';
  if (!url.includes('web.shad.ir')) {
    return { ready: false, loggedIn: false, url };
  }
  try {
    const res = await webContents.executeJavaScript(`
      (() => {
        const searchSelectors = ${JSON.stringify(SEARCH_SELECTORS)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 10 && r.height > 10;
        };
        const hasSearch = searchSelectors.some((sel) => {
          return Array.from(document.querySelectorAll(sel)).some(isVisible);
        });
        const bodyText = (document.body?.innerText || '').slice(0, 1200);
        const looksLikeLogin = /شماره\\s*تلفن|ورود\\s*به\\s*شاد|کد\\s*تأیید|کد\\s*تایید|شماره\\s*موبایل|Login|Sign\\s*in/i.test(bodyText) && !hasSearch;
        const hasChatList = Boolean(document.querySelector('.chatlist-chat, .dialog-item, .chat-item, [role="listitem"]'));
        return {
          hasSearch,
          hasChatList,
          looksLikeLogin,
          loggedIn: hasSearch || hasChatList,
          title: document.title || '',
        };
      })()
    `, true);
    return {
      ready: true,
      url,
      loggedIn: Boolean(res && res.loggedIn),
      looksLikeLogin: Boolean(res && res.looksLikeLogin),
      hasSearch: Boolean(res && res.hasSearch),
      title: res?.title || '',
    };
  } catch {
    return { ready: false, loggedIn: false, url };
  }
}

async function hasVisibleComposer(webContents) {
  try {
    return await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        for (const sel of selectors) {
          const hit = Array.from(document.querySelectorAll(sel)).find((el) => {
            if (!isVisible(el)) return false;
            const role = (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('data-placeholder') || '');
            if (/جستجو|جست‌وجو|جست و جو|search/i.test(role)) return false;
            return true;
          });
          if (hit) return true;
        }
        return false;
      })()
    `, true);
  } catch {
    return false;
  }
}

/**
 * Reads the current text inside the visible Shad Web message composer.
 * Used to strictly confirm whether a message actually got inserted and actually cleared after send.
 */
async function getComposerText(webContents) {
  try {
    const res = await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        let el = null;
        for (const sel of selectors) {
          el = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            if (/جستجو|جست‌وجو|جست و جو|search/i.test(label)) return false;
            return true;
          });
          if (el) break;
        }
        if (!el) return { found: false, text: '' };
        const text = (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')
          ? (el.value || '')
          : (el.innerText || el.textContent || '');
        return { found: true, text: String(text || '') };
      })()
    `, true);
    if (!res || !res.found) return { found: false, text: '' };
    return { found: true, text: normalizeLengthText(res.text) };
  } catch {
    return { found: false, text: '' };
  }
}

async function getComposerMetrics(webContents) {
  try {
    const res = await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        let el = null;
        for (const sel of selectors) {
          el = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            if (/جستجو|جست‌وجو|جست و جو|search/i.test(label)) return false;
            return true;
          });
          if (el) break;
        }
        if (!el) return { found: false, textLen: 0, lineCount: 0, newlineCount: 0 };
        const isInput = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
        const raw = isInput ? String(el.value || '') : String(el.innerText || el.textContent || '');
        const cleanLen = raw.replace(/[\\u200b\\u200c\\u200d\\u200e\\u200f\\ufeff]/g, '').replace(/\\s+/g, ' ').trim().length;
        const rawNewlines = (raw.match(/\\n/g) || []).length;
        const brCount = isInput ? 0 : el.querySelectorAll('br').length;
        const blockCount = isInput ? 0 : Math.max(0, el.querySelectorAll('div, p').length - 1);
        const newlineCount = Math.max(rawNewlines, brCount, blockCount);
        return {
          found: true,
          tag: el.tagName,
          textLen: cleanLen,
          newlineCount,
          lineCount: cleanLen > 0 ? newlineCount + 1 : 0,
        };
      })()
    `, true);
    return res || { found: false, textLen: 0, lineCount: 0, newlineCount: 0 };
  } catch {
    return { found: false, textLen: 0, lineCount: 0, newlineCount: 0 };
  }
}

/**
 * Locates Shad Web's real Send button using layered strategies:
 *  1. Extended CSS selectors (excluding emoji / attach / mic / voice / record buttons)
 *  2. Spatial & structural anchor immediately to the LEFT (RTL) or RIGHT (LTR) of the composer pill,
 *     boosting circular buttons with green/teal SVG paper-plane icons (matching Shad Web's UI).
 *
 * Returns viewport coordinates (x, y) for native Electron mouse click, plus optional synthetic dispatch.
 */
async function findSendButton(webContents, dispatchSynthetic = false) {
  try {
    return await webContents.executeJavaScript(`
      (() => {
        const sendSelectors = ${JSON.stringify(SEND_BUTTON_SELECTORS)};
        const composerSelectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const doSynthetic = ${Boolean(dispatchSynthetic)};
        const vw = window.innerWidth || document.documentElement.clientWidth || 1200;
        const vh = window.innerHeight || document.documentElement.clientHeight || 800;

        const isVisible = (el) => {
          if (!el || el.nodeType !== 1) return false;
          if (el.disabled) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0 || st.pointerEvents === 'none') return false;
          const r = el.getBoundingClientRect();
          return r.width >= 16 && r.height >= 16 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
        };

        const getMeta = (el) => {
          if (!el) return '';
          return [
            el.getAttribute?.('aria-label') || '',
            el.getAttribute?.('title') || '',
            el.getAttribute?.('data-testid') || '',
            typeof el.className === 'string' ? el.className : (el.className?.baseVal || ''),
            el.getAttribute?.('name') || '',
          ].join(' ').toLowerCase();
        };

        const isExcludedAction = (el) => {
          const meta = getMeta(el) + ' ' + getMeta(el.parentElement);
          return /attach|paperclip|clip|file|emoji|smile|sticker|gif|voice|mic|record|audio|camera|gallery|poll|menu|more|cancel|close|پیوست|فایل|ایموجی|استیکر|صوت|میکروف|ویس|ضبط|بستن|لغو/.test(meta);
        };

        const isSendMeta = (el) => {
          const meta = getMeta(el) + ' ' + getMeta(el.parentElement);
          return /send|ارسال|بفرست|plane|tgico-send/.test(meta);
        };

        const isGreenishColor = (colorStr) => {
          const m = String(colorStr || '').match(/rgba?\\((\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/i);
          if (!m) return false;
          const r = Number(m[1]);
          const g = Number(m[2]);
          const b = Number(m[3]);
          return g >= 95 && g > r + 18 && g >= b - 10;
        };

        const hasGreenIconOrFill = (el) => {
          const st = window.getComputedStyle(el);
          if (isGreenishColor(st.color) || isGreenishColor(st.backgroundColor)) return true;
          const nodes = el.querySelectorAll('svg, path, polygon, polyline, circle, i, span');
          let checked = 0;
          for (const n of nodes) {
            if (++checked > 18) break;
            const nst = window.getComputedStyle(n);
            const fillAttr = n.getAttribute?.('fill') || '';
            const strokeAttr = n.getAttribute?.('stroke') || '';
            if (isGreenishColor(nst.fill) || isGreenishColor(nst.stroke) || isGreenishColor(nst.color)) return true;
            if (/^#(0|1|2|3|4|5|6)[0-9a-f]/i.test(fillAttr) && !/^#000/i.test(fillAttr)) return true;
            if (/^#(0|1|2|3|4|5|6)[0-9a-f]/i.test(strokeAttr) && !/^#000/i.test(strokeAttr)) return true;
          }
          return false;
        };

        const hasIconVisual = (el) => {
          return Boolean(el.querySelector('svg, img, i, canvas') || el.tagName === 'SVG');
        };

        const isCircular = (el, r) => {
          if (r.width < 22 || r.height < 22 || r.width > 92 || r.height > 92) return false;
          if (Math.abs(r.width - r.height) > 16) return false;
          const br = String(window.getComputedStyle(el).borderRadius || '');
          return br.includes('%') || parseFloat(br) >= Math.min(r.width, r.height) * 0.35;
        };

        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
        const fireClickSequence = (node) => {
          if (!node) return;
          const nr = node.getBoundingClientRect();
          const cx = nr.left + nr.width / 2;
          const cy = nr.top + nr.height / 2;
          const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
          try {
            if (typeof PointerEvent !== 'undefined') {
              node.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse' }));
            }
          } catch {}
          node.dispatchEvent(new MouseEvent('mousedown', opts));
          try {
            if (typeof PointerEvent !== 'undefined') {
              node.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse' }));
            }
          } catch {}
          node.dispatchEvent(new MouseEvent('mouseup', opts));
          node.dispatchEvent(new MouseEvent('click', opts));
          if (typeof node.click === 'function') {
            try { node.click(); } catch {}
          }
        };

        let composer = null;
        for (const sel of composerSelectors) {
          composer = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            if (/جستجو|جست‌وجو|جست و جو|search/i.test(label)) return false;
            return true;
          });
          if (composer) break;
        }
        const compRect = composer ? composer.getBoundingClientRect() : null;
        const compCenterY = compRect ? (compRect.top + compRect.bottom) / 2 : 0;

        // Strategy 1: Known send selectors (verified non-excluded)
        let picked = null;
        let strategy = '';
        for (const sel of sendSelectors) {
          try {
            const candidates = Array.from(document.querySelectorAll(sel)).filter((el) => {
              if (!isVisible(el)) return false;
              if (isExcludedAction(el)) return false;
              if (composer && (el === composer || el.contains(composer))) return false;
              const r = el.getBoundingClientRect();
              if (r.width > 110 || r.height > 110) return false;
              return true;
            });
            if (candidates.length > 0) {
              // If composer exists, prefer candidate vertically closest to composer
              candidates.sort((a, b) => {
                if (!compRect) return 0;
                const ar = a.getBoundingClientRect();
                const br = b.getBoundingClientRect();
                const ad = Math.abs((ar.top + ar.bottom) / 2 - compCenterY);
                const bd = Math.abs((br.top + br.bottom) / 2 - compCenterY);
                return ad - bd;
              });
              picked = candidates[0];
              strategy = 'selector:' + sel;
              break;
            }
          } catch {}
        }

        // Strategy 2: Spatial anchor outside the composer pill (handles Shad Web's white circle green paper-plane button on the LEFT in RTL)
        if (!picked && compRect) {
          const allEls = Array.from(document.querySelectorAll('button, [role="button"], a, div, span'));
          const scored = [];
          for (const el of allEls) {
            if (!isVisible(el)) continue;
            if (el === composer || el.contains(composer) || composer.contains(el)) continue;
            if (isExcludedAction(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 22 || r.width > 88 || r.height < 22 || r.height > 88) continue;

            const cy = (r.top + r.bottom) / 2;
            const dy = Math.abs(cy - compCenterY);
            if (dy > Math.max(58, compRect.height * 0.9)) continue;

            // Must sit immediately to the LEFT or RIGHT of the composer box (outside or slightly overlapping edge)
            const distLeft = compRect.left - r.right;
            const distRight = r.left - compRect.right;
            const isOutsideLeft = distLeft >= -14 && distLeft <= 170;
            const isOutsideRight = distRight >= -14 && distRight <= 170;
            if (!isOutsideLeft && !isOutsideRight) continue;

            const icon = hasIconVisual(el);
            const sendMeta = isSendMeta(el);
            const st = window.getComputedStyle(el);
            const clickable = el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button' || st.cursor === 'pointer';
            const circular = isCircular(el, r);
            if (!icon && !sendMeta) continue;
            if (!clickable && !circular && !sendMeta) continue;

            // Prefer the tightest clickable/circular button (avoid huge outer wrappers)
            const green = hasGreenIconOrFill(el);
            const edgeDist = Math.max(0, isOutsideLeft ? distLeft : distRight);

            // Shad Web is RTL so the send circle normally sits to the LEFT of the white message input pill
            let score = 0;
            if (sendMeta) score += 80;
            if (green) score += 45;
            if (circular) score += 35;
            if (clickable) score += 20;
            if (isOutsideLeft) score += 18;
            if (icon) score += 12;
            // Closer to the composer edge is better
            score += Math.max(0, 25 - edgeDist * 0.35);
            // Slightly prefer smaller tight buttons over wide parents containing extra elements
            if (el.children.length <= 3) score += 10;

            scored.push({ el, r, score, isOutsideLeft, circular, green });
          }

          scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            // Tie-breaker: tighter element wins
            return (a.r.width * a.r.height) - (b.r.width * b.r.height);
          });

          if (scored.length > 0 && scored[0].score >= 45) {
            picked = scored[0].el;
            strategy = 'spatial:' + (scored[0].isOutsideLeft ? 'left' : 'right') + (scored[0].green ? ':green' : '') + (scored[0].circular ? ':circle' : '');
          }
        }

        if (!picked) {
          return { found: false };
        }

        const r = picked.getBoundingClientRect();
        const x = clamp(r.left + r.width / 2, 1, Math.max(1, vw - 1));
        const y = clamp(r.top + r.height / 2, 1, Math.max(1, vh - 1));

        if (doSynthetic) {
          const innerBtn = picked.querySelector('button, [role="button"], svg, path');
          if (innerBtn && innerBtn !== picked) {
            fireClickSequence(innerBtn);
          }
          fireClickSequence(picked);
        }

        return {
          found: true,
          strategy,
          x,
          y,
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      })()
    `, true);
  } catch {
    return { found: false };
  }
}

async function focusAndSetSearch(webContents, query) {
  return webContents.executeJavaScript(`
    (() => {
      const selectors = ${JSON.stringify(SEARCH_SELECTORS)};
      const q = ${JSON.stringify(String(query || ''))};
      const isVisible = (el) => {
        if (!el) return false;
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 10 && r.height > 10;
      };
      let el = null;
      for (const sel of selectors) {
        const list = Array.from(document.querySelectorAll(sel));
        el = list.find(isVisible);
        if (el) break;
      }
      if (!el) return { found: false };
      el.scrollIntoView({ block: 'nearest' });
      el.focus();
      el.click();

      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (nativeSetter) {
          nativeSetter.call(el, '');
          el.dispatchEvent(new Event('input', { bubbles: true }));
          nativeSetter.call(el, q);
        } else {
          el.value = q;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: q.slice(-1) || 'a' }));
        el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: q.slice(-1) || 'a' }));
      } else {
        el.innerText = q;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const r = el.getBoundingClientRect();
      return { found: true, rect: { x: r.left, y: r.top, width: r.width, height: r.height } };
    })()
  `, true);
}

/**
 * Finds the best matching search result row in Shad Web (user OR group) using 3 layered strategies:
 *  1. Heading-anchored structural finder under "گفتگوها و مخاطبین" / "گروه‌ها" / "مخاطبین" / "گفتگوها"
 *  2. Known CSS class selectors
 *  3. Heuristic contact/group-card finder directly below the search input
 */
async function findAndTriggerSearchResult(
  webContents,
  query,
  empName,
  isIdQuery,
  dispatchSynthetic = true,
  isGroup = false
) {
  return webContents.executeJavaScript(`
    (() => {
      const selectors = ${JSON.stringify(CHAT_RESULT_SELECTORS)};
      const searchSelectors = ${JSON.stringify(SEARCH_SELECTORS)};
      const rawQ = ${JSON.stringify(String(query || ''))}.trim();
      const normalize = (s) => String(s || '')
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/ة/g, 'ه')
        .replace(/[\\u200c\\u200d\\u200e\\u200f\\u202a-\\u202e\\ufeff]/g, '')
        .replace(/\\s+/g, ' ')
        .trim();

      const groupMode = ${Boolean(isGroup)};
      const qClean = groupMode
        ? normalize(rawQ).toLowerCase()
        : normalize(rawQ).replace(/^@+/, '').toLowerCase();
      const nameClean = normalize(${JSON.stringify(String(empName || ''))}).toLowerCase();
      const allowUniquePick = ${Boolean(isIdQuery)};
      const doSynthetic = ${Boolean(dispatchSynthetic)};

      const vw = window.innerWidth || document.documentElement.clientWidth || 1200;
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;

      const isVisible = (el) => {
        if (!el || el.nodeType !== 1) return false;
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 30 && r.height > 18 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
      };

      const isHeadingText = (txt) => {
        const n = normalize(txt);
        return /^(گفتگوها و مخاطبین|مخاطبین و گفتگوها|مخاطبین|گفتگوها|جستجوی سراسری|جست‌وجوی سراسری|نتایج جستجو|کانال‌ها و گروه‌ها|کانالها و گروهها|کانال‌ها|گروه‌ها|گروهها|پیام‌ها|global search|contacts|chats|groups|messages)$/i.test(n);
      };

      const isStatusHint = (txt) => /آخرین بازدید|آنلاین|اخیرا|اخیراً|عضو|نفر|مشترک|ربات|پشتیبان|گروه|last seen|online|member|subscriber|group|bot/i.test(txt);
      const isGroupHint = (txt) => /عضو|اعضا|نفر|گروه|member|group/i.test(txt);
      const isPersonalHint = (txt) => /آخرین بازدید|آنلاین|last seen|ربات|bot/i.test(txt);

      const hasAvatarLike = (el) => {
        if (el.querySelector('img, svg, canvas, avatar, [class*="avatar" i], [class*="photo" i], [class*="thumb" i]')) {
          return true;
        }
        const kids = el.querySelectorAll('div, span');
        let checked = 0;
        for (const k of kids) {
          if (++checked > 24) break;
          const r = k.getBoundingClientRect();
          if (r.width >= 26 && r.width <= 72 && r.height >= 26 && r.height <= 72 && Math.abs(r.width - r.height) <= 10) {
            const br = window.getComputedStyle(k).borderRadius || '';
            if (br.includes('%') || parseFloat(br) >= r.width * 0.35) {
              return true;
            }
          }
        }
        return false;
      };

      const searchEl = (() => {
        for (const sel of searchSelectors) {
          const list = Array.from(document.querySelectorAll(sel));
          const hit = list.find(isVisible);
          if (hit) return hit;
        }
        return null;
      })();
      const searchRect = searchEl ? searchEl.getBoundingClientRect() : null;

      const isInsideSearchHeader = (el) => {
        if (!searchEl) return false;
        if (searchEl === el || searchEl.contains(el) || el.contains(searchEl)) return true;
        if (searchRect) {
          const r = el.getBoundingClientRect();
          if (r.bottom <= searchRect.bottom + 8) return true;
        }
        return false;
      };

      const inSearchColumn = (r) => {
        if (!searchRect) return true;
        const pad = 110;
        return r.right >= searchRect.left - pad && r.left <= searchRect.right + pad;
      };

      const normalizeRows = (list) => {
        const uniq = [];
        for (const item of list) {
          if (!item || !item.el) continue;
          if (uniq.some((u) => u.el === item.el)) continue;
          uniq.push(item);
        }
        return uniq.filter((a) => {
          const aRect = a.el.getBoundingClientRect();
          const hasTighterChild = uniq.some((b) => {
            if (a.el === b.el) return false;
            if (!a.el.contains(b.el)) return false;
            const bRect = b.el.getBoundingClientRect();
            return bRect.height >= 36 && bRect.width >= 120 && aRect.height >= bRect.height;
          });
          return !hasTighterChild;
        });
      };

      const getFirstLine = (el) => {
        const txt = String(el.innerText || el.textContent || '');
        const first = txt.split(/\\r?\\n/).map((l) => normalize(l)).find((l) => l.length > 0 && !isHeadingText(l));
        return (first || normalize(txt)).toLowerCase();
      };

      const makeCandidate = (el, strategy, headingBoost, isGroupHeading) => {
        if (!isVisible(el)) return null;
        if (isInsideSearchHeader(el)) return null;
        const r = el.getBoundingClientRect();
        if (r.height < 36 || r.height > 140 || r.width < 110 || r.width > Math.max(680, vw * 0.6)) return null;
        if (!inSearchColumn(r)) return null;
        const tag = el.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'SVG' || tag === 'PATH') return null;

        const txt = normalize(el.innerText || el.textContent || '');
        if (!txt || txt.length > 220) return null;
        if (isHeadingText(txt)) return null;

        const low = txt.toLowerCase();
        const titleLow = getFirstLine(el);
        const st = window.getComputedStyle(el);
        const pointer = st.cursor === 'pointer' || el.tagName === 'A' || el.tagName === 'BUTTON' || el.getAttribute('role') === 'button';
        const avatar = hasAvatarLike(el);
        const statusHint = isStatusHint(txt);
        const explicitGroupHint = isGroupHint(txt);
        const groupHint = explicitGroupHint || Boolean(isGroupHeading);
        const personalHint = isPersonalHint(txt);

        if (!pointer && !avatar && !statusHint && !headingBoost && strategy !== 'selector') {
          return null;
        }
        return {
          el,
          txt,
          low,
          titleLow,
          rect: r,
          strategy,
          pointer,
          avatar,
          statusHint,
          explicitGroupHint,
          groupHint,
          personalHint,
          headingBoost: Boolean(headingBoost),
        };
      };

      const allCandidates = [];

      // Strategy 1: Anchor directly under section headings
      const headingNodes = Array.from(document.querySelectorAll('div, span, h1, h2, h3, h4, p, li, section')).filter((el) => {
        if (!isVisible(el)) return false;
        if (el.children.length > 2) return false;
        const r = el.getBoundingClientRect();
        if (r.height > 48 || !inSearchColumn(r)) return false;
        if (searchRect && r.top < searchRect.bottom - 10) return false;
        return isHeadingText(el.innerText || el.textContent || '');
      });

      let headingFound = false;
      for (const h of headingNodes) {
        headingFound = true;
        const hText = normalize(h.innerText || h.textContent || '');
        const isGroupHeading = /گروه|group/i.test(hText);
        const hRect = h.getBoundingClientRect();
        let container = h.parentElement;
        for (let depth = 0; depth < 4 && container && container !== document.body; depth++) {
          const descendants = Array.from(container.querySelectorAll('a, button, li, div, [role="listitem"], [role="button"]'));
          const foundBelow = [];
          for (const d of descendants) {
            if (d === h || h.contains(d) || d.contains(h)) continue;
            const dr = d.getBoundingClientRect();
            if (dr.top < hRect.bottom - 6) continue;
            if (dr.top > hRect.bottom + 520) continue;
            const cand = makeCandidate(d, 'heading', true, isGroupHeading);
            if (cand) foundBelow.push(cand);
          }
          if (foundBelow.length > 0) {
            allCandidates.push(...foundBelow);
            break;
          }
          container = container.parentElement;
        }
      }

      // Strategy 2: Known CSS selectors
      for (const sel of selectors) {
        try {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            const cand = makeCandidate(el, 'selector', false, false);
            if (cand) allCandidates.push(cand);
          }
        } catch {}
      }

      // Strategy 3: Heuristic scan directly below search input
      if (allCandidates.length === 0 && searchRect) {
        const pool = Array.from(document.querySelectorAll('a, button, li, div, [role="button"], [role="listitem"]'));
        for (const el of pool) {
          const cand = makeCandidate(el, 'heuristic', false, false);
          if (cand && (cand.avatar || cand.statusHint)) {
            allCandidates.push(cand);
          }
        }
      }

      const rows = normalizeRows(allCandidates);

      const sorted = rows.sort((a, b) => {
        const score = (c) => {
          let s = 0;
          if (groupMode) {
            if (qClean && c.titleLow === qClean) s += 140;
            else if (qClean && c.titleLow.includes(qClean)) s += 105;
            else if (qClean && c.low.includes(qClean)) s += 70;
            if (c.explicitGroupHint) s += 85;
            else if (c.groupHint) s += 35;
            if (c.personalHint && !c.explicitGroupHint) s -= 45;
            if (c.headingBoost) s += 25;
            if (c.avatar) s += 15;
            if (c.pointer) s += 10;
          } else {
            if (qClean && c.low.includes('@' + qClean)) s += 100;
            if (qClean && c.low.includes(qClean)) s += 60;
            if (c.headingBoost) s += 25;
            if (c.statusHint) s += 20;
            if (c.avatar) s += 15;
            if (c.pointer) s += 10;
          }
          return s;
        };
        return score(b) - score(a);
      });

      if (sorted.length === 0) {
        return {
          found: false,
          count: 0,
          headingFound,
          hasSearchRect: Boolean(searchRect),
          sample: [],
        };
      }

      let picked = null;
      if (groupMode) {
        if (qClean) {
          // Exact title match (preferring group rows)
          picked =
            sorted.find((c) => c.titleLow === qClean && c.explicitGroupHint) ||
            sorted.find((c) => c.titleLow === qClean && c.groupHint && !c.personalHint) ||
            sorted.find((c) => c.titleLow === qClean && c.groupHint) ||
            sorted.find((c) => c.titleLow === qClean) ||
            sorted.find((c) => c.titleLow.includes(qClean) && c.explicitGroupHint) ||
            sorted.find((c) => c.low.includes(qClean) && c.explicitGroupHint) ||
            sorted.find((c) => c.titleLow.includes(qClean) && c.groupHint) ||
            sorted.find((c) => c.low.includes(qClean) && c.groupHint) ||
            sorted.find((c) => c.titleLow.includes(qClean)) ||
            sorted.find((c) => c.low.includes(qClean));
        }
      } else {
        if (qClean) {
          picked =
            sorted.find((c) => c.low.includes('@' + qClean)) ||
            sorted.find((c) => c.low.includes(qClean));
        }
        if (!picked && allowUniquePick) {
          const contactRows = sorted.filter((c) => c.headingBoost || c.statusHint || c.avatar);
          if (contactRows.length === 1) {
            picked = contactRows[0];
          } else if (sorted.length === 1) {
            picked = sorted[0];
          }
        }
        if (!picked && !allowUniquePick && nameClean && nameClean.length >= 2) {
          picked = sorted.find((c) => c.low.includes(nameClean));
        }
      }

      if (!picked) {
        return {
          found: false,
          count: sorted.length,
          headingFound,
          sample: sorted.slice(0, 3).map((c) => c.txt.slice(0, 60)),
        };
      }

      const target = picked.el;
      target.scrollIntoView({ block: 'center' });
      const rect = target.getBoundingClientRect();

      const textNode = Array.from(target.querySelectorAll('span, div, p, b, strong, h3, h4')).find((el) => {
        if (!isVisible(el)) return false;
        if (el.children.length > 0) return false;
        const t = normalize(el.innerText || el.textContent || '');
        return t.length >= 1 && !isHeadingText(t);
      });
      const textRect = textNode ? textNode.getBoundingClientRect() : rect;

      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
      const x = clamp(rect.left + rect.width / 2, 1, Math.max(1, vw - 1));
      const y = clamp(rect.top + rect.height / 2, 1, Math.max(1, vh - 1));
      const tx = clamp(textRect.left + textRect.width / 2, 1, Math.max(1, vw - 1));
      const ty = clamp(textRect.top + textRect.height / 2, 1, Math.max(1, vh - 1));

      if (doSynthetic) {
        const fire = (node) => {
          if (!node) return;
          const nr = node.getBoundingClientRect();
          const cx = nr.left + nr.width / 2;
          const cy = nr.top + nr.height / 2;
          const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
          try {
            if (typeof PointerEvent !== 'undefined') {
              node.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse' }));
            }
          } catch {}
          node.dispatchEvent(new MouseEvent('mousedown', opts));
          try {
            if (typeof PointerEvent !== 'undefined') {
              node.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse' }));
            }
          } catch {}
          node.dispatchEvent(new MouseEvent('mouseup', opts));
          node.dispatchEvent(new MouseEvent('click', opts));
          if (typeof node.click === 'function') {
            try { node.click(); } catch {}
          }
        };
        const innerInteractive = target.querySelector('a, button, [role="button"]') || textNode;
        fire(innerInteractive || target);
        if (innerInteractive && innerInteractive !== target) {
          fire(target);
        }
      }

      return {
        found: true,
        strategy: picked.strategy,
        count: sorted.length,
        headingFound,
        label: picked.txt.slice(0, 80),
        x,
        y,
        tx,
        ty,
      };
    })()
  `, true);
}

async function performNativeClick(webContents, x, y) {
  if (typeof webContents.sendInputEvent !== 'function') return;
  let zoom = 1;
  try {
    if (typeof webContents.getZoomFactor === 'function') {
      const z = Number(webContents.getZoomFactor());
      if (Number.isFinite(z) && z > 0.25 && z < 5) zoom = z;
    }
  } catch {}
  const cx = Math.max(1, Math.round(x * zoom));
  const cy = Math.max(1, Math.round(y * zoom));
  try {
    if (typeof webContents.focus === 'function') webContents.focus();
  } catch {}
  try {
    webContents.sendInputEvent({ type: 'mouseMove', x: cx, y: cy });
    await sleep(45);
    webContents.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'left', clickCount: 1 });
    await sleep(65);
    webContents.sendInputEvent({ type: 'mouseUp', x: cx, y: cy, button: 'left', clickCount: 1 });
  } catch {
    // ignore if mock webContents lacks full event types
  }
}

async function performCdpClick(webContents, x, y) {
  if (!webContents || !webContents.debugger || !webContents.debugger.isAttached()) return false;
  const cx = Math.max(1, Math.round(x));
  const cy = Math.max(1, Math.round(y));
  try {
    if (typeof webContents.focus === 'function') webContents.focus();
  } catch {}
  try {
    await webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: cx,
      y: cy,
      button: 'none',
    });
    await sleep(45);
    await webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: cx,
      y: cy,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await sleep(70);
    await webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: cx,
      y: cy,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    return true;
  } catch {
    return false;
  }
}

async function focusComposer(webContents) {
  try {
    return await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        let el = null;
        for (const sel of selectors) {
          el = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            if (/جستجو|جست‌وجو|جست و جو|search/i.test(label)) return false;
            return true;
          });
          if (el) break;
        }
        if (!el) return { found: false };
        el.focus();
        el.click();
        return { found: true, tag: el.tagName };
      })()
    `, true);
  } catch {
    return { found: false };
  }
}

/**
 * Polls the composer text to confirm the message actually disappeared (got sent).
 */
async function waitForComposerCleared(webContents, beforeLen, timeoutMs = 1200) {
  const started = Date.now();
  while (Date.now() - started <= timeoutMs) {
    const cur = await getComposerText(webContents);
    if (!cur.found) {
      // If composer disappeared unexpectedly right after send click, wait briefly and recheck
      await sleep(200);
      const recheck = await getComposerText(webContents);
      if (!recheck.found) return false;
      const reLen = recheck.text.length;
      if (reLen === 0 || reLen <= 2 || (beforeLen > 10 && reLen < beforeLen * 0.15)) {
        return true;
      }
      continue;
    }
    const curLen = cur.text.length;
    if (curLen === 0 || curLen <= 2 || (beforeLen > 12 && curLen < beforeLen * 0.15)) {
      return true;
    }
    await sleep(180);
  }
  return false;
}

async function sendTextInOpenChat(webContents, text, dryRun) {
  const focusRes = await webContents.executeJavaScript(`
    (() => {
      const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
      const isVisible = (el) => {
        if (!el) return false;
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 40 && r.height > 14;
      };
      let el = null;
      for (const sel of selectors) {
        const list = Array.from(document.querySelectorAll(sel));
        el = list.find((item) => {
          if (!isVisible(item)) return false;
          const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
          if (/جستجو|جست‌وجو|جست و جو|search/i.test(label)) return false;
          return true;
        });
        if (el) break;
      }
      if (!el) return { found: false };
      el.focus();
      el.click();
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, '');
        else el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
        document.execCommand('delete', false, null);
      }
      return { found: true, tag: el.tagName };
    })()
  `, true);

  if (!focusRes || !focusRes.found) {
    return {
      ok: false,
      stage: 'composer_not_found',
      detail: 'کادر تایپ پیام در گفتگوی بازشده پیدا نشد.',
    };
  }

  await sleep(160);

  const normalizedText = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const expectedNewlines = (normalizedText.match(/\n/g) || []).length;
  const isTextareaOrInput = focusRes.tag === 'TEXTAREA' || focusRes.tag === 'INPUT';

  const clearComposer = async () => {
    await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        let el = null;
        for (const sel of selectors) {
          el = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            return !/جستجو|جست‌وجو|جست و جو|search/i.test(label);
          });
          if (el) break;
        }
        if (!el) return false;
        el.focus();
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, '');
          else el.value = '';
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
          document.execCommand('delete', false, null);
        }
        return true;
      })()
    `, true);
  };

  let inserted = { found: false, textLen: 0, lineCount: 0, newlineCount: 0 };

  // Fast path for native <textarea> / <input>: keeps every \n directly
  if (isTextareaOrInput) {
    await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const fullText = ${JSON.stringify(normalizedText)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        for (const sel of selectors) {
          const el = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            return !/جستجو|جست‌وجو|جست و جو|search/i.test(label);
          });
          if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')) {
            el.focus();
            const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(el, fullText);
            else el.value = fullText;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          }
        }
        return false;
      })()
    `, true);
    await sleep(180);
    inserted = await getComposerMetrics(webContents);
  }

  // Strategy 1 (best for Shad Web contenteditable): real clipboard paste preserves every newline cleanly!
  if (
    inserted.textLen === 0 &&
    electronClipboard &&
    typeof webContents.paste === 'function'
  ) {
    let prevClipboard = null;
    try {
      prevClipboard = electronClipboard.readText();
      electronClipboard.writeText(normalizedText);
      await focusComposer(webContents);
      await sleep(80);
      webContents.paste();
      await sleep(320);
      inserted = await getComposerMetrics(webContents);
    } catch {
      // fall through to Strategy 2
    } finally {
      if (prevClipboard !== null) {
        setTimeout(() => {
          try {
            if (electronClipboard.readText() === normalizedText) {
              electronClipboard.writeText(prevClipboard);
            }
          } catch {}
        }, 400);
      }
    }
  }

  const hasGoodNewlines = (m) =>
    m.textLen > 0 &&
    (expectedNewlines === 0 || m.newlineCount >= Math.max(1, Math.floor(expectedNewlines * 0.45)));

  // Strategy 2: Chromium execCommand('insertText') + execCommand('insertLineBreak') creates real <br> tags
  if (!hasGoodNewlines(inserted) && !isTextareaOrInput) {
    await clearComposer();
    await sleep(80);
    const execRes = await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const lines = ${JSON.stringify(normalizedText.split('\n'))};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        let el = null;
        for (const sel of selectors) {
          el = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            return !/جستجو|جست‌وجو|جست و جو|search/i.test(label);
          });
          if (el) break;
        }
        if (!el) return false;
        el.focus();
        for (let i = 0; i < lines.length; i++) {
          if (lines[i]) {
            document.execCommand('insertText', false, lines[i]);
          }
          if (i < lines.length - 1) {
            const ok = document.execCommand('insertLineBreak', false, null);
            if (!ok) {
              document.execCommand('insertHTML', false, '<br>');
            }
          }
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()
    `, true);
    if (execRes) {
      await sleep(240);
      inserted = await getComposerMetrics(webContents);
    }
  }

  // Strategy 3: line-by-line webContents.insertText + Shift+Return (also emits 'char' \n)
  if (inserted.textLen === 0 && typeof webContents.insertText === 'function') {
    const lines = normalizedText.split('\n');
    await focusComposer(webContents);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]) {
        await webContents.insertText(lines[i]);
      }
      if (i < lines.length - 1) {
        if (typeof webContents.sendInputEvent === 'function') {
          webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers: ['shift'] });
          webContents.sendInputEvent({ type: 'char', keyCode: '\n', modifiers: ['shift'] });
          webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers: ['shift'] });
        }
        await sleep(35);
      }
    }
    await sleep(260);
    inserted = await getComposerMetrics(webContents);
  }

  // Fallback direct text assignment if composer is still empty
  if (inserted.textLen === 0) {
    await webContents.executeJavaScript(`
      (() => {
        const selectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const fullText = ${JSON.stringify(normalizedText)};
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 14;
        };
        let el = null;
        for (const sel of selectors) {
          el = Array.from(document.querySelectorAll(sel)).find((item) => {
            if (!isVisible(item)) return false;
            const label = (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('placeholder') || '') + ' ' + (item.getAttribute('data-placeholder') || '');
            return !/جستجو|جست‌وجو|جست و جو|search/i.test(label);
          });
          if (el) break;
        }
        if (!el) return false;
        el.focus();
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          el.value = fullText;
        } else {
          el.innerText = fullText;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()
    `, true);
    await sleep(220);
    inserted = await getComposerMetrics(webContents);
  }

  const finalCheck = await getComposerText(webContents);
  const beforeLen = Math.max(inserted.textLen || 0, finalCheck.text.length || 0);
  if (beforeLen === 0) {
    return {
      ok: false,
      stage: 'insert_failed',
      detail: 'درج متن پیام در کادر گفتگو انجام نشد.',
    };
  }

  if (dryRun) {
    return {
      ok: true,
      stage: 'dry_run',
      detail: 'حالت آزمایشی: متن پیام داخل کادر گفتگو درج شد اما ارسال نشد.',
    };
  }

  // Attempt 1: Locate send button (selector OR spatial green-circle anchor) and perform REAL native Electron click
  const sendBtn = await findSendButton(webContents, false);
  if (sendBtn && sendBtn.found) {
    await performNativeClick(webContents, sendBtn.x, sendBtn.y);
    if (await waitForComposerCleared(webContents, beforeLen, 1300)) {
      return {
        ok: true,
        stage: 'sent',
        method: `native_click:${sendBtn.strategy}`,
        detail: 'پیام در شاد وب ارسال و خالی شدن کادر تأیید شد.',
      };
    }

    // Attempt 2: Synthetic pointer/mouse/click sequence on button & inner SVG
    await findSendButton(webContents, true);
    if (await waitForComposerCleared(webContents, beforeLen, 1100)) {
      return {
        ok: true,
        stage: 'sent',
        method: `synthetic_click:${sendBtn.strategy}`,
        detail: 'پیام در شاد وب ارسال و خالی شدن کادر تأیید شد.',
      };
    }
  }

  // Attempt 3: Re-focus composer and press Enter (keyDown + char + keyUp)
  await focusComposer(webContents);
  await sleep(120);
  if (typeof webContents.sendInputEvent === 'function') {
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    if (await waitForComposerCleared(webContents, beforeLen, 1100)) {
      return {
        ok: true,
        stage: 'sent',
        method: 'enter_key',
        detail: 'پیام با کلید Enter ارسال و خالی شدن کادر تأیید شد.',
      };
    }

    // Attempt 4: Ctrl+Enter fallback (some web messengers require Ctrl+Enter)
    await focusComposer(webContents);
    await sleep(100);
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers: ['control'] });
    webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers: ['control'] });
    if (await waitForComposerCleared(webContents, beforeLen, 1000)) {
      return {
        ok: true,
        stage: 'sent',
        method: 'ctrl_enter_key',
        detail: 'پیام با کلید Ctrl+Enter ارسال و خالی شدن کادر تأیید شد.',
      };
    }
  }

  // NEVER report ok:true when the message is STILL sitting inside the composer!
  return {
    ok: false,
    stage: 'send_not_confirmed',
    detail:
      'متن پیام در کادر گفتگو درج شد اما ارسال تأیید نشد (متن هنوز در کادر است). لطفاً خودتان دکمه سبز ارسال را بزنید.',
  };
}

/**
 * Locates Shad Web's paperclip / attach button next to the composer (fallback when no <input type="file"> is mounted yet).
 */
async function findAttachButton(webContents) {
  try {
    return await webContents.executeJavaScript(`
      (() => {
        const composerSelectors = ${JSON.stringify(COMPOSER_SELECTORS)};
        const isVisible = (el) => {
          if (!el || el.nodeType !== 1 || el.disabled) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width >= 16 && r.height >= 16;
        };
        const getMeta = (el) => [
          el.getAttribute?.('aria-label') || '',
          el.getAttribute?.('title') || '',
          el.getAttribute?.('data-testid') || '',
          typeof el.className === 'string' ? el.className : (el.className?.baseVal || ''),
        ].join(' ').toLowerCase();

        const attachSels = [
          'button[aria-label*="پیوست"]',
          'button[aria-label*="فایل"]',
          'button[aria-label*="attach" i]',
          'button[title*="پیوست"]',
          'button[title*="فایل"]',
          'button[title*="attach" i]',
          '[class*="attach" i]',
          '[data-testid*="attach" i]',
          'label[for*="file" i]',
        ];
        for (const sel of attachSels) {
          const hit = Array.from(document.querySelectorAll(sel)).find((el) => {
            if (!isVisible(el)) return false;
            const r = el.getBoundingClientRect();
            return r.width <= 96 && r.height <= 96;
          });
          if (hit) {
            const r = hit.getBoundingClientRect();
            return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), strategy: sel };
          }
        }
        // Spatial fallback: icon button inside/beside composer pill with paperclip/attach hint
        let composer = null;
        for (const sel of composerSelectors) {
          composer = Array.from(document.querySelectorAll(sel)).find(isVisible);
          if (composer) break;
        }
        if (composer) {
          const cr = composer.getBoundingClientRect();
          const ccy = (cr.top + cr.bottom) / 2;
          const candidates = Array.from(document.querySelectorAll('button, [role="button"], label')).filter((el) => {
            if (!isVisible(el) || el.contains(composer)) return false;
            const r = el.getBoundingClientRect();
            if (r.width < 18 || r.width > 64 || r.height < 18 || r.height > 64) return false;
            if (Math.abs((r.top + r.bottom) / 2 - ccy) > 36) return false;
            return Math.abs(r.left - cr.left) < 90 || Math.abs(r.right - cr.left) < 90;
          });
          const byMeta = candidates.find((el) => /attach|clip|file|پیوست|فایل/.test(getMeta(el)));
          const pick = byMeta || candidates[0];
          if (pick) {
            const r = pick.getBoundingClientRect();
            return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), strategy: 'spatial' };
          }
        }
        return { found: false };
      })()
    `, true);
  } catch {
    return { found: false };
  }
}

/**
 * Finds Shad Web's file-upload preview dialog/modal (used after attaching an .xlsx file),
 * including the exact "۱ فایل انتخاب شده" popup and its green "ارسال" button.
 */
async function getUploadModalState(webContents, dispatchSyntheticClick = false) {
  try {
    return await webContents.executeJavaScript(`
      (() => {
        const doSyntheticClick = ${Boolean(dispatchSyntheticClick)};
        const vw = window.innerWidth || document.documentElement.clientWidth || 1200;
        const vh = window.innerHeight || document.documentElement.clientHeight || 800;

        const norm = (s) => String(s || '')
          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
          .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
          .replace(/ي/g, 'ی')
          .replace(/ك/g, 'ک')
          .replace(/ة/g, 'ه')
          .replace(/[\\u200b\\u200c\\u200d\\u200e\\u200f\\u202a-\\u202e\\ufeff]/g, '')
          .replace(/\\s+/g, ' ')
          .trim();

        const isVisible = (el) => {
          if (!el || el.nodeType !== 1) return false;
          if (el.disabled) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0 || st.pointerEvents === 'none') return false;
          const r = el.getBoundingClientRect();
          return r.width > 8 && r.height > 8 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
        };

        const isGreenish = (colorStr) => {
          const m = String(colorStr || '').match(/rgba?\\((\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)(?:\\s*,\\s*([\\d.]+))?/i);
          if (!m) return false;
          const r = Number(m[1]);
          const g = Number(m[2]);
          const b = Number(m[3]);
          const a = m[4] === undefined ? 1 : Number(m[4]);
          if (a < 0.15) return false;
          return g >= 95 && g > r + 15 && g >= b - 8;
        };

        const collectDeep = (root, out = [], seenRoots = new Set()) => {
          if (!root || seenRoots.has(root)) return out;
          seenRoots.add(root);
          let list = [];
          try {
            list = root.querySelectorAll ? root.querySelectorAll('*') : [];
          } catch {
            return out;
          }
          for (const el of list) {
            out.push(el);
            if (el.shadowRoot) {
              collectDeep(el.shadowRoot, out, seenRoots);
            }
          }
          return out;
        };

        const isExcludedBtn = (el, txt, ariaMeta) => {
          // Only check visible text and explicit aria/title labels — never outer class names
          if (/لغو|انصراف|بستن|حذف|پاک|ایموجی|استیکر|پیوست|cancel|close|delete|trash|remove|emoji|smile|attach|paperclip/.test(txt + ' ' + ariaMeta)) {
            return true;
          }
          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.getAttribute('contenteditable') === 'true') {
            return true;
          }
          return false;
        };

        const hasGreenBackground = (el) => {
          const st = window.getComputedStyle(el);
          if (isGreenish(st.backgroundColor)) return true;
          // Also check immediate child or parent pill when text sits inside a span over a green button
          const parent = el.parentElement;
          if (parent && parent !== document.body) {
            const pst = window.getComputedStyle(parent);
            const pr = parent.getBoundingClientRect();
            const er = el.getBoundingClientRect();
            if (isGreenish(pst.backgroundColor) && pr.width <= er.width + 64 && pr.height <= er.height + 40) {
              return true;
            }
          }
          return false;
        };

        const findBestSendButtonInRoot = (root, rootRect) => {
          const all = collectDeep(root).filter((el) => {
            const tag = el.tagName;
            if (!tag) return false;
            return (
              tag === 'BUTTON' ||
              tag === 'A' ||
              tag === 'DIV' ||
              tag === 'SPAN' ||
              tag === 'ION-BUTTON' ||
              tag.includes('BUTTON') ||
              el.getAttribute?.('role') === 'button'
            );
          });
          const scored = [];
          for (const el of all) {
            if (!isVisible(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 26 || r.width > 240 || r.height < 20 || r.height > 80) continue;
            const txt = norm(el.innerText || el.textContent || '');
            const ariaMeta = norm([
              el.getAttribute?.('aria-label') || '',
              el.getAttribute?.('title') || '',
              el.getAttribute?.('data-testid') || '',
            ].join(' ')).toLowerCase();
            const clsMeta = String(typeof el.className === 'string' ? el.className : '').toLowerCase();

            if (txt.length > 24) continue;
            if (isExcludedBtn(el, txt, ariaMeta)) continue;

            const isExactSendText = /^(ارسال|بفرست|send|ارسال فایل|send file)$/i.test(txt);
            const hasSendText = !isExactSendText && /ارسال|بفرست|\\bsend\\b/i.test(txt);
            const hasSendMeta = /btn-send|send-btn|sendbutton|send-button|ارسال|بفرست|\\bsend\\b/i.test(ariaMeta + ' ' + clsMeta);
            if (!isExactSendText && !hasSendText && !hasSendMeta) continue;

            // Skip wrapper containers that enclose another clickable send button
            const innerAll = collectDeep(el);
            const hasInnerSendBtn = innerAll.some((child) => {
              if (child === el || !isVisible(child)) return false;
              const isChildBtn = child.tagName === 'BUTTON' || child.tagName === 'A' || child.getAttribute?.('role') === 'button';
              if (!isChildBtn) return false;
              const cTxt = norm(child.innerText || child.textContent || '');
              return /ارسال|بفرست|send/i.test(cTxt);
            });
            if (hasInnerSendBtn) continue;

            const st = window.getComputedStyle(el);
            const greenBg = hasGreenBackground(el);
            const greenFg = isGreenish(st.color);
            const isBtnTag = el.tagName === 'BUTTON' || el.tagName === 'A' || el.tagName === 'ION-BUTTON' || el.getAttribute?.('role') === 'button';
            const isPointer = st.cursor === 'pointer';
            const inBottomHalf = rootRect ? ((r.top + r.bottom) / 2) >= (rootRect.top + rootRect.height * 0.45) : true;
            // In Shad Web ("۱ فایل انتخاب شده"), the green ارسال pill sits on the bottom-right side of the modal
            const inRightHalf = rootRect ? ((r.left + r.right) / 2) >= (rootRect.left + rootRect.width * 0.45) : false;

            let score = 0;
            if (isExactSendText) score += 150;
            else if (hasSendText) score += 45;
            if (isBtnTag) score += 65;
            if (greenBg) score += 70;
            else if (greenFg) score += 20;
            if (hasSendMeta) score += 25;
            if (isPointer) score += 20;
            if (inBottomHalf) score += 18;
            if (inRightHalf && greenBg) score += 15;
            if (el.children.length <= 2) score += 12;

            scored.push({ el, r, score, txt, greenBg, isBtnTag });
          }

          scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return (a.r.width * a.r.height) - (b.r.width * b.r.height);
          });
          return scored[0] && scored[0].score >= 70 ? scored[0] : null;
        };

        const fireClickSequence = (node) => {
          if (!node) return;
          const nr = node.getBoundingClientRect();
          const cx = nr.left + nr.width / 2;
          const cy = nr.top + nr.height / 2;
          const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
          try {
            if (typeof PointerEvent !== 'undefined') {
              node.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse' }));
            }
          } catch {}
          node.dispatchEvent(new MouseEvent('mousedown', opts));
          try {
            if (typeof PointerEvent !== 'undefined') {
              node.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse' }));
            }
          } catch {}
          node.dispatchEvent(new MouseEvent('mouseup', opts));
          try { node.focus?.(); } catch {}
          if (typeof node.click === 'function') {
            try { node.click(); } catch {}
          } else {
            node.dispatchEvent(new MouseEvent('click', opts));
          }
        };

        const candidates = [];
        const seen = new Set();
        const pushModalCandidate = (el, boost = 0) => {
          if (!el || seen.has(el) || !isVisible(el)) return;
          if (el === document.body || el === document.documentElement) return;
          const r = el.getBoundingClientRect();
          if (r.width < 180 || r.height < 110 || r.width > vw * 0.96 || r.height > vh * 0.96) return;
          const txt = norm(el.innerText || el.textContent || '');
          const isSelectedPopup = /فایل انتخاب شده|file selected|selected file/i.test(txt);
          const hasFileHint = isSelectedPopup || /\\.xlsx|\\.xls|فایل|توضیح|کپشن|پیام بنویسید|caption|file/i.test(txt);
          const hasSendHint = /ارسال|بفرست|send/i.test(txt);
          if (!isSelectedPopup && !(hasFileHint && hasSendHint)) return;
          seen.add(el);
          const z = parseInt(window.getComputedStyle(el).zIndex || '0', 10) || 0;
          candidates.push({
            el,
            r,
            txt,
            isSelectedPopup,
            z,
            boost,
            area: r.width * r.height,
          });
        };

        // Strategy A: Deep search (including Shadow DOM) from visible "فایل انتخاب شده" heading
        const deepAll = collectDeep(document);
        const headings = deepAll.filter((el) => {
          if (!isVisible(el) || el.children.length > 3) return false;
          const t = norm(el.innerText || el.textContent || '');
          return t.length >= 8 && t.length <= 48 && /فایل انتخاب شده|file selected/i.test(t);
        });
        for (const h of headings) {
          let p = h.parentElement || (h.getRootNode && h.getRootNode().host) || null;
          for (let d = 0; d < 7 && p && p !== document.body; d++) {
            const pr = p.getBoundingClientRect();
            if (pr.width >= 220 && pr.height >= 140 && pr.width <= vw * 0.92 && pr.height <= vh * 0.9) {
              pushModalCandidate(p, 240);
            }
            p = p.parentElement || (p.getRootNode && p.getRootNode().host) || null;
          }
        }

        // Strategy B: Standard popup/dialog/modal selectors
        const modalSels = [
          '[role="dialog"]',
          '.popup',
          '.modal',
          '.media-editor',
          '.popup-send-photo',
          '[class*="modal" i]',
          '[class*="popup" i]',
          '[class*="dialog" i]',
          '[class*="upload" i]',
          '[class*="attachment" i]',
        ];
        for (const sel of modalSels) {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            pushModalCandidate(el, 50);
          }
        }

        // Evaluate every candidate modal to pick the tightest one that holds the green Send button
        let bestModal = null;
        let bestBtn = null;
        let bestRank = -1;

        for (const c of candidates) {
          const btn = findBestSendButtonInRoot(c.el, c.r);
          const rank =
            (c.isSelectedPopup ? 520 : 0) +
            c.boost +
            (btn ? 320 + btn.score : 0) +
            Math.min(100, c.z) -
            Math.round((c.area / Math.max(1, vw * vh)) * 220);
          if (rank > bestRank) {
            bestRank = rank;
            bestModal = c;
            bestBtn = btn;
          }
        }

        // Strategy C: Last-resort global search for a visible exact green "ارسال" button
        if (!bestModal || !bestBtn) {
          const globalBtn = findBestSendButtonInRoot(document, null);
          if (globalBtn && globalBtn.greenBg && /^(ارسال|بفرست|send)$/i.test(globalBtn.txt)) {
            if (!bestModal) {
              let p = globalBtn.el.parentElement;
              for (let d = 0; d < 6 && p && p !== document.body; d++) {
                const pr = p.getBoundingClientRect();
                if (pr.width >= 220 && pr.height >= 140 && pr.width <= vw * 0.92 && pr.height <= vh * 0.9) {
                  bestModal = { el: p, r: pr, txt: norm(p.innerText || ''), isSelectedPopup: /فایل انتخاب شده/i.test(norm(p.innerText || '')) };
                  break;
                }
                p = p.parentElement;
              }
              if (!bestModal) {
                const pr = globalBtn.el.getBoundingClientRect();
                bestModal = { el: globalBtn.el, r: pr, txt: globalBtn.txt, isSelectedPopup: false };
              }
            }
            bestBtn = globalBtn;
          } else if (!bestModal) {
            return { found: false };
          }
        }

        const mr = bestModal.r;
        let sendCoords = null;
        if (bestBtn) {
          let targetEl = bestBtn.el;
          // If we matched a non-button green span/div inside a clickable button, promote to the clickable button
          const ancestorBtn = targetEl.closest && targetEl.closest('button, a, [role="button"], ion-button');
          if (ancestorBtn && isVisible(ancestorBtn)) {
            const ar = ancestorBtn.getBoundingClientRect();
            if (ar.width <= 240 && ar.height <= 80 && norm(ancestorBtn.innerText || ancestorBtn.textContent || '').length <= 24) {
              targetEl = ancestorBtn;
            }
          }
          const sr = targetEl.getBoundingClientRect();
          const cx = Math.max(1, Math.min(vw - 1, Math.round(sr.left + sr.width / 2)));
          const cy = Math.max(1, Math.min(vh - 1, Math.round(sr.top + sr.height / 2)));
          const topAtPoint = document.elementFromPoint(cx, cy);
          sendCoords = {
            x: cx,
            y: cy,
            text: bestBtn.txt,
            green: bestBtn.greenBg,
            tag: targetEl.tagName,
            topTag: topAtPoint ? topAtPoint.tagName : '',
            topText: topAtPoint ? norm(topAtPoint.innerText || topAtPoint.textContent || '').slice(0, 24) : '',
          };
          if (doSyntheticClick) {
            fireClickSequence(targetEl);
            if (topAtPoint && topAtPoint !== targetEl && !targetEl.contains(topAtPoint)) {
              fireClickSequence(topAtPoint);
            }
          }
        }

        const captionInput = collectDeep(bestModal.el).find((el) => {
          if (!isVisible(el)) return false;
          const isField =
            el.getAttribute?.('contenteditable') === 'true' ||
            el.tagName === 'TEXTAREA' ||
            (el.tagName === 'INPUT' && (!el.type || el.type === 'text'));
          if (!isField) return false;
          const r = el.getBoundingClientRect();
          return r.width > 70 && r.height > 16;
        });

        let captionCoords = null;
        if (captionInput) {
          const cr = captionInput.getBoundingClientRect();
          captionCoords = {
            x: Math.max(1, Math.min(vw - 1, Math.round(cr.left + cr.width / 2))),
            y: Math.max(1, Math.min(vh - 1, Math.round(cr.top + cr.height / 2))),
            tag: captionInput.tagName,
          };
        }

        return {
          found: true,
          isSelectedPopup: Boolean(bestModal.isSelectedPopup),
          modalRect: { left: Math.round(mr.left), top: Math.round(mr.top), width: Math.round(mr.width), height: Math.round(mr.height) },
          sendCoords,
          captionCoords,
          textSample: bestModal.txt.slice(0, 120),
        };
      })()
    `, true);
  } catch {
    return { found: false };
  }
}

/**
 * Attaches and sends a local file (e.g. generated .xlsx Excel report) in the currently open Shad Web chat.
 * Uses Chromium DevTools Protocol DOM.setFileInputFiles so no OS file-picker dialog interrupts automation.
 */
async function sendFileInOpenChat(webContents, filePath, caption = '', dryRun = false) {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      ok: false,
      stage: 'file_missing',
      detail: 'فایل اکسل موقت برای پیوست در شاد پیدا نشد.',
    };
  }
  const fileName = path.basename(filePath);
  if (!webContents || !webContents.debugger) {
    return {
      ok: false,
      stage: 'file_attach_unsupported',
      detail: 'ارسال خودکار فایل فقط داخل نسخه دسکتاپ (Electron) پشتیبانی می‌شود.',
    };
  }

  let attachedByUs = false;
  try {
    if (!webContents.debugger.isAttached()) {
      webContents.debugger.attach('1.3');
      attachedByUs = true;
    }

    const findBestFileInputNodeId = async () => {
      const doc = await webContents.debugger.sendCommand('DOM.getDocument', { depth: -1, pierce: true });
      const res = await webContents.debugger.sendCommand('DOM.querySelectorAll', {
        nodeId: doc.root.nodeId,
        selector: 'input[type="file"]',
      });
      const nodeIds = Array.isArray(res?.nodeIds) ? res.nodeIds : [];
      if (nodeIds.length === 0) return 0;

      let bestId = nodeIds[nodeIds.length - 1];
      let bestScore = -10;
      for (const nid of nodeIds) {
        try {
          const attrsRes = await webContents.debugger.sendCommand('DOM.getAttributes', { nodeId: nid });
          const attrs = Array.isArray(attrsRes?.attributes) ? attrsRes.attributes : [];
          let accept = '';
          let cls = '';
          for (let i = 0; i < attrs.length - 1; i += 2) {
            if (attrs[i] === 'accept') accept = String(attrs[i + 1] || '').toLowerCase();
            if (attrs[i] === 'class') cls = String(attrs[i + 1] || '').toLowerCase();
          }
          let score = 10;
          if (!accept || accept.includes('*/*') || accept.includes('xlsx') || accept.includes('application')) score += 30;
          else if (/image\/|video\/|audio\//.test(accept)) score -= 25;
          if (/file|doc|attach|upload/.test(cls)) score += 10;
          if (score >= bestScore) {
            bestScore = score;
            bestId = nid;
          }
        } catch {}
      }
      return bestId;
    };

    let inputNodeId = await findBestFileInputNodeId();
    if (!inputNodeId) {
      const attachBtn = await findAttachButton(webContents);
      if (attachBtn && attachBtn.found) {
        await performNativeClick(webContents, attachBtn.x, attachBtn.y);
        await sleep(550);
        inputNodeId = await findBestFileInputNodeId();
      }
    }

    if (!inputNodeId) {
      return {
        ok: false,
        stage: 'file_input_not_found',
        detail: `ورودی پیوست فایل در شاد وب پیدا نشد. فایل «${fileName}» را می‌توانید با دکمه «دانلود فایل اکسل» ذخیره کرده و دستی پیوست کنید.`,
      };
    }

    await webContents.debugger.sendCommand('DOM.setFileInputFiles', {
      nodeId: inputNodeId,
      files: [path.resolve(filePath)],
    });

    // Wait for upload preview dialog ("۱ فایل انتخاب شده") to finish animating
    let modal = { found: false };
    for (let attempt = 0; attempt < 15; attempt++) {
      await sleep(300);
      modal = await getUploadModalState(webContents, false);
      if (modal.found && modal.sendCoords) break;
    }

    if (dryRun) {
      return {
        ok: true,
        stage: 'dry_run',
        detail: modal.found
          ? `حالت آزمایشی: فایل اکسل «${fileName}» در پنجره ارسال شاد پیوست شد اما ارسال نشد.`
          : `حالت آزمایشی: فایل اکسل «${fileName}» به ورودی پیوست شاد تحویل داده شد.`,
      };
    }

    // Small settle delay so Shad Web finishes binding click handlers on the green "ارسال" button
    if (modal.found) {
      await sleep(280);
    }

    // Optional caption inside modal
    const cleanCaption = String(caption || '').trim();
    if (cleanCaption && modal.found && modal.captionCoords) {
      await performNativeClick(webContents, modal.captionCoords.x, modal.captionCoords.y);
      await sleep(160);
      if (electronClipboard && typeof webContents.paste === 'function') {
        let prev = null;
        try {
          prev = electronClipboard.readText();
          electronClipboard.writeText(cleanCaption);
          webContents.paste();
          await sleep(260);
        } catch {} finally {
          if (prev !== null) {
            setTimeout(() => {
              try {
                if (electronClipboard.readText() === cleanCaption) electronClipboard.writeText(prev);
              } catch {}
            }, 350);
          }
        }
      } else if (typeof webContents.insertText === 'function') {
        await webContents.insertText(cleanCaption);
        await sleep(200);
      }
      // Refresh modal coords after caption might have grown vertically
      const refreshed = await getUploadModalState(webContents, false);
      if (refreshed.found) modal = refreshed;
    }

    const waitModalClosed = async (timeoutMs) => {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        await sleep(240);
        const check = await getUploadModalState(webContents, false);
        if (!check.found) return true;
      }
      return false;
    };

    if (modal.found) {
      let closed = false;
      let lastDiag = modal;

      // Attempt 1: Trusted Chromium CDP Input.dispatchMouseEvent at exact green "ارسال" button center (CSS pixels, zoom-safe)
      if (modal.sendCoords) {
        const cdpOk = await performCdpClick(webContents, modal.sendCoords.x, modal.sendCoords.y);
        if (cdpOk) {
          closed = await waitModalClosed(1100);
        }
      }

      // Attempt 2: Native Electron BrowserView click (zoom-factor scaled) on freshly measured button coords
      if (!closed) {
        const freshModal = await getUploadModalState(webContents, false);
        if (!freshModal.found) {
          closed = true;
        } else {
          lastDiag = freshModal;
          if (freshModal.sendCoords) {
            await performNativeClick(webContents, freshModal.sendCoords.x, freshModal.sendCoords.y);
            closed = await waitModalClosed(1000);
          }
        }
      }

      // Attempt 3: Direct synthetic DOM pointer/mouse/click sequence on the green "ارسال" button
      if (!closed) {
        const retryModal = await getUploadModalState(webContents, true);
        if (!retryModal.found) {
          closed = true;
        } else {
          lastDiag = retryModal;
          closed = await waitModalClosed(1100);
        }
      }

      // Attempt 4: Focus caption box inside modal and send Enter key via CDP + sendInputEvent
      if (!closed) {
        const lastModal = await getUploadModalState(webContents, false);
        if (!lastModal.found) {
          closed = true;
        } else {
          lastDiag = lastModal;
          if (lastModal.captionCoords) {
            const cdpCap = await performCdpClick(webContents, lastModal.captionCoords.x, lastModal.captionCoords.y);
            if (!cdpCap) {
              await performNativeClick(webContents, lastModal.captionCoords.x, lastModal.captionCoords.y);
            }
            await sleep(120);
          }
          try {
            if (webContents.debugger && webContents.debugger.isAttached()) {
              await webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
                type: 'keyDown',
                windowsVirtualKeyCode: 13,
                nativeVirtualKeyCode: 13,
                key: 'Enter',
                code: 'Enter',
              });
              await webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
                type: 'keyUp',
                windowsVirtualKeyCode: 13,
                nativeVirtualKeyCode: 13,
                key: 'Enter',
                code: 'Enter',
              });
            } else if (typeof webContents.sendInputEvent === 'function') {
              webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
              webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
              webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
            }
          } catch {}
          closed = await waitModalClosed(1300);
        }
      }

      if (!closed) {
        const sc = lastDiag && lastDiag.sendCoords;
        const diagText = sc
          ? ` (دکمه: ${sc.tag} «${sc.text}» سبز=${sc.green ? 'بله' : 'خیر'} موقعیت=${sc.x},${sc.y} روی=${sc.topTag}:${sc.topText})`
          : ' (دکمه ارسال داخل پنجره شناسایی نشد)';
        return {
          ok: false,
          stage: 'file_send_not_confirmed',
          detail: `فایل «${fileName}» پیوست شد اما بسته شدن پنجره ارسال تأیید نشد${diagText}. لطفاً دستی دکمه سبز «ارسال» را بزنید.`,
        };
      }
    } else {
      const sendBtn = await findSendButton(webContents, true);
      if (sendBtn && sendBtn.found) {
        await performNativeClick(webContents, sendBtn.x, sendBtn.y);
        await sleep(350);
      } else {
        return {
          ok: false,
          stage: 'file_send_not_confirmed',
          detail: `فایل «${fileName}» پیوست شد اما پنجره ارسال یا دکمه ارسال آن پیدا نشد. لطفاً دستی دکمه ارسال را بزنید.`,
        };
      }
    }

    return {
      ok: true,
      stage: 'sent',
      detail: `فایل اکسل «${fileName}» در شاد وب پیوست و ارسال شد.`,
    };
  } catch (err) {
    return {
      ok: false,
      stage: 'file_send_error',
      detail: `خطا در ارسال فایل اکسل «${fileName}»: ${err && err.message ? err.message : 'نامشخص'}`,
    };
  } finally {
    if (attachedByUs) {
      try {
        webContents.debugger.detach();
      } catch {}
    }
  }
}

async function searchAndSendToRecipient(webContents, item, options = {}) {
  const { dryRun = false, reuseOpenGroup = false } = options;
  const isGroup = item.target_type === 'group' || Boolean(String(item.group_name || '').trim());
  const sendMode = item.send_mode || (item.file_path && !item.message ? 'excel' : item.file_path ? 'both' : 'message');

  const deliverInCurrentChat = async () => {
    const parts = [];
    if (sendMode === 'message' || sendMode === 'both') {
      const textRes = await sendTextInOpenChat(webContents, item.message, dryRun);
      if (!textRes.ok) return textRes;
      parts.push(textRes.detail);
      if (sendMode === 'both' && item.file_path && !dryRun) {
        await sleep(650);
      }
    }
    if ((sendMode === 'excel' || sendMode === 'both') && item.file_path) {
      const fileRes = await sendFileInOpenChat(
        webContents,
        item.file_path,
        sendMode === 'excel' ? (item.file_caption || '') : (item.file_caption || ''),
        dryRun
      );
      if (!fileRes.ok) {
        return {
          ...fileRes,
          detail: parts.length > 0 ? `${parts.join(' | ')} — اما ${fileRes.detail}` : fileRes.detail,
        };
      }
      parts.push(fileRes.detail);
    }
    return {
      ok: true,
      stage: dryRun ? 'dry_run' : 'sent',
      detail: parts.join(' | ') || 'ارسال انجام شد.',
    };
  };

  if (isGroup) {
    const groupQuery = cleanIdToken(item.group_name || item.chat_id || '');
    if (!groupQuery) {
      return {
        ok: false,
        stage: 'missing_group_name',
        detail: 'نام گروه شاد مشخص نشده است. ابتدا نام دقیق گروه را در بخش «ارسال در گروه شاد» وارد کنید.',
      };
    }

    // If the queue already opened this exact group and the composer is still visible, send directly
    if (reuseOpenGroup && (await hasVisibleComposer(webContents))) {
      const sendRes = await deliverInCurrentChat();
      return {
        ...sendRes,
        detail: sendRes.ok
          ? `${sendRes.detail} (گروه: ${groupQuery})`
          : sendRes.detail,
        stage: sendRes.stage || (sendRes.ok ? 'sent' : 'send_not_confirmed'),
        matchedQuery: groupQuery,
      };
    }

    const sRes = await focusAndSetSearch(webContents, groupQuery);
    if (!sRes || !sRes.found) {
      return {
        ok: false,
        stage: 'login_required',
        detail: 'کادر جستجوی پیام‌رسان شاد پیدا نشد. مطمئن شوید وارد حساب کاربری خود شده‌اید.',
      };
    }

    let hit = null;
    let lastDiag = null;
    await sleep(950);
    for (let attempt = 0; attempt < 8; attempt++) {
      const found = await findAndTriggerSearchResult(
        webContents,
        groupQuery,
        groupQuery,
        false,
        false,
        true
      );
      lastDiag = found;
      if (found && found.found) {
        hit = found;
        break;
      }
      await sleep(450);
    }

    if (!hit) {
      const diagNote =
        lastDiag && lastDiag.count > 0
          ? ` (${lastDiag.count} نتیجه پیدا شد اما نام گروه مطابقت دقیق نداشت)`
          : '';
      return {
        ok: false,
        stage: 'group_not_found',
        detail: `گروه «${groupQuery}» در نتایج جستجوی شاد پیدا نشد${diagNote}. نام دقیق گروه را بررسی کنید یا گروه را باز کرده و «ارسال در چت بازشده» را بزنید.`,
      };
    }

    await performNativeClick(webContents, hit.x, hit.y);
    await sleep(750);
    let chatOpened = await hasVisibleComposer(webContents);

    if (!chatOpened) {
      await performNativeClick(webContents, hit.tx, hit.ty);
      await sleep(350);
      chatOpened = await hasVisibleComposer(webContents);
    }

    if (!chatOpened) {
      await findAndTriggerSearchResult(webContents, groupQuery, groupQuery, false, true, true);
      await sleep(800);
      chatOpened = await hasVisibleComposer(webContents);
    }

    if (!chatOpened) {
      return {
        ok: false,
        stage: 'group_not_found',
        detail: `گروه «${groupQuery}» پیدا شد اما کادر گفتگو باز نشد. روی گروه کلیک کرده و دکمه «ارسال در چت بازشده» را بزنید.`,
      };
    }

    const sendRes = await deliverInCurrentChat();
    const labelSuffix = hit.label ? ` ← ${hit.label.replace(/\s+/g, ' ').slice(0, 35)}` : '';
    return {
      ...sendRes,
      detail: sendRes.ok
        ? `${sendRes.detail} (گروه «${groupQuery}»${labelSuffix})`
        : sendRes.detail,
      stage: sendRes.stage || (sendRes.ok ? 'sent' : 'send_not_confirmed'),
      matchedQuery: groupQuery,
    };
  }

  // Personal recipient flow (strictly by Shad ID / phone)
  const rawChatId = cleanIdToken(item.chat_id);
  const rawPhone = cleanIdToken(item.phone);
  const queries = [];

  if (rawChatId) {
    const bare = rawChatId.replace(/^@+/, '');
    if (bare) {
      queries.push({ q: bare, isId: true });
      queries.push({ q: `@${bare}`, isId: true });
    }
  } else if (rawPhone) {
    queries.push({ q: rawPhone, isId: true });
  } else if (item.emp_name && !isGenericEmployeeName(item.emp_name)) {
    queries.push({ q: cleanIdToken(item.emp_name), isId: false });
  }

  const seenQ = new Set();
  const uniqueQueries = queries.filter((entry) => {
    const key = entry.q.toLowerCase();
    if (!entry.q || seenQ.has(key)) return false;
    seenQ.add(key);
    return true;
  });

  if (uniqueQueries.length === 0) {
    return {
      ok: false,
      detail: `آیدی شاد برای «${item.emp_name}» تعریف نشده است. ابتدا در بخش «مدیریت آیدی شاد پرسنل» آیدی این کاربر را وارد کنید.`,
      stage: 'missing_id',
    };
  }

  let matchedQuery = '';
  let matchedLabel = '';
  let searchBoxFound = false;
  let lastDiag = null;
  let chatOpened = false;

  for (const entry of uniqueQueries) {
    const sRes = await focusAndSetSearch(webContents, entry.q);
    if (!sRes || !sRes.found) {
      continue;
    }
    searchBoxFound = true;

    let hit = null;
    await sleep(950);
    for (let attempt = 0; attempt < 8; attempt++) {
      const found = await findAndTriggerSearchResult(
        webContents,
        entry.q,
        item.emp_name,
        entry.isId,
        false,
        false
      );
      lastDiag = found;
      if (found && found.found) {
        hit = found;
        break;
      }
      await sleep(450);
    }

    if (!hit) {
      continue;
    }

    await performNativeClick(webContents, hit.x, hit.y);
    await sleep(750);
    chatOpened = await hasVisibleComposer(webContents);

    if (!chatOpened) {
      await performNativeClick(webContents, hit.tx, hit.ty);
      await sleep(350);
      chatOpened = await hasVisibleComposer(webContents);
    }

    if (!chatOpened) {
      await findAndTriggerSearchResult(webContents, entry.q, item.emp_name, entry.isId, true, false);
      await sleep(800);
      chatOpened = await hasVisibleComposer(webContents);
    }

    if (chatOpened) {
      matchedQuery = entry.q;
      matchedLabel = hit.label || '';
      break;
    }
  }

  if (!searchBoxFound) {
    return {
      ok: false,
      detail: 'کادر جستجوی پیام‌رسان شاد پیدا نشد. مطمئن شوید وارد حساب کاربری خود شده‌اید.',
      stage: 'login_required',
    };
  }

  if (!matchedQuery || !chatOpened) {
    const diagNote =
      lastDiag && lastDiag.count > 0
        ? ` (${lastDiag.count} نتیجه پیدا شد اما گفتگوی آن باز نشد)`
        : '';
    return {
      ok: false,
      detail: `مخاطب با آیدی «${uniqueQueries[0].q}» در نتایج جستجوی شاد پیدا یا باز نشد${diagNote}. می‌توانید روی نام مخاطب کلیک کرده و دکمه «ارسال در چت بازشده» را بزنید.`,
      stage: 'not_found',
    };
  }

  const sendRes = await deliverInCurrentChat();
  const labelSuffix = matchedLabel ? ` ← ${matchedLabel.replace(/\s+/g, ' ').slice(0, 35)}` : '';
  return {
    ...sendRes,
    detail: sendRes.ok
      ? `${sendRes.detail} (جستجو با ${matchedQuery}${labelSuffix})`
      : sendRes.detail,
    stage: sendRes.stage || (sendRes.ok ? 'sent' : 'send_not_confirmed'),
    matchedQuery,
  };
}

module.exports = {
  detectShadLoginState,
  getComposerText,
  getComposerMetrics,
  findSendButton,
  findAttachButton,
  getUploadModalState,
  waitForComposerCleared,
  sendTextInOpenChat,
  sendFileInOpenChat,
  searchAndSendToRecipient,
  findAndTriggerSearchResult,
  hasVisibleComposer,
  sleep,
};
