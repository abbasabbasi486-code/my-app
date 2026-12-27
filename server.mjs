// server.ts
import crypto from "crypto";
import { ZipArchive } from "archiver";
import ExcelJS2 from "exceljs";

// server-export-builders.ts
import ExcelJS from "exceljs";

// src/lib/jalali.ts
var JALALI_MONTH_NAMES = [
  "\u0641\u0631\u0648\u0631\u062F\u06CC\u0646",
  "\u0627\u0631\u062F\u06CC\u0628\u0647\u0634\u062A",
  "\u062E\u0631\u062F\u0627\u062F",
  "\u062A\u06CC\u0631",
  "\u0645\u0631\u062F\u0627\u062F",
  "\u0634\u0647\u0631\u06CC\u0648\u0631",
  "\u0645\u0647\u0631",
  "\u0622\u0628\u0627\u0646",
  "\u0622\u0630\u0631",
  "\u062F\u06CC",
  "\u0628\u0647\u0645\u0646",
  "\u0627\u0633\u0641\u0646\u062F"
];
var PERSIAN_WEEKDAYS = [
  "\u0634\u0646\u0628\u0647",
  "\u06CC\u06A9\u0634\u0646\u0628\u0647",
  "\u062F\u0648\u0634\u0646\u0628\u0647",
  "\u0633\u0647\u200C\u0634\u0646\u0628\u0647",
  "\u0686\u0647\u0627\u0631\u0634\u0646\u0628\u0647",
  "\u067E\u0646\u062C\u200C\u0634\u0646\u0628\u0647",
  "\u062C\u0645\u0639\u0647"
];
var pad2 = (n) => String(n).padStart(2, "0");
function toPersianDigits(input) {
  const map = ["\u06F0", "\u06F1", "\u06F2", "\u06F3", "\u06F4", "\u06F5", "\u06F6", "\u06F7", "\u06F8", "\u06F9"];
  return String(input).replace(/\d/g, (d) => map[Number(d)]);
}
function toEnglishDigits(input) {
  return String(input).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}
function gregorianToJalaliParts(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = days < 186 ? 1 + days % 31 : 1 + (days - 186) % 30;
  return { jy, jm, jd };
}
function jalaliToGregorianParts(jy, jm, jd) {
  const jyAdj = jy + 1595;
  let days = -355668 + 365 * jyAdj + Math.floor(jyAdj / 33) * 8 + Math.floor((jyAdj % 33 + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const isLeap = gy % 4 === 0 && gy % 100 !== 0 || gy % 400 === 0;
  const salA = [0, 31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > salA[gm]; gm++) {
    gd -= salA[gm];
  }
  return { gy, gm, gd };
}
function gregorianToJalali(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "-";
  const [gy, gm, gd] = isoDate.split("-").map(Number);
  const { jy, jm, jd } = gregorianToJalaliParts(gy, gm, gd);
  return `${String(jy).padStart(4, "0")}/${pad2(jm)}/${pad2(jd)}`;
}
function jalaliToGregorian(jalaliStr) {
  const clean = toEnglishDigits(jalaliStr).replace(/-/g, "/").trim();
  const match = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) {
    throw new Error("\u0641\u0631\u0645\u062A \u062A\u0627\u0631\u06CC\u062E \u0634\u0645\u0633\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);
  if (!isValidJalali(jy, jm, jd)) {
    throw new Error("\u062A\u0627\u0631\u06CC\u062E \u0634\u0645\u0633\u06CC \u0648\u0627\u0631\u062F \u0634\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const { gy, gm, gd } = jalaliToGregorianParts(jy, jm, jd);
  return `${String(gy).padStart(4, "0")}-${pad2(gm)}-${pad2(gd)}`;
}
function isJalaliLeapYear(jy) {
  const { gy, gm, gd } = jalaliToGregorianParts(jy, 12, 30);
  const back = gregorianToJalaliParts(gy, gm, gd);
  return back.jy === jy && back.jm === 12 && back.jd === 30;
}
function getJalaliMonthDays(jy, jm) {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  if (jm === 12) return isJalaliLeapYear(jy) ? 30 : 29;
  return 0;
}
function isValidJalali(jy, jm, jd) {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return false;
  if (jy < 1300 || jy > 1500) return false;
  if (jm < 1 || jm > 12) return false;
  const maxDays = getJalaliMonthDays(jy, jm);
  return jd >= 1 && jd <= maxDays;
}
function getPersianWeekdayIndex(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (utcDay + 1) % 7;
}
function getPersianWeekdayName(isoDate) {
  return PERSIAN_WEEKDAYS[getPersianWeekdayIndex(isoDate)];
}
function formatJalaliShort(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "-";
  const [gy, gm, gd] = isoDate.split("-").map(Number);
  const { jm, jd } = gregorianToJalaliParts(gy, gm, gd);
  return `${jd} ${JALALI_MONTH_NAMES[jm - 1]}`;
}
function addDaysIso(isoDate, delta) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}
function diffDaysIso(fromIso, toIso) {
  const [y1, m1, d1] = fromIso.split("-").map(Number);
  const [y2, m2, d2] = toIso.split("-").map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / 864e5);
}
function getLocalTodayIso(now = /* @__PURE__ */ new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}
function getJalaliMonthRangeIso(jy, jm) {
  const days = getJalaliMonthDays(jy, jm);
  return {
    from: jalaliToGregorian(`${jy}/${pad2(jm)}/01`),
    to: jalaliToGregorian(`${jy}/${pad2(jm)}/${pad2(days)}`)
  };
}

// src/lib/office-requests.ts
var OFFICE_REQUEST_STATUS_LABELS = {
  pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC",
  approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F\u0647",
  fulfilled: "\u0627\u0646\u062C\u0627\u0645 / \u062A\u062D\u0648\u06CC\u0644 \u0634\u062F\u0647",
  rejected: "\u0631\u062F \u0634\u062F\u0647",
  cancelled: "\u0644\u063A\u0648 \u0634\u062F\u0647"
};
var VEHICLE_KIND_OPTIONS = [
  "\u062E\u0648\u062F\u0631\u0648\u06CC \u0627\u062F\u0627\u0631\u06CC",
  "\u062E\u0648\u062F\u0631\u0648\u06CC \u0627\u062F\u0627\u0631\u06CC (\u0633\u0648\u0627\u0631\u06CC)",
  "\u0645\u06CC\u0646\u06CC\u200C\u0628\u0648\u0633",
  "\u0627\u062A\u0648\u0628\u0648\u0633",
  "\u062E\u0648\u062F\u0631\u0648\u06CC \u0627\u0645\u062F\u0627\u062F / \u0648\u06CC\u0698\u0647"
];
var SPECIALIST_VEHICLE_TYPE_OPTIONS = [
  ...VEHICLE_KIND_OPTIONS,
  "\u062E\u0648\u062F\u0631\u0648\u06CC \u0634\u062E\u0635\u06CC",
  "\u0633\u0645\u0646\u062F",
  "\u0633\u0645\u0646\u062F LX",
  "\u067E\u0698\u0648 \u06F4\u06F0\u06F5",
  "\u067E\u0698\u0648 \u067E\u0627\u0631\u0633",
  "\u067E\u0698\u0648 \u06F2\u06F0\u06F7",
  "\u062F\u0646\u0627",
  "\u062F\u0646\u0627 \u067E\u0644\u0627\u0633",
  "\u0634\u0627\u0647\u06CC\u0646",
  "\u0633\u0627\u06CC\u0646\u0627",
  "\u06A9\u0648\u06CC\u06CC\u06A9",
  "\u062A\u06CC\u0628\u0627",
  "\u0631\u0646\u0648 \u0633\u0627\u0646\u062F\u0631\u0648",
  "\u0631\u0646\u0648 \u062A\u0646\u062F\u0631 \u06F9\u06F0",
  "\u0631\u0646\u0648 \u0645\u06AF\u0627\u0646",
  "\u0647\u06CC\u0648\u0646\u062F\u0627\u06CC \u0627\u0644\u0646\u062A\u0631\u0627",
  "\u062C\u06A9 S5",
  "\u0627\u0645\u200C\u0648\u06CC\u200C\u0627\u0645 \u06F3\u06F1\u06F5",
  "\u0648\u0627\u0646\u062A \u0646\u06CC\u0633\u0627\u0646",
  "\u0648\u0627\u0646\u062A \u0622\u0631\u06CC\u0633\u0627\u0646"
];
var DEFAULT_MEETING_HALL = "\u0633\u0627\u0644\u0646 \u0627\u062C\u062A\u0645\u0627\u0639\u0627\u062A \u0627\u062F\u0627\u0631\u0647";
function formatOfficeRequestStatus(status) {
  return OFFICE_REQUEST_STATUS_LABELS[status] || status;
}
function getRoutingListForCategory(routing, category) {
  if (!routing) return [];
  if (category === "supply") return Array.isArray(routing.supply_handler_user_ids) ? routing.supply_handler_user_ids : [];
  if (category === "meal") return Array.isArray(routing.meal_handler_user_ids) ? routing.meal_handler_user_ids : [];
  if (category === "meeting") return Array.isArray(routing.meeting_handler_user_ids) ? routing.meeting_handler_user_ids : [];
  if (category === "vehicle") return Array.isArray(routing.vehicle_handler_user_ids) ? routing.vehicle_handler_user_ids : [];
  return [];
}
function canUserManageOfficeCategory(user, category, routing) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role === "employee") return false;
  const routedIds = getRoutingListForCategory(routing, category);
  if (routedIds.length > 0) {
    return typeof user.id === "number" && routedIds.includes(user.id);
  }
  if (category === "supply") return Boolean(user.permissions?.manage_supplies);
  if (category === "meal") return Boolean(user.permissions?.manage_meals);
  if (category === "meeting") return Boolean(user.permissions?.manage_meetings);
  if (category === "vehicle") return Boolean(user.permissions?.manage_vehicles);
  return false;
}
function officeRequestStatusLabel(req) {
  if (req.status === "pending" && req.approval_stage === "deputy") return "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646";
  return formatOfficeRequestStatus(req.status);
}
function formatOfficeRequestDetails(r) {
  if (r.category === "supply") {
    return (r.items || []).map((it) => `${it.name}: ${it.quantity} ${it.unit}`).join(" | ") || "\u2014";
  }
  if (r.category === "meal") {
    return `${r.meal_type || "\u0646\u0627\u0647\u0627\u0631"} \u2014 ${r.meal_count || 1} \u067E\u0631\u0633`;
  }
  if (r.category === "vehicle") {
    const route = `${r.vehicle_origin || "\u0645\u062D\u0644 \u0627\u062F\u0627\u0631\u0647"} \u0628\u0647 ${r.vehicle_destination || "\u2014"}`;
    const times = r.vehicle_depart_time ? `\u0633\u0627\u0639\u062A ${r.vehicle_depart_time}${r.vehicle_return_time ? ` \u062A\u0627 ${r.vehicle_return_time}` : ""}` : "";
    const platePart = r.vehicle_plate ? ` | \u067E\u0644\u0627\u06A9: ${r.vehicle_plate}` : "";
    const driverPart = r.vehicle_driver ? ` | \u0631\u0627\u0646\u0646\u062F\u0647: ${r.vehicle_driver}` : "";
    const kindLabel = r.assigned_vehicle_type || r.vehicle_kind || "\u062E\u0648\u062F\u0631\u0648\u06CC \u0627\u062F\u0627\u0631\u06CC";
    return `\u0646\u0648\u0639: ${kindLabel}${platePart}${driverPart} | \u0645\u0633\u06CC\u0631: ${route}${times ? ` | ${times}` : ""} | \u0645\u0633\u0627\u0641\u0631\u0627\u0646: ${r.passenger_count || 1} \u0646\u0641\u0631`;
  }
  return `${r.meeting_title || "\u2014"} (${r.meeting_hall || DEFAULT_MEETING_HALL} \u2014 ${r.meeting_time_from || ""} \u062A\u0627 ${r.meeting_time_to || ""} \u2014 ${r.attendee_count || 0} \u0646\u0641\u0631)`;
}
function canUserHandleOfficeRequest(user, request, routing) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role === "employee") return false;
  if (request.assigned_handler_user_id) {
    return typeof user.id === "number" && request.assigned_handler_user_id === user.id;
  }
  return canUserManageOfficeCategory(user, request.category, routing);
}
function filterOfficeRequestsForUser(user, requests, routing, options) {
  if (!user) return [];
  if (options?.personalOnly) {
    return user.emp_id ? requests.filter((r) => r.emp_id === user.emp_id) : [];
  }
  if (user.role === "admin") return requests;
  if (user.role === "employee") {
    return user.emp_id ? requests.filter((r) => r.emp_id === user.emp_id) : [];
  }
  const deputyIds = Array.isArray(routing?.deputy_approver_user_ids) ? routing.deputy_approver_user_ids : [];
  return requests.filter((r) => {
    if (r.status === "pending" && r.approval_stage === "deputy") {
      if (deputyIds.length > 0) return user.id !== void 0 && deputyIds.includes(user.id);
      return user.id !== void 0 && Boolean(user.permissions?.approve_requests);
    }
    if (canUserHandleOfficeRequest(user, r, routing)) return true;
    if (typeof user.id === "number" && r.referred_from_user_id === user.id) return true;
    if (typeof user.id === "number" && r.deputy_approved_by_user_id === user.id) return true;
    return false;
  });
}
function hasMeetingHallConflict(requests, candidate) {
  const normHall = candidate.meeting_hall.trim().toLowerCase();
  for (const r of requests) {
    if (r.category !== "meeting") continue;
    if (candidate.exclude_id && r.id === candidate.exclude_id) continue;
    if (r.status === "cancelled" || r.status === "rejected") continue;
    if (r.target_date !== candidate.target_date) continue;
    const rHall = (r.meeting_hall || DEFAULT_MEETING_HALL).trim().toLowerCase();
    if (rHall !== normHall) continue;
    if (!r.meeting_time_from || !r.meeting_time_to) continue;
    const overlaps = r.meeting_time_from < candidate.meeting_time_to && candidate.meeting_time_from < r.meeting_time_to;
    if (overlaps) return r;
  }
  return null;
}
function validateOfficeRequestInput(input) {
  const category = input.category;
  if (category !== "supply" && category !== "meal" && category !== "meeting" && category !== "vehicle") {
    return { ok: false, error: "\u0646\u0648\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." };
  }
  const target_date = typeof input.target_date === "string" ? input.target_date.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target_date)) {
    return { ok: false, error: "\u062A\u0627\u0631\u06CC\u062E \u0645\u0648\u0631\u062F \u0646\u06CC\u0627\u0632 \u0628\u0627\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F." };
  }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 400) : "";
  if (category === "supply") {
    const rawItems = Array.isArray(input.items) ? input.items : [];
    const items = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw;
      const name = typeof r.name === "string" ? r.name.trim().slice(0, 80) : "";
      const unit = typeof r.unit === "string" && r.unit.trim() ? r.unit.trim().slice(0, 20) : "\u0639\u062F\u062F";
      const qty = Number(r.quantity);
      if (!name) continue;
      if (!Number.isFinite(qty) || qty <= 0 || qty > 1e4) {
        return { ok: false, error: `\u062A\u0639\u062F\u0627\u062F \u0642\u0644\u0645 \xAB${name}\xBB \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F.` };
      }
      items.push({ name, quantity: Math.round(qty * 10) / 10, unit });
    }
    if (items.length === 0) {
      return { ok: false, error: "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0642\u0644\u0645 \u0645\u0635\u0631\u0641\u06CC \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." };
    }
    return {
      ok: true,
      data: { category, target_date, items, note }
    };
  }
  if (category === "meal") {
    const meal_type = typeof input.meal_type === "string" && input.meal_type.trim() ? input.meal_type.trim().slice(0, 60) : "\u0646\u0627\u0647\u0627\u0631";
    const rawCount = Number(input.meal_count ?? 1);
    if (!Number.isFinite(rawCount) || !Number.isInteger(rawCount) || rawCount < 1 || rawCount > 50) {
      return { ok: false, error: "\u062A\u0639\u062F\u0627\u062F \u067E\u0631\u0633 \u063A\u0630\u0627 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0635\u062D\u06CC\u062D \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F5\u06F0 \u0628\u0627\u0634\u062F." };
    }
    return {
      ok: true,
      data: {
        category,
        target_date,
        items: [],
        meal_type,
        meal_count: rawCount,
        note
      }
    };
  }
  if (category === "vehicle") {
    const clockReV = /^([01]\d|2[0-3]):[0-5]\d$/;
    const vehicle_kind = typeof input.vehicle_kind === "string" && input.vehicle_kind.trim() ? input.vehicle_kind.trim().slice(0, 60) : "\u062E\u0648\u062F\u0631\u0648\u06CC \u0627\u062F\u0627\u0631\u06CC";
    const vehicle_origin = typeof input.vehicle_origin === "string" && input.vehicle_origin.trim() ? input.vehicle_origin.trim().slice(0, 120) : "\u0645\u062D\u0644 \u0627\u062F\u0627\u0631\u0647";
    const vehicle_destination = typeof input.vehicle_destination === "string" ? input.vehicle_destination.trim().slice(0, 150) : "";
    if (!vehicle_destination) {
      return { ok: false, error: "\u0645\u0642\u0635\u062F \u062D\u0631\u06A9\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." };
    }
    const vehicle_depart_time = typeof input.vehicle_depart_time === "string" ? input.vehicle_depart_time.trim() : "";
    const vehicle_return_time = typeof input.vehicle_return_time === "string" ? input.vehicle_return_time.trim() : "";
    if (vehicle_depart_time && !clockReV.test(vehicle_depart_time)) {
      return { ok: false, error: "\u0633\u0627\u0639\u062A \u062D\u0631\u06A9\u062A \u0628\u0627\u06CC\u062F \u0628\u0647\u200C\u0635\u0648\u0631\u062A HH:MM \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F." };
    }
    if (vehicle_return_time && !clockReV.test(vehicle_return_time)) {
      return { ok: false, error: "\u0633\u0627\u0639\u062A \u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0627\u06CC\u062F \u0628\u0647\u200C\u0635\u0648\u0631\u062A HH:MM \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F." };
    }
    if (vehicle_depart_time && vehicle_return_time && vehicle_return_time <= vehicle_depart_time) {
      return { ok: false, error: "\u0633\u0627\u0639\u062A \u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0627\u06CC\u062F \u0628\u0639\u062F \u0627\u0632 \u0633\u0627\u0639\u062A \u062D\u0631\u06A9\u062A \u0628\u0627\u0634\u062F." };
    }
    const passengerRaw = Number(input.passenger_count ?? 1);
    if (!Number.isInteger(passengerRaw) || passengerRaw < 1 || passengerRaw > 60) {
      return { ok: false, error: "\u062A\u0639\u062F\u0627\u062F \u0645\u0633\u0627\u0641\u0631\u0627\u0646 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0635\u062D\u06CC\u062D \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F6\u06F0 \u0628\u0627\u0634\u062F." };
    }
    return {
      ok: true,
      data: {
        category,
        target_date,
        items: [],
        vehicle_kind,
        vehicle_origin,
        vehicle_destination,
        ...vehicle_depart_time ? { vehicle_depart_time } : {},
        ...vehicle_return_time ? { vehicle_return_time } : {},
        passenger_count: passengerRaw,
        note
      }
    };
  }
  const meeting_title = typeof input.meeting_title === "string" ? input.meeting_title.trim().slice(0, 120) : "";
  if (!meeting_title) {
    return { ok: false, error: "\u0644\u0637\u0641\u0627\u064B \u0639\u0646\u0648\u0627\u0646 \u06CC\u0627 \u0645\u0648\u0636\u0648\u0639 \u062C\u0644\u0633\u0647 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." };
  }
  const meeting_hall = typeof input.meeting_hall === "string" && input.meeting_hall.trim() ? input.meeting_hall.trim().slice(0, 80) : DEFAULT_MEETING_HALL;
  const clockRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  const meeting_time_from = typeof input.meeting_time_from === "string" ? input.meeting_time_from.trim() : "";
  const meeting_time_to = typeof input.meeting_time_to === "string" ? input.meeting_time_to.trim() : "";
  if (!clockRe.test(meeting_time_from) || !clockRe.test(meeting_time_to)) {
    return { ok: false, error: "\u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 \u0648 \u067E\u0627\u06CC\u0627\u0646 \u062C\u0644\u0633\u0647 \u0628\u0627\u06CC\u062F \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0645\u0639\u062A\u0628\u0631 (HH:MM) \u0648\u0627\u0631\u062F \u0634\u0648\u062F." };
  }
  if (meeting_time_to <= meeting_time_from) {
    return { ok: false, error: "\u0633\u0627\u0639\u062A \u067E\u0627\u06CC\u0627\u0646 \u062C\u0644\u0633\u0647 \u0628\u0627\u06CC\u062F \u0628\u0639\u062F \u0627\u0632 \u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 \u0628\u0627\u0634\u062F." };
  }
  const rawAttendees = Number(input.attendee_count ?? 1);
  if (!Number.isFinite(rawAttendees) || !Number.isInteger(rawAttendees) || rawAttendees < 1 || rawAttendees > 1e3) {
    return { ok: false, error: "\u062A\u0639\u062F\u0627\u062F \u0634\u0631\u06A9\u062A\u200C\u06A9\u0646\u0646\u062F\u06AF\u0627\u0646 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0635\u062D\u06CC\u062D \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F1\u06F0\u06F0\u06F0 \u0628\u0627\u0634\u062F." };
  }
  const meeting_services = Array.isArray(input.meeting_services) ? Array.from(
    new Set(
      input.meeting_services.map((s) => typeof s === "string" ? s.trim().slice(0, 60) : "").filter(Boolean)
    )
  ) : [];
  return {
    ok: true,
    data: {
      category,
      target_date,
      items: [],
      meeting_title,
      meeting_hall,
      meeting_time_from,
      meeting_time_to,
      attendee_count: rawAttendees,
      meeting_services,
      note
    }
  };
}
function computeOfficeRequestStats(requests, todayIso) {
  let supplyPending = 0;
  let mealPending = 0;
  let meetingPending = 0;
  let vehiclePending = 0;
  let todayMealCount = 0;
  let todayMealRequests = 0;
  let todayMeetingCount = 0;
  for (const r of requests) {
    if (r.status === "pending") {
      if (r.category === "supply") supplyPending += 1;
      else if (r.category === "meal") mealPending += 1;
      else if (r.category === "meeting") meetingPending += 1;
      else if (r.category === "vehicle") vehiclePending += 1;
    }
    if (r.category === "meal" && r.target_date === todayIso && (r.status === "pending" || r.status === "approved" || r.status === "fulfilled")) {
      todayMealCount += Number(r.meal_count) || 1;
      todayMealRequests += 1;
    }
    if (r.category === "meeting" && r.target_date === todayIso && (r.status === "pending" || r.status === "approved" || r.status === "fulfilled")) {
      todayMeetingCount += 1;
    }
  }
  return {
    supplyPending,
    mealPending,
    meetingPending,
    vehiclePending,
    todayMealCount,
    todayMealRequests,
    todayMeetingCount,
    totalPending: supplyPending + mealPending + meetingPending + vehiclePending
  };
}

// server-export-builders.ts
var OFFICE_CATEGORY_LABELS = {
  supply: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0642\u0644\u0627\u0645 \u0645\u0635\u0631\u0641\u06CC",
  meal: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u063A\u0630\u0627\u06CC \u0646\u0627\u0647\u0627\u0631",
  meeting: "\u0631\u0632\u0631\u0648 \u062C\u0644\u0633\u0647 \u062F\u0631 \u0633\u0627\u0644\u0646 \u0627\u062C\u062A\u0645\u0627\u0639\u0627\u062A",
  vehicle: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647"
};
var OFFICE_STATUS_LABELS = {
  pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC",
  approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F\u0647",
  fulfilled: "\u062A\u062D\u0648\u06CC\u0644 / \u0627\u062C\u0631\u0627 \u0634\u062F\u0647",
  rejected: "\u0631\u062F \u0634\u062F\u0647",
  cancelled: "\u0644\u063A\u0648 \u0634\u062F\u0647"
};
var LEAVE_STATUS_LABELS = {
  pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC",
  approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F\u0647",
  rejected: "\u0631\u062F \u0634\u062F\u0647",
  cancelled: "\u0644\u063A\u0648 \u0634\u062F\u0647"
};
var MINUTE_STATUS_LABELS = {
  draft: "\u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633",
  pending_signatures: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0645\u0636\u0627\u06CC \u0627\u0639\u0636\u0627",
  approved: "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0645\u0636\u0627 \u0634\u062F\u0647",
  rejected: "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u0635\u0644\u0627\u062D (\u0631\u062F \u0634\u062F\u0647)"
};
var MINUTE_ACTION_STATUS_LABELS = {
  open: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0642\u062F\u0627\u0645",
  in_progress: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062C\u0627\u0645",
  done: "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F\u0647"
};
function formatDateTimeFa(iso) {
  if (!iso) return "\u2014";
  try {
    let d;
    if (iso.endsWith("Z") || iso.includes("T")) {
      d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
    } else {
      d = new Date(iso.replace(" ", "T"));
      if (Number.isNaN(d.getTime())) return iso;
    }
    const pad = (n) => String(n).padStart(2, "0");
    const isoDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return `${toPersianDigits(gregorianToJalali(isoDate))} \u0633\u0627\u0639\u062A ${toPersianDigits(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}`;
  } catch {
    return iso;
  }
}
function formatJalaliDateFa(iso) {
  if (!iso) return "\u2014";
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? toPersianDigits(gregorianToJalali(iso)) : iso;
}
function escapeHtml(v) {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function safeImgSrc(dataUrl) {
  if (typeof dataUrl !== "string") return "";
  if (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return dataUrl;
  return dataUrl.startsWith("data:image/svg+xml;utf8,") ? dataUrl : "";
}
function buildMinuteHtmlDoc(m, companyName) {
  const memberRows = m.members.map((mb, idx) => {
    const sigSrc = safeImgSrc(mb.signature_data_url);
    const sigBlock = sigSrc ? `<img src="${sigSrc}" alt="\u0627\u0645\u0636\u0627" style="max-height:52px;max-width:130px;object-fit:contain;display:block;margin:4px auto;" />` : mb.status === "approved" ? `<div style="font-family:'Segoe Script','Mistral',cursive;color:#1d4ed8;font-size:15px;padding:6px 0;">${escapeHtml(mb.name)}</div>` : `<div style="color:#94a3b8;font-size:11px;padding:10px 0;">\u0645\u0646\u062A\u0638\u0631 \u0627\u0645\u0636\u0627</div>`;
    return `<tr>
        <td style="text-align:center;">${toPersianDigits(idx + 1)}</td>
        <td>${escapeHtml(mb.name)}</td>
        <td>${escapeHtml(mb.role_title || "\u2014")}</td>
        <td style="text-align:center;">${mb.status === "approved" ? "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0645\u0636\u0627" : mb.status === "rejected" ? "\u0631\u062F / \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u0635\u0644\u0627\u062D" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631"}</td>
        <td style="text-align:center;">${sigBlock}</td>
        <td style="text-align:center;font-size:10px;">${mb.signed_at ? formatDateTimeFa(mb.signed_at) : "\u2014"}${mb.comment ? `<br/><span style="color:#475569;">${escapeHtml(mb.comment)}</span>` : ""}</td>
      </tr>`;
  }).join("");
  const actionRows = m.action_items.length > 0 ? m.action_items.map(
    (a, idx) => `<tr>
          <td style="text-align:center;">${toPersianDigits(idx + 1)}</td>
          <td>${escapeHtml(a.title)}${a.note ? `<br/><small style="color:#475569;">${escapeHtml(a.note)}</small>` : ""}</td>
          <td style="text-align:center;">${escapeHtml(a.assignee_name || "\u2014")}</td>
          <td style="text-align:center;">${a.due_date ? formatJalaliDateFa(a.due_date) : "\u2014"}</td>
          <td style="text-align:center;">${MINUTE_ACTION_STATUS_LABELS[a.status] || a.status}</td>
        </tr>`
  ).join("") : `<tr><td colspan="5" style="text-align:center;color:#64748b;">\u0645\u0648\u0631\u062F\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A</td></tr>`;
  const photosHtml = m.photos.length > 0 ? `<h3 style="margin-top:18px;">\u062A\u0635\u0627\u0648\u06CC\u0631 \u0648 \u0639\u06A9\u0633\u200C\u0647\u0627\u06CC \u062C\u0644\u0633\u0647 (${toPersianDigits(m.photos.length)})</h3>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">${m.photos.map((p) => {
    const src = safeImgSrc(p.data_url);
    return src ? `<div style="width:31%;border:1px solid #cbd5e1;border-radius:6px;padding:4px;break-inside:avoid;"><img src="${src}" style="width:100%;max-height:150px;object-fit:cover;" alt="${escapeHtml(p.name)}"/></div>` : "";
  }).join("")}</div>` : "";
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 ${escapeHtml(m.doc_number)} - ${escapeHtml(m.title)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: 'Vazirmatn', 'Tahoma', sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 16px; font-size: 12px; line-height: 1.65; }
  .frame { border: 2px solid #1e293b; border-radius: 10px; padding: 16px; max-width: 820px; margin: 0 auto; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; }
  th { background: #f1f5f9; font-weight: 700; }
  h2, h3 { margin: 0; }
  h3 { font-size: 13px; margin-top: 14px; color: #1e3a8a; }
  pre { font-family: inherit; white-space: pre-wrap; margin: 4px 0 0; font-size: 12px; }
</style>
</head>
<body>
<div class="frame">
  <div style="display:flex;justify-content:space-between;border-bottom:2px solid #1e293b;padding-bottom:8px;gap:12px;">
    <div>
      <div style="font-size:11px;color:#475569;">${escapeHtml(companyName || "\u0633\u0627\u0632\u0645\u0627\u0646")}</div>
      <h2 style="font-size:17px;margin-top:4px;">\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u2014 ${escapeHtml(m.title)}</h2>
    </div>
    <div style="font-size:11px;text-align:left;">
      <div>\u0634\u0645\u0627\u0631\u0647: <b>${escapeHtml(m.doc_number)}</b></div>
      <div>\u0648\u0636\u0639\u06CC\u062A: <b>${MINUTE_STATUS_LABELS[m.status] || m.status}</b></div>
    </div>
  </div>
  <table>
    <tr><th>\u062A\u0627\u0631\u06CC\u062E \u062C\u0644\u0633\u0647</th><th>\u0633\u0627\u0639\u062A</th><th>\u0645\u062D\u0644 \u0628\u0631\u06AF\u0632\u0627\u0631\u06CC</th><th>\u062A\u0647\u06CC\u0647\u200C\u06A9\u0646\u0646\u062F\u0647</th></tr>
    <tr><td style="text-align:center;">${formatJalaliDateFa(m.meeting_date)}</td><td style="text-align:center;">${toPersianDigits(m.meeting_time || "\u2014")}</td><td>${escapeHtml(m.location || "\u2014")}</td><td>${escapeHtml(m.created_by_name)}</td></tr>
  </table>
  ${m.agenda ? `<h3>\u062F\u0633\u062A\u0648\u0631 \u062C\u0644\u0633\u0647 / \u0645\u062D\u0648\u0631\u0647\u0627</h3><pre>${escapeHtml(m.agenda)}</pre>` : ""}
  <h3>\u062E\u0644\u0627\u0635\u0647 \u0645\u0628\u0627\u062D\u062B \u0648 \u0645\u0635\u0648\u0628\u0627\u062A</h3>
  <div style="border:1px solid #cbd5e1;border-radius:6px;padding:8px;min-height:50px;"><pre>${escapeHtml(m.summary || "\u2014")}</pre></div>
  <h3>\u062C\u062F\u0648\u0644 \u06AF\u0632\u0627\u0631\u0634 \u0627\u0642\u062F\u0627\u0645\u0627\u062A \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u200C\u0647\u0627</h3>
  <table>
    <thead><tr><th>\u0631\u062F\u06CC\u0641</th><th>\u0634\u0631\u062D \u0627\u0642\u062F\u0627\u0645</th><th>\u0645\u0633\u0626\u0648\u0644 \u0627\u0642\u062F\u0627\u0645</th><th>\u0645\u0647\u0644\u062A \u0627\u0646\u062C\u0627\u0645</th><th>\u0648\u0636\u0639\u06CC\u062A</th></tr></thead>
    <tbody>${actionRows}</tbody>
  </table>
  <h3>\u0627\u0639\u0636\u0627\u060C \u0633\u0645\u062A\u200C\u0647\u0627 \u0648 \u0627\u0645\u0636\u0627\u0647\u0627</h3>
  <table>
    <thead><tr><th>\u0631\u062F\u06CC\u0641</th><th>\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC</th><th>\u0633\u0645\u062A</th><th>\u0648\u0636\u0639\u06CC\u062A \u062A\u0623\u06CC\u06CC\u062F</th><th>\u0627\u0645\u0636\u0627</th><th>\u062A\u0627\u0631\u06CC\u062E \u0627\u0645\u0636\u0627 / \u06CC\u0627\u062F\u062F\u0627\u0634\u062A</th></tr></thead>
    <tbody>${memberRows}</tbody>
  </table>
  ${photosHtml}
  <div style="margin-top:12px;font-size:10px;color:#64748b;">\u062A\u0647\u06CC\u0647\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 ST-Face 130 \u2014 \u062A\u0627\u0631\u06CC\u062E \u062A\u0648\u0644\u06CC\u062F \u0641\u0627\u06CC\u0644: ${formatDateTimeFa((/* @__PURE__ */ new Date()).toISOString())}</div>
</div>
</body>
</html>`;
}
function applyA4WorkbookBase(_wb) {
}
function styleSheetHeaderAndPrint(ws, colWidths, landscape = true) {
  ws.views = [{ state: "frozen", ySplit: 5, rightToLeft: true }];
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w || 14;
  });
  ws.pageSetup = {
    paperSize: 9,
    // A4
    orientation: landscape ? "landscape" : "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: landscape ? 0 : 1,
    margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
  };
}
var THIN_BORDER = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } }
};
function buildListTitleRows(ws, colCount, title, companyName) {
  ws.mergeCells(1, 1, 1, colCount);
  const r1 = ws.getRow(1);
  r1.getCell(1).value = `${companyName ? companyName + " \u2014 " : ""}${title}`;
  r1.height = 28;
  r1.getCell(1).font = { name: "Vazirmatn", size: 14, bold: true, color: { argb: "FF1E3A8A" } };
  r1.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
  ws.mergeCells(2, 1, 2, colCount);
  const r2 = ws.getRow(2);
  r2.getCell(1).value = `\u062A\u0627\u0631\u06CC\u062E \u062A\u0647\u06CC\u0647 \u0641\u0627\u06CC\u0644: ${formatDateTimeFa((/* @__PURE__ */ new Date()).toISOString())} \u2014 \u0633\u0646\u062F \u0631\u0633\u0645\u06CC \u062E\u0631\u0648\u062C\u06CC \u0633\u0627\u0645\u0627\u0646\u0647`;
  r2.height = 20;
  r2.getCell(1).font = { name: "Vazirmatn", size: 10, color: { argb: "FF475569" } };
  r2.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
  const headerRow = ws.getRow(5);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: "Vazirmatn", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = THIN_BORDER;
  });
}
function styleDataRows(ws, startRow, colCount) {
  for (let r = startRow; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    row.height = 30;
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      cell.font = { name: "Vazirmatn", size: 10 };
      cell.alignment = { horizontal: c === 1 || c === colCount ? "center" : "right", vertical: "middle", wrapText: true };
      cell.border = THIN_BORDER;
    }
    if (r % 2 === 1) {
      for (let c = 1; c <= colCount; c++) {
        ws.getRow(r).getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      }
    }
  }
}
async function buildOfficeRequestsListWorkbook(rows, companyName) {
  const wb = new ExcelJS.Workbook();
  applyA4WorkbookBase(wb);
  const ws = wb.addWorksheet("\u06AF\u0632\u0627\u0631\u0634 \u0631\u0633\u0645\u06CC \u062E\u062F\u0645\u0627\u062A \u062F\u0627\u062E\u0644\u06CC");
  ws.getRow(1).values = [];
  buildListTitleRows(ws, 14, "\u06AF\u0632\u0627\u0631\u0634 \u0631\u0633\u0645\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0627\u0642\u0644\u0627\u0645\u060C \u063A\u0630\u0627 \u0648 \u062C\u0644\u0633\u0627\u062A", companyName);
  ws.getRow(5).values = [
    "\u0631\u062F\u06CC\u0641",
    "\u0634\u0645\u0627\u0631\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A",
    "\u062A\u0627\u0631\u06CC\u062E \u062B\u0628\u062A",
    "\u0646\u0627\u0645 \u0645\u062A\u0642\u0627\u0636\u06CC",
    "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC",
    "\u0648\u0627\u062D\u062F",
    "\u0646\u0648\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A",
    "\u062A\u0627\u0631\u06CC\u062E \u0645\u0648\u0631\u062F \u0646\u06CC\u0627\u0632",
    "\u0627\u0642\u0644\u0627\u0645 / \u0645\u0648\u0627\u0631\u062F / \u062C\u0632\u0626\u06CC\u0627\u062A",
    "\u0648\u0636\u0639\u06CC\u062A",
    "\u0646\u0627\u0645 \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647 / \u06A9\u0627\u0631\u0634\u0646\u0627\u0633",
    "\u062A\u0627\u0631\u06CC\u062E \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0642\u062F\u0627\u0645",
    "\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u06A9\u0627\u0631\u0634\u0646\u0627\u0633",
    "\u062A\u0648\u0636\u06CC\u062D\u0627\u062A \u0645\u062A\u0642\u0627\u0636\u06CC"
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const details = formatOfficeRequestDetails(r);
    ws.addRow([
      i + 1,
      r.id,
      formatDateTimeFa(r.created_at),
      r.emp_name,
      r.emp_id,
      r.group_name || "\u2014",
      OFFICE_CATEGORY_LABELS[r.category] || r.category,
      formatJalaliDateFa(r.target_date),
      details,
      officeRequestStatusLabel(r),
      r.handled_by_name || r.assigned_handler_name || "\u2014",
      formatDateTimeFa(r.handled_at),
      r.handler_note || "",
      r.note || ""
    ]);
  }
  styleSheetHeaderAndPrint(ws, [6, 11, 20, 20, 10, 14, 18, 14, 42, 16, 22, 20, 26, 24], true);
  ws.getRow(5).eachCell((cell) => {
    cell.font = { name: "Vazirmatn", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
    cell.border = THIN_BORDER;
  });
  styleDataRows(ws, 6, 14);
  const wsSum = wb.addWorksheet("\u062E\u0644\u0627\u0635\u0647 \u062A\u062D\u0644\u06CC\u0644\u06CC \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0634\u0646\u0627\u0633", { properties: { tabColor: { argb: "FF1E40AF" } } });
  wsSum.views = [{ rightToLeft: true }];
  const sumRows = rows.filter((r) => r.status !== "cancelled" && r.status !== "rejected");
  wsSum.addRow(["\u0639\u0646\u0648\u0627\u0646 \u062E\u0644\u0627\u0635\u0647", "\u0634\u0631\u062D", "\u062A\u0639\u062F\u0627\u062F / \u0645\u0642\u062F\u0627\u0631", "\u0648\u0627\u062D\u062F"]);
  wsSum.getRow(1).height = 24;
  for (let c = 1; c <= 4; c++) {
    const cell = wsSum.getRow(1).getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
    cell.font = { name: "Vazirmatn", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
  }
  const supplyTotals = /* @__PURE__ */ new Map();
  let mealTotal = 0, mealCount = 0, meetCount = 0, vehCount = 0, passSum = 0;
  for (const r of sumRows) {
    if (r.category === "supply") {
      for (const it of r.items || []) {
        const k = `${it.name}||${it.unit}`;
        const cur = supplyTotals.get(k) || { qty: 0, unit: it.unit, count: 0 };
        cur.qty += Number(it.quantity) || 0;
        cur.count += 1;
        supplyTotals.set(k, cur);
      }
    } else if (r.category === "meal") {
      mealTotal += Number(r.meal_count) || 1;
      mealCount += 1;
    } else if (r.category === "meeting") meetCount += 1;
    else if (r.category === "vehicle") {
      vehCount += 1;
      passSum += Number(r.passenger_count) || 1;
    }
  }
  supplyTotals.forEach((v, k) => {
    wsSum.addRow(["\u0627\u0642\u0644\u0627\u0645 \u0645\u0635\u0631\u0641\u06CC", k.split("||")[0], toPersianDigits(v.qty), `${v.unit} (${toPersianDigits(v.count)} \u062F\u0631\u062E\u0648\u0627\u0633\u062A)`]);
  });
  if (mealCount) wsSum.addRow(["\u063A\u0630\u0627 \u0648 \u0646\u0627\u0647\u0627\u0631", "\u062C\u0645\u0639 \u06A9\u0644 \u067E\u0631\u0633 \u063A\u0630\u0627\u06CC\u06CC \u062F\u0631 \u0628\u0627\u0632\u0647 \u0641\u06CC\u0644\u062A\u0631", toPersianDigits(mealTotal), `${toPersianDigits(mealCount)} \u062F\u0631\u062E\u0648\u0627\u0633\u062A`]);
  if (meetCount) wsSum.addRow(["\u062C\u0644\u0633\u0627\u062A \u0648 \u0633\u0627\u0644\u0646", "\u062A\u0639\u062F\u0627\u062F \u062C\u0644\u0633\u0627\u062A \u0641\u0639\u0627\u0644 \u062F\u0631 \u0628\u0627\u0632\u0647 \u0641\u06CC\u0644\u062A\u0631", toPersianDigits(meetCount), "\u062C\u0644\u0633\u0647"]);
  if (vehCount) wsSum.addRow(["\u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647", "\u062A\u0639\u062F\u0627\u062F \u0633\u0641\u0631\u0647\u0627\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC / \u062C\u0645\u0639 \u0645\u0633\u0627\u0641\u0631\u0627\u0646", `${toPersianDigits(vehCount)} \u0633\u0641\u0631 / ${toPersianDigits(passSum)} \u0646\u0641\u0631`, "\u0645\u0648\u0631\u062F"]);
  [24, 36, 20, 26].forEach((w, i) => {
    wsSum.getColumn(i + 1).width = w;
  });
  wsSum.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
  return wb;
}
async function buildLeaveRequestsListWorkbook(rows, companyName) {
  const wb = new ExcelJS.Workbook();
  applyA4WorkbookBase(wb);
  const ws = wb.addWorksheet("\u06AF\u0632\u0627\u0631\u0634 \u0631\u0633\u0645\u06CC \u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A");
  buildListTitleRows(ws, 14, "\u06AF\u0632\u0627\u0631\u0634 \u0631\u0633\u0645\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A", companyName);
  ws.getRow(5).values = [
    "\u0631\u062F\u06CC\u0641",
    "\u0634\u0645\u0627\u0631\u0647",
    "\u062A\u0627\u0631\u06CC\u062E \u062B\u0628\u062A",
    "\u0646\u0627\u0645 \u0645\u062A\u0642\u0627\u0636\u06CC",
    "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC",
    "\u0648\u0627\u062D\u062F",
    "\u0646\u0648\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A",
    "\u0627\u0632 \u062A\u0627\u0631\u06CC\u062E \u062A\u0627 \u062A\u0627\u0631\u06CC\u062E",
    "\u0633\u0627\u0639\u062A / \u0645\u062F\u062A",
    "\u0645\u0642\u0635\u062F / \u0634\u0645\u0627\u0631\u0647 \u0646\u0627\u0645\u0647",
    "\u0634\u0631\u062D \u0648 \u062F\u0644\u06CC\u0644",
    "\u0648\u0636\u0639\u06CC\u062A",
    "\u0646\u0627\u0645 \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647",
    "\u062A\u0627\u0631\u06CC\u062E \u062A\u0623\u06CC\u06CC\u062F / \u06CC\u0627\u062F\u062F\u0627\u0634\u062A"
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    ws.addRow([
      i + 1,
      r.id,
      formatDateTimeFa(r.created_at),
      r.emp_name,
      r.emp_id,
      r.group_name || "\u2014",
      `${r.leave_type}${r.leave_subtype ? ` (${r.leave_subtype})` : ""}`,
      r.date_from === r.date_to ? formatJalaliDateFa(r.date_from) : `${formatJalaliDateFa(r.date_from)} \u062A\u0627 ${formatJalaliDateFa(r.date_to)}`,
      r.hours ? `${toPersianDigits(r.hours)} \u0633\u0627\u0639\u062A` : r.time_from ? `${r.time_from} \u062A\u0627 ${r.time_to || ""}` : "\u2014",
      [r.destination, r.letter_number ? `\u0646\u0627\u0645\u0647 ${r.letter_number}` : ""].filter(Boolean).join(" - ") || "\u2014",
      r.reason || "\u2014",
      LEAVE_STATUS_LABELS[r.status] || r.status,
      r.reviewed_by_name || r.assigned_approver_name || "\u2014",
      `${formatDateTimeFa(r.reviewed_at)}${r.review_note ? "\n" + r.review_note : ""}`
    ]);
  }
  styleSheetHeaderAndPrint(ws, [6, 8, 20, 20, 10, 14, 20, 24, 14, 22, 28, 16, 22, 24], true);
  ws.getRow(5).eachCell((cell) => {
    cell.font = { name: "Vazirmatn", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
    cell.border = THIN_BORDER;
  });
  styleDataRows(ws, 6, 14);
  return wb;
}
async function buildOfficialSlipWorkbook(data, companyName) {
  const wb = new ExcelJS.Workbook();
  applyA4WorkbookBase(wb);
  const ws = wb.addWorksheet("\u0641\u0631\u0645 \u0631\u0633\u0645\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A");
  ws.views = [{ state: "frozen", rightToLeft: true }];
  [8, 24, 22, 24].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  ws.pageSetup = {
    paperSize: 9,
    orientation: "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1
  };
  const mergeRow = (rowNum, text, opts) => {
    ws.mergeCells(rowNum, 1, rowNum, 4);
    const row = ws.getRow(rowNum);
    row.height = opts?.height || 24;
    for (let c = 1; c <= 4; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER;
      if (opts?.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: opts.fill } };
    }
    const c1 = row.getCell(1);
    c1.value = text;
    c1.font = { name: "Vazirmatn", size: opts?.fontSize || 11, bold: opts?.bold ?? true, color: { argb: opts?.fill === "FF1E40AF" ? "FFFFFFFF" : "FF0F172A" } };
    c1.alignment = { horizontal: opts?.align || "right", vertical: "middle", wrapText: true };
  };
  mergeRow(1, companyName || "\u0633\u0627\u0632\u0645\u0627\u0646", { fontSize: 11, fill: "FFF1F5F9", align: "center", height: 22 });
  const isLeave = data.kind === "leave";
  const title = isLeave ? data.request.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? "\u0641\u0631\u0645 \u0631\u0633\u0645\u06CC \u062D\u06A9\u0645 / \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0627\u062F\u0627\u0631\u06CC" : "\u0641\u0631\u0645 \u0631\u0633\u0645\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0631\u062E\u0635\u06CC" : `\u0641\u0631\u0645 \u0631\u0633\u0645\u06CC ${OFFICE_CATEGORY_LABELS[data.request.category]}`;
  mergeRow(2, title, { fontSize: 14, bold: true, align: "center", height: 30 });
  if (isLeave) {
    const r = data.request;
    mergeRow(4, `\u0634\u0645\u0627\u0631\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A: #${r.id}    |    \u062A\u0627\u0631\u06CC\u062E \u062B\u0628\u062A: ${formatDateTimeFa(r.created_at)}`, { height: 22 });
    mergeRow(5, `\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC \u0645\u062A\u0642\u0627\u0636\u06CC: ${r.emp_name}    |    \u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC: ${toPersianDigits(r.emp_id)}    |    \u0648\u0627\u062D\u062F: ${r.group_name || "\u2014"}`, { height: 24 });
    mergeRow(6, `\u0646\u0648\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A: ${r.leave_type}${r.leave_subtype ? ` (${r.leave_subtype})` : ""}    |    \u0628\u0627\u0632\u0647: ${formatJalaliDateFa(r.date_from)} \u062A\u0627 ${formatJalaliDateFa(r.date_to)}    |    \u0645\u062F\u062A: ${r.hours ? toPersianDigits(r.hours) + " \u0633\u0627\u0639\u062A" : "\u2014"}`, { height: 24 });
    if (r.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
      mergeRow(7, `\u0645\u0642\u0635\u062F: ${[r.province, r.city, r.destination].filter(Boolean).join(" \u2014 ") || "\u2014"}    |    \u0634\u0645\u0627\u0631\u0647 \u0646\u0627\u0645\u0647: ${r.letter_number || "\u2014"}`, { height: 24 });
    }
    mergeRow(9, `\u0634\u0631\u062D \u0648 \u0639\u0644\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A:
${r.reason || "\u2014"}`, { bold: false, height: 56 });
    mergeRow(11, "\u0648\u0636\u0639\u06CC\u062A \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647", { fill: "FF1E40AF", align: "center", height: 24 });
    mergeRow(12, `\u0648\u0636\u0639\u06CC\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A: ${LEAVE_STATUS_LABELS[r.status] || r.status}`, { height: 24 });
    mergeRow(13, `\u0646\u0627\u0645 \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647 / \u0627\u0642\u062F\u0627\u0645\u200C\u06A9\u0646\u0646\u062F\u0647: ${r.reviewed_by_name || r.assigned_approver_name || "\u2014"}`, { height: 26 });
    mergeRow(14, `\u062A\u0627\u0631\u06CC\u062E \u062A\u0623\u06CC\u06CC\u062F / \u0628\u0631\u0631\u0633\u06CC: ${formatDateTimeFa(r.reviewed_at)}`, { height: 24 });
    mergeRow(15, `\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647: ${r.review_note || "\u2014"}`, { bold: false, height: 36 });
  } else {
    const r = data.request;
    mergeRow(4, `\u0634\u0645\u0627\u0631\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A: #${r.id}    |    \u062A\u0627\u0631\u06CC\u062E \u062B\u0628\u062A: ${formatDateTimeFa(r.created_at)}    |    \u0648\u0636\u0639\u06CC\u062A: ${OFFICE_STATUS_LABELS[r.status] || r.status}`, { height: 24 });
    mergeRow(5, `\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC \u0645\u062A\u0642\u0627\u0636\u06CC: ${r.emp_name}    |    \u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC: ${toPersianDigits(r.emp_id)}    |    \u0648\u0627\u062D\u062F: ${r.group_name || "\u2014"}`, { height: 26 });
    mergeRow(6, `\u0646\u0648\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A: ${OFFICE_CATEGORY_LABELS[r.category]}    |    \u062A\u0627\u0631\u06CC\u062E \u0645\u0648\u0631\u062F \u0646\u06CC\u0627\u0632: ${formatJalaliDateFa(r.target_date)}`, { height: 24 });
    if (r.category === "supply") {
      ws.getRow(8).values = ["\u0631\u062F\u06CC\u0641", "\u0646\u0627\u0645 \u06A9\u0627\u0644\u0627 / \u0642\u0644\u0645", "\u062A\u0639\u062F\u0627\u062F", "\u0648\u0627\u062D\u062F"];
      for (let c = 1; c <= 4; c++) {
        const cell = ws.getRow(8).getCell(c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
        cell.font = { name: "Vazirmatn", size: 11, bold: true };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = THIN_BORDER;
      }
      ws.getRow(8).height = 24;
      (r.items || []).forEach((it, idx) => {
        const row = ws.addRow([idx + 1, it.name, toPersianDigits(it.quantity), it.unit]);
        row.height = 24;
        for (let c = 1; c <= 4; c++) {
          row.getCell(c).border = THIN_BORDER;
          row.getCell(c).font = { name: "Vazirmatn", size: 11 };
          row.getCell(c).alignment = { horizontal: c === 2 ? "right" : "center", vertical: "middle" };
        }
      });
    } else if (r.category === "meal") {
      mergeRow(8, `\u0648\u0639\u062F\u0647 \u063A\u0630\u0627\u06CC\u06CC: ${r.meal_type || "\u0646\u0627\u0647\u0627\u0631"}    |    \u062A\u0639\u062F\u0627\u062F \u067E\u0631\u0633: ${toPersianDigits(r.meal_count || 1)} \u067E\u0631\u0633`, { height: 26 });
    } else if (r.category === "vehicle") {
      mergeRow(8, `\u0646\u0648\u0639 \u062E\u0648\u062F\u0631\u0648: ${r.vehicle_kind || "\u062E\u0648\u062F\u0631\u0648\u06CC \u0627\u062F\u0627\u0631\u06CC"}    |    \u0645\u0633\u06CC\u0631 \u062D\u0631\u06A9\u062A: \u0627\u0632 ${r.vehicle_origin || "\u0645\u062D\u0644 \u0627\u062F\u0627\u0631\u0647"} \u0628\u0647 ${r.vehicle_destination || "\u2014"}`, { height: 26 });
      mergeRow(9, `\u0633\u0627\u0639\u062A \u062D\u0631\u06A9\u062A: ${r.vehicle_depart_time || "\u2014"}    |    \u0633\u0627\u0639\u062A \u0628\u0627\u0632\u06AF\u0634\u062A: ${r.vehicle_return_time || "\u2014"}    |    \u062A\u0639\u062F\u0627\u062F \u0645\u0633\u0627\u0641\u0631\u0627\u0646: ${toPersianDigits(r.passenger_count || 1)} \u0646\u0641\u0631`, { height: 24 });
    } else {
      mergeRow(8, `\u0645\u0648\u0636\u0648\u0639 \u062C\u0644\u0633\u0647: ${r.meeting_title || "\u2014"}    |    \u0645\u062D\u0644: ${r.meeting_hall || "\u2014"}`, { height: 24 });
      mergeRow(9, `\u0633\u0627\u0639\u062A \u062C\u0644\u0633\u0647: ${r.meeting_time_from || "\u2014"} \u062A\u0627 ${r.meeting_time_to || "\u2014"}    |    \u062A\u0639\u062F\u0627\u062F \u0634\u0631\u06A9\u062A\u200C\u06A9\u0646\u0646\u062F\u06AF\u0627\u0646: ${toPersianDigits(r.attendee_count || 0)} \u0646\u0641\u0631`, { height: 24 });
    }
    const next = ws.rowCount + 2;
    mergeRow(next, `\u062A\u0648\u0636\u06CC\u062D\u0627\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u06A9\u0646\u0646\u062F\u0647: ${r.note || "\u2014"}`, { bold: false, height: 34 });
    mergeRow(next + 2, "\u0648\u0636\u0639\u06CC\u062A \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647", { fill: "FF1E40AF", align: "center", height: 24 });
    mergeRow(next + 3, `\u0646\u0627\u0645 \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647 / \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0627\u0642\u062F\u0627\u0645\u200C\u06A9\u0646\u0646\u062F\u0647: ${r.handled_by_name || r.assigned_handler_name || "\u2014"}`, { height: 26 });
    mergeRow(next + 4, `\u062A\u0627\u0631\u06CC\u062E \u0627\u0642\u062F\u0627\u0645 \u0648 \u062A\u0623\u06CC\u06CC\u062F: ${formatDateTimeFa(r.handled_at)}`, { height: 24 });
    mergeRow(next + 5, `\u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u06A9\u0627\u0631\u0634\u0646\u0627\u0633: ${r.handler_note || "\u2014"}`, { bold: false, height: 36 });
  }
  const sigStart = ws.rowCount + 2;
  const reqName = data.request.emp_name;
  const appName = isLeave ? data.request.reviewed_by_name || data.request.assigned_approver_name || "\u2014" : data.request.handled_by_name || data.request.assigned_handler_name || "\u2014";
  for (let c = 1; c <= 4; c++) {
    ws.getRow(sigStart).getCell(c).border = THIN_BORDER;
    ws.getRow(sigStart + 1).getCell(c).border = THIN_BORDER;
  }
  ws.mergeCells(sigStart, 1, sigStart, 2);
  ws.mergeCells(sigStart, 3, sigStart, 4);
  ws.getRow(sigStart).getCell(1).value = `\u0627\u0645\u0636\u0627\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u06A9\u0646\u0646\u062F\u0647: ${reqName}`;
  ws.getRow(sigStart).getCell(3).value = `\u0627\u0645\u0636\u0627\u06CC \u0645\u0642\u0627\u0645 \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647: ${appName}`;
  ws.mergeCells(sigStart + 1, 1, sigStart + 1, 2);
  ws.mergeCells(sigStart + 1, 3, sigStart + 1, 4);
  ws.getRow(sigStart + 1).getCell(1).value = "\u062A\u0627\u0631\u06CC\u062E: .... / .... / ....";
  ws.getRow(sigStart + 1).getCell(3).value = `\u062A\u0627\u0631\u06CC\u062E \u062A\u0623\u06CC\u06CC\u062F: ${isLeave ? formatDateTimeFa(data.request.reviewed_at) : formatDateTimeFa(data.request.handled_at)}`;
  for (const rn of [sigStart, sigStart + 1]) {
    const r = ws.getRow(rn);
    r.height = rn === sigStart ? 48 : 22;
    for (const cn of [1, 3]) {
      r.getCell(cn).font = { name: "Vazirmatn", size: 10, bold: rn === sigStart };
      r.getCell(cn).alignment = { horizontal: "center", vertical: "middle" };
    }
  }
  return wb;
}

// server.ts
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import zlib2 from "zlib";

// src/lib/attendance.ts
var DEFAULT_DEVICE_PUNCH_MAP = {
  leave_out_codes: [2],
  leave_in_codes: [3],
  mission_out_codes: [4],
  mission_in_codes: [5]
};
function classifyPunchState(punchState, stateMap) {
  if (punchState === void 0 || punchState === null || Number.isNaN(punchState) || punchState === 255) {
    return null;
  }
  const map = stateMap || DEFAULT_DEVICE_PUNCH_MAP;
  if (map.leave_out_codes.includes(punchState)) {
    return { kind: "leave_out", label: "\u062E\u0631\u0648\u062C \u0645\u0631\u062E\u0635\u06CC" };
  }
  if (map.leave_in_codes.includes(punchState)) {
    return { kind: "leave_in", label: "\u0648\u0631\u0648\u062F \u0645\u0631\u062E\u0635\u06CC" };
  }
  if (map.mission_out_codes.includes(punchState)) {
    return { kind: "mission_out", label: "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A/\u062E\u0631\u0648\u062C" };
  }
  if (map.mission_in_codes.includes(punchState)) {
    return { kind: "mission_in", label: "\u0628\u0627\u0632\u06AF\u0634\u062A \u0645\u0623\u0645\u0648\u0631\u06CC\u062A" };
  }
  if (punchState === 0) return { kind: "in", label: "\u0648\u0631\u0648\u062F" };
  if (punchState === 1) return { kind: "out", label: "\u062E\u0631\u0648\u062C" };
  return { kind: "other", label: `\u0648\u0636\u0639\u06CC\u062A ${punchState}` };
}
function formatPunchStateFa(punchState, workCode, stateMap) {
  const c = classifyPunchState(punchState, stateMap);
  const base = c ? c.label : "";
  if (workCode && workCode > 0) {
    return base ? `${base} (\u06A9\u062F ${workCode})` : `\u06A9\u062F \u06A9\u0627\u0631 ${workCode}`;
  }
  return base;
}
var DEFAULT_MESSENGER_TEMPLATE = "\u0647\u0645\u06A9\u0627\u0631 \u06AF\u0631\u0627\u0645\u06CC {name} (\u06A9\u062F {emp_id})\n\u062F\u0631 \u062A\u0627\u0631\u06CC\u062E {date} \u0648\u0636\u0639\u06CC\u062A \u062A\u0631\u062F\u062F \u0634\u0645\u0627 \xAB{status}\xBB \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.\n\u062A\u0631\u062F\u062F\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647: {punches}\n\u0633\u0627\u0639\u062A \u06A9\u0627\u0631\u06CC: {shift}\n\u0644\u0637\u0641\u0627\u064B \u062F\u0631 \u0635\u0648\u0631\u062A \u0641\u0631\u0627\u0645\u0648\u0634\u06CC \u062B\u0628\u062A \u0633\u0627\u0639\u062A \u06CC\u0627 \u062F\u0627\u0634\u062A\u0646 \u0645\u0631\u062E\u0635\u06CC/\u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u060C \u062C\u0647\u062A \u062A\u0639\u06CC\u06CC\u0646 \u0648\u0636\u0639\u06CC\u062A \u0627\u0642\u062F\u0627\u0645 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.";
function resolveEffectiveShift(baseShift, emp, dateIso, overrides) {
  if (!overrides || overrides.length === 0) {
    return { shift: baseShift };
  }
  const matches = overrides.filter((ov) => {
    if (dateIso < ov.date_from || dateIso > ov.date_to) return false;
    if (ov.scope === "shift") return ov.target_id === baseShift.id;
    if (ov.scope === "group") return ov.target_id === emp.group_id;
    return ov.scope === "all";
  });
  if (matches.length === 0) {
    return { shift: baseShift };
  }
  const priority = (scope) => scope === "shift" ? 3 : scope === "group" ? 2 : 1;
  matches.sort((a, b) => {
    const pDiff = priority(b.scope) - priority(a.scope);
    if (pDiff !== 0) return pDiff;
    const spanA = diffDaysIso(a.date_from, a.date_to);
    const spanB = diffDaysIso(b.date_from, b.date_to);
    if (spanA !== spanB) return spanA - spanB;
    return b.id - a.id;
  });
  const best = matches[0];
  return {
    override: best,
    shift: {
      id: baseShift.id,
      name: `${baseShift.name}`,
      start_time: best.start_time,
      end_time: best.end_time,
      grace_minutes: best.grace_minutes,
      early_grace_minutes: best.early_grace_minutes ?? baseShift.early_grace_minutes ?? 0,
      min_overtime_minutes: best.min_overtime_minutes,
      break_minutes: best.break_minutes,
      thursday_mode: best.thursday_mode,
      thursday_end_time: best.thursday_end_time,
      friday_off: best.friday_off
    }
  };
}
function parseTimeToMins(hhmm) {
  const clean = hhmm.trim();
  const parts = clean.split(":");
  if (parts.length < 2) return 0;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}
function formatDurationFa(mins, emptyText = "\u2014") {
  if (!mins || mins <= 0) return emptyText;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  if (h === 0) return `${toPersianDigits(rem)} \u062F\u0642\u06CC\u0642\u0647`;
  if (rem === 0) return `${toPersianDigits(h)} \u0633\u0627\u0639\u062A`;
  return `${toPersianDigits(h)}:${toPersianDigits(String(rem).padStart(2, "0"))} \u0633\u0627\u0639\u062A`;
}
function formatVerifyTypeFa(verifyType, source) {
  if (source === "manual") return "\u062F\u0633\u062A\u06CC";
  if (verifyType === void 0 || verifyType === null || Number.isNaN(verifyType)) return "\u0646\u0627\u0645\u0634\u062E\u0635";
  if (verifyType === 15) return "\u0686\u0647\u0631\u0647";
  if (verifyType === 1) return "\u0627\u062B\u0631 \u0627\u0646\u06AF\u0634\u062A";
  if (verifyType === 0) return "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631";
  if (verifyType === 2 || verifyType === 3 || verifyType === 4) return "\u06A9\u0627\u0631\u062A";
  if (verifyType === 25) return "\u06A9\u0641 \u062F\u0633\u062A";
  return `\u06A9\u062F ${verifyType}`;
}
function parseUsbAttlog(content) {
  const rows = [];
  const lineRegex = /^\s*([^\s,;]+)[,\t;\s]+(\d{4}[-/]\d{1,2}[-/]\d{1,2})[,\sT]+(\d{1,2}:\d{2}(?::\d{2})?)(?:[,\t;\s]+(-?\d+))?(?:[,\t;\s]+(-?\d+))?(?:[,\t;\s]+(-?\d+))?/;
  for (const rawLine of content.split(/\r?\n/)) {
    const match = rawLine.match(lineRegex);
    if (!match) continue;
    const emp_id = match[1].trim();
    const dParts = match[2].replace(/\//g, "-").split("-");
    const punch_date = `${String(Number(dParts[0])).padStart(4, "0")}-${String(Number(dParts[1])).padStart(2, "0")}-${String(Number(dParts[2])).padStart(2, "0")}`;
    const tParts = match[3].split(":");
    const hh = String(Number(tParts[0])).padStart(2, "0");
    const mm = String(Number(tParts[1])).padStart(2, "0");
    const ss = String(tParts.length > 2 ? Number(tParts[2]) : 0).padStart(2, "0");
    const punch_time = `${hh}:${mm}:${ss}`;
    const rawState = match[4] !== void 0 ? Number(match[4]) : void 0;
    const punch_state = rawState !== void 0 && Number.isFinite(rawState) && rawState >= 0 && rawState !== 255 && rawState <= 63 ? rawState : void 0;
    const rawVerify = match[5] !== void 0 ? Number(match[5]) : void 0;
    const verify_type = rawVerify !== void 0 && Number.isFinite(rawVerify) ? rawVerify : void 0;
    const rawWork = match[6] !== void 0 ? Number(match[6]) : void 0;
    const work_code = rawWork !== void 0 && Number.isFinite(rawWork) && rawWork > 0 ? rawWork : void 0;
    rows.push({
      emp_id,
      punch_date,
      punch_time,
      punch_datetime: `${punch_date} ${punch_time}`,
      verify_type,
      punch_state,
      work_code
    });
  }
  return rows;
}
function detectLeaveConflicts(db2, input) {
  const { emp_id, date_from, date_to, leave_type, exclude_id } = input;
  const conflicts = [];
  if (!emp_id || !/^\d{4}-\d{2}-\d{2}$/.test(date_from) || !/^\d{4}-\d{2}-\d{2}$/.test(date_to)) {
    return { hasBlockingConflict: false, hasWarning: false, conflicts };
  }
  const span = diffDaysIso(date_from, date_to);
  if (span < 0 || span > 93) {
    return { hasBlockingConflict: false, hasWarning: false, conflicts };
  }
  const emp = db2.employees.find((e) => e.emp_id === emp_id);
  const grp = emp ? db2.groups.find((g) => g.id === emp.group_id) : void 0;
  const shift = (emp ? db2.shifts.find((s) => s.id === emp.shift_id) : void 0) || (grp ? db2.shifts.find((s) => s.id === grp.default_shift_id) : void 0) || db2.shifts[0];
  const holidayMap = new Map(db2.holidays.map((h) => [h.h_date, h.title]));
  const isFullDay = leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647" || leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A";
  for (let i = 0; i <= span; i++) {
    const dStr = addDaysIso(date_from, i);
    const jDate = gregorianToJalali(dStr);
    const dayLogs = db2.logs.filter((l) => l.emp_id === emp_id && l.punch_date === dStr).sort((a, b) => a.punch_time.localeCompare(b.punch_time));
    const dedupEntries = [];
    for (const entry of dayLogs) {
      const short = entry.punch_time.slice(0, 5);
      if (dedupEntries.length === 0 || parseTimeToMins(short) - parseTimeToMins(dedupEntries[dedupEntries.length - 1].time) >= 2) {
        dedupEntries.push({
          time: short,
          method: formatVerifyTypeFa(entry.verify_type, entry.source)
        });
      }
    }
    if (dedupEntries.length >= 2) {
      const first = dedupEntries[0];
      const last = dedupEntries[dedupEntries.length - 1];
      const summaryText = `\u0648\u0631\u0648\u062F ${first.time} (${first.method}) \u0648 \u062E\u0631\u0648\u062C ${last.time} (${last.method})`;
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: isFullDay ? "blocking" : "warning",
        kind: "present_full",
        punches: dedupEntries,
        message: isFullDay ? `\u062F\u0631 \u062A\u0627\u0631\u06CC\u062E ${jDate} \u062A\u0631\u062F\u062F \u06A9\u0627\u0645\u0644 \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A (${summaryText}). \u062B\u0628\u062A \xAB${leave_type}\xBB \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0631\u0648\u0632 \u0628\u0627 \u062D\u0636\u0648\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0631\u062F \u062A\u062F\u0627\u062E\u0644 \u062F\u0627\u0631\u062F.` : `\u062F\u0631 \u062A\u0627\u0631\u06CC\u062E ${jDate} \u062A\u0631\u062F\u062F \u06A9\u0627\u0645\u0644 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F (${summaryText}). \u0627\u06CC\u0646 \u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC \u0627\u0632 \u062A\u0623\u062E\u06CC\u0631 \u06CC\u0627 \u062A\u0639\u062C\u06CC\u0644 \u0647\u0645\u06CC\u0646 \u0631\u0648\u0632 \u06A9\u0633\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F.`
      });
    } else if (dedupEntries.length === 1) {
      const single = dedupEntries[0];
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: isFullDay ? "blocking" : "warning",
        kind: "present_partial",
        punches: dedupEntries,
        message: `\u062F\u0631 \u062A\u0627\u0631\u06CC\u062E ${jDate} \u06CC\u06A9 \u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635 \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A (${single.time} \u0628\u0627 ${single.method}). \u0642\u0628\u0644 \u0627\u0632 \u062B\u0628\u062A \xAB${leave_type}\xBB \u0648\u0636\u0639\u06CC\u062A \u062D\u0636\u0648\u0631 \u0627\u06CC\u0646 \u0641\u0631\u062F \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.`
      });
    }
    const overlaps = db2.leaves.filter(
      (lv) => lv.emp_id === emp_id && lv.id !== exclude_id && lv.date_from <= dStr && lv.date_to >= dStr
    );
    if (overlaps.length > 0) {
      const existingTypes = Array.from(new Set(overlaps.map((o) => o.leave_type))).join("\u060C ");
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: "blocking",
        kind: "overlap_leave",
        message: `\u062F\u0631 \u062A\u0627\u0631\u06CC\u062E ${jDate} \u0642\u0628\u0644\u0627\u064B \xAB${existingTypes}\xBB \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0641\u0631\u062F \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.`
      });
    }
    const holTitle = holidayMap.get(dStr);
    const wdIdx = getPersianWeekdayIndex(dStr);
    const effShift = emp && shift ? resolveEffectiveShift(shift, emp, dStr, db2.schedule_overrides).shift : shift;
    const isFridayOff = wdIdx === 6 && (effShift?.friday_off ?? true);
    const isThursdayOff = wdIdx === 5 && effShift?.thursday_mode === "off";
    if (holTitle || isFridayOff || isThursdayOff) {
      const reason = holTitle || (isFridayOff ? "\u062C\u0645\u0639\u0647" : "\u062A\u0639\u0637\u06CC\u0644\u06CC \u067E\u0646\u062C\u200C\u0634\u0646\u0628\u0647");
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: "warning",
        kind: "off_day",
        message: `\u062A\u0627\u0631\u06CC\u062E ${jDate} \u0631\u0648\u0632 \u062A\u0639\u0637\u06CC\u0644 \u0627\u0633\u062A (${reason}).`
      });
    }
  }
  return {
    hasBlockingConflict: conflicts.some((c) => c.severity === "blocking"),
    hasWarning: conflicts.some((c) => c.severity === "warning"),
    conflicts
  };
}
function calculateReport(db2, filter) {
  const { dateFrom, dateTo, empId, groupId, includeInactive = false } = filter;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    throw new Error("\u0628\u0627\u0632\u0647 \u062A\u0627\u0631\u06CC\u062E \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const span = diffDaysIso(dateFrom, dateTo);
  if (span < 0) {
    throw new Error("\u062A\u0627\u0631\u06CC\u062E \u067E\u0627\u06CC\u0627\u0646 \u0646\u0628\u0627\u06CC\u062F \u0642\u0628\u0644 \u0627\u0632 \u062A\u0627\u0631\u06CC\u062E \u0634\u0631\u0648\u0639 \u0628\u0627\u0634\u062F.");
  }
  if (span > 366) {
    throw new Error("\u0628\u0627\u0632\u0647 \u06AF\u0632\u0627\u0631\u0634 \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F3\u06F6\u06F6 \u0631\u0648\u0632 (\u06CC\u06A9 \u0633\u0627\u0644) \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0628\u0627\u0634\u062F.");
  }
  const todayIso = filter.todayIso || getLocalTodayIso();
  const shiftMap = /* @__PURE__ */ new Map();
  for (const s of db2.shifts) shiftMap.set(s.id, s);
  const fallbackShift = db2.shifts[0] || {
    id: 1,
    name: "\u0634\u06CC\u0641\u062A \u0627\u062F\u0627\u0631\u06CC \u067E\u06CC\u0634\u200C\u0641\u0631\u0636",
    start_time: "08:00",
    end_time: "17:00",
    grace_minutes: 15,
    early_grace_minutes: 0,
    min_overtime_minutes: 30,
    break_minutes: 0,
    thursday_mode: "half",
    thursday_end_time: "13:00",
    friday_off: true
  };
  const groupMap = new Map(db2.groups.map((g) => [g.id, g]));
  const holidayMap = new Map(db2.holidays.map((h) => [h.h_date, h.title]));
  const filteredEmps = db2.employees.filter((e) => includeInactive ? true : e.active).filter((e) => empId ? e.emp_id === empId : true).filter((e) => groupId && groupId !== "all" ? e.group_id === groupId : true).sort((a, b) => a.emp_id.localeCompare(b.emp_id, "en", { numeric: true }));
  const devicePunchMap = db2.settings?.device_punch_map || DEFAULT_DEVICE_PUNCH_MAP;
  const logsIndex = /* @__PURE__ */ new Map();
  for (const log of db2.logs) {
    if (log.punch_date < dateFrom || log.punch_date > dateTo) continue;
    const key = `${log.emp_id}|${log.punch_date}`;
    let list = logsIndex.get(key);
    if (!list) {
      list = [];
      logsIndex.set(key, list);
    }
    list.push({
      punch_time: log.punch_time,
      verify_type: log.verify_type,
      punch_state: log.punch_state,
      work_code: log.work_code,
      source: log.source
    });
  }
  const leavesInRange = db2.leaves.filter(
    (lv) => lv.date_to >= dateFrom && lv.date_from <= dateTo
  );
  const allDays = [];
  for (let i = 0; i <= span; i++) {
    allDays.push(addDaysIso(dateFrom, i));
  }
  const daily = [];
  const monthly = [];
  const groupAgg = /* @__PURE__ */ new Map();
  const trendMap = /* @__PURE__ */ new Map();
  for (const d of allDays) {
    trendMap.set(d, {
      date: d,
      jalali_short: formatJalaliShort(d),
      present: 0,
      late: 0,
      absent: 0,
      leave: 0
    });
  }
  for (const emp of filteredEmps) {
    const grp = groupMap.get(emp.group_id);
    const baseShift = shiftMap.get(emp.shift_id) || (grp ? shiftMap.get(grp.default_shift_id) : void 0) || fallbackShift;
    const latestEffective = resolveEffectiveShift(
      baseShift,
      emp,
      dateTo,
      db2.schedule_overrides
    );
    const baseShiftWindow = `${latestEffective.shift.start_time} \u062A\u0627 ${latestEffective.shift.end_time}`;
    const mRow = {
      emp_id: emp.emp_id,
      name: emp.name,
      role_title: emp.role_title || "\u067E\u0631\u0633\u0646\u0644",
      photo_url: emp.photo_url || "",
      department: emp.department || "\u0639\u0645\u0648\u0645\u06CC",
      group_id: emp.group_id,
      group_name: grp?.name || "\u0628\u062F\u0648\u0646 \u06AF\u0631\u0648\u0647",
      group_color: grp?.color || "#64748b",
      shift_name: baseShift.name,
      shift_window: baseShiftWindow,
      active: emp.active,
      present_days: 0,
      absent_days: 0,
      leave_days: 0,
      mission_days: 0,
      incomplete_days: 0,
      holiday_work_days: 0,
      worked_mins: 0,
      expected_mins: 0,
      late_mins: 0,
      early_mins: 0,
      overtime_mins: 0,
      balance_mins: 0,
      attendance_rate: 100
    };
    let gRow = groupAgg.get(emp.group_id);
    if (!gRow) {
      gRow = {
        group_id: emp.group_id,
        group_name: grp?.name || "\u0628\u062F\u0648\u0646 \u06AF\u0631\u0648\u0647",
        group_color: grp?.color || "#64748b",
        shift_name: grp ? shiftMap.get(grp.default_shift_id)?.name || baseShift.name : baseShift.name,
        employee_count: 0,
        present_rows: 0,
        absent_rows: 0,
        leave_rows: 0,
        incomplete_rows: 0,
        worked_mins: 0,
        late_mins: 0,
        early_mins: 0,
        overtime_mins: 0,
        attendance_rate: 100
      };
      groupAgg.set(emp.group_id, gRow);
    }
    gRow.employee_count += 1;
    for (const dStr of allDays) {
      const effective = resolveEffectiveShift(baseShift, emp, dStr, db2.schedule_overrides);
      const shift = effective.shift;
      const overrideTitle = effective.override?.title;
      const sStart = parseTimeToMins(shift.start_time);
      const fullEnd = parseTimeToMins(shift.end_time);
      const thuEnd = parseTimeToMins(shift.thursday_end_time || "13:00");
      const grace = Math.max(0, Number(shift.grace_minutes || 0));
      const earlyGrace = Math.max(0, Number(shift.early_grace_minutes ?? 0));
      const otMin = Math.max(0, Number(shift.min_overtime_minutes || 0));
      const breakMins = Math.max(0, Number(shift.break_minutes || 0));
      const shiftWindow = `${shift.start_time} \u062A\u0627 ${shift.end_time}`;
      const wdIdx = getPersianWeekdayIndex(dStr);
      const isThursday = wdIdx === 5;
      const isFriday = wdIdx === 6;
      const holidayTitle = holidayMap.get(dStr);
      const isOffDay = Boolean(holidayTitle) || shift.friday_off && isFriday || isThursday && shift.thursday_mode === "off";
      const dayEnd = isThursday && shift.thursday_mode === "half" ? thuEnd : fullEnd;
      const dayExpected = isOffDay ? 0 : Math.max(0, dayEnd - sStart - (isThursday && shift.thursday_mode === "half" ? 0 : breakMins));
      const rawEntries = logsIndex.get(`${emp.emp_id}|${dStr}`) || [];
      const sortedEntries = [...rawEntries].sort(
        (a, b) => a.punch_time.localeCompare(b.punch_time)
      );
      const dedupEntries = [];
      for (const entry of sortedEntries) {
        const short = entry.punch_time.slice(0, 5);
        const prev = dedupEntries[dedupEntries.length - 1];
        const stateChanged = entry.punch_state !== void 0 && prev?.punch_state !== void 0 && entry.punch_state !== prev.punch_state;
        if (!prev || parseTimeToMins(short) - parseTimeToMins(prev.time) >= 2 || stateChanged) {
          const stInfo = classifyPunchState(entry.punch_state, devicePunchMap);
          dedupEntries.push({
            time: short,
            method: formatVerifyTypeFa(entry.verify_type, entry.source),
            punch_state: entry.punch_state,
            work_code: entry.work_code,
            state_label: stInfo ? formatPunchStateFa(entry.punch_state, entry.work_code, devicePunchMap) : void 0,
            state_kind: stInfo?.kind
          });
        }
      }
      const punches = dedupEntries.map((e) => e.time);
      const uniqueMethods = Array.from(
        new Set(dedupEntries.map((e) => e.method).filter((m) => m && m !== "\u0646\u0627\u0645\u0634\u062E\u0635"))
      );
      const verifySummary = punches.length === 0 ? "\u2014" : uniqueMethods.length > 0 ? uniqueMethods.join(" \xB7 ") : "\u0646\u0627\u0645\u0634\u062E\u0635";
      const deviceLeaveEvents = dedupEntries.filter(
        (e) => e.state_kind === "leave_out" || e.state_kind === "leave_in"
      );
      const deviceMissionEvents = dedupEntries.filter(
        (e) => e.state_kind === "mission_out" || e.state_kind === "mission_in"
      );
      const onlyMissionDevicePunches = dedupEntries.length > 0 && deviceMissionEvents.length === dedupEntries.length;
      let deviceLeaveMins = 0;
      for (let i = 0; i < deviceLeaveEvents.length - 1; i++) {
        if (deviceLeaveEvents[i].state_kind === "leave_out" && deviceLeaveEvents[i + 1].state_kind === "leave_in") {
          deviceLeaveMins += Math.max(
            0,
            parseTimeToMins(deviceLeaveEvents[i + 1].time) - parseTimeToMins(deviceLeaveEvents[i].time)
          );
          i++;
        }
      }
      let deviceMissionMins = 0;
      for (let i = 0; i < deviceMissionEvents.length - 1; i++) {
        if (deviceMissionEvents[i].state_kind === "mission_out" && deviceMissionEvents[i + 1].state_kind === "mission_in") {
          deviceMissionMins += Math.max(
            0,
            parseTimeToMins(deviceMissionEvents[i + 1].time) - parseTimeToMins(deviceMissionEvents[i].time)
          );
          i++;
        }
      }
      const dayLeaves = leavesInRange.filter(
        (lv) => lv.emp_id === emp.emp_id && lv.date_from <= dStr && lv.date_to >= dStr
      );
      const fullLeave = dayLeaves.find(
        (lv) => lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647" || lv.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A"
      );
      const hourlyLeaveMins = Math.round(
        dayLeaves.filter((lv) => lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC").reduce((sum, lv) => sum + Number(lv.hours || 0) * 60, 0)
      );
      const noteParts = [];
      if (overrideTitle) noteParts.push(`\u0628\u0627\u0632\u0647: ${overrideTitle}`);
      if (holidayTitle) noteParts.push(holidayTitle);
      else if (isFriday && shift.friday_off) noteParts.push("\u062C\u0645\u0639\u0647");
      else if (isThursday && shift.thursday_mode === "off") noteParts.push("\u062A\u0639\u0637\u06CC\u0644\u06CC \u067E\u0646\u062C\u200C\u0634\u0646\u0628\u0647");
      else if (isThursday && shift.thursday_mode === "half") noteParts.push(`\u067E\u0646\u062C\u200C\u0634\u0646\u0628\u0647 \u0646\u06CC\u0645\u0647\u200C\u0648\u0642\u062A (\u062A\u0627 ${shift.thursday_end_time})`);
      for (const lv of dayLeaves) {
        const suffix = lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" && lv.hours > 0 ? ` (${lv.hours} \u0633\u0627\u0639\u062A)` : "";
        noteParts.push(`${lv.leave_type}${suffix}${lv.note ? ` - ${lv.note}` : ""}`);
      }
      if (deviceLeaveEvents.length > 0) {
        noteParts.push(
          `\u0645\u0631\u062E\u0635\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647: ${deviceLeaveEvents.map((e) => `${e.time} (${e.state_label})`).join("\u060C ")}`
        );
      }
      if (deviceMissionEvents.length > 0) {
        noteParts.push(
          `\u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u062F\u0633\u062A\u06AF\u0627\u0647: ${deviceMissionEvents.map((e) => `${e.time} (${e.state_label})`).join("\u060C ")}`
        );
      }
      const inTime = punches.length > 0 ? punches[0] : "\u2014";
      const outTime = punches.length > 1 ? punches[punches.length - 1] : "\u2014";
      const inVerifyMethod = dedupEntries.length > 0 ? dedupEntries[0].method : "";
      const outVerifyMethod = dedupEntries.length > 1 ? dedupEntries[dedupEntries.length - 1].method : "";
      const hasLeaveConflict = Boolean(fullLeave && punches.length > 0 && !onlyMissionDevicePunches);
      if (hasLeaveConflict && fullLeave) {
        noteParts.push(`\u062A\u062F\u0627\u062E\u0644 \u062D\u0636\u0648\u0631 \u0628\u0627 ${fullLeave.leave_type}`);
      }
      let worked = 0;
      let late = 0;
      let early = 0;
      let overtime = 0;
      let status = "\u0639\u0627\u062F\u06CC";
      const trend = trendMap.get(dStr);
      if (punches.length === 0) {
        if (fullLeave) {
          status = fullLeave.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" : "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647";
          if (fullLeave.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
            mRow.mission_days += 1;
          } else {
            mRow.leave_days += 1;
          }
          gRow.leave_rows += 1;
          trend.leave += 1;
        } else if (isOffDay) {
          status = "\u062A\u0639\u0637\u06CC\u0644";
        } else if (dStr <= todayIso) {
          status = "\u063A\u06CC\u0628\u062A";
          mRow.absent_days += 1;
          mRow.expected_mins += dayExpected;
          gRow.absent_rows += 1;
          trend.absent += 1;
        } else {
          continue;
        }
      } else if (onlyMissionDevicePunches) {
        status = "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A";
        mRow.mission_days += 1;
        gRow.leave_rows += 1;
        trend.leave += 1;
        if (!isOffDay) {
          mRow.expected_mins += dayExpected;
          worked = dayExpected;
          mRow.worked_mins += worked;
          gRow.worked_mins += worked;
        }
      } else {
        mRow.present_days += 1;
        gRow.present_rows += 1;
        trend.present += 1;
        if (!isOffDay) {
          mRow.expected_mins += dayExpected;
        }
        if (punches.length < 2 || punches.length % 2 !== 0) {
          status = "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635";
          mRow.incomplete_days += 1;
          gRow.incomplete_rows += 1;
        } else {
          let grossWorked = 0;
          for (let i = 0; i < punches.length; i += 2) {
            grossWorked += Math.max(
              0,
              parseTimeToMins(punches[i + 1]) - parseTimeToMins(punches[i])
            );
          }
          const effectiveBreak = !isOffDay && !(isThursday && shift.thursday_mode === "half") && grossWorked > breakMins + 180 ? breakMins : 0;
          worked = Math.max(0, grossWorked - effectiveBreak);
          if (isOffDay) {
            overtime = worked;
            status = "\u062A\u0639\u0637\u06CC\u0644\u200C\u06A9\u0627\u0631\u06CC";
            mRow.holiday_work_days += 1;
          } else {
            const firstIn = parseTimeToMins(punches[0]);
            const lastOut = parseTimeToMins(punches[punches.length - 1]);
            if (firstIn > sStart + grace) {
              late = firstIn - sStart;
            }
            if (lastOut < dayEnd - earlyGrace) {
              early = dayEnd - lastOut;
            }
            const totalHourlyCover = hourlyLeaveMins + deviceLeaveMins;
            if (totalHourlyCover > 0 && (late > 0 || early > 0)) {
              const cover = Math.min(totalHourlyCover, late + early);
              if (late >= cover) {
                late -= cover;
              } else {
                const rem = cover - late;
                late = 0;
                early = Math.max(0, early - rem);
              }
            }
            if (lastOut > dayEnd + otMin) {
              overtime = lastOut - dayEnd;
            }
            if (late > 0 || early > 0) {
              status = "\u062A\u0623\u062E\u06CC\u0631/\u062A\u0639\u062C\u06CC\u0644";
              trend.late += 1;
            } else {
              status = "\u0639\u0627\u062F\u06CC";
            }
          }
        }
        mRow.worked_mins += worked;
        mRow.late_mins += late;
        mRow.early_mins += early;
        mRow.overtime_mins += overtime;
        gRow.worked_mins += worked;
        gRow.late_mins += late;
        gRow.early_mins += early;
        gRow.overtime_mins += overtime;
      }
      daily.push({
        emp_id: emp.emp_id,
        name: emp.name,
        role_title: emp.role_title || "\u067E\u0631\u0633\u0646\u0644",
        photo_url: emp.photo_url || "",
        department: emp.department || "\u0639\u0645\u0648\u0645\u06CC",
        group_id: emp.group_id,
        group_name: grp?.name || "\u0628\u062F\u0648\u0646 \u06AF\u0631\u0648\u0647",
        group_color: grp?.color || "#64748b",
        shift_name: shift.name,
        shift_window: shiftWindow,
        schedule_override_title: overrideTitle,
        active: emp.active,
        date: dStr,
        jalali_date: gregorianToJalali(dStr),
        weekday_name: getPersianWeekdayName(dStr),
        in_time: inTime,
        out_time: outTime,
        in_verify_method: inVerifyMethod,
        out_verify_method: outVerifyMethod,
        all_punches: punches.length > 0 ? punches.join(" | ") : "\u2014",
        punch_count: punches.length,
        verify_summary: verifySummary,
        punch_details: dedupEntries,
        worked_mins: worked,
        expected_mins: dayExpected,
        late_mins: late,
        early_mins: early,
        overtime_mins: overtime,
        balance_mins: worked - dayExpected,
        status,
        has_leave_conflict: hasLeaveConflict,
        device_leave_mins: deviceLeaveMins,
        device_mission_mins: deviceMissionMins,
        note: noteParts.join(" \xB7 ")
      });
    }
    mRow.balance_mins = mRow.worked_mins - mRow.expected_mins;
    const totalSched = mRow.present_days + mRow.absent_days;
    mRow.attendance_rate = totalSched > 0 ? Math.round(mRow.present_days / totalSched * 100) : 100;
    monthly.push(mRow);
  }
  daily.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.emp_id.localeCompare(b.emp_id, "en", { numeric: true });
  });
  const groups = Array.from(groupAgg.values()).map((g) => {
    const denom = g.present_rows + g.absent_rows;
    return {
      ...g,
      attendance_rate: denom > 0 ? Math.round(g.present_rows / denom * 100) : 100
    };
  });
  const stats = {
    total_employees: filteredEmps.length,
    active_employees: filteredEmps.filter((e) => e.active).length,
    present_rows: daily.filter((r) => r.punch_count > 0).length,
    late_rows: daily.filter((r) => r.late_mins > 0 || r.early_mins > 0).length,
    incomplete_rows: daily.filter((r) => r.status === "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635").length,
    absent_rows: daily.filter((r) => r.status === "\u063A\u06CC\u0628\u062A").length,
    leave_rows: daily.filter((r) => r.status === "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647" || r.status === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A").length,
    total_worked_mins: monthly.reduce((s, r) => s + r.worked_mins, 0),
    total_overtime_mins: monthly.reduce((s, r) => s + r.overtime_mins, 0),
    total_late_mins: monthly.reduce((s, r) => s + r.late_mins, 0),
    total_early_mins: monthly.reduce((s, r) => s + r.early_mins, 0)
  };
  const onTimeByEmp = /* @__PURE__ */ new Map();
  const verifyCounts = /* @__PURE__ */ new Map();
  const statusCounts = /* @__PURE__ */ new Map();
  const stateCounts = /* @__PURE__ */ new Map();
  const weekdayNames = ["\u0634\u0646\u0628\u0647", "\u06CC\u06A9\u0634\u0646\u0628\u0647", "\u062F\u0648\u0634\u0646\u0628\u0647", "\u0633\u0647\u200C\u0634\u0646\u0628\u0647", "\u0686\u0647\u0627\u0631\u0634\u0646\u0628\u0647", "\u067E\u0646\u062C\u200C\u0634\u0646\u0628\u0647", "\u062C\u0645\u0639\u0647"];
  const weekdayBuckets = weekdayNames.map((name, idx) => ({
    weekday_index: idx,
    weekday_name: name,
    present_count: 0,
    late_count: 0,
    absent_count: 0,
    leave_count: 0,
    late_mins_sum: 0
  }));
  const hoursTrendMap = /* @__PURE__ */ new Map();
  for (const d of allDays) {
    hoursTrendMap.set(d, { worked: 0, overtime: 0, late: 0, jalali_short: formatJalaliShort(d) });
  }
  let totalPunches = 0;
  let totalDeviceLeaveEvents = 0;
  let totalDeviceMissionEvents = 0;
  let inMinsSum = 0;
  let inMinsCount = 0;
  let outMinsSum = 0;
  let outMinsCount = 0;
  let totalOnTimeRows = 0;
  for (const row of daily) {
    statusCounts.set(row.status, (statusCounts.get(row.status) || 0) + 1);
    const wdIdx = getPersianWeekdayIndex(row.date);
    const wb = weekdayBuckets[wdIdx];
    const ht = hoursTrendMap.get(row.date);
    if (row.status === "\u0639\u0627\u062F\u06CC" || row.status === "\u062A\u0639\u0637\u06CC\u0644\u200C\u06A9\u0627\u0631\u06CC") {
      totalOnTimeRows += 1;
      onTimeByEmp.set(row.emp_id, (onTimeByEmp.get(row.emp_id) || 0) + 1);
    }
    if (wb) {
      if (row.status === "\u063A\u06CC\u0628\u062A") wb.absent_count += 1;
      else if (row.status === "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647" || row.status === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") wb.leave_count += 1;
      else if (row.punch_count > 0) {
        wb.present_count += 1;
        if (row.late_mins > 0 || row.early_mins > 0) {
          wb.late_count += 1;
          wb.late_mins_sum += row.late_mins + row.early_mins;
        }
      }
    }
    if (ht) {
      ht.worked += row.worked_mins;
      ht.overtime += row.overtime_mins;
      ht.late += row.late_mins + row.early_mins;
    }
    if (row.in_time && row.in_time !== "\u2014") {
      inMinsSum += parseTimeToMins(row.in_time);
      inMinsCount += 1;
    }
    if (row.out_time && row.out_time !== "\u2014") {
      outMinsSum += parseTimeToMins(row.out_time);
      outMinsCount += 1;
    }
    if (row.punch_details && row.punch_details.length > 0) {
      for (const p of row.punch_details) {
        totalPunches += 1;
        verifyCounts.set(p.method, (verifyCounts.get(p.method) || 0) + 1);
        if (p.punch_state !== void 0) {
          const existing = stateCounts.get(p.punch_state);
          const kind = p.state_kind || "other";
          if (existing) {
            existing.count += 1;
          } else {
            stateCounts.set(p.punch_state, {
              code: p.punch_state,
              label: p.state_label || `\u0648\u0636\u0639\u06CC\u062A ${p.punch_state}`,
              kind,
              count: 1
            });
          }
          if (kind === "leave_out" || kind === "leave_in") totalDeviceLeaveEvents += 1;
          if (kind === "mission_out" || kind === "mission_in") totalDeviceMissionEvents += 1;
        }
      }
    }
  }
  const formatAvgTime = (sum, count) => {
    if (count === 0) return "\u2014";
    const avg = Math.round(sum / count);
    const h = Math.floor(avg / 60) % 24;
    const m = avg % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  };
  const rankingsRaw = monthly.map((m) => {
    const onTimeDays = onTimeByEmp.get(m.emp_id) || 0;
    const lateEarlyMins = m.late_mins + m.early_mins;
    const scheduled = m.present_days + m.absent_days;
    const attRatio = scheduled > 0 ? m.present_days / scheduled : 0;
    const onTimeRatio = m.present_days > 0 ? onTimeDays / m.present_days : 0;
    const minutePenalty = Math.min(20, lateEarlyMins / 15);
    const incompletePenalty = Math.min(15, m.incomplete_days * 5);
    const rawScore = scheduled > 0 ? attRatio * 55 + onTimeRatio * 45 - minutePenalty - incompletePenalty : 0;
    const punctualityScore = Math.max(0, Math.min(100, Math.round(rawScore)));
    return {
      rank: 0,
      emp_id: m.emp_id,
      name: m.name,
      group_name: m.group_name,
      photo_url: m.photo_url,
      active: m.active,
      present_days: m.present_days,
      on_time_days: onTimeDays,
      absent_days: m.absent_days,
      incomplete_days: m.incomplete_days,
      late_early_mins: lateEarlyMins,
      worked_mins: m.worked_mins,
      overtime_mins: m.overtime_mins,
      attendance_rate: m.attendance_rate,
      punctuality_score: punctualityScore
    };
  });
  rankingsRaw.sort((a, b) => {
    if (b.punctuality_score !== a.punctuality_score) {
      return b.punctuality_score - a.punctuality_score;
    }
    if (b.present_days !== a.present_days) return b.present_days - a.present_days;
    if (a.late_early_mins !== b.late_early_mins) return a.late_early_mins - b.late_early_mins;
    if (b.worked_mins !== a.worked_mins) return b.worked_mins - a.worked_mins;
    return a.emp_id.localeCompare(b.emp_id, "en", { numeric: true });
  });
  const rankings = rankingsRaw.map((r, idx) => ({ ...r, rank: idx + 1 }));
  const presentEmps = rankings.filter((r) => r.present_days > 0);
  const mostPunctual = presentEmps[0] || null;
  const topWorked = presentEmps.length > 0 ? [...presentEmps].sort((a, b) => b.worked_mins - a.worked_mins)[0] : null;
  const topOvertimeList = rankings.filter((r) => r.overtime_mins > 0).sort((a, b) => b.overtime_mins - a.overtime_mins).slice(0, 5);
  const topOvertime = topOvertimeList[0] || null;
  const topLateList = rankings.filter((r) => r.late_early_mins > 0 || r.absent_days > 0).sort((a, b) => {
    const scoreA = a.late_early_mins + a.absent_days * 180;
    const scoreB = b.late_early_mins + b.absent_days * 180;
    return scoreB - scoreA;
  }).slice(0, 5);
  const attentionCandidates = rankings.filter(
    (r) => r.late_early_mins > 0 || r.absent_days > 0 || r.incomplete_days > 0
  );
  const needsAttention = attentionCandidates.length > 0 ? [...attentionCandidates].sort((a, b) => {
    const scoreA = a.late_early_mins + a.absent_days * 180 + a.incomplete_days * 90;
    const scoreB = b.late_early_mins + b.absent_days * 180 + b.incomplete_days * 90;
    return scoreB - scoreA;
  })[0] : null;
  const filteredEmpMap = new Map(filteredEmps.map((e) => [e.emp_id, e]));
  const leaveStatsMap = /* @__PURE__ */ new Map();
  const empLeaveAgg = /* @__PURE__ */ new Map();
  let totalHourlyLeaveHours = 0;
  let totalDailyLeaveDays = 0;
  let totalMissionDays = 0;
  for (const lv of leavesInRange) {
    const emp = filteredEmpMap.get(lv.emp_id);
    if (!emp) continue;
    const effFrom = lv.date_from < dateFrom ? dateFrom : lv.date_from;
    const effTo = lv.date_to > dateTo ? dateTo : lv.date_to;
    const days = Math.max(1, diffDaysIso(effFrom, effTo) + 1);
    const hrs = lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? Math.max(0, Number(lv.hours) || 0) : 0;
    const bucket = leaveStatsMap.get(lv.leave_type) || {
      leave_type: lv.leave_type,
      count: 0,
      total_days: 0,
      total_hours: 0
    };
    bucket.count += 1;
    if (lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
      bucket.total_hours = Math.round((bucket.total_hours + hrs) * 100) / 100;
      totalHourlyLeaveHours = Math.round((totalHourlyLeaveHours + hrs) * 100) / 100;
    } else {
      bucket.total_days += days;
      if (lv.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") totalMissionDays += days;
      else totalDailyLeaveDays += days;
    }
    leaveStatsMap.set(lv.leave_type, bucket);
    const eAgg = empLeaveAgg.get(lv.emp_id) || {
      emp_id: lv.emp_id,
      name: emp.name,
      daily_leave_days: 0,
      mission_days: 0,
      hourly_leave_hours: 0
    };
    if (lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
      eAgg.hourly_leave_hours = Math.round((eAgg.hourly_leave_hours + hrs) * 100) / 100;
    } else if (lv.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
      eAgg.mission_days += days;
    } else {
      eAgg.daily_leave_days += days;
    }
    empLeaveAgg.set(lv.emp_id, eAgg);
  }
  const leaveBreakdown = ["\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647", "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC", "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A"].map((t) => leaveStatsMap.get(t) || { leave_type: t, count: 0, total_days: 0, total_hours: 0 }).filter((item) => item.count > 0);
  const topLeaveList = Array.from(empLeaveAgg.values()).map((x) => ({
    ...x,
    total_weight: x.daily_leave_days * 8 + x.mission_days * 8 + x.hourly_leave_hours
  })).sort((a, b) => b.total_weight - a.total_weight).slice(0, 5);
  const weekdayStats = weekdayBuckets.map((b) => {
    const denom = b.present_count + b.absent_count;
    return {
      weekday_index: b.weekday_index,
      weekday_name: b.weekday_name,
      present_count: b.present_count,
      late_count: b.late_count,
      absent_count: b.absent_count,
      leave_count: b.leave_count,
      avg_late_mins: b.late_count > 0 ? Math.round(b.late_mins_sum / b.late_count) : 0,
      attendance_rate: denom > 0 ? Math.round(b.present_count / denom * 100) : 0
    };
  });
  const hoursTrend = Array.from(hoursTrendMap.entries()).map(
    ([date, v]) => ({
      date,
      jalali_short: v.jalali_short,
      worked_hours: Number((v.worked / 60).toFixed(1)),
      overtime_hours: Number((v.overtime / 60).toFixed(1)),
      late_mins: v.late
    })
  );
  const totalScheduledAll = stats.present_rows + stats.absent_rows;
  const overallAttendanceRate = totalScheduledAll > 0 ? Math.round(stats.present_rows / totalScheduledAll * 100) : 0;
  const overallPunctualityRate = stats.present_rows > 0 ? Math.round(totalOnTimeRows / stats.present_rows * 100) : 0;
  const avgWorkedMinsPerDay = stats.present_rows > 0 ? Math.round(stats.total_worked_mins / stats.present_rows) : 0;
  const verifyBreakdown = Array.from(verifyCounts.entries()).sort((a, b) => b[1] - a[1]).map(([method, count]) => ({
    method,
    count,
    percent: totalPunches > 0 ? Math.round(count / totalPunches * 100) : 0
  }));
  const deviceStateBreakdown = Array.from(stateCounts.values()).sort((a, b) => a.code - b.code);
  const statusOrder = [
    "\u0639\u0627\u062F\u06CC",
    "\u062A\u0623\u062E\u06CC\u0631/\u062A\u0639\u062C\u06CC\u0644",
    "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635",
    "\u063A\u06CC\u0628\u062A",
    "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647",
    "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A",
    "\u062A\u0639\u0637\u06CC\u0644\u200C\u06A9\u0627\u0631\u06CC",
    "\u062A\u0639\u0637\u06CC\u0644"
  ];
  const totalStatusRows = daily.length;
  const statusBreakdown = statusOrder.filter((s) => (statusCounts.get(s) || 0) > 0).map((status) => {
    const count = statusCounts.get(status) || 0;
    return {
      status,
      count,
      percent: totalStatusRows > 0 ? Math.round(count / totalStatusRows * 100) : 0
    };
  });
  const insights = [];
  if (mostPunctual) {
    insights.push(
      `\u0645\u0646\u0638\u0645\u200C\u062A\u0631\u06CC\u0646 \u0641\u0631\u062F \u0627\u06CC\u0646 \u0628\u0627\u0632\u0647 \xAB${mostPunctual.name}\xBB (\u06A9\u062F ${toPersianDigits(mostPunctual.emp_id)}) \u0628\u0627 \u0627\u0645\u062A\u06CC\u0627\u0632 \u0646\u0638\u0645 ${toPersianDigits(mostPunctual.punctuality_score)} \u0627\u0632 \u06F1\u06F0\u06F0 \u0648 \u0646\u0631\u062E \u062D\u0636\u0648\u0631 ${toPersianDigits(mostPunctual.attendance_rate)}\u066A \u0627\u0633\u062A.`
    );
  }
  const worstLateDay = [...weekdayStats].filter((w) => w.late_count > 0).sort((a, b) => b.late_count - a.late_count)[0];
  if (worstLateDay) {
    insights.push(
      `\u0628\u06CC\u0634\u062A\u0631\u06CC\u0646 \u062A\u0639\u062F\u0627\u062F \u062A\u0623\u062E\u06CC\u0631/\u062A\u0639\u062C\u06CC\u0644 \u062F\u0631 \u0631\u0648\u0632 \xAB${worstLateDay.weekday_name}\xBB \u0628\u0627 ${toPersianDigits(worstLateDay.late_count)} \u0645\u0648\u0631\u062F (\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 ${formatDurationFa(worstLateDay.avg_late_mins, "\u06F0")}) \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  if (totalDailyLeaveDays > 0 || totalHourlyLeaveHours > 0 || totalMissionDays > 0) {
    insights.push(
      `\u062C\u0645\u0639 \u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 \u0628\u0627\u0632\u0647: ${toPersianDigits(totalDailyLeaveDays)} \u0631\u0648\u0632 \u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647\u060C ${toPersianDigits(totalHourlyLeaveHours)} \u0633\u0627\u0639\u062A \u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC \u0648 ${toPersianDigits(totalMissionDays)} \u0631\u0648\u0632 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A.`
    );
  }
  if (totalDeviceLeaveEvents > 0 || totalDeviceMissionEvents > 0) {
    insights.push(
      `\u062F\u0633\u062A\u06AF\u0627\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 ${toPersianDigits(totalDeviceLeaveEvents)} \u062A\u0631\u062F\u062F \u0645\u0631\u062E\u0635\u06CC \u0648 ${toPersianDigits(totalDeviceMissionEvents)} \u062A\u0631\u062F\u062F \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u062F\u0631 \u0627\u06CC\u0646 \u0628\u0627\u0632\u0647 \u062B\u0628\u062A \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  if (verifyBreakdown.length > 0) {
    const topMethod = verifyBreakdown[0];
    insights.push(
      `\u0631\u0627\u06CC\u062C\u200C\u062A\u0631\u06CC\u0646 \u0631\u0648\u0634 \u062B\u0628\u062A \u062A\u0631\u062F\u062F \xAB${topMethod.method}\xBB \u0628\u0627 ${toPersianDigits(topMethod.count)} \u062B\u0628\u062A (${toPersianDigits(topMethod.percent)}\u066A \u0627\u0632 \u06A9\u0644 ${toPersianDigits(totalPunches)} \u062A\u0631\u062F\u062F) \u0628\u0648\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  if (stats.incomplete_rows > 0) {
    insights.push(
      `${toPersianDigits(stats.incomplete_rows)} \u0631\u0648\u0632 \u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F \u06A9\u0647 \u0628\u0627 \u062B\u0628\u062A \u0633\u0627\u0639\u062A \u062C\u0627\u0627\u0641\u062A\u0627\u062F\u0647\u060C \u0622\u0645\u0627\u0631 \u06A9\u0627\u0631\u06A9\u0631\u062F \u0648 \u0627\u0636\u0627\u0641\u0647\u200C\u06A9\u0627\u0631\u06CC \u062F\u0642\u06CC\u0642\u200C\u062A\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F.`
    );
  }
  if (topOvertime) {
    insights.push(
      `\u0628\u06CC\u0634\u062A\u0631\u06CC\u0646 \u0627\u0636\u0627\u0641\u0647\u200C\u06A9\u0627\u0631\u06CC \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 \xAB${topOvertime.name}\xBB \u0628\u0647 \u0645\u06CC\u0632\u0627\u0646 ${formatDurationFa(topOvertime.overtime_mins, "\u06F0")} \u0627\u0633\u062A.`
    );
  }
  const analytics = {
    overall_attendance_rate: overallAttendanceRate,
    overall_punctuality_rate: overallPunctualityRate,
    avg_in_time: formatAvgTime(inMinsSum, inMinsCount),
    avg_out_time: formatAvgTime(outMinsSum, outMinsCount),
    avg_worked_mins_per_day: avgWorkedMinsPerDay,
    most_punctual: mostPunctual,
    top_worked: topWorked,
    top_overtime: topOvertime,
    needs_attention: needsAttention,
    rankings,
    top_late_list: topLateList,
    top_overtime_list: topOvertimeList,
    top_leave_list: topLeaveList,
    verify_breakdown: verifyBreakdown,
    status_breakdown: statusBreakdown,
    weekday_stats: weekdayStats,
    leave_breakdown: leaveBreakdown,
    device_state_breakdown: deviceStateBreakdown,
    hours_trend: hoursTrend,
    total_punches: totalPunches,
    total_hourly_leave_hours: totalHourlyLeaveHours,
    total_daily_leave_days: totalDailyLeaveDays,
    total_mission_days: totalMissionDays,
    total_device_leave_events: totalDeviceLeaveEvents,
    total_device_mission_events: totalDeviceMissionEvents,
    insights
  };
  return {
    daily,
    monthly,
    groups,
    trend: Array.from(trendMap.values()),
    stats,
    analytics,
    date_from: dateFrom,
    date_to: dateTo,
    jalali_from: gregorianToJalali(dateFrom),
    jalali_to: gregorianToJalali(dateTo)
  };
}

// src/lib/holidays-catalog.ts
var FIXED_SOLAR_HOLIDAYS = [
  { jm: 1, jd: 1, title: "\u062C\u0634\u0646 \u0646\u0648\u0631\u0648\u0632 (\u0622\u063A\u0627\u0632 \u0633\u0627\u0644 \u0646\u0648)" },
  { jm: 1, jd: 2, title: "\u0639\u06CC\u062F \u0646\u0648\u0631\u0648\u0632" },
  { jm: 1, jd: 3, title: "\u0639\u06CC\u062F \u0646\u0648\u0631\u0648\u0632" },
  { jm: 1, jd: 4, title: "\u0639\u06CC\u062F \u0646\u0648\u0631\u0648\u0632" },
  { jm: 1, jd: 12, title: "\u0631\u0648\u0632 \u062C\u0645\u0647\u0648\u0631\u06CC \u0627\u0633\u0644\u0627\u0645\u06CC" },
  { jm: 1, jd: 13, title: "\u0631\u0648\u0632 \u0637\u0628\u06CC\u0639\u062A (\u0633\u06CC\u0632\u062F\u0647\u200C\u0628\u062F\u0631)" },
  { jm: 3, jd: 14, title: "\u0631\u062D\u0644\u062A \u062D\u0636\u0631\u062A \u0627\u0645\u0627\u0645 \u062E\u0645\u06CC\u0646\u06CC" },
  { jm: 3, jd: 15, title: "\u0642\u06CC\u0627\u0645 \u06F1\u06F5 \u062E\u0631\u062F\u0627\u062F" },
  { jm: 11, jd: 22, title: "\u067E\u06CC\u0631\u0648\u0632\u06CC \u0627\u0646\u0642\u0644\u0627\u0628 \u0627\u0633\u0644\u0627\u0645\u06CC" },
  { jm: 12, jd: 29, title: "\u0631\u0648\u0632 \u0645\u0644\u06CC \u0634\u062F\u0646 \u0635\u0646\u0639\u062A \u0646\u0641\u062A \u0627\u06CC\u0631\u0627\u0646" }
];
var LUNAR_HOLIDAYS_BY_YEAR = {
  1404: [
    { jm: 1, jd: 11, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631" },
    { jm: 1, jd: 12, title: "\u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631" },
    { jm: 2, jd: 4, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062C\u0639\u0641\u0631 \u0635\u0627\u062F\u0642 (\u0639)" },
    { jm: 3, jd: 16, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0642\u0631\u0628\u0627\u0646" },
    { jm: 3, jd: 24, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u063A\u062F\u06CC\u0631 \u062E\u0645" },
    { jm: 4, jd: 14, title: "\u062A\u0627\u0633\u0648\u0639\u0627\u06CC \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 4, jd: 15, title: "\u0639\u0627\u0634\u0648\u0631\u0627\u06CC \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 5, jd: 23, title: "\u0627\u0631\u0628\u0639\u06CC\u0646 \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 5, jd: 31, title: "\u0631\u062D\u0644\u062A \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 \u0648 \u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062D\u0633\u0646 \u0645\u062C\u062A\u0628\u06CC (\u0639)" },
    { jm: 6, jd: 2, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0631\u0636\u0627 (\u0639)" },
    { jm: 6, jd: 10, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062D\u0633\u0646 \u0639\u0633\u06A9\u0631\u06CC (\u0639)" },
    { jm: 6, jd: 19, title: "\u0645\u06CC\u0644\u0627\u062F \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 \u0648 \u0627\u0645\u0627\u0645 \u062C\u0639\u0641\u0631 \u0635\u0627\u062F\u0642 (\u0639)" },
    { jm: 9, jd: 3, title: "\u0634\u0647\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0641\u0627\u0637\u0645\u0647 \u0632\u0647\u0631\u0627 (\u0633)" },
    { jm: 10, jd: 13, title: "\u0648\u0644\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0639\u0644\u06CC (\u0639) \u0648 \u0631\u0648\u0632 \u067E\u062F\u0631" },
    { jm: 10, jd: 27, title: "\u0645\u0628\u0639\u062B \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 (\u0635)" },
    { jm: 11, jd: 15, title: "\u0648\u0644\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0642\u0627\u0626\u0645 (\u0639\u062C)" },
    { jm: 12, jd: 20, title: "\u0634\u0647\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0639\u0644\u06CC (\u0639)" },
    { jm: 12, jd: 29, title: "\u0631\u0648\u0632 \u0645\u0644\u06CC \u0634\u062F\u0646 \u0635\u0646\u0639\u062A \u0646\u0641\u062A \u0648 \u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631" }
  ],
  1405: [
    { jm: 1, jd: 1, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631 \u0648 \u062C\u0634\u0646 \u0646\u0648\u0631\u0648\u0632" },
    { jm: 1, jd: 2, title: "\u0639\u06CC\u062F \u0646\u0648\u0631\u0648\u0632 \u0648 \u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u0639\u06CC\u062F \u0641\u0637\u0631" },
    { jm: 1, jd: 24, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062C\u0639\u0641\u0631 \u0635\u0627\u062F\u0642 (\u0639)" },
    { jm: 3, jd: 6, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0642\u0631\u0628\u0627\u0646" },
    { jm: 3, jd: 14, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u063A\u062F\u06CC\u0631 \u062E\u0645 \u0648 \u0631\u062D\u0644\u062A \u0627\u0645\u0627\u0645 \u062E\u0645\u06CC\u0646\u06CC" },
    { jm: 4, jd: 3, title: "\u062A\u0627\u0633\u0648\u0639\u0627\u06CC \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 4, jd: 4, title: "\u0639\u0627\u0634\u0648\u0631\u0627\u06CC \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 5, jd: 12, title: "\u0627\u0631\u0628\u0639\u06CC\u0646 \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 5, jd: 20, title: "\u0631\u062D\u0644\u062A \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 \u0648 \u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062D\u0633\u0646 \u0645\u062C\u062A\u0628\u06CC (\u0639)" },
    { jm: 5, jd: 22, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0631\u0636\u0627 (\u0639)" },
    { jm: 5, jd: 30, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062D\u0633\u0646 \u0639\u0633\u06A9\u0631\u06CC (\u0639)" },
    { jm: 6, jd: 8, title: "\u0645\u06CC\u0644\u0627\u062F \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 \u0648 \u0627\u0645\u0627\u0645 \u062C\u0639\u0641\u0631 \u0635\u0627\u062F\u0642 (\u0639)" },
    { jm: 8, jd: 22, title: "\u0634\u0647\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0641\u0627\u0637\u0645\u0647 \u0632\u0647\u0631\u0627 (\u0633)" },
    { jm: 10, jd: 2, title: "\u0648\u0644\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0627\u0645\u0627\u0645 \u0639\u0644\u06CC (\u0639) \u0648 \u0631\u0648\u0632 \u067E\u062F\u0631" },
    { jm: 10, jd: 16, title: "\u0645\u0628\u0639\u062B \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 (\u0635)" },
    { jm: 11, jd: 4, title: "\u0648\u0644\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0642\u0627\u0626\u0645 (\u0639\u062C)" },
    { jm: 12, jd: 9, title: "\u0634\u0647\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0639\u0644\u06CC (\u0639)" },
    { jm: 12, jd: 19, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631" },
    { jm: 12, jd: 20, title: "\u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631" }
  ],
  1406: [
    { jm: 1, jd: 13, title: "\u0631\u0648\u0632 \u0637\u0628\u06CC\u0639\u062A \u0648 \u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062C\u0639\u0641\u0631 \u0635\u0627\u062F\u0642 (\u0639)" },
    { jm: 2, jd: 26, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0642\u0631\u0628\u0627\u0646" },
    { jm: 3, jd: 4, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u063A\u062F\u06CC\u0631 \u062E\u0645" },
    { jm: 3, jd: 24, title: "\u062A\u0627\u0633\u0648\u0639\u0627\u06CC \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 3, jd: 25, title: "\u0639\u0627\u0634\u0648\u0631\u0627\u06CC \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 5, jd: 2, title: "\u0627\u0631\u0628\u0639\u06CC\u0646 \u062D\u0633\u06CC\u0646\u06CC" },
    { jm: 5, jd: 10, title: "\u0631\u062D\u0644\u062A \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 (\u0635)" },
    { jm: 5, jd: 12, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0631\u0636\u0627 (\u0639)" },
    { jm: 5, jd: 20, title: "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062D\u0633\u0646 \u0639\u0633\u06A9\u0631\u06CC (\u0639)" },
    { jm: 5, jd: 29, title: "\u0645\u06CC\u0644\u0627\u062F \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 (\u0635)" },
    { jm: 8, jd: 12, title: "\u0634\u0647\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0641\u0627\u0637\u0645\u0647 \u0632\u0647\u0631\u0627 (\u0633)" },
    { jm: 9, jd: 21, title: "\u0648\u0644\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0627\u0645\u0627\u0645 \u0639\u0644\u06CC (\u0639)" },
    { jm: 10, jd: 5, title: "\u0645\u0628\u0639\u062B \u0631\u0633\u0648\u0644 \u0627\u06A9\u0631\u0645 (\u0635)" },
    { jm: 10, jd: 23, title: "\u0648\u0644\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0642\u0627\u0626\u0645 (\u0639\u062C)" },
    { jm: 11, jd: 28, title: "\u0634\u0647\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0639\u0644\u06CC (\u0639)" },
    { jm: 12, jd: 8, title: "\u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631" },
    { jm: 12, jd: 9, title: "\u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u0639\u06CC\u062F \u0633\u0639\u06CC\u062F \u0641\u0637\u0631" }
  ]
};
function getOfficialHolidaysForJalaliYear(jy, jmFilter) {
  const byDate = /* @__PURE__ */ new Map();
  const combined = [...FIXED_SOLAR_HOLIDAYS, ...LUNAR_HOLIDAYS_BY_YEAR[jy] || []];
  for (const item of combined) {
    if (jmFilter && item.jm !== jmFilter) continue;
    const jStr = `${jy}/${String(item.jm).padStart(2, "0")}/${String(item.jd).padStart(2, "0")}`;
    const gStr = jalaliToGregorian(jStr);
    const existing = byDate.get(gStr);
    if (existing && !existing.includes(item.title)) {
      byDate.set(gStr, `${existing} / ${item.title}`);
    } else if (!existing) {
      byDate.set(gStr, item.title);
    }
  }
  return Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([h_date, title]) => ({
    h_date,
    title,
    source: "official"
  }));
}

// src/lib/leave-excel-import.ts
import * as XLSX from "xlsx";
function normalizeHeader(value) {
  return toEnglishDigits(String(value ?? "")).replace(/[\u200c\u200d\u200e\u200f\ufeff]/g, "").replace(/ي/g, "\u06CC").replace(/ك/g, "\u06A9").replace(/أ|إ|آ/g, "\u0627").replace(/\s+/g, "").trim().toLowerCase();
}
function normalizeCellText(value) {
  return toEnglishDigits(String(value ?? "")).replace(/[\u200e\u200f\ufeff]/g, "").replace(/ي/g, "\u06CC").replace(/ك/g, "\u06A9").replace(/\s+/g, " ").trim();
}
function pad22(n) {
  return String(n).padStart(2, "0");
}
function normalizeEmpId(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return String(Math.trunc(raw));
  }
  return normalizeCellText(raw).replace(/\.0+$/, "").replace(/\s+/g, "").trim();
}
function parseTimeCell(raw) {
  if (raw === null || raw === void 0 || raw === "") return "";
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${pad22(raw.getUTCHours())}:${pad22(raw.getUTCMinutes())}`;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const frac = raw >= 1 ? raw - Math.floor(raw) : raw;
    if (frac >= 0 && frac < 1) {
      const totalMinutes = Math.round(frac * 24 * 60);
      const hh = Math.floor(totalMinutes / 60) % 24;
      const mm = totalMinutes % 60;
      return `${pad22(hh)}:${pad22(mm)}`;
    }
  }
  const s = normalizeCellText(raw);
  if (!s) return "";
  const isPm = /ب\.?\s*ظ|pm/i.test(s);
  const isAm = /ق\.?\s*ظ|am/i.test(s);
  const m = s.match(/(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*(\d{1,2}))?/);
  if (m) {
    let hh = Number(m[1]);
    const mm = Number(m[2]);
    if (Number.isNaN(hh) || Number.isNaN(mm) || mm < 0 || mm > 59) return "";
    if (isPm && hh < 12) hh += 12;
    if (isAm && hh === 12) hh = 0;
    if (hh < 0 || hh > 23) return "";
    return `${pad22(hh)}:${pad22(mm)}`;
  }
  return "";
}
function parseDurationHours(rawDuration, fromTime, toTime) {
  if (rawDuration !== null && rawDuration !== void 0 && rawDuration !== "") {
    if (rawDuration instanceof Date && !Number.isNaN(rawDuration.getTime())) {
      const totalMin = rawDuration.getUTCHours() * 60 + rawDuration.getUTCMinutes();
      if (totalMin > 0) {
        return {
          hours: Math.round(totalMin / 60 * 100) / 100,
          text: `${Math.floor(totalMin / 60)}:${pad22(totalMin % 60)}`
        };
      }
    } else if (typeof rawDuration === "number" && Number.isFinite(rawDuration)) {
      if (rawDuration > 0 && rawDuration < 1) {
        const totalMin = Math.round(rawDuration * 24 * 60);
        if (totalMin > 0) {
          return {
            hours: Math.round(totalMin / 60 * 100) / 100,
            text: `${Math.floor(totalMin / 60)}:${pad22(totalMin % 60)}`
          };
        }
      } else if (rawDuration >= 1 && rawDuration <= 24) {
        const totalMin = Math.round(rawDuration * 60);
        return {
          hours: Math.round(rawDuration * 100) / 100,
          text: `${Math.floor(totalMin / 60)}:${pad22(totalMin % 60)}`
        };
      }
    } else {
      const s = normalizeCellText(rawDuration);
      const hm = s.match(/^(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*\d{1,2})?$/);
      if (hm) {
        const totalMin = Number(hm[1]) * 60 + Number(hm[2]);
        if (totalMin > 0) {
          return {
            hours: Math.round(totalMin / 60 * 100) / 100,
            text: `${Math.floor(totalMin / 60)}:${pad22(totalMin % 60)}`
          };
        }
      }
      const num = Number(s.replace(/,/g, "."));
      if (Number.isFinite(num) && num > 0 && num <= 24) {
        const totalMin = Math.round(num * 60);
        return {
          hours: Math.round(num * 100) / 100,
          text: `${Math.floor(totalMin / 60)}:${pad22(totalMin % 60)}`
        };
      }
    }
  }
  if (fromTime && toTime) {
    const [h1, m1] = fromTime.split(":").map(Number);
    const [h2, m2] = toTime.split(":").map(Number);
    const diff = h2 * 60 + m2 - (h1 * 60 + m1);
    if (diff > 0 && diff <= 24 * 60) {
      return {
        hours: Math.round(diff / 60 * 100) / 100,
        text: `${Math.floor(diff / 60)}:${pad22(diff % 60)}`
      };
    }
  }
  return { hours: 0, text: "" };
}
function parseDateCell(raw) {
  if (raw === null || raw === void 0 || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 25e3 && raw < 8e4) {
    const utcMs = Math.round((raw - 25569) * 86400 * 1e3);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      const iso = `${dt.getUTCFullYear()}-${pad22(dt.getUTCMonth() + 1)}-${pad22(dt.getUTCDate())}`;
      return { iso, jalali: "" };
    }
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const iso = `${raw.getUTCFullYear()}-${pad22(raw.getUTCMonth() + 1)}-${pad22(raw.getUTCDate())}`;
    return { iso, jalali: "" };
  }
  const s = normalizeCellText(raw).replace(/-/g, "/");
  const m = s.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const formatted = `${String(year).padStart(4, "0")}/${pad22(month)}/${pad22(day)}`;
  if (year >= 1300 && year <= 1500) {
    try {
      const iso = jalaliToGregorian(formatted);
      return { iso, jalali: formatted };
    } catch {
      return null;
    }
  }
  if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    return { iso: `${year}-${pad22(month)}-${pad22(day)}`, jalali: "" };
  }
  return null;
}
function isApprovedLeaveStatus(status) {
  const n = normalizeCellText(status).replace(/تأیید/g, "\u062A\u0627\u06CC\u06CC\u062F").replace(/تائید/g, "\u062A\u0627\u06CC\u06CC\u062F");
  if (!n) return false;
  if (/عدم\s*تایید|در\s*حال\s*بررسی|رد\s*شده|لغو|معلق|منتظر|تایید\s*نشده|رد\b/.test(n)) {
    return false;
  }
  return /تایید\s*نهایی|تایید\s*شده|موافقت\s*شده|approved/i.test(n);
}
function decodeHtmlEntities(str) {
  return str.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}
function parseHtmlTableToMatrix(html) {
  const rows = [];
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const trBody = trMatch[1];
    const cells = [];
    const cellRegex = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
    let cellMatch;
    while ((cellMatch = cellRegex.exec(trBody)) !== null) {
      const stripped = decodeHtmlEntities(cellMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      cells.push(stripped);
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}
function detectHeaderRowAndColumns(matrix) {
  const scanLimit = Math.min(15, matrix.length);
  for (let r = 0; r < scanLimit; r++) {
    const row = Array.isArray(matrix[r]) ? matrix[r] : [];
    const norm = row.map(normalizeHeader);
    const findCol = (preds) => {
      for (const pred of preds) {
        const idx = norm.findIndex((h) => h && pred(h));
        if (idx >= 0) return idx;
      }
      return -1;
    };
    const empId = findCol([
      (h) => h.includes("\u06A9\u062F\u067E\u0631\u0633\u0646\u0644\u06CC"),
      (h) => h.includes("\u0634\u0645\u0627\u0631\u0647\u067E\u0631\u0633\u0646\u0644\u06CC"),
      (h) => h === "\u06A9\u062F" || h === "empid" || h === "id"
    ]);
    const name = findCol([
      (h) => h.includes("\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06A9\u0646\u0646\u062F\u0647"),
      (h) => h.includes("\u0646\u0627\u0645\u0648\u0646\u0627\u0645\u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC"),
      (h) => h.includes("\u0646\u0627\u0645\u067E\u0631\u0633\u0646\u0644"),
      (h) => h === "\u0646\u0627\u0645"
    ]);
    const fromTime = findCol([
      (h) => h.includes("\u0627\u0632\u0633\u0627\u0639\u062A"),
      (h) => h.includes("\u0633\u0627\u0639\u062A\u0634\u0631\u0648\u0639"),
      (h) => h === "\u0627\u0632" && !norm.some((x) => x.includes("\u0627\u0632\u062A\u0627\u0631\u06CC\u062E"))
    ]);
    const toTime = findCol([
      (h) => h.includes("\u062A\u0627\u0633\u0627\u0639\u062A"),
      (h) => h.includes("\u0633\u0627\u0639\u062A\u067E\u0627\u06CC\u0627\u0646"),
      (h) => h === "\u062A\u0627" && !norm.some((x) => x.includes("\u062A\u0627\u062A\u0627\u0631\u06CC\u062E"))
    ]);
    const dateFrom = findCol([
      (h) => h.includes("\u0627\u0632\u062A\u0627\u0631\u06CC\u062E"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0627\u0639\u0632\u0627\u0645"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0631\u0641\u062A"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0627\u0633\u062A\u0641\u0627\u062F\u0647"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0645\u0631\u062E\u0635\u06CC"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0645\u0627\u0645\u0648\u0631\u06CC\u062A")
    ]);
    const dateTo = findCol([
      (h) => h.includes("\u062A\u0627\u062A\u0627\u0631\u06CC\u062E"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0628\u0631\u06AF\u0634\u062A"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u067E\u0627\u06CC\u0627\u0646")
    ]);
    const useDate = findCol([
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0627\u0633\u062A\u0641\u0627\u062F\u0647"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u0645\u0631\u062E\u0635\u06CC"),
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E") && !h.includes("\u062B\u0628\u062A") && !h.includes("\u062A\u0627\u062A\u0627\u0631\u06CC\u062E") && !h.includes("\u0628\u0631\u06AF\u0634\u062A")
    ]);
    const requestDate = findCol([
      (h) => h.includes("\u062A\u0627\u0631\u06CC\u062E\u062B\u0628\u062A"),
      (h) => h.includes("\u062B\u0628\u062A\u062F\u0631\u062E\u0648\u0627\u0633\u062A")
    ]);
    const daysCount = findCol([
      (h) => h.includes("\u062A\u0639\u062F\u0627\u062F\u0631\u0648\u0632"),
      (h) => h.includes("\u0645\u062F\u062A\u0631\u0648\u0632"),
      (h) => h === "\u0631\u0648\u0632"
    ]);
    const subType = findCol([
      (h) => h === "\u0646\u0648\u0639",
      (h) => h.includes("\u0646\u0648\u0639\u0645\u0631\u062E\u0635\u06CC"),
      (h) => h.includes("\u0646\u0648\u0639\u0645\u0627\u0645\u0648\u0631\u06CC\u062A"),
      (h) => h.includes("\u0646\u0648\u0639\u0645\u0623\u0645\u0648\u0631\u06CC\u062A"),
      (h) => h.includes("\u0646\u0648\u0639\u0641\u0631\u0645")
    ]);
    const duration = findCol([
      (h) => h === "\u062C\u0645\u0639",
      (h) => h.includes("\u0645\u062F\u062A\u0633\u0627\u0639\u062A"),
      (h) => h.includes("\u062C\u0645\u0639\u0633\u0627\u0639\u062A"),
      (h) => h.includes("\u0645\u062F\u062A") && !h.includes("\u0631\u0648\u0632"),
      (h) => h.includes("\u0645\u06CC\u0632\u0627\u0646")
    ]);
    const status = findCol([
      (h) => h.includes("\u0648\u0636\u0639\u06CC\u062A"),
      (h) => h.includes("\u062A\u0627\u06CC\u06CC\u062F")
    ]);
    const rowNum = findCol([(h) => h === "\u0631\u062F\u06CC\u0641"]);
    const hasAnyDate = dateFrom >= 0 || dateTo >= 0 || useDate >= 0 || requestDate >= 0;
    const hasAnyTime = fromTime >= 0 || toTime >= 0;
    if (empId >= 0 && (hasAnyDate || hasAnyTime)) {
      return {
        headerIdx: r,
        cols: {
          empId,
          name,
          requestDate,
          useDate: useDate >= 0 ? useDate : dateFrom >= 0 ? dateFrom : requestDate,
          dateFrom: dateFrom >= 0 ? dateFrom : useDate >= 0 ? useDate : requestDate,
          dateTo: dateTo >= 0 ? dateTo : dateFrom >= 0 ? dateFrom : useDate >= 0 ? useDate : requestDate,
          daysCount,
          subType,
          fromTime,
          toTime,
          duration,
          status,
          rowNum
        }
      };
    }
  }
  return null;
}
function detectReportCategory(title, fileName, cols) {
  const combined = `${normalizeHeader(title)} ${normalizeHeader(fileName)}`.replace(/مأموریت/g, "\u0645\u0627\u0645\u0648\u0631\u06CC\u062A");
  if (combined.includes("\u0645\u0627\u0645\u0648\u0631\u06CC\u062A") || combined.includes("mission")) {
    return "mission";
  }
  if (combined.includes("\u06A9\u0645\u062A\u0631\u0627\u0632\u06CC\u06A9\u0631\u0648\u0632") || combined.includes("\u0633\u0627\u0639\u062A\u06CC") || cols.fromTime >= 0 && cols.toTime >= 0) {
    return "hourly";
  }
  if (combined.includes("\u0631\u0648\u0632\u0627\u0646\u0647") || cols.daysCount >= 0 || cols.dateFrom >= 0 && cols.dateTo >= 0 && cols.dateFrom !== cols.dateTo) {
    return "daily";
  }
  return "daily";
}
function categoryLabelFa(cat) {
  if (cat === "hourly") return "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC";
  if (cat === "mission") return "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A";
  if (cat === "mixed") return "\u062A\u0631\u06A9\u06CC\u0628\u06CC (\u0645\u0631\u062E\u0635\u06CC / \u0645\u0623\u0645\u0648\u0631\u06CC\u062A)";
  return "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647";
}
function buildLeaveNote(row) {
  const parts = [];
  if (row.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
    if (row.from_time && row.to_time) {
      parts.push(`\u0627\u0632 ${row.from_time} \u062A\u0627 ${row.to_time}`);
    }
    if (row.duration_text) {
      parts.push(`(${row.duration_text})`);
    }
  } else {
    if (row.sub_type) parts.push(row.sub_type);
    if (row.days_count && row.days_count > 0) {
      parts.push(`(${row.days_count} \u0631\u0648\u0632)`);
    }
  }
  let note = parts.join(" ");
  if (row.status) {
    note = note ? `${note} \u2014 ${row.status}` : row.status;
  }
  return note.slice(0, 200);
}
function makeLeaveDedupKey(empId, leaveType, dateFrom, dateTo, fromTime, toTime, hours) {
  if (leaveType === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
    if (fromTime && toTime) {
      return `${empId}|hourly|${dateFrom}|${fromTime}-${toTime}`;
    }
    return `${empId}|hourly|${dateFrom}|h:${hours.toFixed(2)}`;
  }
  return `${empId}|${leaveType}|${dateFrom}|${dateTo}`;
}
function isExistingLeaveDuplicate(existing, row) {
  if (existing.emp_id !== row.emp_id) return false;
  if (existing.leave_type !== row.leave_type) return false;
  if (existing.date_from !== row.use_date_iso) return false;
  if (row.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
    const noteAscii = toEnglishDigits(existing.note || "");
    if (row.from_time && row.to_time && noteAscii.includes(row.from_time) && noteAscii.includes(row.to_time)) {
      return true;
    }
    return Math.abs((Number(existing.hours) || 0) - row.hours) < 0.05;
  }
  return existing.date_to === row.date_to_iso;
}
function parseHourlyLeaveExcel(buffer, fileName = "report.xls", overrideType) {
  if (!buffer || buffer.length === 0) {
    throw new Error("\u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644 \u062E\u0627\u0644\u06CC \u0627\u0633\u062A.");
  }
  let sheetName = "Sheet1";
  let matrix = [];
  const headText = buffer.subarray(0, Math.min(2048, buffer.length)).toString("utf-8").trim();
  const isHtmlDisguised = /^(\ufeff)?\s*(<!doctype\s+html|<html|<meta|<table)/i.test(headText);
  if (isHtmlDisguised) {
    const htmlStr = buffer.toString("utf-8");
    matrix = parseHtmlTableToMatrix(htmlStr);
    sheetName = "HTML";
  } else {
    try {
      const wb = XLSX.read(buffer, {
        type: "buffer",
        cellDates: false,
        raw: true
      });
      if (!wb.SheetNames.length) {
        throw new Error("\u0647\u06CC\u0686 \u0634\u06CC\u062A \u0642\u0627\u0628\u0644 \u062E\u0648\u0627\u0646\u062F\u0646\u06CC \u062F\u0631 \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      }
      sheetName = wb.SheetNames[0];
      let foundMatrix = null;
      for (const name of wb.SheetNames) {
        const ws = wb.Sheets[name];
        const rows2 = XLSX.utils.sheet_to_json(ws, {
          header: 1,
          defval: "",
          raw: true
        });
        if (detectHeaderRowAndColumns(rows2)) {
          sheetName = name;
          foundMatrix = rows2;
          break;
        }
        if (!foundMatrix) foundMatrix = rows2;
      }
      matrix = foundMatrix || [];
    } catch (err) {
      const fallbackText = buffer.toString("utf-8");
      if (/<table\b/i.test(fallbackText)) {
        matrix = parseHtmlTableToMatrix(fallbackText);
        sheetName = "HTML";
      } else {
        throw new Error(
          `\u062E\u0637\u0627 \u062F\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644: ${err instanceof Error ? err.message : "\u0641\u0631\u0645\u062A \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F."}`
        );
      }
    }
  }
  const detected = detectHeaderRowAndColumns(matrix);
  if (!detected) {
    throw new Error(
      "\u0633\u062A\u0648\u0646\u200C\u0647\u0627\u06CC \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631 (\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC \u0648 \u062A\u0627\u0631\u06CC\u062E/\u0633\u0627\u0639\u062A) \u062F\u0631 \u0641\u0627\u06CC\u0644 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0645\u0637\u0645\u0626\u0646 \u0634\u0648\u06CC\u062F \u0641\u0627\u06CC\u0644 \u062E\u0631\u0648\u062C\u06CC \xAB\u06AF\u0632\u0627\u0631\u0634 \u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC\u060C \u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647 \u06CC\u0627 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A\xBB \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F."
    );
  }
  const { headerIdx, cols } = detected;
  const titleParts = [];
  for (let i = 0; i < headerIdx; i++) {
    const line = (matrix[i] || []).map((c) => normalizeCellText(c)).filter(Boolean).join(" ");
    if (line) titleParts.push(line);
  }
  const title = titleParts.join(" \u2014 ") || "\u06AF\u0632\u0627\u0631\u0634 \u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A";
  const fileCategory = detectReportCategory(title, fileName, cols);
  const warnings = [];
  const rows = [];
  const seenKeys = /* @__PURE__ */ new Set();
  let duplicateInFileCount = 0;
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row) || row.every((c) => c === "" || c === null || c === void 0)) {
      continue;
    }
    const empId = normalizeEmpId(row[cols.empId]);
    if (!empId) continue;
    const reqName = cols.name >= 0 ? normalizeCellText(row[cols.name]) : "";
    const subTypeRaw = cols.subType >= 0 ? normalizeCellText(row[cols.subType]) : "";
    const subNorm = normalizeHeader(subTypeRaw).replace(/مأموریت/g, "\u0645\u0627\u0645\u0648\u0631\u06CC\u062A");
    const reqDateRaw = cols.requestDate >= 0 ? row[cols.requestDate] : "";
    const fromTime = cols.fromTime >= 0 ? parseTimeCell(row[cols.fromTime]) : "";
    const toTime = cols.toTime >= 0 ? parseTimeCell(row[cols.toTime]) : "";
    const reqDateParsed = parseDateCell(reqDateRaw);
    let rowType;
    if (overrideType) {
      rowType = overrideType;
    } else if (subNorm.includes("\u0645\u0627\u0645\u0648\u0631\u06CC\u062A") || subNorm.includes("mission")) {
      rowType = "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A";
    } else if (subNorm.includes("\u0633\u0627\u0639\u062A\u06CC") && (fromTime || toTime || cols.duration >= 0)) {
      rowType = "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC";
    } else if (fileCategory === "mission") {
      rowType = "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A";
    } else if (fileCategory === "hourly") {
      rowType = "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC";
    } else {
      rowType = "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647";
    }
    const useDateRaw = cols.useDate >= 0 ? row[cols.useDate] : "";
    const fromDateRaw = cols.dateFrom >= 0 ? row[cols.dateFrom] : "";
    const toDateRaw = cols.dateTo >= 0 ? row[cols.dateTo] : "";
    const startParsed = (rowType === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? parseDateCell(useDateRaw) || parseDateCell(fromDateRaw) : parseDateCell(fromDateRaw) || parseDateCell(useDateRaw)) || reqDateParsed;
    if (!startParsed) {
      warnings.push(`\u0631\u062F\u06CC\u0641 ${r + 1}: \u062A\u0627\u0631\u06CC\u062E \u0628\u0631\u0627\u06CC \u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC ${empId} \u0642\u0627\u0628\u0644 \u062A\u0634\u062E\u06CC\u0635 \u0646\u0628\u0648\u062F \u0648 \u0631\u062F \u0634\u062F.`);
      continue;
    }
    let endParsed = rowType === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? startParsed : parseDateCell(toDateRaw) || startParsed;
    if (endParsed.iso < startParsed.iso) {
      endParsed = startParsed;
    }
    const rawDays = cols.daysCount >= 0 ? Number(normalizeCellText(row[cols.daysCount])) : NaN;
    const computedSpanDays = Math.max(1, diffDaysIso(startParsed.iso, endParsed.iso) + 1);
    const daysCount = rowType === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? 0 : Number.isFinite(rawDays) && rawDays > 0 ? Math.round(rawDays) : computedSpanDays;
    const durationRaw = cols.duration >= 0 ? row[cols.duration] : "";
    const { hours, text: durationText } = rowType === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? parseDurationHours(durationRaw, fromTime, toTime) : { hours: 0, text: "" };
    if (rowType === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" && hours <= 0) {
      warnings.push(`\u0631\u062F\u06CC\u0641 ${r + 1}: \u0645\u062F\u062A \u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC \u0628\u0631\u0627\u06CC \u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC ${empId} \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A \u0648 \u0631\u062F \u0634\u062F.`);
      continue;
    }
    const status = cols.status >= 0 ? normalizeCellText(row[cols.status]) : "\u062A\u0627\u06CC\u06CC\u062F \u0646\u0647\u0627\u06CC\u06CC";
    const isApproved = cols.status >= 0 ? isApprovedLeaveStatus(status) : true;
    const rowNumRaw = cols.rowNum >= 0 ? Number(normalizeCellText(row[cols.rowNum])) : NaN;
    const rowNumber = Number.isFinite(rowNumRaw) && rowNumRaw > 0 ? Math.trunc(rowNumRaw) : rows.length + 1;
    const key = makeLeaveDedupKey(
      empId,
      rowType,
      startParsed.iso,
      endParsed.iso,
      fromTime,
      toTime,
      hours
    );
    if (seenKeys.has(key)) {
      duplicateInFileCount++;
      continue;
    }
    seenKeys.add(key);
    rows.push({
      rowNumber,
      emp_id: empId,
      requester_name: reqName || `\u067E\u0631\u0633\u0646\u0644 ${empId}`,
      leave_type: rowType,
      sub_type: subTypeRaw,
      request_date_jalali: reqDateParsed?.jalali || "",
      use_date_jalali: startParsed.jalali || "",
      use_date_iso: startParsed.iso,
      date_to_jalali: endParsed.jalali || "",
      date_to_iso: endParsed.iso,
      days_count: daysCount,
      from_time: fromTime,
      to_time: toTime,
      duration_text: durationText,
      hours,
      status,
      is_approved: isApproved,
      note: buildLeaveNote({
        leave_type: rowType,
        sub_type: subTypeRaw,
        days_count: daysCount,
        from_time: fromTime,
        to_time: toTime,
        duration_text: durationText,
        status
      })
    });
  }
  const hourlyCount = rows.filter((x) => x.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC").length;
  const dailyCount = rows.filter((x) => x.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647").length;
  const missionCount = rows.filter((x) => x.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A").length;
  const presentCats = [
    hourlyCount > 0 ? "hourly" : null,
    dailyCount > 0 ? "daily" : null,
    missionCount > 0 ? "mission" : null
  ].filter(Boolean);
  const detectedCategory = overrideType ? overrideType === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? "hourly" : overrideType === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? "mission" : "daily" : presentCats.length > 1 ? "mixed" : presentCats[0] || fileCategory;
  const approvedCount = rows.filter((x) => x.is_approved).length;
  const pendingCount = rows.length - approvedCount;
  return {
    sheetName,
    title,
    detectedCategory,
    detectedLabel: categoryLabelFa(detectedCategory),
    rows,
    warnings,
    totalParsed: rows.length,
    approvedCount,
    pendingCount,
    duplicateInFileCount,
    hourlyCount,
    dailyCount,
    missionCount
  };
}

// src/lib/messenger-service.ts
import net from "net";
function isBlockedMetadataOrLoopbackHost(rawHost) {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host === "::1" || host === "0.0.0.0" || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
  }
  return false;
}
function isPrivateIpv4OrLocal(rawHost) {
  if (isBlockedMetadataOrLoopbackHost(rawHost)) return true;
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}
function isValidDeviceHost(rawHost) {
  const host = rawHost.trim();
  if (!host || host.length > 120) return false;
  if (isBlockedMetadataOrLoopbackHost(host)) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const m = host.match(ipv4);
  if (m) {
    return m.slice(1).every((oct) => {
      const n = Number(oct);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  return /^[a-zA-Z0-9.-]+$/.test(host);
}
function validatePublicHttpsWebhook(rawUrl) {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    if (isPrivateIpv4OrLocal(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}
function getMessengerProviderStatus() {
  const webhookRaw = process.env.MESSENGER_WEBHOOK_URL || "";
  return {
    shad: true,
    // Available via official web.shad.ir + downloadable local Playwright helper
    bale: Boolean((process.env.BALE_BOT_TOKEN || "").trim()),
    telegram: Boolean((process.env.TELEGRAM_BOT_TOKEN || "").trim()),
    eitaa: Boolean((process.env.EITAA_BOT_TOKEN || "").trim()),
    webhook: Boolean(webhookRaw.trim() && validatePublicHttpsWebhook(webhookRaw))
  };
}
function getProviderLabelFa(provider) {
  switch (provider) {
    case "shad":
      return "\u0634\u0627\u062F (Shad Web)";
    case "bale":
      return "\u0628\u0644\u0647 (Bale)";
    case "telegram":
      return "\u062A\u0644\u06AF\u0631\u0627\u0645 (Telegram)";
    case "eitaa":
      return "\u0627\u06CC\u062A\u0627 (Eitaa)";
    case "webhook":
      return "\u0648\u0628\u200C\u0647\u0648\u06A9 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC";
  }
}
function getRequiredEnvVarName(provider) {
  switch (provider) {
    case "shad":
      return "\u0627\u0628\u0632\u0627\u0631 \u0645\u062D\u0644\u06CC \u0634\u0627\u062F \u0648\u0628";
    case "bale":
      return "BALE_BOT_TOKEN";
    case "telegram":
      return "TELEGRAM_BOT_TOKEN";
    case "eitaa":
      return "EITAA_BOT_TOKEN";
    case "webhook":
      return "MESSENGER_WEBHOOK_URL";
  }
}
function redactSecret(text, secret) {
  if (!secret || secret.length < 4) return text;
  return text.split(secret).join("[***]");
}
async function sendMessengerMessage(input) {
  const { provider, chatId, text, empId, date, status } = input;
  if (provider === "shad") {
    return {
      ok: false,
      detail: "\u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0634\u0627\u062F \u0648\u0628 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0627\u0645\u0646\u06CC\u062A\u06CC \u0645\u0631\u0648\u0631\u06AF\u0631 \u0627\u0632 \u0637\u0631\u06CC\u0642 \xAB\u0627\u0628\u0632\u0627\u0631 \u0645\u062D\u0644\u06CC \u0634\u0627\u062F \u0648\u0628\xBB \u0631\u0648\u06CC \u0633\u06CC\u0633\u062A\u0645 \u0634\u0645\u0627 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F (\u0641\u0627\u06CC\u0644 \u0635\u0641 \u067E\u06CC\u0627\u0645\u200C\u0647\u0627 \u0648 \u0628\u0633\u062A\u0647 \u0627\u062C\u0631\u0627 \u0631\u0627 \u0627\u0632 \u0647\u0645\u06CC\u0646 \u0635\u0641\u062D\u0647 \u062F\u0627\u0646\u0644\u0648\u062F \u06A9\u0646\u06CC\u062F)."
    };
  }
  const cleanChatId = chatId.trim();
  if (!cleanChatId && provider !== "webhook") {
    return {
      ok: false,
      detail: "\u0634\u0646\u0627\u0633\u0647 \u0686\u062A (Chat ID) \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0633\u0646\u0644 \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9e3);
  let activeSecret = "";
  try {
    if (provider === "bale") {
      const token = (process.env.BALE_BOT_TOKEN || "").trim();
      activeSecret = token;
      if (!token) {
        return {
          ok: false,
          detail: "\u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC BALE_BOT_TOKEN \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A Secrets \u0633\u0631\u0648\u0631 \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
        };
      }
      const res2 = await fetch(`https://tapi.bale.bot/bot${encodeURIComponent(token)}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: cleanChatId, text }),
        signal: ctrl.signal
      });
      const json = await res2.json().catch(() => ({}));
      if (!res2.ok || !json.ok) {
        return {
          ok: false,
          detail: redactSecret(json.description || `\u062E\u0637\u0627\u06CC HTTP ${res2.status} \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u0628\u0644\u0647`, token)
        };
      }
      return { ok: true, detail: "\u067E\u06CC\u0627\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0631\u0628\u0627\u062A \u0628\u0644\u0647 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F." };
    }
    if (provider === "telegram") {
      const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
      activeSecret = token;
      if (!token) {
        return {
          ok: false,
          detail: "\u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC TELEGRAM_BOT_TOKEN \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A Secrets \u0633\u0631\u0648\u0631 \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
        };
      }
      const res2 = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: cleanChatId, text }),
          signal: ctrl.signal
        }
      );
      const json = await res2.json().catch(() => ({}));
      if (!res2.ok || !json.ok) {
        return {
          ok: false,
          detail: redactSecret(
            json.description || `\u062E\u0637\u0627\u06CC HTTP ${res2.status} \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062A\u0644\u06AF\u0631\u0627\u0645`,
            token
          )
        };
      }
      return { ok: true, detail: "\u067E\u06CC\u0627\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F." };
    }
    if (provider === "eitaa") {
      const token = (process.env.EITAA_BOT_TOKEN || "").trim();
      activeSecret = token;
      if (!token) {
        return {
          ok: false,
          detail: "\u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC EITAA_BOT_TOKEN \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A Secrets \u0633\u0631\u0648\u0631 \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
        };
      }
      const body = new URLSearchParams({
        chat_id: cleanChatId,
        text
      });
      const res2 = await fetch(`https://eitaayar.ir/api/${encodeURIComponent(token)}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: ctrl.signal
      });
      const json = await res2.json().catch(() => ({}));
      if (!res2.ok || json.ok === false) {
        return {
          ok: false,
          detail: redactSecret(json.description || `\u062E\u0637\u0627\u06CC HTTP ${res2.status} \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u0627\u06CC\u062A\u0627`, token)
        };
      }
      return { ok: true, detail: "\u067E\u06CC\u0627\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0627\u06CC\u062A\u0627\u06CC\u0627\u0631 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F." };
    }
    const rawUrl = (process.env.MESSENGER_WEBHOOK_URL || "").trim();
    activeSecret = rawUrl;
    if (!rawUrl) {
      return {
        ok: false,
        detail: "\u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC MESSENGER_WEBHOOK_URL \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A Secrets \u0633\u0631\u0648\u0631 \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
      };
    }
    const safeUrl = validatePublicHttpsWebhook(rawUrl);
    if (!safeUrl) {
      return {
        ok: false,
        detail: "\u0646\u0634\u0627\u0646\u06CC \u0648\u0628\u200C\u0647\u0648\u06A9 \u0628\u0627\u06CC\u062F \u06CC\u06A9 \u0622\u062F\u0631\u0633 \u0639\u0645\u0648\u0645\u06CC \u0645\u0639\u062A\u0628\u0631 \u0628\u0627 \u067E\u0631\u0648\u062A\u06A9\u0644 HTTPS \u0628\u0627\u0634\u062F."
      };
    }
    const res = await fetch(safeUrl.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text,
        emp_id: empId,
        date,
        status
      }),
      signal: ctrl.signal
    });
    if (!res.ok) {
      return { ok: false, detail: `\u0648\u0628\u200C\u0647\u0648\u06A9 \u067E\u0627\u0633\u062E \u062E\u0637\u0627\u06CC HTTP ${res.status} \u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u062F.` };
    }
    return { ok: true, detail: `\u067E\u06CC\u0627\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u0648\u0628\u200C\u0647\u0648\u06A9 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F (HTTP ${res.status}).` };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.name === "AbortError" ? "\u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u0633\u062E \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F." : err.message : "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645";
    return { ok: false, detail: redactSecret(rawMsg, activeSecret) };
  } finally {
    clearTimeout(timer);
  }
}
function scoreLatency(ms) {
  if (ms === null) return "error";
  if (ms <= 120) return "excellent";
  if (ms <= 450) return "good";
  return "poor";
}
function tcpProbeOnce(host, port, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(Math.max(1, Math.round(performance.now() - started)));
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish());
    socket.once("timeout", () => finish(new Error("timeout")));
    socket.once("error", (err) => finish(err));
    socket.connect(port, host);
  });
}
async function probeDeviceConnection(ip, port) {
  const cleanIp = ip.trim();
  const safePort = Math.max(1, Math.min(65535, Number(port) || 4370));
  if (!cleanIp) {
    return {
      id: "device",
      title: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 (ST-Face 130)",
      target: "\u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647",
      status: "unconfigured",
      latency_ms: null,
      summary: "\u0622\u06CC\u200C\u067E\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A",
      detail: "\u0628\u0631\u0627\u06CC \u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644\u060C \u0622\u06CC\u200C\u067E\u06CC \u0648 \u067E\u0648\u0631\u062A \u062F\u0633\u062A\u06AF\u0627\u0647 \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 \xAB\u062F\u0633\u062A\u06AF\u0627\u0647 \u0648 \u0641\u0627\u06CC\u0644 \u0641\u0644\u0634\xBB \u0648\u0627\u0631\u062F \u0648 \u0630\u062E\u06CC\u0631\u0647 \u06A9\u0646\u06CC\u062F."
    };
  }
  if (!isValidDeviceHost(cleanIp)) {
    return {
      id: "device",
      title: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 (ST-Face 130)",
      target: `${cleanIp}:${safePort}`,
      status: "error",
      latency_ms: null,
      summary: "\u0646\u0634\u0627\u0646\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A",
      detail: "\u0644\u0637\u0641\u0627\u064B \u0622\u06CC\u200C\u067E\u06CC \u0645\u0639\u062A\u0628\u0631 \u0634\u0628\u06A9\u0647 \u0645\u062D\u0644\u06CC (\u0645\u0627\u0646\u0646\u062F 192.168.1.201) \u06CC\u0627 \u0646\u0627\u0645 \u062F\u0627\u0645\u0646\u0647 \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F."
    };
  }
  const samples = [];
  let lastErr = "";
  const attempts = 3;
  for (let i = 0; i < attempts; i++) {
    try {
      const rtt = await tcpProbeOnce(cleanIp, safePort, 2200);
      samples.push(rtt);
    } catch (err) {
      lastErr = err instanceof Error ? err.message : "connection failed";
    }
  }
  const successRate = Math.round(samples.length / attempts * 100);
  if (samples.length === 0) {
    return {
      id: "device",
      title: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 (ST-Face 130)",
      target: `${cleanIp}:${safePort}`,
      status: "error",
      latency_ms: null,
      min_ms: null,
      max_ms: null,
      jitter_ms: null,
      success_rate: 0,
      summary: "\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F (\u06F0\u066A \u0645\u0648\u0641\u0642)",
      detail: lastErr === "timeout" ? "\u062F\u0633\u062A\u06AF\u0627\u0647 \u062F\u0631 \u0645\u0647\u0644\u062A \u0632\u0645\u0627\u0646\u06CC \u067E\u0627\u0633\u062E \u0646\u062F\u0627\u062F. \u0627\u06AF\u0631 \u0633\u0627\u0645\u0627\u0646\u0647 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u0628\u0631\u06CC \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F\u060C \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0647 \u0622\u06CC\u200C\u067E\u06CC \u062F\u0627\u062E\u0644\u06CC \u0634\u0628\u06A9\u0647 \u0634\u0631\u06A9\u062A \u0645\u0645\u06A9\u0646 \u0646\u06CC\u0633\u062A \u0648 \u0628\u0627\u06CC\u062F \u0627\u0632 \u0641\u0627\u06CC\u0644 \u0641\u0644\u0634 \u06CC\u0627 \u0627\u062C\u0631\u0627\u06CC \u0645\u062D\u0644\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F." : `\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 TCP (${lastErr}). \u0631\u0648\u0634\u0646 \u0628\u0648\u062F\u0646 \u062F\u0633\u062A\u06AF\u0627\u0647\u060C \u067E\u0648\u0631\u062A ${safePort} \u0648 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0634\u0628\u06A9\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.`
    };
  }
  const minMs = Math.min(...samples);
  const maxMs = Math.max(...samples);
  const avgMs = Math.round(samples.reduce((s, n) => s + n, 0) / samples.length);
  const jitterMs = samples.length > 1 ? maxMs - minMs : 0;
  let status = scoreLatency(avgMs);
  if (successRate < 100 && status === "excellent") status = "good";
  if (successRate < 67) status = "poor";
  return {
    id: "device",
    title: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 (ST-Face 130)",
    target: `${cleanIp}:${safePort}`,
    status,
    latency_ms: avgMs,
    min_ms: minMs,
    max_ms: maxMs,
    jitter_ms: jitterMs,
    success_rate: successRate,
    summary: status === "excellent" ? `\u06A9\u06CC\u0641\u06CC\u062A \u0639\u0627\u0644\u06CC (${avgMs}ms)` : status === "good" ? `\u06A9\u06CC\u0641\u06CC\u062A \u0645\u0646\u0627\u0633\u0628 (${avgMs}ms)` : `\u06A9\u06CC\u0641\u06CC\u062A \u0636\u0639\u06CC\u0641 / \u0646\u0627\u067E\u0627\u06CC\u062F\u0627\u0631 (${avgMs}ms)`,
    detail: `${samples.length} \u0627\u0632 ${attempts} \u0628\u0633\u062A\u0647 \u0645\u0648\u0641\u0642 \xB7 \u062D\u062F\u0627\u0642\u0644 ${minMs}ms \xB7 \u062D\u062F\u0627\u06A9\u062B\u0631 ${maxMs}ms \xB7 \u0646\u0648\u0633\u0627\u0646 (Jitter) ${jitterMs}ms`
  };
}
async function probeMessengerConnection(provider) {
  const title = `\u0633\u0631\u0648\u06CC\u0633 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u2014 ${getProviderLabelFa(provider)}`;
  const envName = getRequiredEnvVarName(provider);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5e3);
  const started = performance.now();
  try {
    if (provider === "shad") {
      const res2 = await fetch("https://web.shad.ir/", {
        method: "GET",
        signal: ctrl.signal,
        headers: { "User-Agent": "Mozilla/5.0 AttendanceProbe/1.0" }
      });
      const rtt2 = Math.max(1, Math.round(performance.now() - started));
      const st = res2.ok ? scoreLatency(rtt2) : res2.status < 500 ? "good" : "error";
      return {
        id: "messenger",
        title,
        target: "web.shad.ir",
        status: st,
        latency_ms: rtt2,
        success_rate: res2.status < 500 ? 100 : 0,
        summary: st === "excellent" ? `\u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u0634\u0627\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A (${rtt2}ms)` : st === "good" ? `\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0646\u0627\u0633\u0628 \u0628\u0647 \u0634\u0627\u062F \u0648\u0628 (${rtt2}ms)` : `\u067E\u0627\u0633\u062E \u06A9\u0646\u062F \u06CC\u0627 \u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u06CC\u0633 (${rtt2}ms)`,
        detail: `\u06A9\u062F \u0648\u0636\u0639\u06CC\u062A HTTP ${res2.status} \u0627\u0632 web.shad.ir \xB7 \u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0627 \u062D\u0633\u0627\u0628 \u0634\u062E\u0635\u06CC \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0627\u0628\u0632\u0627\u0631 \u0645\u062D\u0644\u06CC \u0634\u0627\u062F \u0648\u0628 (Playwright) \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.`
      };
    }
    if (provider === "bale" || provider === "telegram") {
      const token = (provider === "bale" ? process.env.BALE_BOT_TOKEN : process.env.TELEGRAM_BOT_TOKEN)?.trim();
      const baseHost = provider === "bale" ? "tapi.bale.bot" : "api.telegram.org";
      if (!token) {
        return {
          id: "messenger",
          title,
          target: baseHost,
          status: "unconfigured",
          latency_ms: null,
          summary: `\u0645\u062A\u063A\u06CC\u0631 ${envName} \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A`,
          detail: `\u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u06CC\u0627\u0645\u060C \u0645\u0642\u062F\u0627\u0631 ${envName} \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 Secrets \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F.`
        };
      }
      const res2 = await fetch(`https://${baseHost}/bot${encodeURIComponent(token)}/getMe`, {
        signal: ctrl.signal
      });
      const rtt2 = Math.max(1, Math.round(performance.now() - started));
      const json = await res2.json().catch(() => ({}));
      if (!res2.ok || !json.ok) {
        return {
          id: "messenger",
          title,
          target: baseHost,
          status: "error",
          latency_ms: rtt2,
          summary: `\u062E\u0637\u0627\u06CC \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A / \u067E\u0627\u0633\u062E \u0633\u0631\u0648\u0631 (HTTP ${res2.status})`,
          detail: redactSecret(
            json.description || "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u06CC\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0634\u0628\u06A9\u0647 \u0628\u0647 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.",
            token
          )
        };
      }
      const st = scoreLatency(rtt2);
      return {
        id: "messenger",
        title,
        target: baseHost,
        status: st,
        latency_ms: rtt2,
        success_rate: 100,
        summary: `\u0645\u062A\u0635\u0644 \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u0631\u0633\u0627\u0644 (${rtt2}ms)`,
        detail: json.result?.username ? `\u0631\u0628\u0627\u062A \u0641\u0639\u0627\u0644: @${json.result.username} \xB7 \u0632\u0645\u0627\u0646 \u067E\u0627\u0633\u062E: ${rtt2}ms` : `\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0628\u0631\u0642\u0631\u0627\u0631 \u0634\u062F (${rtt2}ms).`
      };
    }
    if (provider === "eitaa") {
      const token = (process.env.EITAA_BOT_TOKEN || "").trim();
      if (!token) {
        return {
          id: "messenger",
          title,
          target: "eitaayar.ir",
          status: "unconfigured",
          latency_ms: null,
          summary: `\u0645\u062A\u063A\u06CC\u0631 ${envName} \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A`,
          detail: `\u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0627\u06CC\u062A\u0627\u06CC\u0627\u0631\u060C \u0645\u0642\u062F\u0627\u0631 ${envName} \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 Secrets \u0633\u0631\u0648\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.`
        };
      }
      const res2 = await fetch("https://eitaayar.ir", { method: "HEAD", signal: ctrl.signal });
      const rtt2 = Math.max(1, Math.round(performance.now() - started));
      const st = res2.ok ? scoreLatency(rtt2) : "poor";
      return {
        id: "messenger",
        title,
        target: "eitaayar.ir",
        status: st,
        latency_ms: rtt2,
        success_rate: res2.ok ? 100 : 0,
        summary: `\u0633\u0631\u0648\u0631 \u0627\u06CC\u062A\u0627\u06CC\u0627\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A (${rtt2}ms)`,
        detail: `\u06A9\u062F \u0648\u0636\u0639\u06CC\u062A HTTP ${res2.status} \xB7 \u06A9\u0644\u06CC\u062F \u0627\u062A\u0635\u0627\u0644 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0634\u062F\u0647 \u0627\u0633\u062A.`
      };
    }
    const rawUrl = (process.env.MESSENGER_WEBHOOK_URL || "").trim();
    if (!rawUrl) {
      return {
        id: "messenger",
        title,
        target: "Webhook HTTPS",
        status: "unconfigured",
        latency_ms: null,
        summary: `\u0645\u062A\u063A\u06CC\u0631 ${envName} \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A`,
        detail: `\u0628\u0631\u0627\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0648\u0628\u200C\u0647\u0648\u06A9 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC\u060C \u0646\u0634\u0627\u0646\u06CC HTTPS \u0645\u0639\u062A\u0628\u0631 \u0631\u0627 \u062F\u0631 ${envName} \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F.`
      };
    }
    const safeUrl = validatePublicHttpsWebhook(rawUrl);
    if (!safeUrl) {
      return {
        id: "messenger",
        title,
        target: "Webhook HTTPS",
        status: "error",
        latency_ms: null,
        summary: "\u0646\u0634\u0627\u0646\u06CC \u0648\u0628\u200C\u0647\u0648\u06A9 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u06CC\u0627 \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0627\u0633\u062A",
        detail: "\u0648\u0628\u200C\u0647\u0648\u06A9 \u0628\u0627\u06CC\u062F \u06CC\u06A9 \u062F\u0627\u0645\u0646\u0647 \u0639\u0645\u0648\u0645\u06CC \u0628\u0627 \u067E\u0631\u0648\u062A\u06A9\u0644 HTTPS \u0628\u0627\u0634\u062F."
      };
    }
    const res = await fetch(safeUrl.origin, { method: "HEAD", signal: ctrl.signal });
    const rtt = Math.max(1, Math.round(performance.now() - started));
    return {
      id: "messenger",
      title,
      target: safeUrl.host,
      status: scoreLatency(rtt),
      latency_ms: rtt,
      success_rate: res.status < 500 ? 100 : 0,
      summary: `\u062F\u0627\u0645\u0646\u0647 \u0648\u0628\u200C\u0647\u0648\u06A9 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A (${rtt}ms)`,
      detail: `\u06A9\u062F \u0648\u0636\u0639\u06CC\u062A HTTP ${res.status} \u0627\u0632 ${safeUrl.host}`
    };
  } catch (err) {
    const rtt = Math.max(1, Math.round(performance.now() - started));
    const msg = err instanceof Error && err.name === "AbortError" ? "\u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u0633\u062E \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F." : "\u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
    return {
      id: "messenger",
      title,
      target: getProviderLabelFa(provider),
      status: "error",
      latency_ms: rtt,
      success_rate: 0,
      summary: "\u062E\u0637\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646",
      detail: msg
    };
  } finally {
    clearTimeout(timer);
  }
}
async function probeHolidayApi() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  const started = performance.now();
  try {
    const res = await fetch("https://holidayapi.ir/jalali/1405/1/1", {
      signal: ctrl.signal,
      headers: { "User-Agent": "AttendanceApp/1.0" }
    });
    const rtt = Math.max(1, Math.round(performance.now() - started));
    if (!res.ok) {
      return {
        id: "holidays",
        title: "\u0633\u0631\u0648\u06CC\u0633 \u0622\u0646\u0644\u0627\u06CC\u0646 \u062A\u0642\u0648\u06CC\u0645 \u0648 \u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u0631\u0633\u0645\u06CC",
        target: "holidayapi.ir",
        status: "poor",
        latency_ms: rtt,
        success_rate: 0,
        summary: `\u067E\u0627\u0633\u062E \u063A\u06CC\u0631\u0639\u0627\u062F\u06CC (HTTP ${res.status})`,
        detail: "\u062F\u0631 \u0635\u0648\u0631\u062A \u0642\u0637\u0639 \u0633\u0631\u0648\u06CC\u0633 \u0622\u0646\u0644\u0627\u06CC\u0646\u060C \u0633\u0627\u0645\u0627\u0646\u0647 \u0628\u0647\u200C\u0637\u0648\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \u0628\u0627\u0646\u06A9 \u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u062F\u0627\u062E\u0644\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F."
      };
    }
    const st = scoreLatency(rtt);
    return {
      id: "holidays",
      title: "\u0633\u0631\u0648\u06CC\u0633 \u0622\u0646\u0644\u0627\u06CC\u0646 \u062A\u0642\u0648\u06CC\u0645 \u0648 \u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u0631\u0633\u0645\u06CC",
      target: "holidayapi.ir",
      status: st,
      latency_ms: rtt,
      success_rate: 100,
      summary: st === "excellent" ? `\u0639\u0627\u0644\u06CC (${rtt}ms)` : st === "good" ? `\u0645\u0646\u0627\u0633\u0628 (${rtt}ms)` : `\u06A9\u0646\u062F (${rtt}ms)`,
      detail: `\u062F\u0631\u06CC\u0627\u0641\u062A \u0645\u0648\u0641\u0642 \u067E\u0627\u0633\u062E \u062A\u0642\u0648\u06CC\u0645 \u062F\u0631 ${rtt} \u0645\u06CC\u0644\u06CC\u200C\u062B\u0627\u0646\u06CC\u0647`
    };
  } catch {
    return {
      id: "holidays",
      title: "\u0633\u0631\u0648\u06CC\u0633 \u0622\u0646\u0644\u0627\u06CC\u0646 \u062A\u0642\u0648\u06CC\u0645 \u0648 \u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u0631\u0633\u0645\u06CC",
      target: "holidayapi.ir",
      status: "error",
      latency_ms: null,
      success_rate: 0,
      summary: "\u0639\u062F\u0645 \u062F\u0633\u062A\u0631\u0633\u06CC \u0622\u0646\u0644\u0627\u06CC\u0646",
      detail: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 holidayapi.ir \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F\u061B \u0628\u0627\u0646\u06A9 \u062A\u0642\u0648\u06CC\u0645 \u062F\u0627\u062E\u0644\u06CC \u0633\u0627\u0645\u0627\u0646\u0647 \u0641\u0639\u0627\u0644 \u0648 \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A."
    };
  } finally {
    clearTimeout(timer);
  }
}
async function runConnectionDiagnostics(options) {
  const testedAt = (/* @__PURE__ */ new Date()).toISOString().replace("T", " ").slice(0, 19);
  const serverStart = performance.now();
  const serverCheck = {
    id: "server",
    title: "\u0633\u0631\u0648\u0631 \u062F\u0627\u062E\u0644\u06CC \u0648 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0633\u0627\u0645\u0627\u0646\u0647",
    target: "Local API / JSON Store",
    status: "excellent",
    latency_ms: Math.max(1, Math.round(performance.now() - serverStart) + 2),
    success_rate: 100,
    summary: "\u0633\u0627\u0644\u0645 \u0648 \u0622\u0645\u0627\u062F\u0647 \u067E\u0627\u0633\u062E\u200C\u062F\u0647\u06CC",
    detail: `\u062A\u0639\u062F\u0627\u062F \u06A9\u0644 \u0631\u06A9\u0648\u0631\u062F\u0647\u0627\u06CC \u062A\u0631\u062F\u062F \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647: ${options.recordCount.toLocaleString("fa-IR")}`
  };
  const skippedDeviceCheck = options.skipDeviceProbe ? {
    id: "device",
    title: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 ST-Face 130",
    target: "\u0645\u062D\u062F\u0648\u062F \u0628\u0647 \u0633\u0631\u0648\u0631 \u0627\u062F\u0645\u06CC\u0646",
    status: "unconfigured",
    latency_ms: null,
    summary: "\u0627\u06CC\u0632\u0648\u0644\u0647 (\u0628\u062F\u0648\u0646 \u062A\u0645\u0627\u0633 \u0645\u0633\u062A\u0642\u06CC\u0645)",
    detail: options.skipDeviceReason || "\u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u062A\u062F\u0627\u062E\u0644 \u0628\u0627 \u062F\u0633\u062A\u06AF\u0627\u0647\u060C \u0627\u06CC\u0646 \u0628\u0631\u0631\u0633\u06CC \u0641\u0642\u0637 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 (\u0627\u062F\u0645\u06CC\u0646) \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F."
  } : null;
  if (options.scope === "device") {
    const devCheck = skippedDeviceCheck || await probeDeviceConnection(options.deviceIp, options.devicePort);
    const score = devCheck.status === "excellent" ? 100 : devCheck.status === "good" ? 82 : devCheck.status === "poor" ? 50 : devCheck.status === "unconfigured" ? 60 : 20;
    return {
      tested_at: testedAt,
      overall_status: devCheck.status,
      overall_score: score,
      checks: [devCheck]
    };
  }
  const [deviceCheck, messengerCheck, holidayCheck] = await Promise.all([
    skippedDeviceCheck ? Promise.resolve(skippedDeviceCheck) : probeDeviceConnection(options.deviceIp, options.devicePort),
    probeMessengerConnection(options.messengerProvider),
    probeHolidayApi()
  ]);
  const checks = [serverCheck, deviceCheck, messengerCheck, holidayCheck];
  const scoreMap = {
    excellent: 100,
    good: 80,
    poor: 50,
    unconfigured: 65,
    error: 20
  };
  const totalScore = Math.round(
    checks.reduce((sum, c) => sum + scoreMap[c.status], 0) / checks.length
  );
  const overallStatus = checks.some((c) => c.status === "error") ? totalScore >= 60 ? "poor" : "error" : totalScore >= 85 ? "excellent" : totalScore >= 68 ? "good" : "poor";
  return {
    tested_at: testedAt,
    overall_status: overallStatus,
    overall_score: totalScore,
    checks
  };
}

// src/lib/portal-links.ts
var DEFAULT_OFFICE_AUTOMATION_URL = "http://172.21.15.2";
var DEFAULT_OFFICE_AUTOMATION_LABEL = "\u0627\u062A\u0648\u0645\u0627\u0633\u06CC\u0648\u0646 \u0627\u062F\u0627\u0631\u06CC";
var DEFAULT_MY_MEDU_URL = "https://my.medu.ir";
function looksLikeLocalOrIpHost(raw) {
  const hostPart = raw.split("/")[0].split(":")[0].toLowerCase();
  if (hostPart === "localhost") return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostPart)) return true;
  return false;
}
function normalizeSafeExternalUrl(raw) {
  if (raw === void 0 || raw === null) return "";
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^(javascript|data|vbscript|file|blob):/i.test(trimmed)) {
    return null;
  }
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate) && !looksLikeLocalOrIpHost(candidate)) {
      return null;
    }
    candidate = looksLikeLocalOrIpHost(candidate) ? `http://${candidate}` : `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname || parsed.hostname.length > 253) return null;
    return parsed.href.replace(/\/$/, "") === parsed.origin ? parsed.origin : parsed.href;
  } catch {
    return null;
  }
}
function sanitizeEssentialApps(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < 20; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 60) : "";
    const url = normalizeSafeExternalUrl(item.url);
    const description = typeof item.description === "string" ? item.description.trim().slice(0, 120) : "";
    if (!title || !url) continue;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 40) : `app-${i + 1}-${Date.now()}`;
    out.push({ id, title, url, description });
  }
  return out;
}
function resolvePortalLinks(settings) {
  const officeNorm = normalizeSafeExternalUrl(settings?.office_automation_url);
  const myMeduNorm = normalizeSafeExternalUrl(settings?.my_medu_url);
  const label = typeof settings?.office_automation_label === "string" && settings.office_automation_label.trim() ? settings.office_automation_label.trim().slice(0, 50) : DEFAULT_OFFICE_AUTOMATION_LABEL;
  return {
    office_automation_url: officeNorm || DEFAULT_OFFICE_AUTOMATION_URL,
    office_automation_label: label,
    my_medu_url: myMeduNorm || DEFAULT_MY_MEDU_URL,
    essential_apps: sanitizeEssentialApps(settings?.essential_apps)
  };
}

// src/lib/seed.ts
function createEmptyDatabase() {
  return {
    settings: {
      device_ip: "",
      device_port: 4370,
      comm_key: 0,
      auto_sync_minutes: 5,
      last_sync_at: "",
      last_sync_status: "\u0647\u0646\u0648\u0632 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
      company_name: "\u0633\u0627\u0632\u0645\u0627\u0646 \u0645\u0646"
    },
    shifts: [],
    groups: [],
    employees: [],
    logs: [],
    leaves: [],
    holidays: [],
    schedule_overrides: [],
    messenger: {
      provider: "shad",
      default_chat_id: "",
      group_name: "",
      group_send_mode: "combined",
      notify_incomplete: true,
      notify_absent: true,
      notify_delay: false,
      message_template: "\u0647\u0645\u06A9\u0627\u0631 \u06AF\u0631\u0627\u0645\u06CC {name} (\u06A9\u062F {emp_id})\n\u062F\u0631 \u062A\u0627\u0631\u06CC\u062E {date} \u0648\u0636\u0639\u06CC\u062A \u062A\u0631\u062F\u062F \u0634\u0645\u0627 \xAB{status}\xBB \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.\n\u062A\u0631\u062F\u062F\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647: {punches}\n\u0633\u0627\u0639\u062A \u06A9\u0627\u0631\u06CC: {shift}\n\u0644\u0637\u0641\u0627\u064B \u062F\u0631 \u0635\u0648\u0631\u062A \u0641\u0631\u0627\u0645\u0648\u0634\u06CC \u062B\u0628\u062A \u0633\u0627\u0639\u062A \u06CC\u0627 \u062F\u0627\u0634\u062A\u0646 \u0645\u0631\u062E\u0635\u06CC/\u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u060C \u062C\u0647\u062A \u062A\u0639\u06CC\u06CC\u0646 \u0648\u0636\u0639\u06CC\u062A \u0627\u0642\u062F\u0627\u0645 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F."
    },
    messenger_logs: [],
    nextShiftId: 1,
    nextGroupId: 1,
    nextLogId: 1,
    nextLeaveId: 1,
    nextScheduleOverrideId: 1,
    nextMessengerLogId: 1
  };
}

// src/lib/shad-helper.ts
var SHAD_REQUIREMENTS_TXT = `playwright>=1.49.0
`;
var SHAD_RUN_BAT = `@echo off
chcp 65001 >nul
title \u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 - \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0634\u0627\u062F \u0648\u0628
echo ================================================================
echo   \u0627\u0628\u0632\u0627\u0631 \u0645\u062D\u0644\u06CC \u0627\u0631\u0633\u0627\u0644 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0627\u0632 \u0637\u0631\u06CC\u0642 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0634\u0627\u062F (web.shad.ir)
echo ================================================================
echo.

where python >nul 2>&1
if errorlevel 1 (
  echo [\u062E\u0637\u0627] \u067E\u0627\u06CC\u062A\u0648\u0646 \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u06CC\u0633\u062A\u0645 \u0646\u0635\u0628 \u0646\u06CC\u0633\u062A.
  echo \u0644\u0637\u0641\u0627\u064B \u0627\u0628\u062A\u062F\u0627 Python 3.10+ \u0631\u0627 \u0627\u0632 python.org \u0646\u0635\u0628 \u06A9\u0646\u06CC\u062F \u0648 \u06AF\u0632\u06CC\u0646\u0647 Add to PATH \u0631\u0627 \u0628\u0632\u0646\u06CC\u062F.
  pause
  exit /b 1
)

if not exist ".venv" (
  echo [\u06F1/\u06F3] \u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u0645\u062D\u06CC\u0637 \u0645\u062C\u0632\u0627\u06CC \u067E\u0627\u06CC\u062A\u0648\u0646...
  python -m venv .venv
)

call .venv\\Scripts\\activate.bat

echo [\u06F2/\u06F3] \u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u0648 \u0646\u0635\u0628 \u067E\u06CC\u0634\u200C\u0646\u06CC\u0627\u0632\u0647\u0627 (Playwright \u0648 \u0645\u0631\u0648\u0631\u06AF\u0631 Chromium)...
python -m pip install --upgrade pip >nul 2>&1
python -m pip install -r requirements-shad.txt
python -m playwright install chromium

echo.
echo [\u06F3/\u06F3] \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u06CC \u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u0631\u0633\u0627\u0644 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0634\u0627\u062F...
echo.
python shad_sender.py
echo.
pause
`;
var SHAD_README_TXT = `\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0627\u0628\u0632\u0627\u0631 \u0645\u062D\u0644\u06CC \u0627\u0631\u0633\u0627\u0644 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0634\u0627\u062F (web.shad.ir)
=======================================================================

\u0686\u0631\u0627 \u0627\u06CC\u0646 \u0627\u0628\u0632\u0627\u0631 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0645\u062D\u0644\u06CC \u0631\u0648\u06CC \u06A9\u0627\u0645\u067E\u06CC\u0648\u062A\u0631 \u0634\u0645\u0627 \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F\u061F
- \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0642\u0648\u0627\u0646\u06CC\u0646 \u0627\u0645\u0646\u06CC\u062A\u06CC \u0645\u0631\u0648\u0631\u06AF\u0631\u0647\u0627 \u0648 \u062D\u0631\u06CC\u0645 \u062E\u0635\u0648\u0635\u06CC \u0634\u0645\u0627\u060C \u06CC\u06A9 \u0648\u0628\u200C\u0633\u0627\u06CC\u062A \u062F\u06CC\u06AF\u0631 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F
  \u0645\u0633\u062A\u0642\u06CC\u0645\u0627\u064B \u062F\u0627\u062E\u0644 \u0635\u0641\u062D\u0647 web.shad.ir \u06A9\u0646\u062A\u0631\u0644 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F \u06CC\u0627 \u0628\u0647 \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u06AF\u06CC\u0631\u062F.
- \u0628\u0627 \u0627\u062C\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0627\u0628\u0632\u0627\u0631 \u0631\u0648\u06CC \u0633\u06CC\u0633\u062A\u0645 \u062E\u0648\u062F\u062A\u0627\u0646\u060C \u0645\u0631\u0648\u0631\u06AF\u0631 \u0631\u0633\u0645\u06CC \u06A9\u0631\u0648\u0645\u06CC\u0648\u0645 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0633\u0627\u06CC\u062A
  https://web.shad.ir/ \u0631\u0627 \u0628\u0627\u0632 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u0634\u0645\u0627 \u0628\u0627 \u062D\u0633\u0627\u0628 \u0634\u062E\u0635\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0648\u0627\u0631\u062F \u0645\u06CC\u200C\u0634\u0648\u06CC\u062F.
  \u0647\u06CC\u0686 \u0634\u0645\u0627\u0631\u0647 \u062A\u0644\u0641\u0646\u060C \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u06CC\u0627 \u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u067E\u06CC\u0627\u0645\u06A9\u06CC \u0628\u0647 \u0647\u06CC\u0686 \u0633\u0631\u0648\u0631 \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0631\u0633\u0627\u0644 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.

\u0645\u0631\u0627\u062D\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647:
1. \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0641\u0634\u0631\u062F\u0647 \u0631\u0627 \u062F\u0631 \u06CC\u06A9 \u067E\u0648\u0634\u0647 \u062F\u0644\u062E\u0648\u0627\u0647 (\u0645\u062B\u0644\u0627\u064B Desktop\\shad-sender) \u0627\u06A9\u0633\u062A\u0631\u06A9\u062A \u06A9\u0646\u06CC\u062F.
2. \u0627\u0632 \u062A\u0628 \xAB\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0648 \u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644\xBB \u062F\u0631 \u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628\u060C \u062F\u06A9\u0645\u0647
   \xAB\u062F\u0627\u0646\u0644\u0648\u062F \u0635\u0641 \u067E\u06CC\u0627\u0645\u200C\u0647\u0627\u06CC \u0634\u0627\u062F (shad-queue.json)\xBB \u0631\u0627 \u0628\u0632\u0646\u06CC\u062F \u0648 \u0641\u0627\u06CC\u0644 \u062F\u0627\u0646\u0644\u0648\u062F\u0634\u062F\u0647 \u0631\u0627
   \u062F\u0631 \u06A9\u0646\u0627\u0631 \u0647\u0645\u06CC\u0646 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u06A9\u067E\u06CC \u06A9\u0646\u06CC\u062F.
3. \u0641\u0627\u06CC\u0644 run_shad.bat \u0631\u0627 \u062F\u0648\u0628\u0627\u0631 \u06A9\u0644\u06CC\u06A9 \u06A9\u0646\u06CC\u062F. (\u062F\u0631 \u0644\u06CC\u0646\u0648\u06A9\u0633/\u0645\u06A9: python3 shad_sender.py)
4. \u0628\u0627\u0631 \u0627\u0648\u0644\u060C \u067E\u0646\u062C\u0631\u0647 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0631\u0648\u06CC https://web.shad.ir/ \u0628\u0627\u0632 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0628\u0627 \u062D\u0633\u0627\u0628 \u0634\u0627\u062F \u062E\u0648\u062F\u062A\u0627\u0646
   \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F (\u0634\u0645\u0627\u0631\u0647 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0648 \u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F)\u060C \u0633\u067E\u0633 \u062F\u0631 \u067E\u0646\u062C\u0631\u0647 \u0645\u0634\u06A9\u06CC \u06A9\u0644\u06CC\u062F Enter \u0631\u0627 \u0628\u0632\u0646\u06CC\u062F.
   \u0646\u0634\u0633\u062A \u0648\u0631\u0648\u062F \u0634\u0645\u0627 \u062F\u0627\u062E\u0644 \u067E\u0648\u0634\u0647 \u0645\u062D\u0644\u06CC shad-profile \u0630\u062E\u06CC\u0631\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u062A\u0627 \u062F\u0641\u0639\u0627\u062A \u0628\u0639\u062F\u06CC \u0646\u06CC\u0627\u0632\u06CC
   \u0628\u0647 \u0644\u0627\u06AF\u06CC\u0646 \u0645\u062C\u062F\u062F \u0646\u0628\u0627\u0634\u062F.
5. \u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u0632 \u0634\u0645\u0627 \u0645\u06CC\u200C\u067E\u0631\u0633\u062F \u062D\u0627\u0644\u062A \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC (Dry-Run \u0628\u062F\u0648\u0646 \u0632\u062F\u0646 \u062F\u06A9\u0645\u0647 \u0627\u0631\u0633\u0627\u0644) \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u06CC\u062F \u06CC\u0627 \u0627\u0631\u0633\u0627\u0644 \u0648\u0627\u0642\u0639\u06CC.
6. \u067E\u0633 \u0627\u0632 \u0627\u0631\u0633\u0627\u0644\u060C \u06AF\u0632\u0627\u0631\u0634 \u06A9\u0627\u0645\u0644 \u062F\u0631 \u0641\u0627\u06CC\u0644 shad-results.json \u0630\u062E\u06CC\u0631\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0622\u0646 \u0631\u0627
   \u062F\u0631 \u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u06A9\u0646\u06CC\u062F \u062A\u0627 \u062F\u0631 \xAB\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0627\u0631\u0633\u0627\u0644 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC\u200C\u0647\u0627\xBB \u062B\u0628\u062A \u0634\u0648\u062F.

\u0646\u06A9\u0627\u062A \u0645\u0647\u0645:
- \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u062F\u0642\u06CC\u0642\u200C\u062A\u0631\u060C \u062F\u0631 \u0641\u0631\u0645 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0647\u0631 \u067E\u0631\u0633\u0646\u0644 \u062F\u0631 \u0633\u0627\u0645\u0627\u0646\u0647\u060C \u0622\u06CC\u062F\u06CC \u0634\u0627\u062F (\u0645\u062B\u0644\u0627\u064B @ali_rezaei)
  \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647 \u062A\u0645\u0627\u0633 \u062F\u0642\u06CC\u0642 \u0627\u0648 \u0631\u0627 \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F.
- \u0627\u06AF\u0631 \u0628\u0631\u0627\u06CC \u06CC\u06A9\u06CC \u0627\u0632 \u0645\u062E\u0627\u0637\u0628\u06CC\u0646 \u0686\u0646\u062F \u0646\u062A\u06CC\u062C\u0647 \u06CC\u0627 \u0647\u06CC\u0686 \u0646\u062A\u06CC\u062C\u0647\u200C\u0627\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F\u060C \u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u0632 \u0634\u0645\u0627 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u062F
  \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062F\u0633\u062A\u06CC \u0645\u062E\u0627\u0637\u0628 \u0631\u0627 \u062F\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F \u0648 Enter \u0628\u0632\u0646\u06CC\u062F \u062A\u0627 \u067E\u06CC\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u0648\u062F.
- \u0627\u06CC\u0646 \u0627\u0628\u0632\u0627\u0631 \u0635\u0631\u0641\u0627\u064B \u0628\u0627 \u062A\u0623\u06CC\u06CC\u062F \u062E\u0648\u062F \u0634\u0645\u0627 \u0648 \u0631\u0648\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632
  \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0627\u0631\u0633\u0627\u0644\u060C \u0628\u06CC\u0646 \u067E\u06CC\u0627\u0645\u200C\u0647\u0627 \u0645\u06A9\u062B \u062A\u0635\u0627\u062F\u0641\u06CC \u06F4 \u062A\u0627 \u06F8 \u062B\u0627\u0646\u06CC\u0647\u200C\u0627\u06CC \u0642\u0631\u0627\u0631 \u062F\u0627\u062F\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A.
`;
var SHAD_SENDER_PY = `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
\u0627\u0628\u0632\u0627\u0631 \u0645\u062D\u0644\u06CC \u0627\u0631\u0633\u0627\u0644 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0634\u0627\u062F \u0648\u0628 (https://web.shad.ir/)
- \u0628\u0627 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0648\u0627\u0642\u0639\u06CC Chromium \u0648 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 \u0645\u0627\u0646\u062F\u06AF\u0627\u0631 \u0645\u062D\u0644\u06CC (shad-profile) \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F.
- \u0648\u0631\u0648\u062F \u0628\u0647 \u062D\u0633\u0627\u0628 \u0634\u0627\u062F \u0641\u0642\u0637 \u062A\u0648\u0633\u0637 \u062E\u0648\u062F \u06A9\u0627\u0631\u0628\u0631 \u0648 \u0631\u0648\u06CC \u0633\u0627\u06CC\u062A \u0631\u0633\u0645\u06CC https://web.shad.ir/ \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.
- \u067E\u0633 \u0627\u0632 \u067E\u0627\u06CC\u0627\u0646 \u0627\u0631\u0633\u0627\u0644\u060C \u0641\u0627\u06CC\u0644 shad-results.json \u0631\u0627 \u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0633\u0627\u0645\u0627\u0646\u0647 \u062A\u0648\u0644\u06CC\u062F \u0645\u06CC\u200C\u06A9\u0646\u062F.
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
    'input[placeholder*="\u062C\u0633\u062A\u062C\u0648"]',
    'input[placeholder*="\u062C\u0633\u062A\u200C\u0648\u062C\u0648"]',
    'input[placeholder*="Search" i]',
    '.input-search input',
    '[contenteditable="true"][aria-label*="\u062C\u0633\u062A\u062C\u0648"]',
]

COMPOSER_SELECTORS = [
    'div.input-message-input[contenteditable="true"]',
    'div[contenteditable="true"][data-placeholder*="\u067E\u06CC\u0627\u0645"]',
    'div[contenteditable="true"][role="textbox"]',
    'textarea[placeholder*="\u067E\u06CC\u0627\u0645"]',
    'div[contenteditable="true"]',
]

SEND_BUTTON_SELECTORS = [
    'button.btn-send',
    'button[aria-label*="\u0627\u0631\u0633\u0627\u0644"]',
    'button[aria-label*="Send" i]',
    'button[title*="\u0627\u0631\u0633\u0627\u0644"]',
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
        print(f"[\u062E\u0637\u0627] \u0641\u0627\u06CC\u0644 \u0635\u0641 \u067E\u06CC\u0627\u0645\u200C\u0647\u0627 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F: {path}")
        print("\u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u062A\u0628 \xAB\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0648 \u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644\xBB \u0633\u0627\u0645\u0627\u0646\u0647\u060C \u0641\u0627\u06CC\u0644 shad-queue.json \u0631\u0627 \u062F\u0627\u0646\u0644\u0648\u062F")
        print(f"\u0648 \u062F\u0631 \u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u0642\u0631\u0627\u0631 \u062F\u0647\u06CC\u062F: {BASE_DIR}")
        sys.exit(1)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[\u062E\u0637\u0627] \u0641\u0627\u06CC\u0644 JSON \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A: {exc}")
        sys.exit(1)
    items = data.get("items")
    if not isinstance(items, list) or len(items) == 0:
        print("[\u0647\u0634\u062F\u0627\u0631] \u0644\u06CC\u0633\u062A \u067E\u06CC\u0627\u0645\u200C\u0647\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0644 shad-queue.json \u062E\u0627\u0644\u06CC \u0627\u0633\u062A.")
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
    print("  \u067E\u0646\u062C\u0631\u0647 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0631\u0648\u06CC \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0634\u0627\u062F (web.shad.ir) \u0628\u0627\u0632 \u0634\u062F.")
    print("  \u06F1) \u0627\u06AF\u0631 \u0647\u0646\u0648\u0632 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 \u062E\u0648\u062F \u0646\u0634\u062F\u0647\u200C\u0627\u06CC\u062F\u060C \u0644\u0637\u0641\u0627\u064B \u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627 \u062F\u0627\u062E\u0644 \u0645\u0631\u0648\u0631\u06AF\u0631")
    print("     \u0628\u0627 \u0634\u0645\u0627\u0631\u0647 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0648 \u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u067E\u06CC\u0627\u0645\u06A9\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0644\u0627\u06AF\u06CC\u0646 \u06A9\u0646\u06CC\u062F.")
    print("  \u06F2) \u0635\u0628\u0631 \u06A9\u0646\u06CC\u062F \u0644\u06CC\u0633\u062A \u06AF\u0641\u062A\u06AF\u0648\u0647\u0627\u06CC \u0634\u0627\u062F \u06A9\u0627\u0645\u0644\u0627\u064B \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0634\u0648\u062F.")
    print("================================================================")
    input("\u0647\u0631 \u0632\u0645\u0627\u0646 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 \u0634\u0627\u062F \u0634\u062F\u06CC\u062F \u0648 \u0635\u0641\u062D\u0647 \u0686\u062A\u200C\u0647\u0627 \u0622\u0645\u0627\u062F\u0647 \u0628\u0648\u062F\u060C Enter \u0631\u0627 \u0628\u0632\u0646\u06CC\u062F... ")

    # Give SPA a moment to settle
    page.wait_for_timeout(800)


def find_and_open_contact(page, queries: List[str], emp_name: str) -> bool:
    search_box = first_visible(page, SEARCH_SELECTORS, timeout_ms=2500)
    if search_box is None:
        print(f"  [!] \u06A9\u0627\u062F\u0631 \u062C\u0633\u062A\u062C\u0648\u06CC \u0634\u0627\u062F \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F \u0628\u0631\u0627\u06CC \xAB{emp_name}\xBB.")
        ans = input("      \u0644\u0637\u0641\u0627\u064B \u0686\u062A \u0627\u06CC\u0646 \u0645\u062E\u0627\u0637\u0628 \u0631\u0627 \u062F\u0633\u062A\u06CC \u062F\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F \u0648 Enter \u0628\u0632\u0646\u06CC\u062F (\u06CC\u0627 s \u0628\u0631\u0627\u06CC \u0631\u062F \u0634\u062F\u0646): ").strip().lower()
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

    print(f"  [!] \u0645\u062E\u0627\u0637\u0628 \xAB{emp_name}\xBB \u0628\u0627 \u062C\u0633\u062A\u062C\u0648\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 ({', '.join(q for q in queries if q)}) \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.")
    ans = input("      \u0644\u0637\u0641\u0627\u064B \u0686\u062A \u0627\u06CC\u0646 \u0645\u062E\u0627\u0637\u0628 \u0631\u0627 \u062F\u0633\u062A\u06CC \u062F\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F \u0648 Enter \u0628\u0632\u0646\u06CC\u062F (\u06CC\u0627 s \u0628\u0631\u0627\u06CC \u0631\u062F \u0634\u062F\u0646): ").strip().lower()
    return ans != "s"


def send_message_in_open_chat(page, text: str, dry_run: bool) -> Dict[str, Any]:
    composer = first_visible(page, COMPOSER_SELECTORS, timeout_ms=2500)
    if composer is None:
        return {"ok": False, "detail": "\u06A9\u0627\u062F\u0631 \u062A\u0627\u06CC\u067E \u067E\u06CC\u0627\u0645 \u062F\u0631 \u0686\u062A \u0628\u0627\u0632\u0634\u062F\u0647 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F."}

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
            return {"ok": True, "detail": "\u062D\u0627\u0644\u062A \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC (Dry-Run): \u0645\u062A\u0646 \u062A\u0627\u06CC\u067E \u0634\u062F \u0648\u0644\u06CC \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F."}

        send_btn = first_visible(page, SEND_BUTTON_SELECTORS, timeout_ms=1000)
        if send_btn is not None:
            send_btn.click()
        else:
            page.keyboard.press("Enter")

        page.wait_for_timeout(700)
        return {"ok": True, "detail": "\u067E\u06CC\u0627\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u0634\u0627\u062F \u0648\u0628 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F."}
    except Exception as exc:
        return {"ok": False, "detail": f"\u062E\u0637\u0627 \u0647\u0646\u06AF\u0627\u0645 \u062A\u0627\u06CC\u067E \u06CC\u0627 \u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645: {exc}"}


def main() -> None:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("[\u062E\u0637\u0627] \u06A9\u062A\u0627\u0628\u062E\u0627\u0646\u0647 Playwright \u0646\u0635\u0628 \u0646\u06CC\u0633\u062A.")
        print("\u062F\u0633\u062A\u0648\u0631 \u0646\u0635\u0628: pip install -r requirements-shad.txt && playwright install chromium")
        sys.exit(1)

    queue_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_QUEUE_FILE
    queue_data = load_queue(queue_path)
    items: List[Dict[str, Any]] = queue_data["items"]

    print(f"\u062A\u0639\u062F\u0627\u062F \u067E\u06CC\u0627\u0645\u200C\u0647\u0627\u06CC \u0622\u0645\u0627\u062F\u0647 \u062F\u0631 \u0635\u0641: {len(items)} \u0645\u0648\u0631\u062F")
    mode = input("\u062D\u0627\u0644\u062A \u0627\u062C\u0631\u0627: [1] \u0627\u0631\u0633\u0627\u0644 \u0648\u0627\u0642\u0639\u06CC (\u067E\u06CC\u0634\u200C\u0641\u0631\u0636)  |  [2] \u062D\u0627\u0644\u062A \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0641\u0642\u0637 \u062A\u0627\u06CC\u067E: ").strip()
    dry_run = mode == "2"
    if dry_run:
        print("\xBB \u062D\u0627\u0644\u062A \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A: \u067E\u06CC\u0627\u0645\u200C\u0647\u0627 \u0641\u0642\u0637 \u062F\u0631 \u06A9\u0627\u062F\u0631 \u0686\u062A \u062A\u0627\u06CC\u067E \u0645\u06CC\u200C\u0634\u0648\u0646\u062F \u0648 \u0627\u0631\u0633\u0627\u0644 \u0646\u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")
    else:
        print("\xBB \u062D\u0627\u0644\u062A \u0627\u0631\u0633\u0627\u0644 \u0648\u0627\u0642\u0639\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A: \u067E\u06CC\u0627\u0645\u200C\u0647\u0627 \u0628\u0647 \u0645\u062E\u0627\u0637\u0628\u06CC\u0646 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0627\u0631\u0633\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")
        confirm = input("\u0622\u06CC\u0627 \u0627\u0632 \u0627\u0631\u0633\u0627\u0644 \u0648\u0627\u0642\u0639\u06CC \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645\u200C\u0647\u0627 \u0627\u0637\u0645\u06CC\u0646\u0627\u0646 \u062F\u0627\u0631\u06CC\u062F\u061F (\u0628\u0646\u0648\u06CC\u0633\u06CC\u062F yes): ").strip().lower()
        if confirm != "yes":
            print("\u0639\u0645\u0644\u06CC\u0627\u062A \u0644\u063A\u0648 \u0634\u062F.")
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
            status = str(item.get("status", "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635")).strip()
            message = str(item.get("message", "")).strip()
            chat_id = str(item.get("chat_id", "")).strip()
            phone = str(item.get("phone", "")).strip()

            print(f"\\n[{idx}/{len(items)}] \u062F\u0631 \u062D\u0627\u0644 \u067E\u0631\u062F\u0627\u0632\u0634: {emp_name} (\u06A9\u062F {emp_id})")
            if not message:
                results.append({
                    "emp_id": emp_id,
                    "emp_name": emp_name,
                    "date": date_iso,
                    "status": status,
                    "chat_id": chat_id or phone or "\u2014",
                    "message": "",
                    "ok": False,
                    "detail": "\u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u062E\u0627\u0644\u06CC \u0628\u0648\u062F.",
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
                print("  [-] \u0631\u062F \u0634\u062F.")
                results.append({
                    "emp_id": emp_id,
                    "emp_name": emp_name,
                    "date": date_iso,
                    "status": status,
                    "chat_id": chat_id or phone or "\u2014",
                    "message": message,
                    "ok": False,
                    "detail": "\u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631 \u0631\u062F \u0634\u062F \u06CC\u0627 \u0645\u062E\u0627\u0637\u0628 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.",
                })
                continue

            send_res = send_message_in_open_chat(page, message, dry_run=dry_run)
            flag = "\u2713" if send_res["ok"] else "\u2717"
            print(f"  [{flag}] {send_res['detail']}")
            results.append({
                "emp_id": emp_id,
                "emp_name": emp_name,
                "date": date_iso,
                "status": status,
                "chat_id": chat_id or phone or "\u2014",
                "message": message,
                "ok": send_res["ok"],
                "detail": send_res["detail"],
            })

            if idx < len(items):
                delay = random.uniform(4.0, 7.5) if not dry_run else 1.5
                print(f"  ... \u0645\u06A9\u062B {delay:.1f} \u062B\u0627\u0646\u06CC\u0647\u200C\u0627\u06CC \u0642\u0628\u0644 \u0627\u0632 \u0645\u062E\u0627\u0637\u0628 \u0628\u0639\u062F\u06CC")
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
        print(f"\u067E\u0627\u06CC\u0627\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A: {ok_count} \u0645\u0648\u0641\u0642 \u0627\u0632 {len(results)} \u0645\u0648\u0631\u062F.")
        print(f"\u06AF\u0632\u0627\u0631\u0634 \u062E\u0631\u0648\u062C\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F \u062F\u0631: {DEFAULT_RESULTS_FILE}")
        print("\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0631\u0627 \u062F\u0631 \u062A\u0628 \xAB\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0648 \u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644\xBB \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u06A9\u0646\u06CC\u062F.")
        print("================================================================")

        input("\u0628\u0631\u0627\u06CC \u0628\u0633\u062A\u0646 \u0645\u0631\u0648\u0631\u06AF\u0631 Enter \u0631\u0627 \u0628\u0632\u0646\u06CC\u062F... ")
        context.close()


if __name__ == "__main__":
    main()
`;

// src/lib/leave-requests.ts
var DEFAULT_ANNUAL_EARNED_LEAVE_DAYS = 30;
var DEFAULT_LEAVE_HOURS_PER_DAY = 8;
function isValidClockTime(value) {
  if (!value) return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}
function computeHoursBetweenTimes(timeFrom, timeTo) {
  if (!isValidClockTime(timeFrom) || !isValidClockTime(timeTo)) return null;
  const [fh, fm] = timeFrom.trim().split(":").map(Number);
  const [th, tm] = timeTo.trim().split(":").map(Number);
  const diffMins = th * 60 + tm - (fh * 60 + fm);
  if (diffMins <= 0) return null;
  return Math.round(diffMins / 60 * 2) / 2;
}
function countInclusiveDays(dateFrom, dateTo) {
  const from = Date.parse(`${dateFrom}T00:00:00Z`);
  const to = Date.parse(`${dateTo}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.floor((to - from) / 864e5) + 1;
}
function canUserReviewRequest(user, request) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role === "employee") return false;
  if (!user.permissions?.approve_requests) return false;
  if (request.assigned_approver_user_id) {
    return typeof user.id === "number" && request.assigned_approver_user_id === user.id;
  }
  const scope = Array.isArray(user.approver_group_ids) ? user.approver_group_ids : [];
  if (scope.length === 0) return true;
  return scope.includes(request.group_id);
}
function filterRequestsForUser(user, requests) {
  if (!user) return [];
  if (user.role === "admin") return requests;
  if (user.role === "employee") {
    return user.emp_id ? requests.filter((r) => r.emp_id === user.emp_id) : [];
  }
  if (!user.permissions?.approve_requests) return [];
  return requests.filter(
    (r) => canUserReviewRequest(user, r) || typeof user.id === "number" && r.referred_from_user_id === user.id
  );
}
function datesOverlap(aFrom, aTo, bFrom, bTo) {
  return aFrom <= bTo && bFrom <= aTo;
}
function hasOverlappingActiveRequest(requests, candidate) {
  for (const r of requests) {
    if (r.emp_id !== candidate.emp_id) continue;
    if (r.status !== "pending" && r.status !== "approved") continue;
    if (!datesOverlap(r.date_from, r.date_to, candidate.date_from, candidate.date_to)) continue;
    if (r.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" && candidate.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" && r.date_from === candidate.date_from && r.time_from && r.time_to && candidate.time_from && candidate.time_to) {
      const overlapsClock = r.time_from < candidate.time_to && candidate.time_from < r.time_to;
      if (!overlapsClock) continue;
    }
    return r;
  }
  return null;
}
function isoToJalaliYear(isoDate) {
  const [gy, gm, gd] = isoDate.split("-").map(Number);
  if (!gy || !gm || !gd) return 0;
  return gregorianToJalaliParts(gy, gm, gd).jy;
}
function inferLeaveSubtype(record) {
  if (record.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") return void 0;
  if (record.leave_subtype === "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC" || record.leave_subtype === "\u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC") {
    return record.leave_subtype;
  }
  const text = `${record.note || ""} ${record.reason || ""}`;
  if (/استعلاجی|پزشک|بیمار|درمان|گواهی\s*پزشکی/.test(text)) {
    return "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC";
  }
  return "\u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC";
}
function extractMissionHoursFromNote(note) {
  if (!note) return 0;
  const match = note.match(/ساعت\s*([01]?\d|2[0-3]):([0-5]\d)\s*تا\s*([01]?\d|2[0-3]):([0-5]\d)/);
  if (!match) return 0;
  const fromMins = Number(match[1]) * 60 + Number(match[2]);
  const toMins = Number(match[3]) * 60 + Number(match[4]);
  const diff = toMins - fromMins;
  if (diff <= 0) return 0;
  return Math.round(diff / 60 * 10) / 10;
}
function splitDaysToWholeAndHours(totalDays, hoursPerDay = DEFAULT_LEAVE_HOURS_PER_DAY) {
  const safeHpd = hoursPerDay > 0 ? hoursPerDay : DEFAULT_LEAVE_HOURS_PER_DAY;
  const totalMinutes = Math.round(totalDays * safeHpd * 60);
  const negative = totalMinutes < 0;
  const absMins = Math.abs(totalMinutes);
  const dayMins = Math.round(safeHpd * 60);
  const wholeAbs = Math.floor(absMins / dayMins);
  const remHours = Math.round(absMins % dayMins / 60 * 10) / 10;
  return {
    wholeDays: negative ? -wholeAbs : wholeAbs,
    hoursPart: remHours >= safeHpd ? 0 : remHours,
    negative
  };
}
function formatDaysAndHoursFa(totalDays, hoursPerDay = DEFAULT_LEAVE_HOURS_PER_DAY) {
  const { wholeDays, hoursPart, negative } = splitDaysToWholeAndHours(totalDays, hoursPerDay);
  const absWhole = Math.abs(wholeDays);
  const prefix = negative && (absWhole > 0 || hoursPart > 0) ? "\u2212" : "";
  if (absWhole > 0 && hoursPart > 0) {
    return `${prefix}${toPersianDigits(absWhole)} \u0631\u0648\u0632 \u0648 ${toPersianDigits(hoursPart)} \u0633\u0627\u0639\u062A`;
  }
  if (absWhole > 0) {
    return `${prefix}${toPersianDigits(absWhole)} \u0631\u0648\u0632`;
  }
  if (hoursPart > 0) {
    return `${prefix}${toPersianDigits(hoursPart)} \u0633\u0627\u0639\u062A`;
  }
  return "\u06F0 \u0631\u0648\u0632";
}
function getEmployeeBonusLeaveForYear(bonusByYear, jalaliYear) {
  if (!bonusByYear || typeof bonusByYear !== "object") return 0;
  const val = Number(bonusByYear[String(jalaliYear)]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.min(30, Math.round(val * 10) / 10);
}
function summarizeEmployeeQuota(empId, leaves, requests, todayIso, options) {
  const jy = isoToJalaliYear(todayIso);
  const baseEarnedDays = typeof options?.baseEarnedDays === "number" && options.baseEarnedDays > 0 ? Math.round(options.baseEarnedDays * 10) / 10 : DEFAULT_ANNUAL_EARNED_LEAVE_DAYS;
  const bonusEarnedDays = typeof options?.bonusEarnedDays === "number" && options.bonusEarnedDays > 0 ? Math.round(options.bonusEarnedDays * 10) / 10 : 0;
  const hoursPerDay = typeof options?.hoursPerDay === "number" && options.hoursPerDay > 0 ? options.hoursPerDay : DEFAULT_LEAVE_HOURS_PER_DAY;
  const totalEarnedDays = Math.round((baseEarnedDays + bonusEarnedDays) * 100) / 100;
  let dailyLeaveDays = 0;
  let hourlyLeaveHours = 0;
  let usedEarnedDailyDays = 0;
  let usedEarnedHourlyHours = 0;
  let sickLeaveDays = 0;
  let sickLeaveHours = 0;
  let sickLeaveCount = 0;
  let missionDays = 0;
  let missionFullDays = 0;
  let missionTimedHours = 0;
  let missionCount = 0;
  for (const lv of leaves) {
    if (lv.emp_id !== empId) continue;
    const lvYear = isoToJalaliYear(lv.date_from);
    if (lvYear !== jy) continue;
    if (lv.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
      missionCount += 1;
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      missionDays += days;
      const explicitHours = Number(lv.hours) > 0 ? Number(lv.hours) : extractMissionHoursFromNote(lv.note);
      if (explicitHours > 0) {
        missionTimedHours += explicitHours;
      } else {
        missionFullDays += days;
      }
    } else if (lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
      const hrs = Number(lv.hours) || 0;
      hourlyLeaveHours += hrs;
      const subtype = inferLeaveSubtype(lv);
      if (subtype === "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC") {
        sickLeaveHours += hrs;
        sickLeaveCount += 1;
      } else {
        usedEarnedHourlyHours += hrs;
      }
    } else {
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      dailyLeaveDays += days;
      const subtype = inferLeaveSubtype(lv);
      if (subtype === "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC") {
        sickLeaveDays += days;
        sickLeaveCount += 1;
      } else {
        usedEarnedDailyDays += days;
      }
    }
  }
  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  let pendingEarnedDays = 0;
  for (const r of requests) {
    if (r.emp_id !== empId) continue;
    const rYear = isoToJalaliYear(r.date_from);
    if (rYear !== jy) continue;
    if (r.status === "pending") {
      pendingCount += 1;
      if (r.leave_type !== "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
        const sub = inferLeaveSubtype({ leave_type: r.leave_type, leave_subtype: r.leave_subtype, note: r.reason });
        if (sub !== "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC") {
          if (r.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
            pendingEarnedDays += (Number(r.hours) || 0) / hoursPerDay;
          } else {
            pendingEarnedDays += countInclusiveDays(r.date_from, r.date_to);
          }
        }
      }
    } else if (r.status === "approved") approvedCount += 1;
    else if (r.status === "rejected") rejectedCount += 1;
  }
  const usedEarnedTotalDays = Math.round((usedEarnedDailyDays + usedEarnedHourlyHours / hoursPerDay) * 100) / 100;
  const remainingEarnedDays = Math.round((totalEarnedDays - usedEarnedTotalDays) * 100) / 100;
  const split = splitDaysToWholeAndHours(remainingEarnedDays, hoursPerDay);
  const roundedMissionHours = Math.round(missionTimedHours * 10) / 10;
  return {
    jalaliYear: jy,
    dailyLeaveDays,
    hourlyLeaveHours: Math.round(hourlyLeaveHours * 10) / 10,
    missionDays,
    pendingCount,
    approvedCount,
    rejectedCount,
    hoursPerDay,
    baseEarnedDays,
    bonusEarnedDays,
    totalEarnedDays,
    usedEarnedDailyDays,
    usedEarnedHourlyHours: Math.round(usedEarnedHourlyHours * 10) / 10,
    usedEarnedTotalDays,
    remainingEarnedDays,
    remainingEarnedWholeDays: split.wholeDays,
    remainingEarnedHoursPart: split.hoursPart,
    pendingEarnedDays: Math.round(pendingEarnedDays * 100) / 100,
    sickLeaveDays,
    sickLeaveHours: Math.round(sickLeaveHours * 10) / 10,
    sickLeaveCount,
    missionFullDays,
    missionTimedHours: roundedMissionHours,
    missionHours: roundedMissionHours,
    missionCount
  };
}
function computeRequestStats(requests) {
  let pending = 0;
  let approved = 0;
  let rejected = 0;
  let cancelled = 0;
  for (const r of requests) {
    if (r.status === "pending") pending += 1;
    else if (r.status === "approved") approved += 1;
    else if (r.status === "rejected") rejected += 1;
    else if (r.status === "cancelled") cancelled += 1;
  }
  return { total: requests.length, pending, approved, rejected, cancelled };
}
function validateLeaveRequestInput(input) {
  const leave_type = input.leave_type;
  if (leave_type !== "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647" && leave_type !== "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" && leave_type !== "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
    return { ok: false, error: "\u0646\u0648\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." };
  }
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  const date_from = typeof input.date_from === "string" ? input.date_from.trim() : "";
  const rawDateTo = typeof input.date_to === "string" ? input.date_to.trim() : "";
  const date_to = leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? date_from : rawDateTo || date_from;
  if (!isoRe.test(date_from) || !isoRe.test(date_to)) {
    return { ok: false, error: "\u062A\u0627\u0631\u06CC\u062E \u0634\u0631\u0648\u0639 \u0648 \u067E\u0627\u06CC\u0627\u0646 \u0628\u0627\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F." };
  }
  if (date_to < date_from) {
    return { ok: false, error: "\u062A\u0627\u0631\u06CC\u062E \u067E\u0627\u06CC\u0627\u0646 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0642\u0628\u0644 \u0627\u0632 \u062A\u0627\u0631\u06CC\u062E \u0634\u0631\u0648\u0639 \u0628\u0627\u0634\u062F." };
  }
  const spanDays = countInclusiveDays(date_from, date_to);
  if (spanDays <= 0 || spanDays > 180) {
    return { ok: false, error: "\u0628\u0627\u0632\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F1\u06F8\u06F0 \u0631\u0648\u0632 \u0628\u0627\u0634\u062F." };
  }
  const time_from = typeof input.time_from === "string" ? input.time_from.trim() : "";
  const time_to = typeof input.time_to === "string" ? input.time_to.trim() : "";
  if (time_from && !isValidClockTime(time_from) || time_to && !isValidClockTime(time_to)) {
    return { ok: false, error: "\u0641\u0631\u0645\u062A \u0633\u0627\u0639\u062A \u0628\u0627\u06CC\u062F \u0628\u0647\u200C\u0635\u0648\u0631\u062A HH:MM \u0628\u0627\u0634\u062F." };
  }
  if (time_from && !time_to || !time_from && time_to) {
    return { ok: false, error: "\u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 \u0648 \u067E\u0627\u06CC\u0627\u0646 \u0628\u0627\u06CC\u062F \u0647\u0631 \u062F\u0648 \u0645\u0634\u062E\u0635 \u0634\u0648\u0646\u062F." };
  }
  let hours = 0;
  if (leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
    if (time_from && time_to) {
      const computed = computeHoursBetweenTimes(time_from, time_to);
      if (computed === null || computed <= 0 || computed > 12) {
        return { ok: false, error: "\u0633\u0627\u0639\u062A \u067E\u0627\u06CC\u0627\u0646 \u0628\u0627\u06CC\u062F \u0628\u0639\u062F \u0627\u0632 \u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 (\u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F2 \u0633\u0627\u0639\u062A) \u0628\u0627\u0634\u062F." };
      }
      hours = computed;
    } else {
      const parsed = Number(input.hours);
      if (!Number.isFinite(parsed) || parsed < 0.5 || parsed > 12) {
        return { ok: false, error: "\u0645\u062F\u062A \u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u0646\u06CC\u0645 \u062A\u0627 \u06F1\u06F2 \u0633\u0627\u0639\u062A \u0628\u0627\u0634\u062F." };
      }
      hours = Math.round(parsed * 2) / 2;
    }
  } else if (leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
    if (time_from && time_to) {
      const computed = computeHoursBetweenTimes(time_from, time_to);
      if (computed === null) {
        return { ok: false, error: "\u0633\u0627\u0639\u062A \u067E\u0627\u06CC\u0627\u0646 \u0628\u0627\u06CC\u062F \u0628\u0639\u062F \u0627\u0632 \u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 \u0628\u0627\u0634\u062F." };
      }
      hours = date_from === date_to ? computed : Math.round(computed * spanDays * 10) / 10;
    } else if (input.hours !== void 0 && input.hours !== null && input.hours !== "") {
      const parsed = Number(input.hours);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 720) {
        hours = Math.round(parsed * 10) / 10;
      }
    }
  } else if (time_from && time_to) {
    const computed = computeHoursBetweenTimes(time_from, time_to);
    if (computed === null) {
      return { ok: false, error: "\u0633\u0627\u0639\u062A \u067E\u0627\u06CC\u0627\u0646 \u0628\u0627\u06CC\u062F \u0628\u0639\u062F \u0627\u0632 \u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 \u0628\u0627\u0634\u062F." };
    }
  }
  const province = typeof input.province === "string" ? input.province.trim().slice(0, 50) : "";
  const city = typeof input.city === "string" ? input.city.trim().slice(0, 50) : "";
  const letter_number = typeof input.letter_number === "string" ? input.letter_number.trim().slice(0, 60) : "";
  const rawDest = typeof input.destination === "string" ? input.destination.trim().slice(0, 120) : "";
  const locPart = [province, city].filter(Boolean).join(" - ");
  const destination = leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? rawDest ? locPart && !rawDest.includes(locPart) ? `${locPart} (${rawDest})` : rawDest : locPart : "";
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 300) : "";
  if (leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && !destination && !reason) {
    return { ok: false, error: "\u0628\u0631\u0627\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u060C \u0627\u0633\u062A\u0627\u0646/\u0634\u0647\u0631\u0633\u062A\u0627\u0646\u060C \u0645\u0642\u0635\u062F \u06CC\u0627 \u0634\u0631\u062D \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." };
  }
  let leave_subtype;
  if (leave_type !== "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
    if (input.leave_subtype === "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC" || input.leave_subtype === "\u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC") {
      leave_subtype = input.leave_subtype;
    } else {
      leave_subtype = inferLeaveSubtype({ leave_type, note: reason });
    }
  }
  return {
    ok: true,
    data: {
      leave_type,
      ...leave_subtype ? { leave_subtype } : {},
      date_from,
      date_to,
      hours,
      ...time_from && time_to ? { time_from, time_to } : {},
      ...leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && province ? { province } : {},
      ...leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && city ? { city } : {},
      ...leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && letter_number ? { letter_number } : {},
      ...leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && destination ? { destination } : {},
      reason
    }
  };
}

// src/lib/employee-analytics.ts
function clockToMins(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}/.test(hhmm)) return null;
  const [h, m] = hhmm.slice(0, 5).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}
function minsToClock(totalMins) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function buildEmployeeYearlyAnalytics(db2, employee, todayIso, quota) {
  const [ty, tm, td] = todayIso.split("-").map(Number);
  const todayJalali = gregorianToJalaliParts(ty, tm, td);
  const jy = todayJalali.jy;
  const yearStartIso = jalaliToGregorian(`${jy}/01/01`);
  const dateTo = todayIso >= yearStartIso ? todayIso : yearStartIso;
  const empLogs = db2.logs.filter((l) => l.emp_id === employee.emp_id);
  const empLeaves = db2.leaves.filter((lv) => lv.emp_id === employee.emp_id);
  const report = calculateReport(
    {
      ...db2,
      employees: [employee],
      logs: empLogs,
      leaves: empLeaves
    },
    {
      dateFrom: yearStartIso,
      dateTo,
      empId: employee.emp_id,
      includeInactive: true,
      todayIso
    }
  );
  const monthlyMap = /* @__PURE__ */ new Map();
  for (let m = 1; m <= 12; m++) {
    monthlyMap.set(m, {
      month: m,
      monthName: JALALI_MONTH_NAMES[m - 1],
      presentDays: 0,
      absentDays: 0,
      incompleteDays: 0,
      workedHours: 0,
      overtimeHours: 0,
      lateEarlyMins: 0,
      earnedLeaveDays: 0,
      sickLeaveDays: 0,
      missionDays: 0,
      missionHours: 0
    });
  }
  let totalPresentDays = 0;
  let totalOnTimeDays = 0;
  let totalAbsentDays = 0;
  let totalIncompleteDays = 0;
  let totalWorkedMins = 0;
  let totalExpectedMins = 0;
  let totalOvertimeMins = 0;
  let totalLateMins = 0;
  let totalEarlyMins = 0;
  let inSum = 0;
  let inCount = 0;
  let outSum = 0;
  let outCount = 0;
  const statusCounts = /* @__PURE__ */ new Map();
  for (const row of report.daily) {
    const [ry, rm, rd] = row.date.split("-").map(Number);
    const { jm } = gregorianToJalaliParts(ry, rm, rd);
    const bucket = monthlyMap.get(jm);
    statusCounts.set(row.status, (statusCounts.get(row.status) || 0) + 1);
    if (row.status === "\u0639\u0627\u062F\u06CC" || row.status === "\u062A\u0623\u062E\u06CC\u0631/\u062A\u0639\u062C\u06CC\u0644" || row.status === "\u062A\u0639\u0637\u06CC\u0644\u200C\u06A9\u0627\u0631\u06CC") {
      totalPresentDays += 1;
      if (bucket) bucket.presentDays += 1;
      if (row.status === "\u0639\u0627\u062F\u06CC" && row.late_mins === 0 && row.early_mins === 0) {
        totalOnTimeDays += 1;
      }
    } else if (row.status === "\u063A\u06CC\u0628\u062A") {
      totalAbsentDays += 1;
      if (bucket) bucket.absentDays += 1;
    } else if (row.status === "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635") {
      totalIncompleteDays += 1;
      if (bucket) bucket.incompleteDays += 1;
    }
    totalWorkedMins += row.worked_mins || 0;
    totalExpectedMins += row.expected_mins || 0;
    totalOvertimeMins += row.overtime_mins || 0;
    totalLateMins += row.late_mins || 0;
    totalEarlyMins += row.early_mins || 0;
    if (bucket) {
      bucket.workedHours = Math.round((bucket.workedHours + (row.worked_mins || 0) / 60) * 10) / 10;
      bucket.overtimeHours = Math.round((bucket.overtimeHours + (row.overtime_mins || 0) / 60) * 10) / 10;
      bucket.lateEarlyMins += (row.late_mins || 0) + (row.early_mins || 0);
    }
    const inM = clockToMins(row.in_time);
    if (inM !== null) {
      inSum += inM;
      inCount += 1;
    }
    const outM = clockToMins(row.out_time);
    if (outM !== null) {
      outSum += outM;
      outCount += 1;
    }
  }
  const hpd = quota.hoursPerDay || DEFAULT_LEAVE_HOURS_PER_DAY;
  for (const lv of empLeaves) {
    const [ly, lm, ld] = lv.date_from.split("-").map(Number);
    const j = gregorianToJalaliParts(ly, lm, ld);
    if (j.jy !== jy) continue;
    const bucket = monthlyMap.get(j.jm);
    if (!bucket) continue;
    if (lv.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      bucket.missionDays += days;
      const hrs = Number(lv.hours) > 0 ? Number(lv.hours) : extractMissionHoursFromNote(lv.note);
      bucket.missionHours = Math.round((bucket.missionHours + hrs) * 10) / 10;
    } else if (lv.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC") {
      const sub = inferLeaveSubtype(lv);
      const dayEq = (Number(lv.hours) || 0) / hpd;
      if (sub === "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC") {
        bucket.sickLeaveDays = Math.round((bucket.sickLeaveDays + dayEq) * 100) / 100;
      } else {
        bucket.earnedLeaveDays = Math.round((bucket.earnedLeaveDays + dayEq) * 100) / 100;
      }
    } else {
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      const sub = inferLeaveSubtype(lv);
      if (sub === "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC") {
        bucket.sickLeaveDays += days;
      } else {
        bucket.earnedLeaveDays += days;
      }
    }
  }
  const workedDenom = totalPresentDays + totalAbsentDays + totalIncompleteDays;
  const attendanceRate = workedDenom > 0 ? Math.round(totalPresentDays / workedDenom * 1e3) / 10 : 0;
  const punctualityRate = totalPresentDays > 0 ? Math.round(totalOnTimeDays / totalPresentDays * 1e3) / 10 : 0;
  const totalStatusRows = Array.from(statusCounts.values()).reduce((a, b) => a + b, 0);
  const statusBreakdown = Array.from(statusCounts.entries()).filter(([st]) => st !== "\u062A\u0639\u0637\u06CC\u0644").sort((a, b) => b[1] - a[1]).map(([status, count]) => ({
    status,
    count,
    percent: totalStatusRows > 0 ? Math.round(count / totalStatusRows * 1e3) / 10 : 0
  }));
  const monthly = Array.from(monthlyMap.values());
  const insights = [];
  const usedPct = quota.totalEarnedDays > 0 ? Math.round(quota.usedEarnedTotalDays / quota.totalEarnedDays * 100) : 0;
  if (quota.remainingEarnedDays < 0) {
    insights.push(
      `\u0645\u0635\u0631\u0641 \u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC \u0634\u0645\u0627 (${formatDaysAndHoursFa(quota.usedEarnedTotalDays, hpd)}) \u0628\u0647 \u0645\u06CC\u0632\u0627\u0646 ${formatDaysAndHoursFa(Math.abs(quota.remainingEarnedDays), hpd)} \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u0633\u0647\u0645\u06CC\u0647 \u0633\u0627\u0644\u0627\u0646\u0647 (${toPersianDigits(quota.totalEarnedDays)} \u0631\u0648\u0632) \u0627\u0633\u062A.`
    );
  } else {
    insights.push(
      `\u062A\u0627\u06A9\u0646\u0648\u0646 ${toPersianDigits(usedPct)}\u066A \u0627\u0632 \u0633\u0647\u0645\u06CC\u0647 \u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC \u0633\u0627\u0644 ${toPersianDigits(jy)} (${formatDaysAndHoursFa(quota.usedEarnedTotalDays, hpd)} \u0627\u0632 ${toPersianDigits(quota.totalEarnedDays)} \u0631\u0648\u0632) \u0645\u0635\u0631\u0641 \u0634\u062F\u0647 \u0648 ${formatDaysAndHoursFa(quota.remainingEarnedDays, hpd)} \u0628\u0627\u0642\u06CC \u0645\u0627\u0646\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  if (quota.bonusEarnedDays > 0) {
    insights.push(
      `\u062F\u0631 \u0633\u0627\u0644 ${toPersianDigits(jy)} \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u06F3\u06F0 \u0631\u0648\u0632 \u0633\u0647\u0645\u06CC\u0647 \u067E\u0627\u06CC\u0647\u060C ${toPersianDigits(quota.bonusEarnedDays)} \u0631\u0648\u0632 \u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC \u0647\u062F\u06CC\u0647 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0628\u0631\u0627\u06CC \u0634\u0645\u0627 \u0645\u0646\u0638\u0648\u0631 \u0634\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  if (quota.sickLeaveDays > 0 || quota.sickLeaveHours > 0) {
    insights.push(
      `\u0645\u062C\u0645\u0648\u0639 \u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0634\u0645\u0627 ${toPersianDigits(quota.sickLeaveDays)} \u0631\u0648\u0632${quota.sickLeaveHours > 0 ? ` \u0648 ${toPersianDigits(quota.sickLeaveHours)} \u0633\u0627\u0639\u062A` : ""} \u0627\u0633\u062A (\u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC \u0645\u062A\u0646\u0627\u0633\u0628 \u0628\u0627 \u0637\u0648\u0644 \u062F\u0631\u0645\u0627\u0646 \u0648 \u0645\u0633\u062A\u0642\u0644 \u0627\u0632 \u0633\u0647\u0645\u06CC\u0647 \u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC \u0645\u062D\u0627\u0633\u0628\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F).`
    );
  }
  if (quota.missionDays > 0 || quota.missionHours > 0) {
    const mParts = [];
    if (quota.missionFullDays > 0) mParts.push(`${toPersianDigits(quota.missionFullDays)} \u0631\u0648\u0632`);
    if (quota.missionTimedHours > 0) mParts.push(`${toPersianDigits(quota.missionTimedHours)} \u0633\u0627\u0639\u062A`);
    insights.push(
      `\u062F\u0631 \u0633\u0627\u0644 ${toPersianDigits(jy)} \u0645\u062C\u0645\u0648\u0639\u0627\u064B ${toPersianDigits(quota.missionCount)} \u0645\u0623\u0645\u0648\u0631\u06CC\u062A (${mParts.join(" \u0648 ") || `${toPersianDigits(quota.missionDays)} \u0631\u0648\u0632`}) \u0628\u0631\u0627\u06CC \u0634\u0645\u0627 \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  const peakOt = [...monthly].sort((a, b) => b.overtimeHours - a.overtimeHours)[0];
  if (peakOt && peakOt.overtimeHours > 0) {
    insights.push(
      `\u0628\u06CC\u0634\u062A\u0631\u06CC\u0646 \u0627\u0636\u0627\u0641\u0647\u200C\u06A9\u0627\u0631\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0634\u0645\u0627 \u062F\u0631 \u0633\u0627\u0644 \u062C\u0627\u0631\u06CC \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u0645\u0627\u0647 ${peakOt.monthName} \u0628\u0627 ${toPersianDigits(peakOt.overtimeHours)} \u0633\u0627\u0639\u062A \u0627\u0633\u062A.`
    );
  }
  if (totalPresentDays > 0) {
    insights.push(
      `\u0646\u0631\u062E \u062D\u0636\u0648\u0631 \u0645\u0646\u0638\u0645 \u0634\u0645\u0627 ${toPersianDigits(attendanceRate)}\u066A \u0648 \u0646\u0631\u062E \u062E\u0648\u0634\u200C\u0648\u0642\u062A\u06CC (\u0628\u062F\u0648\u0646 \u062A\u0623\u062E\u06CC\u0631 \u0648 \u062A\u0639\u062C\u06CC\u0644) ${toPersianDigits(punctualityRate)}\u066A \u0628\u0648\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  if (totalLateMins + totalEarlyMins > 0) {
    insights.push(
      `\u0645\u062C\u0645\u0648\u0639 \u062A\u0623\u062E\u06CC\u0631 \u0648 \u062A\u0639\u062C\u06CC\u0644 \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 \u0633\u0627\u0644 \u062C\u0627\u0631\u06CC ${formatDurationFa(totalLateMins + totalEarlyMins)} \u0627\u0633\u062A.`
    );
  }
  if (totalIncompleteDays > 0) {
    insights.push(
      `\u062A\u0639\u062F\u0627\u062F ${toPersianDigits(totalIncompleteDays)} \u0631\u0648\u0632 \u062F\u0627\u0631\u0627\u06CC \u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635 \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u06CC\u0627\u0632 \u0628\u0627 \u0645\u0633\u0626\u0648\u0644 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 \u0647\u0645\u0627\u0647\u0646\u06AF \u06A9\u0646\u06CC\u062F.`
    );
  }
  return {
    jalaliYear: jy,
    totalPresentDays,
    totalOnTimeDays,
    totalAbsentDays,
    totalIncompleteDays,
    totalWorkedMins,
    totalExpectedMins,
    totalOvertimeMins,
    totalLateMins,
    totalEarlyMins,
    attendanceRate,
    punctualityRate,
    avgInTime: inCount > 0 ? minsToClock(inSum / inCount) : "\u2014",
    avgOutTime: outCount > 0 ? minsToClock(outSum / outCount) : "\u2014",
    monthly,
    statusBreakdown,
    insights
  };
}

// src/lib/mission-vehicle.ts
function parseMissionTransportMode(raw) {
  if (raw === "government" || raw === "personal") return raw;
  return "none";
}
function summarizeVehicleForLeave(office) {
  return {
    id: office.id,
    status: office.status,
    approval_stage: office.approval_stage,
    transport_mode: office.transport_mode,
    vehicle_kind: office.vehicle_kind,
    assigned_vehicle_type: office.assigned_vehicle_type,
    vehicle_plate: office.vehicle_plate,
    vehicle_driver: office.vehicle_driver,
    vehicle_origin: office.vehicle_origin,
    vehicle_destination: office.vehicle_destination,
    deputy_approved_by_user_id: office.deputy_approved_by_user_id,
    deputy_approved_by_name: office.deputy_approved_by_name,
    deputy_approved_at: office.deputy_approved_at,
    specialist_specs_by_name: office.specialist_specs_by_name,
    handler_note: office.handler_note,
    ...Array.isArray(office.assigned_vehicles) ? { assigned_vehicles: office.assigned_vehicles } : {}
  };
}
function normalizeAssignedVehicleSpecs(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== "object") continue;
    const rec = item;
    const type = typeof rec.type === "string" ? rec.type.trim().slice(0, 80) : "";
    const plate = typeof rec.plate === "string" ? rec.plate.trim().slice(0, 40) : "";
    const driver = typeof rec.driver === "string" ? rec.driver.trim().slice(0, 80) : "";
    if (!type && !plate && !driver) continue;
    out.push({ type, plate, ...driver ? { driver } : {} });
  }
  return out;
}
function evaluateMissionVehicleGate(leave, office) {
  const mode = leave.transport_mode || "none";
  if (leave.leave_type !== "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" || mode === "none") {
    return { required: false, ready: true, stageLabel: "" };
  }
  if (!office) {
    return {
      required: true,
      ready: false,
      stageLabel: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062E\u0648\u062F\u0631\u0648 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A",
      reason: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u0645\u0631\u062A\u0628\u0637 \u0628\u0627 \u0627\u06CC\u0646 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F\u061B \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0642\u0627\u0628\u0644 \u0642\u0637\u0639\u06CC \u0634\u062F\u0646 \u0646\u06CC\u0633\u062A."
    };
  }
  if (office.status === "rejected") {
    return {
      required: true,
      ready: false,
      stageLabel: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u0631\u062F \u0634\u062F",
      reason: `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u0628\u0647 \u062F\u0644\u06CC\u0644 \xAB${office.handler_note || "\u0639\u062F\u0645 \u062A\u0623\u06CC\u06CC\u062F"}\xBB \u0631\u062F \u0634\u062F\u0647 \u0627\u0633\u062A.`
    };
  }
  if (office.status === "cancelled") {
    return {
      required: true,
      ready: false,
      stageLabel: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A",
      reason: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u0645\u0631\u062A\u0628\u0637 \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u0642\u0637\u0639\u06CC \u0634\u062F\u0646 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0628\u0627\u06CC\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062C\u062F\u06CC\u062F \u062B\u0628\u062A \u0634\u0648\u062F."
    };
  }
  const deputyOk = Boolean(
    office.deputy_approved_by_user_id || office.deputy_approved_at || office.deputy_approved_by_name
  );
  if (!deputyOk || office.approval_stage === "deputy") {
    return {
      required: true,
      ready: false,
      stageLabel: mode === "government" ? "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646 \u0648 \u0627\u0631\u062C\u0627\u0639 \u0628\u0647 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u062E\u0630 \u0645\u062C\u0648\u0632 \u0645\u0639\u0627\u0648\u0646 \u0628\u0631\u0627\u06CC \u0648\u0633\u06CC\u0644\u0647 \u0634\u062E\u0635\u06CC",
      reason: mode === "government" ? "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0628\u0627 \u062E\u0648\u062F\u0631\u0648\u06CC \u062F\u0648\u0644\u062A\u06CC \u062A\u0627 \u0632\u0645\u0627\u0646\u06CC \u06A9\u0647 \u0645\u0639\u0627\u0648\u0646 \u062A\u0623\u06CC\u06CC\u062F \u0646\u06A9\u0646\u062F \u0648 \u0628\u0647 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0627\u0631\u062C\u0627\u0639 \u0646\u0634\u0648\u062F \u0642\u0637\u0639\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F." : "\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0648\u0633\u06CC\u0644\u0647 \u0634\u062E\u0635\u06CC \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u062E\u0630 \u0645\u062C\u0648\u0632 \u0645\u0639\u0627\u0648\u0646 \u0648 \u0627\u0631\u062C\u0627\u0639 \u0628\u0647 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u0627\u0633\u062A."
    };
  }
  const specialistDone = office.status === "approved" || office.status === "fulfilled";
  if (!specialistDone) {
    return {
      required: true,
      ready: false,
      stageLabel: mode === "government" ? "\u0627\u0631\u062C\u0627\u0639 \u0634\u062F\u0647 \u0628\u0647 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u2014 \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0639\u06CC\u06CC\u0646 \u0645\u0634\u062E\u0635\u0627\u062A \u062E\u0648\u062F\u0631\u0648" : "\u0645\u062C\u0648\u0632 \u0645\u0639\u0627\u0648\u0646 \u0635\u0627\u062F\u0631 \u0634\u062F \u2014 \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC",
      reason: mode === "government" ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0647 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0627\u0631\u062C\u0627\u0639 \u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u067E\u0633 \u0627\u0632 \u062A\u0639\u06CC\u06CC\u0646 \u0645\u0634\u062E\u0635\u0627\u062A \u0648\u0633\u06CC\u0644\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633\u060C \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0642\u0637\u0639\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F." : "\u067E\u0633 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC\u060C \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0642\u0637\u0639\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F."
    };
  }
  if (mode === "government") {
    const multi = office.assigned_vehicles;
    if (Array.isArray(multi) && multi.length > 0) {
      const allRowsValid = multi.every((v) => Boolean(v.type?.trim()) && Boolean(v.plate?.trim()));
      if (!office.specialist_specs_by_name || !allRowsValid) {
        return {
          required: true,
          ready: false,
          stageLabel: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0639\u06CC\u06CC\u0646 \u0645\u0634\u062E\u0635\u0627\u062A \u06A9\u0627\u0645\u0644 \u0648\u0633\u0627\u06CC\u0644 \u0646\u0642\u0644\u06CC\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633",
          reason: "\u0646\u0648\u0639 \u0648 \u067E\u0644\u0627\u06A9 \u0647\u0645\u0647 \u0648\u0633\u0627\u06CC\u0644 \u0646\u0642\u0644\u06CC\u0647 \u0628\u0627\u06CC\u062F \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u062B\u0628\u062A \u0634\u0648\u062F \u062A\u0627 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0642\u0637\u0639\u06CC \u0634\u0648\u062F."
        };
      }
      return {
        required: true,
        ready: true,
        stageLabel: "\u0648\u0633\u0627\u06CC\u0644 \u0646\u0642\u0644\u06CC\u0647 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u0622\u0646\u200C\u0647\u0627 \u062B\u0628\u062A \u0634\u062F"
      };
    }
    const hasType = Boolean((office.assigned_vehicle_type || office.vehicle_kind || "").trim());
    const hasPlate = Boolean((office.vehicle_plate || "").trim());
    if (!office.specialist_specs_by_name || !hasType || !hasPlate) {
      return {
        required: true,
        ready: false,
        stageLabel: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0639\u06CC\u06CC\u0646 \u0645\u0634\u062E\u0635\u0627\u062A \u06A9\u0627\u0645\u0644 \u0648\u0633\u06CC\u0644\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633",
        reason: "\u0645\u0634\u062E\u0635\u0627\u062A \u0648\u0633\u06CC\u0644\u0647 (\u0646\u0648\u0639 \u062E\u0648\u062F\u0631\u0648 \u0648 \u067E\u0644\u0627\u06A9) \u0628\u0627\u06CC\u062F \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u062B\u0628\u062A \u0634\u0648\u062F \u062A\u0627 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0642\u0637\u0639\u06CC \u0634\u0648\u062F."
      };
    }
  }
  return {
    required: true,
    ready: true,
    stageLabel: "\u062E\u0648\u062F\u0631\u0648 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u0622\u0646 \u062B\u0628\u062A \u0634\u062F"
  };
}
function validateSpecialistVehicleSpecs(input) {
  if (input.category !== "vehicle") return { ok: true };
  if (input.decision !== "approve" && input.decision !== "fulfill") return { ok: true };
  const multi = normalizeAssignedVehicleSpecs(input.assigned_vehicles);
  if (Array.isArray(input.assigned_vehicles)) {
    if (input.transport_mode === "government" && input.mission_request_id) {
      if (multi.length === 0) {
        return {
          ok: false,
          error: "\u0628\u0631\u0627\u06CC \u0642\u0637\u0639\u06CC \u0634\u062F\u0646 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u060C \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u0645\u0634\u062E\u0635\u0627\u062A \u06CC\u06A9 \u062E\u0648\u062F\u0631\u0648 (\u0646\u0648\u0639 \u0648 \u067E\u0644\u0627\u06A9) \u0631\u0627 \u062B\u0628\u062A \u06A9\u0646\u062F."
        };
      }
      for (let i = 0; i < multi.length; i++) {
        if (!multi[i].type || !multi[i].plate) {
          return {
            ok: false,
            error: `\u0631\u062F\u06CC\u0641 \u062E\u0648\u062F\u0631\u0648 ${i + 1}: \u062A\u0639\u06CC\u06CC\u0646 \u0647\u0645 \xAB\u0646\u0648\u0639 \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647\xBB \u0648 \u0647\u0645 \xAB\u0634\u0645\u0627\u0631\u0647 \u067E\u0644\u0627\u06A9\xBB \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A.`
          };
        }
      }
    }
    return { ok: true };
  }
  const plate = typeof input.vehicle_plate === "string" ? input.vehicle_plate.trim() : "";
  const specType = typeof input.assigned_vehicle_type === "string" ? input.assigned_vehicle_type.trim() : "";
  if (input.transport_mode === "government" && input.mission_request_id) {
    const effectiveType = specType || (input.existing_vehicle_kind || "").trim();
    if (!effectiveType || !plate) {
      return {
        ok: false,
        error: "\u0628\u0631\u0627\u06CC \u0642\u0637\u0639\u06CC \u0634\u062F\u0646 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u060C \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u0628\u0627\u06CC\u062F \u0645\u0634\u062E\u0635\u0627\u062A \u0648\u0633\u06CC\u0644\u0647 \u062F\u0648\u0644\u062A\u06CC \u0634\u0627\u0645\u0644 \xAB\u0646\u0648\u0639 \u062E\u0648\u062F\u0631\u0648\xBB \u0648 \xAB\u067E\u0644\u0627\u06A9 \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647\xBB \u0631\u0627 \u06A9\u0627\u0645\u0644 \u0648\u0627\u0631\u062F \u06A9\u0646\u062F."
      };
    }
  }
  return { ok: true };
}
function formatAssignedVehicleLine(office) {
  if (Array.isArray(office.assigned_vehicles) && office.assigned_vehicles.length > 0) {
    const multi = office.assigned_vehicles.length > 1;
    return office.assigned_vehicles.map(
      (v, i) => [
        multi ? `\u062E\u0648\u062F\u0631\u0648 ${i + 1}` : "",
        `\u0646\u0648\u0639: ${v.type}`,
        `\u067E\u0644\u0627\u06A9: ${v.plate}`,
        v.driver ? `\u0631\u0627\u0646\u0646\u062F\u0647: ${v.driver}` : ""
      ].filter(Boolean).join(" ")
    ).join(" / ");
  }
  const parts = [
    office.assigned_vehicle_type ? `\u0646\u0648\u0639: ${office.assigned_vehicle_type}` : office.vehicle_kind ? `\u0646\u0648\u0639: ${office.vehicle_kind}` : "",
    office.vehicle_plate ? `\u067E\u0644\u0627\u06A9: ${office.vehicle_plate}` : "",
    office.vehicle_driver ? `\u0631\u0627\u0646\u0646\u062F\u0647: ${office.vehicle_driver}` : ""
  ].filter(Boolean);
  return parts.join(" | ");
}

// src/lib/version.ts
var APP_VERSION = "1.10.1";
var APP_VERSION_FA = "\u06F1.\u06F1\u06F0.\u06F1";
var APP_VERSION_LABEL = `\u0646\u0633\u062E\u0647 ${APP_VERSION_FA}`;

// src/lib/permissions.ts
var ALL_PERMISSIONS = {
  view_reports: true,
  manage_employees: true,
  manage_groups: true,
  manage_calendar: true,
  manage_alerts: true,
  manage_device: true,
  manage_settings: true,
  edit_punches: true,
  approve_requests: true,
  manage_supplies: true,
  manage_meals: true,
  manage_meetings: true,
  manage_vehicles: true
};
var DEFAULT_USER_PERMISSIONS = {
  view_reports: true,
  manage_employees: false,
  manage_groups: false,
  manage_calendar: false,
  manage_alerts: false,
  manage_device: false,
  manage_settings: false,
  edit_punches: false,
  approve_requests: false,
  manage_supplies: false,
  manage_meals: false,
  manage_meetings: false,
  manage_vehicles: false
};

// src/lib/device-isolation.ts
function sanitizeSettingsForUser(settings, canManageDevice) {
  if (canManageDevice) return settings;
  return {
    ...settings,
    device_ip: "",
    device_port: 0,
    comm_key: 0,
    auto_sync_minutes: 0
  };
}
function extractLanUrls(interfaces, port) {
  const results = [];
  const seen = /* @__PURE__ */ new Set();
  const safePort = Number.isInteger(port) && port > 0 ? port : 3e3;
  for (const [interfaceName, entries] of Object.entries(interfaces || {})) {
    if (!entries) continue;
    for (const entry of entries) {
      const isIpv4 = entry.family === "IPv4" || entry.family === 4;
      if (!isIpv4 || entry.internal) continue;
      const ip = String(entry.address || "").trim();
      if (!ip || ip.startsWith("169.254.") || seen.has(ip)) continue;
      seen.add(ip);
      results.push({
        interfaceName,
        ip,
        url: `http://${ip}:${safePort}`
      });
    }
  }
  const rankIp = (ip) => {
    if (ip.startsWith("192.168.")) return 0;
    if (ip.startsWith("10.")) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };
  return results.sort((a, b) => rankIp(a.ip) - rankIp(b.ip) || a.ip.localeCompare(b.ip));
}

// src/lib/zk-backup.ts
import zlib from "zlib";
var ZK_BACKUP_MAGIC = Buffer.from("ZK format", "ascii");
var GZIP_MAGIC = Buffer.from([31, 139, 8]);
var SQLITE_MAGIC = Buffer.from("SQLite format 3\0", "ascii");
function isZkBackupBuffer(buf) {
  return buf.length >= 16 && buf.subarray(0, ZK_BACKUP_MAGIC.length).equals(ZK_BACKUP_MAGIC);
}
function readCleanAsciiZ(buf, start, maxLen) {
  const slice = buf.subarray(start, Math.min(buf.length, start + maxLen));
  const nul = slice.indexOf(0);
  const trimmed = nul >= 0 ? slice.subarray(0, nul) : slice;
  return trimmed.toString("utf8").replace(/[\u0000-\u001f]/g, "").trim();
}
function extractTarFile(tarBuf, matchName) {
  let offset = 0;
  while (offset + 512 <= tarBuf.length) {
    const hdr = tarBuf.subarray(offset, offset + 512);
    if (hdr.every((b) => b === 0)) break;
    const name = readCleanAsciiZ(hdr, 0, 100);
    const sizeOctal = readCleanAsciiZ(hdr, 124, 12).replace(/[^0-7]/g, "");
    const size = sizeOctal ? parseInt(sizeOctal, 8) : 0;
    const typeFlag = hdr[156];
    const dataStart = offset + 512;
    const paddedSize = Math.ceil(size / 512) * 512;
    if (dataStart + size > tarBuf.length) break;
    if ((typeFlag === 0 || typeFlag === 48) && matchName(name)) {
      return tarBuf.subarray(dataStart, dataStart + size);
    }
    offset = dataStart + paddedSize;
  }
  return null;
}
function readVarint(buf, pos) {
  let value = 0;
  for (let i = 0; i < 9; i++) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    if (i === 8) {
      value = value * 256 + b;
      return { value, next: pos };
    }
    value = value * 128 + (b & 127);
    if ((b & 128) === 0) {
      return { value, next: pos };
    }
  }
  return null;
}
function serialTypeSize(st) {
  if (st <= 4) return st;
  if (st === 5) return 6;
  if (st === 6 || st === 7) return 8;
  if (st === 8 || st === 9) return 0;
  if (st >= 12) return st % 2 === 0 ? (st - 12) / 2 : (st - 13) / 2;
  return 0;
}
function decodeSerialInt(st, data) {
  if (st === 0) return 0;
  if (st === 8) return 0;
  if (st === 9) return 1;
  if (st === 1) return data.readInt8(0);
  if (st === 2) return data.readInt16BE(0);
  if (st === 3) return data[0] << 16 | data[1] << 8 | data[2];
  if (st === 4) return data.readInt32BE(0);
  if (st === 5) return data.readIntBE(0, 6);
  if (st === 6) return Number(data.readBigInt64BE(0));
  return 0;
}
function decodeSqliteRecord(payload) {
  const hdrLenV = readVarint(payload, 0);
  if (!hdrLenV || hdrLenV.value < 1 || hdrLenV.value > payload.length) return null;
  const hdrEnd = hdrLenV.value;
  let pos = hdrLenV.next;
  const serialTypes = [];
  while (pos < hdrEnd) {
    const stV = readVarint(payload, pos);
    if (!stV) return null;
    serialTypes.push(stV.value);
    pos = stV.next;
  }
  const values = [];
  let dataPos = hdrEnd;
  for (const st of serialTypes) {
    const sz = serialTypeSize(st);
    if (dataPos + sz > payload.length) return null;
    const slice = payload.subarray(dataPos, dataPos + sz);
    dataPos += sz;
    if (st === 0) {
      values.push(null);
    } else if (st >= 1 && st <= 6 || st === 8 || st === 9) {
      values.push(decodeSerialInt(st, slice));
    } else if (st === 7) {
      values.push(slice.readDoubleBE(0));
    } else if (st >= 13 && st % 2 === 1) {
      values.push(slice.toString("utf8"));
    } else {
      values.push(slice);
    }
  }
  return values;
}
function getSqlitePageParams(db2) {
  if (db2.length < 100 || !db2.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC)) {
    throw new Error("\u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u062F\u0627\u062E\u0644\u06CC \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E (ZKDB.db) \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const rawPageSize = db2.readUInt16BE(16);
  const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
  const reserved = db2[20];
  const usableSize = pageSize - reserved;
  const freelistPages = db2.readUInt32BE(36);
  return { pageSize, usableSize, freelistPages };
}
function readCellPayload(db2, pageSize, usableSize, cellStart, payloadLen) {
  const maxLocal = usableSize - 35;
  const minLocal = Math.floor((usableSize - 12) * 32 / 255) - 23;
  let localLen = payloadLen;
  if (payloadLen > maxLocal) {
    const k = minLocal + (payloadLen - minLocal) % (usableSize - 4);
    localLen = k <= maxLocal ? k : minLocal;
  }
  if (cellStart + localLen > db2.length) return null;
  if (localLen === payloadLen) {
    return db2.subarray(cellStart, cellStart + localLen);
  }
  const chunks = [db2.subarray(cellStart, cellStart + localLen)];
  let remaining = payloadLen - localLen;
  if (cellStart + localLen + 4 > db2.length) return null;
  let nextOverflow = db2.readUInt32BE(cellStart + localLen);
  let guard = 0;
  while (remaining > 0 && nextOverflow > 0 && guard++ < 4096) {
    const off = (nextOverflow - 1) * pageSize;
    if (off + usableSize > db2.length) return null;
    nextOverflow = db2.readUInt32BE(off);
    const take = Math.min(remaining, usableSize - 4);
    chunks.push(db2.subarray(off + 4, off + 4 + take));
    remaining -= take;
  }
  return Buffer.concat(chunks);
}
function walkTableBTree(db2, pageSize, usableSize, rootPage, onRow) {
  const visited = /* @__PURE__ */ new Set();
  const stack = [rootPage];
  const totalPages = Math.floor(db2.length / pageSize);
  while (stack.length > 0) {
    const pageNum = stack.pop();
    if (pageNum < 1 || pageNum > totalPages || visited.has(pageNum)) continue;
    visited.add(pageNum);
    const pageOff = (pageNum - 1) * pageSize;
    const hdrOff = pageNum === 1 ? 100 : 0;
    const pageType = db2[pageOff + hdrOff];
    const cellCount = db2.readUInt16BE(pageOff + hdrOff + 3);
    if (pageType === 5) {
      const rightMost = db2.readUInt32BE(pageOff + hdrOff + 8);
      const ptrStart = pageOff + hdrOff + 12;
      const children = [];
      for (let i = 0; i < cellCount; i++) {
        if (ptrStart + (i + 1) * 2 > db2.length) break;
        const cellRel = db2.readUInt16BE(ptrStart + i * 2);
        const childOff = pageOff + cellRel;
        if (childOff + 4 <= db2.length) {
          children.push(db2.readUInt32BE(childOff));
        }
      }
      if (rightMost > 0) stack.push(rightMost);
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    } else if (pageType === 13) {
      const ptrStart = pageOff + hdrOff + 8;
      for (let i = 0; i < cellCount; i++) {
        if (ptrStart + (i + 1) * 2 > db2.length) break;
        const cellRel = db2.readUInt16BE(ptrStart + i * 2);
        const cellOff = pageOff + cellRel;
        const payloadLenV = readVarint(db2, cellOff);
        if (!payloadLenV) continue;
        const rowIdV = readVarint(db2, payloadLenV.next);
        if (!rowIdV) continue;
        const payload = readCellPayload(db2, pageSize, usableSize, rowIdV.next, payloadLenV.value);
        if (!payload) continue;
        const values = decodeSqliteRecord(payload);
        if (values) onRow(rowIdV.value, values);
      }
    }
  }
}
function normalizeIsoTimestamp(raw) {
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, yy, mm, dd, hh, mi, ss] = m;
  const y = Number(yy);
  const mo = Number(mm);
  const d = Number(dd);
  const h = Number(hh);
  const min = Number(mi);
  const s = Number(ss);
  if (y < 2e3 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (h > 23 || min > 59 || s > 59) return null;
  const punchDate = `${yy}-${mm}-${dd}`;
  const punchTime = `${hh}:${mi}:${ss}`;
  return { punchDate, punchTime, punchDatetime: `${punchDate} ${punchTime}` };
}
function scanDeletedAttLogRecords(db2, pageSize, knownPins, opTimestamps, liveKeys) {
  const found = /* @__PURE__ */ new Map();
  const totalPages = Math.floor(db2.length / pageSize);
  for (let pg = 0; pg < totalPages; pg++) {
    const page = db2.subarray(pg * pageSize, (pg + 1) * pageSize);
    let idx = 0;
    while (idx < page.length) {
      const hit = page.indexOf(51, idx);
      if (hit === -1) break;
      idx = hit + 1;
      for (const back of [4, 5]) {
        const stOff = hit - back;
        if (stOff < 0 || stOff >= page.length) continue;
        const hdrLenV = readVarint(page, stOff);
        if (!hdrLenV || hdrLenV.value < 11 || hdrLenV.value > 30) continue;
        const hdrEnd = stOff + hdrLenV.value;
        if (hdrEnd > page.length) continue;
        let p = hdrLenV.next;
        const serials = [];
        let ok = true;
        while (p < hdrEnd) {
          const stV = readVarint(page, p);
          if (!stV) {
            ok = false;
            break;
          }
          serials.push(stV.value);
          p = stV.next;
        }
        if (!ok || serials.length !== 11) continue;
        if (serials[0] !== 0 || serials[3] !== 51) continue;
        if (serials[1] < 13 || serials[1] % 2 === 0) continue;
        const pinLen = (serials[1] - 13) / 2;
        if (pinLen < 1 || pinLen > 16) continue;
        if (![0, 1, 2, 3, 4, 8, 9].includes(serials[2])) continue;
        let dataPos = hdrEnd;
        const slices = [];
        for (const st of serials) {
          const sz = serialTypeSize(st);
          if (dataPos + sz > page.length) {
            ok = false;
            break;
          }
          slices.push(page.subarray(dataPos, dataPos + sz));
          dataPos += sz;
        }
        if (!ok) continue;
        const pin = slices[1].toString("ascii").trim();
        if (!/^[A-Za-z0-9_-]+$/.test(pin)) continue;
        if (knownPins.size > 0 && !knownPins.has(pin)) continue;
        const rawTs = slices[3].toString("ascii");
        if (opTimestamps.has(rawTs)) continue;
        const norm = normalizeIsoTimestamp(rawTs);
        if (!norm) continue;
        const key = `${pin}|${norm.punchDatetime}`;
        if (liveKeys.has(key) || found.has(key)) continue;
        const verifyType = decodeSerialInt(serials[2], slices[2]);
        const rawState = serials[4] !== 0 && serials[4] !== 7 && (serials[4] <= 6 || serials[4] === 8 || serials[4] === 9) ? decodeSerialInt(serials[4], slices[4]) : void 0;
        const punchState = rawState !== void 0 && Number.isFinite(rawState) && rawState >= 0 && rawState !== 255 && rawState <= 63 ? rawState : void 0;
        const rawWorkCode = serials[5] !== 0 && (serials[5] <= 6 || serials[5] === 8 || serials[5] === 9) ? decodeSerialInt(serials[5], slices[5]) : void 0;
        const workCode = rawWorkCode !== void 0 && Number.isFinite(rawWorkCode) && rawWorkCode > 0 ? rawWorkCode : void 0;
        found.set(key, {
          userId: pin,
          ...norm,
          verifyType,
          punchState,
          workCode,
          recoveredDeleted: true
        });
      }
    }
  }
  return Array.from(found.values()).sort(
    (a, b) => a.punchDatetime.localeCompare(b.punchDatetime)
  );
}
function parseZkBackupFile(backupBuf) {
  if (!isZkBackupBuffer(backupBuf)) {
    throw new Error("\u0641\u0631\u0645\u062A \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A (\u0628\u0627\u06CC\u062F \u0628\u0627 ZK format \u0634\u0631\u0648\u0639 \u0634\u0648\u062F).");
  }
  const deviceSerial = readCleanAsciiZ(backupBuf, 32, 32);
  const backupTimestamp = readCleanAsciiZ(backupBuf, 160, 32);
  const gzipOff = backupBuf.indexOf(GZIP_MAGIC, 256);
  if (gzipOff === -1) {
    throw new Error("\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0634\u0631\u062F\u0647 gzip \u062F\u0627\u062E\u0644 \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u06CC\u0627\u0641\u062A \u0646\u0634\u062F \u06CC\u0627 \u0641\u0627\u06CC\u0644 \u0631\u0645\u0632\u06AF\u0630\u0627\u0631\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  let tarBuf;
  try {
    tarBuf = zlib.gunzipSync(backupBuf.subarray(gzipOff));
  } catch {
    throw new Error("\u0628\u0627\u0632\u06A9\u0631\u062F\u0646 \u0622\u0631\u0634\u06CC\u0648 \u0641\u0634\u0631\u062F\u0647 \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F (\u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0641\u0627\u06CC\u0644 \u0646\u0627\u0642\u0635 \u06CC\u0627 \u0631\u0645\u0632\u06AF\u0630\u0627\u0631\u06CC \u0634\u062F\u0647 \u0628\u0627\u0634\u062F).");
  }
  const dbBuf = extractTarFile(tarBuf, (name) => name.toLowerCase().endsWith("zkdb.db"));
  if (!dbBuf) {
    throw new Error("\u0641\u0627\u06CC\u0644 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 ZKDB.db \u062F\u0627\u062E\u0644 \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
  }
  const { pageSize, usableSize, freelistPages } = getSqlitePageParams(dbBuf);
  const tableRoots = /* @__PURE__ */ new Map();
  walkTableBTree(dbBuf, pageSize, usableSize, 1, (_rowId, vals) => {
    const type = vals[0];
    const name = vals[1];
    const rootPage = vals[3];
    if (type === "table" && typeof name === "string" && typeof rootPage === "number" && rootPage > 0) {
      tableRoots.set(name.toUpperCase(), rootPage);
    }
  });
  const users = [];
  const knownPins = /* @__PURE__ */ new Set();
  const userRoot = tableRoots.get("USER_INFO");
  if (userRoot) {
    walkTableBTree(dbBuf, pageSize, usableSize, userRoot, (_rowId, vals) => {
      const pin = typeof vals[1] === "string" ? vals[1].trim() : vals[1] != null ? String(vals[1]).trim() : "";
      if (!pin || knownPins.has(pin)) return;
      knownPins.add(pin);
      const rawName = typeof vals[3] === "string" ? vals[3].trim() : "";
      users.push({
        userId: pin,
        name: rawName || `\u067E\u0631\u0633\u0646\u0644 ${pin}`
      });
    });
  }
  const opTimestamps = /* @__PURE__ */ new Set();
  const opRoot = tableRoots.get("OP_LOGS");
  if (opRoot) {
    walkTableBTree(dbBuf, pageSize, usableSize, opRoot, (_rowId, vals) => {
      if (typeof vals[3] === "string") opTimestamps.add(vals[3].trim());
    });
  }
  const liveLogs = [];
  const liveKeys = /* @__PURE__ */ new Set();
  const attRoot = tableRoots.get("ATT_LOG");
  if (attRoot) {
    walkTableBTree(dbBuf, pageSize, usableSize, attRoot, (_rowId, vals) => {
      const pin = typeof vals[1] === "string" ? vals[1].trim() : vals[1] != null ? String(vals[1]).trim() : "";
      const verifyType = typeof vals[2] === "number" ? vals[2] : void 0;
      const rawTs = typeof vals[3] === "string" ? vals[3].trim() : "";
      const punchState = typeof vals[4] === "number" && Number.isFinite(vals[4]) && vals[4] >= 0 && vals[4] !== 255 && vals[4] <= 63 ? vals[4] : void 0;
      const workCode = typeof vals[5] === "number" && Number.isFinite(vals[5]) && vals[5] > 0 ? vals[5] : void 0;
      const norm = normalizeIsoTimestamp(rawTs);
      if (!pin || !norm) return;
      const key = `${pin}|${norm.punchDatetime}`;
      if (liveKeys.has(key)) return;
      liveKeys.add(key);
      liveLogs.push({ userId: pin, ...norm, verifyType, punchState, workCode });
    });
  }
  liveLogs.sort((a, b) => a.punchDatetime.localeCompare(b.punchDatetime));
  const deletedLogs = scanDeletedAttLogRecords(dbBuf, pageSize, knownPins, opTimestamps, liveKeys);
  const liveDates = liveLogs.map((l) => l.punchDate).sort();
  const delDates = deletedLogs.map((l) => l.punchDate).sort();
  return {
    deviceSerial,
    backupTimestamp,
    users,
    liveLogs,
    deletedLogs,
    totalAvailableLogs: liveLogs.length + deletedLogs.length,
    liveMinDate: liveDates[0] || "",
    liveMaxDate: liveDates[liveDates.length - 1] || "",
    deletedMinDate: delDates[0] || "",
    deletedMaxDate: delDates[delDates.length - 1] || "",
    freelistPages
  };
}

// src/lib/zk-client.ts
import dgram from "dgram";
import net2 from "net";
var USHRT_MAX = 65535;
var TCP_HEADER = Buffer.from([80, 80, 130, 125]);
var VL_RECORD_MARKER = Buffer.from([255, 50, 53, 53, 0, 0, 0, 0, 0]);
var CMD_CONNECT = 1e3;
var CMD_EXIT = 1001;
var CMD_ENABLEDEVICE = 1002;
var CMD_DISABLEDEVICE = 1003;
var CMD_GET_FREE_SIZES = 50;
var CMD_GET_TIME = 201;
var CMD_REFRESHDATA = 1013;
var CMD_AUTH = 1102;
var CMD_PREPARE_DATA = 1500;
var CMD_DATA = 1501;
var CMD_FREE_DATA = 1502;
var CMD_PREPARE_BUFFER = 1503;
var CMD_READ_BUFFER = 1504;
var CMD_USERTEMP_RRQ = 9;
var CMD_ATTLOG_RRQ = 13;
var CMD_ACK_OK = 2e3;
var CMD_ACK_UNAUTH = 2005;
var FCT_USER = 5;
var FCT_ATTLOG = 1;
var TCP_CHUNK_SIZE = 16384;
var UDP_CHUNK_SIZE = 8192;
var CHUNK_SIZE_LADDER = [16384, 8192, 4096, 2048, 1024, 512];
var MAX_STALE_SKIPS = 24;
var MAX_OFFSET_RETRIES = 2;
var MAX_PREP_SIZE = 128 * 1024 * 1024;
var delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function stepDownChunkSize(current) {
  const next = CHUNK_SIZE_LADDER.find((sz) => sz < current);
  return next ?? CHUNK_SIZE_LADDER[CHUNK_SIZE_LADDER.length - 1];
}
function computeZkChecksum(buf) {
  let chksum = 0;
  let i = 0;
  while (i + 1 < buf.length) {
    chksum += buf.readUInt16LE(i);
    if (chksum > USHRT_MAX) chksum -= USHRT_MAX;
    i += 2;
  }
  if (i < buf.length) {
    chksum += buf[i];
    if (chksum > USHRT_MAX) chksum -= USHRT_MAX;
  }
  while (chksum > USHRT_MAX) chksum -= USHRT_MAX;
  return ~chksum & USHRT_MAX;
}
function buildPrepareBufferPayload(commandId, fct = 0, ext = 0) {
  const prep = Buffer.alloc(11);
  prep.writeInt8(1, 0);
  prep.writeInt16LE(commandId, 1);
  prep.writeInt32LE(fct, 3);
  prep.writeInt32LE(ext, 7);
  return prep;
}
function makeCommKey(key, sessionId, ticks = 50) {
  let k = 0;
  const cleanKey = key >>> 0;
  for (let i = 0; i < 32; i++) {
    if (cleanKey & 1 << i) k = (k << 1 | 1) >>> 0;
    else k = k << 1 >>> 0;
  }
  k = k + (sessionId >>> 0) >>> 0;
  const b = Buffer.alloc(4);
  b.writeUInt32LE(k, 0);
  b[0] ^= 90;
  b[1] ^= 75;
  b[2] ^= 83;
  b[3] ^= 79;
  const w0 = b.readUInt16LE(0);
  const w1 = b.readUInt16LE(2);
  b.writeUInt16LE(w1, 0);
  b.writeUInt16LE(w0, 2);
  const B = ticks & 255;
  return Buffer.from([b[0] ^ B, b[1] ^ B, B, b[3] ^ B]);
}
function buildZkPacket(command, sessionId, replyId, payload = Buffer.alloc(0)) {
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeUInt16LE(command & USHRT_MAX, 0);
  buf.writeUInt16LE(0, 2);
  buf.writeUInt16LE(sessionId & USHRT_MAX, 4);
  buf.writeUInt16LE(replyId & USHRT_MAX, 6);
  if (payload.length > 0) payload.copy(buf, 8);
  buf.writeUInt16LE(computeZkChecksum(buf), 2);
  return buf;
}
function wrapTcpPacket(zkPacket) {
  const frame = Buffer.alloc(8 + zkPacket.length);
  TCP_HEADER.copy(frame, 0);
  frame.writeUInt32LE(zkPacket.length, 4);
  zkPacket.copy(frame, 8);
  return frame;
}
function parseZkPacket(packet) {
  return {
    command: packet.readUInt16LE(0),
    sessionId: packet.readUInt16LE(4),
    replyId: packet.readUInt16LE(6),
    data: packet.subarray(8)
  };
}
function decodeZkTime(t) {
  if (!Number.isFinite(t) || t <= 0) return null;
  let rem = t >>> 0;
  const second = rem % 60;
  rem = Math.floor(rem / 60);
  const minute = rem % 60;
  rem = Math.floor(rem / 60);
  const hour = rem % 24;
  rem = Math.floor(rem / 24);
  const day = rem % 31 + 1;
  rem = Math.floor(rem / 31);
  const month = rem % 12 + 1;
  rem = Math.floor(rem / 12);
  const year = rem + 2e3;
  if (year < 2e3 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const punchDate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const punchTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
  return { punchDate, punchTime, punchDatetime: `${punchDate} ${punchTime}` };
}
function isPlausibleAttendanceDate(punchDate) {
  const year = Number(punchDate.slice(0, 4));
  const maxYear = (/* @__PURE__ */ new Date()).getFullYear() + 2;
  return year >= 2015 && year <= maxYear;
}
function readCleanText(buf, start, len) {
  if (start >= buf.length) return "";
  const slice = buf.subarray(start, Math.min(buf.length, start + len));
  if (slice.length >= 4 && slice[0] !== 0 && slice[1] === 0 && slice[3] === 0) {
    let end = 0;
    while (end + 1 < slice.length && !(slice[end] === 0 && slice[end + 1] === 0)) end += 2;
    return slice.subarray(0, end).toString("utf16le").replace(/[\u0000-\u001f\ufffd]/g, "").trim();
  }
  const nul = slice.indexOf(0);
  const trimmed = nul >= 0 ? slice.subarray(0, nul) : slice;
  let text = trimmed.toString("utf8");
  if (text.includes("\uFFFD")) {
    text = trimmed.toString("latin1");
  }
  return text.replace(/[\u0000-\u001f\u007f\ufffd]/g, "").trim();
}
function cleanPunchState(raw) {
  if (!Number.isFinite(raw) || raw < 0 || raw === 255 || raw > 63) return void 0;
  return raw;
}
function cleanVerifyType(raw) {
  if (!Number.isFinite(raw) || raw < 0 || raw === 255 || raw > 63) return void 0;
  return raw;
}
function extractBody(rawPayload, recordSizes, expectedRecords = 0) {
  if (rawPayload.length < 4) return rawPayload.length > 0 ? rawPayload : Buffer.alloc(0);
  const headerSize = rawPayload.readUInt32LE(0);
  const remaining = rawPayload.length - 4;
  const bodyMatchesExpected = (len) => {
    if (expectedRecords <= 0) return false;
    const avgStride = len / expectedRecords;
    return recordSizes.some((sz) => {
      if (sz === 40) {
        return Math.abs(avgStride - 40) <= 0.5 || Math.abs(avgStride - Math.round(avgStride)) < 0.05;
      }
      return len % sz === 0 && Math.abs(len / sz - expectedRecords) <= 1;
    });
  };
  if (headerSize > 0 && headerSize <= remaining) {
    const candidate = rawPayload.subarray(4, 4 + headerSize);
    if (recordSizes.some((sz) => headerSize % sz === 0) || bodyMatchesExpected(candidate.length)) {
      return candidate;
    }
    if (expectedRecords > 0 && remaining > headerSize && bodyMatchesExpected(remaining)) {
      return rawPayload.subarray(4);
    }
    return candidate;
  }
  if (expectedRecords > 0 && bodyMatchesExpected(remaining)) {
    return rawPayload.subarray(4);
  }
  if (recordSizes.some((sz) => remaining % sz === 0) && !recordSizes.some((sz) => rawPayload.length % sz === 0)) {
    return rawPayload.subarray(4);
  }
  if (recordSizes.some((sz) => rawPayload.length % sz === 0)) {
    return rawPayload;
  }
  return remaining > 0 ? rawPayload.subarray(4) : Buffer.alloc(0);
}
function parseUsersWithSize(body, size) {
  const uidMap = /* @__PURE__ */ new Map();
  const users = [];
  const seen = /* @__PURE__ */ new Set();
  let validCount = 0;
  const pushUser = (uid, userId, name) => {
    const cleanId = userId.trim();
    if (!cleanId || !/^[A-Za-z0-9_-]+$/.test(cleanId)) return;
    validCount++;
    uidMap.set(uid, cleanId);
    if (seen.has(cleanId)) return;
    seen.add(cleanId);
    users.push({ userId: cleanId, name: name.trim() || `\u067E\u0631\u0633\u0646\u0644 ${cleanId}` });
  };
  const count = Math.floor(body.length / size);
  for (let idx = 0; idx < count; idx++) {
    const rec = body.subarray(idx * size, (idx + 1) * size);
    if (size === 72) {
      const uid = rec.readUInt16LE(0);
      const name = readCleanText(rec, 11, 24);
      const rawUserId = readCleanText(rec, 48, 24);
      const userId = rawUserId || (uid > 0 ? String(uid) : "");
      if (uid === 0 && !rawUserId && !name) continue;
      pushUser(uid, userId, name);
    } else if (size === 120) {
      const uid = rec.readUInt16LE(0);
      const firstName = readCleanText(rec, 35, 24);
      const lastName = readCleanText(rec, 59, 24);
      const name = `${firstName} ${lastName}`.trim();
      const rawUserId = readCleanText(rec, 96, 24);
      const userId = rawUserId || (uid > 0 ? String(uid) : "");
      if (uid === 0 && !userId && !name) continue;
      pushUser(uid, userId, name);
    } else {
      const uid = rec.readUInt16LE(0);
      const name = readCleanText(rec, 8, 8);
      const numericId = rec.readUInt32LE(24);
      const userId = numericId > 0 ? String(numericId) : uid > 0 ? String(uid) : "";
      if (uid === 0 && numericId === 0 && !name) continue;
      pushUser(uid, userId, name);
    }
  }
  return { users, uidMap, validCount };
}
function parseZkUsers(rawPayload, expectedUsers = 0) {
  const body = extractBody(rawPayload, [72, 28, 120], expectedUsers);
  if (body.length < 28) return { users: [], uidMap: /* @__PURE__ */ new Map() };
  if (expectedUsers > 0) {
    const exactSize = body.length / expectedUsers;
    if (Number.isInteger(exactSize) && (exactSize === 72 || exactSize === 28 || exactSize === 120)) {
      const r = parseUsersWithSize(body, exactSize);
      if (r.validCount > 0) return { users: r.users, uidMap: r.uidMap };
    }
  }
  const candidates = [];
  if (body.length % 72 === 0) candidates.push(72);
  if (body.length % 28 === 0) candidates.push(28);
  if (body.length % 120 === 0) candidates.push(120);
  let bestResult = null;
  let bestScore = -1;
  const consider = (size) => {
    const r = parseUsersWithSize(body, size);
    let realNames = 0;
    for (const u of r.users) {
      if (!u.name.startsWith("\u067E\u0631\u0633\u0646\u0644 ")) realNames++;
    }
    const score = r.validCount + realNames * 2;
    if (score > bestScore) {
      bestScore = score;
      bestResult = r;
    }
  };
  for (const sz of candidates) consider(sz);
  if (!bestResult || bestScore <= 0) {
    consider(72);
    consider(28);
  }
  const chosen = bestResult;
  return chosen ? { users: chosen.users, uidMap: chosen.uidMap } : { users: [], uidMap: /* @__PURE__ */ new Map() };
}
function parseAttRecordsWithStride(body, recSize, stride, uidToUserId, alt8Layout) {
  const logs = [];
  let pos = 0;
  let slots = 0;
  let plausibleMeta = 0;
  while (pos + recSize <= body.length) {
    if (pos + VL_RECORD_MARKER.length <= body.length && body.subarray(pos, pos + VL_RECORD_MARKER.length).equals(VL_RECORD_MARKER)) {
      pos += VL_RECORD_MARKER.length;
      if (pos + recSize > body.length) break;
    }
    const rec = body.subarray(pos, pos + recSize);
    slots++;
    if (recSize === 40) {
      const uid = rec.readUInt16LE(0);
      const rawUserId = readCleanText(rec, 2, 24);
      const userId = rawUserId || uidToUserId?.get(uid) || (uid > 0 ? String(uid) : "");
      const ts = decodeZkTime(rec.readUInt32LE(27));
      const punchState = cleanPunchState(rec[26]);
      const verifyType = cleanVerifyType(rec[31]);
      const rawWorkCode = rec.readUInt32LE(32);
      const workCode = rawWorkCode > 0 && rawWorkCode < 1e6 ? rawWorkCode : void 0;
      if (ts && isPlausibleAttendanceDate(ts.punchDate) && userId && /^[A-Za-z0-9_-]+$/.test(userId)) {
        logs.push({ userId, ...ts, verifyType, punchState, workCode });
      }
      if (punchState !== void 0 && verifyType !== void 0) plausibleMeta++;
    } else if (recSize === 16) {
      const uid = rec.readUInt32LE(0);
      const ts = decodeZkTime(rec.readUInt32LE(4));
      const punchState = cleanPunchState(rec[8]);
      const verifyType = cleanVerifyType(rec[9]);
      const userId = uidToUserId?.get(uid) || (uid > 0 ? String(uid) : "");
      if (userId && ts && isPlausibleAttendanceDate(ts.punchDate)) {
        logs.push({ userId, ...ts, verifyType, punchState });
      }
      if (punchState !== void 0) plausibleMeta++;
    } else {
      const uid = rec.readUInt16LE(0);
      const layout = alt8Layout || "HB4sB";
      const ts = layout === "HB4sB" ? decodeZkTime(rec.readUInt32LE(3)) : decodeZkTime(rec.readUInt32LE(4));
      const punchState = cleanPunchState(rec[2]);
      const verifyType = cleanVerifyType(layout === "HB4sB" ? rec[7] : rec[3]);
      const userId = uidToUserId?.get(uid) || (uid > 0 ? String(uid) : "");
      if (userId && ts && isPlausibleAttendanceDate(ts.punchDate)) {
        logs.push({ userId, ...ts, verifyType, punchState });
      }
      if (punchState !== void 0) plausibleMeta++;
    }
    pos += stride;
  }
  return {
    logs,
    recordSize: recSize,
    stride,
    validRatio: slots > 0 ? logs.length / slots : 0,
    plausibility: slots > 0 ? plausibleMeta / slots : 0
  };
}
function scoreAttCandidate(c, expectedRecords, bodyLen) {
  let score = c.validRatio * 100 + c.plausibility * 8;
  if (expectedRecords > 0) {
    const ratio = c.logs.length / expectedRecords;
    score += Math.min(1, ratio) * 25;
    if (c.logs.length > expectedRecords * 1.3) score -= 40;
  }
  if (c.stride !== c.recordSize) {
    const matchesCount = expectedRecords > 0 && Math.abs(c.logs.length - expectedRecords) <= Math.max(2, expectedRecords * 0.02);
    const matchesBody = bodyLen % c.stride === 0 || Math.abs(bodyLen % c.stride - c.stride) <= 9;
    if (!matchesCount && !matchesBody) score -= 15;
  }
  return score;
}
function parseZkAttendanceDetailed(rawPayload, uidToUserId, expectedRecords = 0) {
  const body = extractBody(rawPayload, [40, 16, 8], expectedRecords);
  if (body.length < 8) return { logs: [], recordSize: 0 };
  const strideCandidates = /* @__PURE__ */ new Set([40]);
  if (expectedRecords > 0) {
    const avg = body.length / expectedRecords;
    const rounded = Math.round(avg);
    if (rounded > 40 && rounded <= 64) strideCandidates.add(rounded);
  }
  if (body.length % 49 === 0 || body.includes(VL_RECORD_MARKER)) {
    strideCandidates.add(49);
  }
  const candidates = [];
  for (const st of strideCandidates) {
    candidates.push(parseAttRecordsWithStride(body, 40, st, uidToUserId));
  }
  if (body.length % 16 === 0 || body.length % 40 !== 0 && body.length < 160) {
    candidates.push(parseAttRecordsWithStride(body, 16, 16, uidToUserId));
  }
  if (body.length % 8 === 0 || body.length % 40 !== 0 && body.length < 160) {
    candidates.push(parseAttRecordsWithStride(body, 8, 8, uidToUserId, "HB4sB"));
    candidates.push(parseAttRecordsWithStride(body, 8, 8, uidToUserId, "HBB4s"));
  }
  let best = null;
  let bestScore = -1;
  for (const c of candidates) {
    const s = scoreAttCandidate(c, expectedRecords, body.length);
    if (s > bestScore + 0.01) {
      bestScore = s;
      best = c;
    }
  }
  if (!best || best.logs.length === 0) {
    return { logs: [], recordSize: 0 };
  }
  return { logs: best.logs, recordSize: best.recordSize };
}
function extractPrepareBufferSize(data) {
  if (data.length >= 5) {
    const v1 = data.readUInt32LE(1);
    if (v1 > 0 && v1 <= MAX_PREP_SIZE) return v1;
  }
  if (data.length >= 4) {
    const v0 = data.readUInt32LE(0);
    if (v0 >= 0 && v0 <= MAX_PREP_SIZE) return v0;
  }
  return 0;
}
function isBetterResult(candidate, current) {
  if (!current) return true;
  if (!candidate.truncated && current.truncated) return true;
  if (candidate.truncated && !current.truncated) return false;
  if (candidate.data.length !== current.data.length) {
    return candidate.data.length > current.data.length;
  }
  return false;
}
function createSharedReadLargeData(t, options) {
  const { chunkSize, timeoutMs } = options;
  const chunkWaitMs = Math.max(1200, Math.min(timeoutMs, 8e3));
  const sendAndWait = async (cmd, payload = Buffer.alloc(0), ms = timeoutMs) => {
    const reqReplyId = t.sendRaw(cmd, payload);
    for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
      const resp = await t.readFrameRaw(ms);
      if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
        continue;
      }
      return resp;
    }
    throw new Error("\u067E\u0627\u0633\u062E \u0645\u0639\u062A\u0628\u0631\u06CC \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
  };
  const drainTrailingAck = async (reqReplyId) => {
    for (let i = 0; i < 5; i++) {
      const isFrame = await t.isNextFramedPacket(i === 0 ? 60 : 30).catch(() => false);
      if (!isFrame) return;
      const resp = await t.readFrameRaw(i === 0 ? 120 : 60).catch(() => null);
      if (!resp) return;
      if (resp.command === CMD_ACK_OK) {
        if (resp.replyId === reqReplyId || i > 0) return;
      } else if (resp.command === CMD_DATA) {
        continue;
      } else {
        return;
      }
    }
  };
  const drainPendingFrames = async () => {
    while (await t.isNextFramedPacket(25).catch(() => false)) {
      await t.readFrameRaw(100).catch(() => null);
    }
  };
  const readChunkedStream = async (expectedSize, reqReplyId) => {
    const chunks = [];
    let received = 0;
    let gotAck = false;
    let staleSkips = 0;
    let timedOut = false;
    while (received < expectedSize) {
      const framed = await t.isNextFramedPacket(chunkWaitMs).catch(() => false);
      if (!framed) {
        const need = expectedSize - received;
        try {
          const raw = await t.readRawExact(need, chunkWaitMs);
          if (raw.length === 0) break;
          chunks.push(raw);
          received += raw.length;
          continue;
        } catch {
          const avail = t.takeRawAvailable();
          if (avail.length > 0) {
            chunks.push(avail);
            received += avail.length;
          } else {
            timedOut = true;
          }
          break;
        }
      }
      const resp = await t.readFrameRaw(chunkWaitMs).catch(() => null);
      if (!resp) {
        timedOut = true;
        break;
      }
      if (resp.command === CMD_DATA) {
        const need = expectedSize - received;
        if (resp.data.length === 0) break;
        const dataPart = resp.data.length > need ? resp.data.subarray(0, need) : resp.data;
        chunks.push(dataPart);
        received += dataPart.length;
        if (received < expectedSize) {
          const nextIsFrame = await t.isNextFramedPacket(80).catch(() => false);
          if (!nextIsFrame) {
            const remain = expectedSize - received;
            try {
              const rawRest = await t.readRawExact(remain, chunkWaitMs);
              chunks.push(rawRest);
              received += rawRest.length;
            } catch {
              const avail = t.takeRawAvailable();
              if (avail.length > 0) {
                chunks.push(avail);
                received += avail.length;
              }
              timedOut = true;
              break;
            }
          }
        }
      } else if (resp.command === CMD_ACK_OK) {
        if (resp.replyId === reqReplyId) {
          gotAck = true;
          break;
        }
        staleSkips++;
        if (staleSkips > MAX_STALE_SKIPS) break;
      } else {
        break;
      }
    }
    return { data: Buffer.concat(chunks), gotAck, timedOut };
  };
  const readViaLegacyRrq = async (commandId, legacyPayload) => {
    const reqReplyId = t.sendRaw(commandId, legacyPayload);
    let rrqResp = null;
    for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
      const resp = await t.readFrameRaw(timeoutMs).catch(() => null);
      if (!resp) break;
      if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
        continue;
      }
      rrqResp = resp;
      break;
    }
    if (!rrqResp) {
      return { data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: "rrq" };
    }
    if (rrqResp.command === CMD_PREPARE_DATA && rrqResp.data.length >= 4) {
      const expected = rrqResp.data.readUInt32LE(0);
      const stream = await readChunkedStream(expected, reqReplyId);
      if (!stream.gotAck) {
        await drainTrailingAck(reqReplyId);
      }
      await sendAndWait(CMD_FREE_DATA, Buffer.alloc(0), Math.min(timeoutMs, 3e3)).catch(() => null);
      await drainPendingFrames();
      return {
        data: stream.data,
        expectedBytes: expected,
        truncated: expected > 0 && stream.data.length < expected,
        method: "rrq"
      };
    }
    if (rrqResp.command === CMD_DATA) {
      return {
        data: rrqResp.data,
        expectedBytes: rrqResp.data.length,
        truncated: false,
        method: "rrq"
      };
    }
    return { data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: "rrq" };
  };
  const readViaBuffer = async (commandId, fct) => {
    const prep = buildPrepareBufferPayload(commandId, fct, 0);
    await drainPendingFrames();
    const prepResp = await sendAndWait(CMD_PREPARE_BUFFER, prep, Math.min(timeoutMs, 12e3)).catch(
      () => null
    );
    if (!prepResp) return null;
    if (prepResp.command === CMD_DATA) {
      return {
        data: prepResp.data,
        expectedBytes: prepResp.data.length,
        truncated: false,
        method: "buffer"
      };
    }
    if (prepResp.command !== CMD_ACK_OK) {
      return null;
    }
    let totalSize = extractPrepareBufferSize(prepResp.data);
    if (totalSize === 0) {
      return { data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: "buffer" };
    }
    const outChunks = [];
    let start = 0;
    let retries = 0;
    let rePrepares = 0;
    let currentChunkSize = chunkSize;
    while (start < totalSize) {
      const wantData = Math.min(currentChunkSize, totalSize - start);
      const reqBuf = Buffer.alloc(8);
      reqBuf.writeInt32LE(start, 0);
      reqBuf.writeInt32LE(wantData, 4);
      const reqReplyId = t.sendRaw(CMD_READ_BUFFER, reqBuf);
      let firstResp = null;
      for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
        const resp = await t.readFrameRaw(chunkWaitMs).catch(() => null);
        if (!resp) break;
        if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
          continue;
        }
        firstResp = resp;
        break;
      }
      if (firstResp && firstResp.command === CMD_ACK_OK) {
        const follow = await t.readFrameRaw(Math.min(chunkWaitMs, retries === 0 ? 250 : 180)).catch(() => null);
        if (follow && (follow.command === CMD_DATA || follow.command === CMD_PREPARE_DATA)) {
          firstResp = follow;
        }
      }
      if (firstResp && firstResp.command === CMD_DATA && firstResp.data.length > 0) {
        const piece = firstResp.data.subarray(0, wantData);
        outChunks.push(piece);
        start += piece.length;
        retries = 0;
        await drainTrailingAck(reqReplyId);
        continue;
      }
      if (firstResp && firstResp.command === CMD_PREPARE_DATA && firstResp.data.length >= 4) {
        const partSize = firstResp.data.readUInt32LE(0);
        if (partSize > 0 && partSize <= MAX_PREP_SIZE) {
          const stream = await readChunkedStream(partSize, reqReplyId);
          if (!stream.gotAck) {
            await drainTrailingAck(reqReplyId);
          }
          if (stream.data.length > 0) {
            const delta = stream.data.length - wantData;
            let kept;
            if (delta > 0 && delta <= 16) {
              kept = stream.data.subarray(delta, delta + wantData);
            } else if (stream.data.length > wantData) {
              kept = stream.data.subarray(0, wantData);
            } else {
              const looksLikeOnlyHeader = stream.data.length <= 8 && (stream.data.readUInt32LE(0) === partSize || stream.data.readUInt32LE(0) === totalSize) && stream.data.length !== wantData;
              kept = looksLikeOnlyHeader ? Buffer.alloc(0) : stream.data;
            }
            if (kept.length > 0) {
              outChunks.push(kept);
              start += kept.length;
              retries = 0;
            } else {
              retries++;
            }
            if (stream.timedOut || stream.data.length < partSize || kept.length < wantData) {
              currentChunkSize = stepDownChunkSize(currentChunkSize);
            }
            continue;
          }
        }
      }
      retries++;
      if (retries > MAX_OFFSET_RETRIES) {
        if (rePrepares < 1) {
          rePrepares++;
          retries = 0;
          currentChunkSize = stepDownChunkSize(currentChunkSize);
          await sendAndWait(CMD_FREE_DATA, Buffer.alloc(0), Math.min(timeoutMs, 3e3)).catch(() => null);
          await drainPendingFrames();
          await delay(120 * rePrepares);
          const rePrep = await sendAndWait(
            CMD_PREPARE_BUFFER,
            prep,
            Math.min(timeoutMs, 8e3)
          ).catch(() => null);
          if (rePrep && rePrep.command === CMD_ACK_OK) {
            const newTotal = extractPrepareBufferSize(rePrep.data);
            if (newTotal >= totalSize) totalSize = newTotal;
            continue;
          }
        }
        break;
      }
      currentChunkSize = stepDownChunkSize(currentChunkSize);
      await delay(100 * Math.min(retries, 5));
    }
    await sendAndWait(CMD_FREE_DATA, Buffer.alloc(0), Math.min(timeoutMs, 3e3)).catch(() => null);
    await drainPendingFrames();
    const data = Buffer.concat(outChunks);
    return {
      data,
      expectedBytes: totalSize,
      truncated: data.length < totalSize,
      method: "buffer"
    };
  };
  const looksCompleteForRecords = (res, expectedRecords) => {
    if (res.data.length === 0 || res.truncated) return false;
    if (expectedRecords <= 0) return true;
    const parsed = parseZkAttendanceDetailed(res.data, void 0, expectedRecords);
    return parsed.logs.length >= Math.max(expectedRecords - 5, Math.floor(expectedRecords * 0.95));
  };
  return async (commandId, fct, legacyPayload = Buffer.alloc(0), expectedRecords = 0) => {
    const bufResult = await readViaBuffer(commandId, fct);
    if (bufResult && looksCompleteForRecords(bufResult, expectedRecords)) {
      return bufResult;
    }
    const rrqResult = await readViaLegacyRrq(commandId, legacyPayload);
    if (looksCompleteForRecords(rrqResult, expectedRecords)) {
      return rrqResult;
    }
    if (commandId === CMD_ATTLOG_RRQ && (fct === 0 || expectedRecords > 0)) {
      const altBuf = await readViaBuffer(CMD_ATTLOG_RRQ, FCT_ATTLOG).catch(() => null);
      if (altBuf && looksCompleteForRecords(altBuf, expectedRecords)) return altBuf;
      if (altBuf && altBuf.data.length > 0) {
        const pool = [bufResult, rrqResult, altBuf].filter(
          (x) => Boolean(x && x.data.length > 0)
        );
        pool.sort((a, b) => {
          const aFull = looksCompleteForRecords(a, expectedRecords) ? 1 : 0;
          const bFull = looksCompleteForRecords(b, expectedRecords) ? 1 : 0;
          if (aFull !== bFull) return bFull - aFull;
          if (a.truncated !== b.truncated) return a.truncated ? 1 : -1;
          return b.data.length - a.data.length;
        });
        return pool[0];
      }
    }
    if (bufResult && bufResult.data.length > 0 && rrqResult.data.length > 0) {
      return isBetterResult(rrqResult, bufResult) ? rrqResult : bufResult;
    }
    if (rrqResult.data.length > 0) return rrqResult;
    if (bufResult && bufResult.data.length > 0) return bufResult;
    return {
      data: Buffer.alloc(0),
      expectedBytes: bufResult?.expectedBytes || rrqResult.expectedBytes || 0,
      truncated: Boolean(bufResult?.truncated || rrqResult.truncated),
      method: "none"
    };
  };
}
function createTcpTransport(host, port, timeoutMs, chunkSize = TCP_CHUNK_SIZE) {
  return new Promise((resolve, reject) => {
    const socket = new net2.Socket();
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 1e4);
    let sessionId = 0;
    let replyId = USHRT_MAX - 1;
    let rxBuf = Buffer.alloc(0);
    let closed = false;
    let fatalErr = null;
    let waiters = [];
    const failAll = (err) => {
      fatalErr = err;
      const pending = waiters;
      waiters = [];
      for (const w of pending) {
        clearTimeout(w.timer);
        w.reject(err);
      }
    };
    const waitForBytes = (n, ms) => new Promise((res, rej) => {
      if (rxBuf.length >= n) {
        res();
        return;
      }
      if (fatalErr) {
        rej(fatalErr);
        return;
      }
      if (closed) {
        rej(new Error("\u0627\u062A\u0635\u0627\u0644 TCP \u0628\u0633\u062A\u0647 \u0634\u062F."));
        return;
      }
      const w = {
        target: n,
        resolve: res,
        reject: rej,
        timer: setTimeout(() => {
          waiters = waiters.filter((x) => x !== w);
          rej(new Error("\u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u0633\u062E \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F."));
        }, ms)
      };
      waiters.push(w);
    });
    socket.on("data", (chunk) => {
      rxBuf = rxBuf.length > 0 ? Buffer.concat([rxBuf, chunk]) : Buffer.from(chunk);
      const pending = waiters;
      waiters = [];
      for (const w of pending) {
        if (rxBuf.length >= w.target) {
          clearTimeout(w.timer);
          w.resolve();
        } else {
          waiters.push(w);
        }
      }
    });
    socket.on("error", (err) => {
      closed = true;
      failAll(err);
    });
    socket.on("close", () => {
      closed = true;
      failAll(new Error("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0642\u0637\u0639 \u0634\u062F."));
    });
    const connectTimer = setTimeout(() => {
      closed = true;
      socket.destroy();
      reject(new Error(`\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 ${host}:${port} \u0628\u0627 \u062E\u0637\u0627\u06CC timeout \u0645\u0648\u0627\u062C\u0647 \u0634\u062F.`));
    }, timeoutMs);
    socket.connect(port, host, () => {
      clearTimeout(connectTimer);
      const sendRaw = (cmd, payload = Buffer.alloc(0)) => {
        replyId = (replyId + 1) % USHRT_MAX;
        socket.write(wrapTcpPacket(buildZkPacket(cmd, sessionId, replyId, payload)));
        return replyId;
      };
      const readFrameRaw = async (ms) => {
        let guard = 0;
        while (guard++ < 4096) {
          await waitForBytes(8, ms);
          if (!rxBuf.subarray(0, 4).equals(TCP_HEADER)) {
            const idx = rxBuf.indexOf(TCP_HEADER);
            if (idx < 0) {
              if (rxBuf.length > 16 * 1024 * 1024) rxBuf = rxBuf.subarray(-8);
              await waitForBytes(8, ms);
              continue;
            }
            rxBuf = rxBuf.subarray(idx);
            await waitForBytes(8, ms);
          }
          const len = rxBuf.readUInt32LE(4);
          if (len < 8 || len > 64 * 1024 * 1024) {
            rxBuf = rxBuf.subarray(1);
            continue;
          }
          await waitForBytes(8 + len, ms);
          const packet = rxBuf.subarray(8, 8 + len);
          rxBuf = rxBuf.subarray(8 + len);
          return parseZkPacket(packet);
        }
        throw new Error("\u0633\u0627\u062E\u062A\u0627\u0631 \u0628\u0633\u062A\u0647 TCP \u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      };
      const syncLooksLikeFrame = () => {
        if (rxBuf.length < 16) return false;
        if (!rxBuf.subarray(0, 4).equals(TCP_HEADER)) return false;
        const len = rxBuf.readUInt32LE(4);
        if (len < 8 || len > 32 * 1024 * 1024) return false;
        const cmd = rxBuf.readUInt16LE(8);
        return cmd === CMD_DATA || cmd === CMD_PREPARE_DATA || cmd === CMD_ACK_OK || cmd === 2001 || cmd === CMD_CONNECT;
      };
      const couldBePartialHeaderPrefix = () => {
        const cmpLen = Math.min(rxBuf.length, 4);
        for (let i = 0; i < cmpLen; i++) {
          if (rxBuf[i] !== TCP_HEADER[i]) return false;
        }
        return rxBuf.length < 16;
      };
      const isNextFramedPacket = async (waitMs) => {
        if (syncLooksLikeFrame()) return true;
        if (rxBuf.length === 0 || couldBePartialHeaderPrefix()) {
          try {
            await waitForBytes(16, waitMs);
          } catch {
          }
        }
        return syncLooksLikeFrame();
      };
      const readRawExact = async (n, ms) => {
        await waitForBytes(n, ms);
        const out = Buffer.from(rxBuf.subarray(0, n));
        rxBuf = rxBuf.subarray(n);
        return out;
      };
      const takeRawAvailable = () => {
        const out = rxBuf;
        rxBuf = Buffer.alloc(0);
        return out;
      };
      const sendCommand = async (cmd, payload = Buffer.alloc(0)) => {
        if (cmd !== CMD_CONNECT && cmd !== CMD_READ_BUFFER && cmd !== CMD_FREE_DATA) {
          while (await isNextFramedPacket(15).catch(() => false)) {
            await readFrameRaw(60).catch(() => null);
          }
        }
        const reqReplyId = sendRaw(cmd, payload);
        for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
          const resp = await readFrameRaw(
            cmd === CMD_CONNECT || cmd === CMD_AUTH ? timeoutMs : Math.min(timeoutMs, 12e3)
          );
          if (cmd === CMD_CONNECT) {
            sessionId = resp.sessionId;
            return resp;
          }
          if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
            continue;
          }
          return resp;
        }
        throw new Error("\u067E\u0627\u0633\u062E \u0645\u0639\u062A\u0628\u0631\u06CC \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      };
      const transport = {
        sendCommand,
        close: async () => {
          if (!closed) {
            closed = true;
            try {
              socket.end();
            } catch {
            }
            socket.destroy();
          }
        },
        getSessionId: () => sessionId,
        sendRaw,
        readFrameRaw,
        isNextFramedPacket,
        readRawExact,
        takeRawAvailable,
        readLargeData: () => Promise.resolve({ data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: "none" })
      };
      transport.readLargeData = createSharedReadLargeData(transport, { chunkSize, timeoutMs });
      resolve(transport);
    });
    socket.once("error", (err) => {
      clearTimeout(connectTimer);
      closed = true;
      reject(err);
    });
  });
}
function createUdpTransport(host, port, timeoutMs, chunkSize = UDP_CHUNK_SIZE) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    socket.on("error", () => {
    });
    let sessionId = 0;
    let replyId = USHRT_MAX - 1;
    let queuedPackets = [];
    let closed = false;
    let waiters = [];
    const failAll = (err) => {
      const pending = waiters;
      waiters = [];
      for (const w of pending) {
        clearTimeout(w.timer);
        w.reject(err);
      }
    };
    socket.on("message", (msg) => {
      const copy = Buffer.from(msg);
      const w = waiters.shift();
      if (w) {
        clearTimeout(w.timer);
        w.resolve(copy);
      } else {
        queuedPackets.push(copy);
        if (queuedPackets.length > 4096) queuedPackets = queuedPackets.slice(-2048);
      }
    });
    const nextPacket = (ms = timeoutMs) => new Promise((res, rej) => {
      if (queuedPackets.length > 0) {
        res(queuedPackets.shift());
        return;
      }
      if (closed) {
        rej(new Error("\u0627\u062A\u0635\u0627\u0644 UDP \u0628\u0633\u062A\u0647 \u0634\u062F."));
        return;
      }
      const timer = setTimeout(() => {
        const i = waiters.findIndex((x) => x.timer === timer);
        if (i >= 0) waiters.splice(i, 1);
        rej(new Error("\u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u0633\u062E UDP \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F."));
      }, ms);
      waiters.push({ resolve: res, reject: rej, timer });
    });
    const readFrameRaw = async (ms) => {
      const raw = await nextPacket(ms);
      return parseZkPacket(raw);
    };
    const isNextFramedPacket = async () => queuedPackets.length > 0;
    const sendRaw = (cmd, payload = Buffer.alloc(0)) => {
      replyId = (replyId + 1) % USHRT_MAX;
      socket.send(buildZkPacket(cmd, sessionId, replyId, payload), port, host);
      return replyId;
    };
    const sendCommand = async (cmd, payload = Buffer.alloc(0)) => {
      if (cmd !== CMD_CONNECT) queuedPackets = [];
      const reqReplyId = sendRaw(cmd, payload);
      for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
        const raw = await nextPacket(
          cmd === CMD_CONNECT || cmd === CMD_AUTH ? timeoutMs : Math.min(timeoutMs, 1e4)
        );
        const resp = parseZkPacket(raw);
        if (cmd === CMD_CONNECT) {
          sessionId = resp.sessionId;
          return resp;
        }
        if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
          continue;
        }
        return resp;
      }
      throw new Error("\u067E\u0627\u0633\u062E \u0645\u0639\u062A\u0628\u0631\u06CC \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647 (UDP) \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
    };
    const transport = {
      sendCommand,
      close: async () => {
        if (!closed) {
          closed = true;
          failAll(new Error("\u0628\u0633\u062A\u0647 \u0634\u062F"));
          try {
            socket.close();
          } catch {
          }
        }
      },
      getSessionId: () => sessionId,
      sendRaw,
      readFrameRaw,
      isNextFramedPacket,
      readRawExact: async () => Buffer.alloc(0),
      takeRawAvailable: () => Buffer.alloc(0),
      readLargeData: () => Promise.resolve({ data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: "none" })
    };
    transport.readLargeData = createSharedReadLargeData(transport, { chunkSize, timeoutMs });
    resolve(transport);
  });
}
async function readDeviceCounters(transport) {
  try {
    const resp = await transport.sendCommand(CMD_GET_FREE_SIZES, Buffer.alloc(0));
    if (resp.data.length >= 40) {
      const users = resp.data.readInt32LE(16);
      const records = resp.data.readInt32LE(32);
      return {
        users: users >= 0 && users < 1e6 ? users : 0,
        records: records >= 0 && records < 1e7 ? records : 0
      };
    }
  } catch {
  }
  return { users: 0, records: 0 };
}
async function readDeviceClockOffsetSec(transport) {
  try {
    const resp = await transport.sendCommand(CMD_GET_TIME, Buffer.alloc(0));
    if (resp.data.length >= 4) {
      const ts = decodeZkTime(resp.data.readUInt32LE(0));
      if (ts) {
        const devMs = (/* @__PURE__ */ new Date(`${ts.punchDate}T${ts.punchTime}`)).getTime();
        if (Number.isFinite(devMs)) {
          return Math.round((devMs - Date.now()) / 1e3);
        }
      }
    }
  } catch {
  }
  return void 0;
}
async function runSyncWithTransport(transport, protocol, commKey) {
  try {
    const connResp = await transport.sendCommand(CMD_CONNECT);
    if (connResp.command === CMD_ACK_UNAUTH) {
      const authPayload = makeCommKey(commKey, transport.getSessionId());
      const authResp = await transport.sendCommand(CMD_AUTH, authPayload);
      if (authResp.command !== CMD_ACK_OK) {
        throw new Error("\u0631\u0645\u0632 \u0627\u0631\u062A\u0628\u0627\u0637\u06CC (Comm Key) \u062F\u0633\u062A\u06AF\u0627\u0647 \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A.");
      }
    } else if (connResp.command !== CMD_ACK_OK) {
      throw new Error(`\u067E\u0627\u0633\u062E \u063A\u06CC\u0631\u0645\u0646\u062A\u0638\u0631\u0647 \u0647\u0646\u06AF\u0627\u0645 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 (\u06A9\u062F ${connResp.command}).`);
    }
    await transport.sendCommand(CMD_DISABLEDEVICE).catch(() => null);
    let users = [];
    let logs = [];
    let userBytes = 0;
    let expectedUserBytes = 0;
    let userTruncated = false;
    let attBytes = 0;
    let expectedAttBytes = 0;
    let attTruncated = false;
    let attMethod = "none";
    let attRecordSize = 0;
    try {
      await transport.sendCommand(CMD_REFRESHDATA).catch(() => null);
      const counters = await readDeviceCounters(transport);
      const usersRes = await transport.readLargeData(
        CMD_USERTEMP_RRQ,
        FCT_USER,
        Buffer.from([FCT_USER])
      );
      userBytes = usersRes.data.length;
      expectedUserBytes = usersRes.expectedBytes;
      userTruncated = usersRes.truncated;
      const parsedUsers = parseZkUsers(usersRes.data, counters.users);
      users = parsedUsers.users;
      const attRes = await transport.readLargeData(
        CMD_ATTLOG_RRQ,
        0,
        Buffer.alloc(0),
        counters.records
      );
      attBytes = attRes.data.length;
      expectedAttBytes = attRes.expectedBytes;
      attTruncated = attRes.truncated;
      attMethod = attRes.method;
      const parsedAtt = parseZkAttendanceDetailed(attRes.data, parsedUsers.uidMap, counters.records);
      logs = parsedAtt.logs;
      attRecordSize = parsedAtt.recordSize;
      if (counters.records > 0) {
        const minOk = Math.max(counters.records - 5, Math.floor(counters.records * 0.95));
        if (logs.length < minOk) attTruncated = true;
        if (expectedAttBytes === 0 && attBytes > 0) expectedAttBytes = attBytes;
      }
      if (counters.users > 0 && users.length < Math.max(1, counters.users - 1)) {
        userTruncated = true;
      }
      return {
        protocol,
        users,
        logs,
        userBytes,
        expectedUserBytes,
        userTruncated,
        attBytes,
        expectedAttBytes,
        attTruncated,
        attMethod,
        attRecordSize,
        deviceUsers: counters.users,
        deviceRecords: counters.records,
        deviceClockOffsetSec: await readDeviceClockOffsetSec(transport),
        attBodyBytes: Math.max(0, attBytes - 4)
      };
    } finally {
      await transport.sendCommand(CMD_ENABLEDEVICE).catch(() => null);
      await transport.sendCommand(CMD_EXIT).catch(() => null);
    }
  } finally {
    await transport.close();
  }
}
function mergeSyncUsers(base, extra) {
  const map = /* @__PURE__ */ new Map();
  for (const u of [...base, ...extra]) {
    const prev = map.get(u.userId);
    if (!prev) {
      map.set(u.userId, u);
    } else if (prev.name.startsWith("\u067E\u0631\u0633\u0646\u0644 ") && u.name && !u.name.startsWith("\u067E\u0631\u0633\u0646\u0644 ")) {
      map.set(u.userId, u);
    }
  }
  return Array.from(map.values());
}
function isBetterSyncResult(candidate, current) {
  if (!current) return true;
  if (!candidate.attTruncated && current.attTruncated && candidate.logs.length >= current.logs.length) {
    return true;
  }
  if (candidate.logs.length !== current.logs.length) {
    return candidate.logs.length > current.logs.length;
  }
  if (!candidate.userTruncated && current.userTruncated) return true;
  if (candidate.attBytes !== current.attBytes) {
    return candidate.attBytes > current.attBytes;
  }
  return false;
}
function isSyncComplete(res) {
  if (res.userTruncated || res.attTruncated) return false;
  if (res.deviceRecords > 0) {
    const minOk = Math.max(res.deviceRecords - 5, Math.floor(res.deviceRecords * 0.95));
    if (res.logs.length < minOk) return false;
  }
  if (res.deviceUsers > 0 && res.users.length < Math.max(1, res.deviceUsers - 1)) return false;
  return res.logs.length > 0 || res.users.length > 0;
}
async function syncFromZkDevice(options) {
  const ip = options.ip.trim();
  const port = options.port && options.port > 0 ? options.port : 4370;
  const commKey = Number(options.commKey) || 0;
  const timeoutMs = options.timeoutMs || 3e4;
  const budgetMs = options.totalBudgetMs || Math.max(12e4, timeoutMs * 4);
  const startedAt = Date.now();
  if (!ip) {
    throw new Error("\u0622\u06CC\u200C\u067E\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  let best = null;
  let mergedUsers = [];
  const mergedLogs = /* @__PURE__ */ new Map();
  let bestClockOffset;
  const errors = [];
  const absorb = (res) => {
    mergedUsers = mergeSyncUsers(mergedUsers, res.users);
    for (const l of res.logs) {
      const key = `${l.userId}|${l.punchDatetime}`;
      if (!mergedLogs.has(key)) mergedLogs.set(key, l);
    }
    if (bestClockOffset === void 0 && res.deviceClockOffsetSec !== void 0) {
      bestClockOffset = res.deviceClockOffsetSec;
    }
  };
  const buildMerged = (primary) => {
    const maxDevRec = Math.max(
      primary.deviceRecords || 0,
      best && best.deviceRecords > primary.deviceRecords ? best.deviceRecords : 0
    );
    const useUnion = mergedLogs.size > primary.logs.length && primary.attTruncated;
    const logs = useUnion ? Array.from(mergedLogs.values()).sort((a, b) => a.punchDatetime.localeCompare(b.punchDatetime)) : primary.logs;
    let attTruncated = primary.attTruncated;
    if (maxDevRec > 0) {
      attTruncated = logs.length < Math.max(maxDevRec - 5, Math.floor(maxDevRec * 0.95));
    } else if (useUnion) {
      attTruncated = false;
    }
    return {
      ...primary,
      users: mergedUsers,
      logs,
      deviceUsers: Math.max(primary.deviceUsers || 0, best?.deviceUsers || 0),
      deviceRecords: maxDevRec,
      deviceClockOffsetSec: bestClockOffset,
      attTruncated
    };
  };
  const tcpPasses = options.initialChunkSize ? [options.initialChunkSize, 4096, 2048, 1024] : [TCP_CHUNK_SIZE, 4096, 2048, 1024];
  let tcpConnectedOnce = false;
  for (let i = 0; i < tcpPasses.length; i++) {
    if (i > 0 && Date.now() - startedAt > budgetMs * 0.6) break;
    const chunkSize = tcpPasses[i];
    try {
      const tcp = await createTcpTransport(ip, port, timeoutMs, chunkSize);
      tcpConnectedOnce = true;
      const res = await runSyncWithTransport(tcp, "TCP", commKey);
      absorb(res);
      if (isBetterSyncResult(res, best)) best = res;
      const mergedSoFar = best ? buildMerged(best) : null;
      if (mergedSoFar && isSyncComplete(mergedSoFar)) {
        return mergedSoFar;
      }
      await delay(250);
    } catch (err) {
      errors.push(`TCP(${chunkSize}): ${err instanceof Error ? err.message : String(err)}`);
      if (!tcpConnectedOnce) break;
      await delay(250);
    }
  }
  const udpSizes = !best ? [UDP_CHUNK_SIZE, 2048] : [UDP_CHUNK_SIZE];
  for (const chunkSize of udpSizes) {
    if (best && Date.now() - startedAt > budgetMs) break;
    try {
      const udp = await createUdpTransport(ip, port, Math.min(timeoutMs, 15e3), chunkSize);
      const res = await runSyncWithTransport(udp, "UDP", commKey);
      absorb(res);
      if (isBetterSyncResult(res, best)) best = res;
      if (best && isSyncComplete(buildMerged(best))) {
        return buildMerged(best);
      }
      await delay(200);
    } catch (err) {
      errors.push(`UDP(${chunkSize}): ${err instanceof Error ? err.message : String(err)}`);
      break;
    }
  }
  if (best) {
    return buildMerged(best);
  }
  throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 ${ip}:${port} \u2014 ${errors.join(" | ") || "\u0646\u0627\u0645\u0648\u0641\u0642"}`);
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __rawDirname = path.dirname(__filename);
var __dirname = process.env.APP_ROOT ? path.resolve(process.env.APP_ROOT) : path.basename(__rawDirname) === "dist-server" ? path.resolve(__rawDirname, "..") : __rawDirname;
var DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(__dirname, "data");
var DB_PATH = path.join(DATA_DIR, "attendance-db.json");
var DEFAULT_BACKUP_DIR = path.join(DATA_DIR, "backups");
function loadDatabase() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.employees) && Array.isArray(parsed.shifts)) {
        if (!Array.isArray(parsed.schedule_overrides)) parsed.schedule_overrides = [];
        if (!parsed.messenger) {
          parsed.messenger = {
            provider: "shad",
            default_chat_id: "",
            group_name: "",
            group_send_mode: "combined",
            notify_incomplete: true,
            notify_absent: true,
            notify_delay: false,
            message_template: DEFAULT_MESSENGER_TEMPLATE
          };
        } else {
          parsed.messenger.provider = "shad";
          if (typeof parsed.messenger.group_name !== "string") parsed.messenger.group_name = "";
          if (parsed.messenger.group_send_mode !== "combined" && parsed.messenger.group_send_mode !== "individual") {
            parsed.messenger.group_send_mode = "combined";
          }
        }
        if (!Array.isArray(parsed.messenger_logs)) parsed.messenger_logs = [];
        if (!Array.isArray(parsed.users)) parsed.users = [];
        if (!Array.isArray(parsed.leave_requests)) parsed.leave_requests = [];
        if (!parsed.nextScheduleOverrideId) {
          parsed.nextScheduleOverrideId = parsed.schedule_overrides.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!parsed.nextMessengerLogId) {
          parsed.nextMessengerLogId = parsed.messenger_logs.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!parsed.nextUserId) {
          parsed.nextUserId = parsed.users.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!parsed.nextLeaveRequestId) {
          parsed.nextLeaveRequestId = parsed.leave_requests.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!Array.isArray(parsed.minutes)) parsed.minutes = [];
        if (!parsed.minutes_next_num || parsed.minutes_next_num < 1) {
          parsed.minutes_next_num = parsed.minutes.length + 1;
        }
        if (Array.isArray(parsed.logs)) {
          for (const log of parsed.logs) {
            if (log && log.punch_state !== void 0 && (log.punch_state === 255 || log.punch_state < 0 || log.punch_state > 63)) {
              log.punch_state = void 0;
            }
          }
        }
        return parsed;
      }
    }
  } catch (err) {
    console.warn("Could not read existing database, creating fresh seed:", err);
  }
  const empty = createEmptyDatabase();
  saveDatabase(empty);
  return empty;
}
var dbVersion = 1;
var dbUpdatedAt = (/* @__PURE__ */ new Date()).toISOString();
var deviceSyncInProgress = false;
var lastDeviceSyncAttemptMs = 0;
var lastAutoBackupMs = Date.now();
function saveDatabase(dbToSave) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const uniqueSuffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const tmpPath = `${DB_PATH}.${uniqueSuffix}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(dbToSave), "utf-8");
  fs.renameSync(tmpPath, DB_PATH);
  dbVersion += 1;
  dbUpdatedAt = (/* @__PURE__ */ new Date()).toISOString();
}
var db = loadDatabase();
function isValidIsoDate(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}
function isValidTime(s) {
  return typeof s === "string" && /^\d{2}:\d{2}$/.test(s);
}
function sanitizeText(v, maxLen = 200) {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, maxLen);
}
async function fetchHolidayApiDay(jy, monthNum, dayNum) {
  const url = `https://holidayapi.ir/jalali/${jy}/${monthNum}/${dayNum}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5e3);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { "User-Agent": "AttendanceApp/1.0" }
      });
      if (!res.ok) continue;
      return await res.json();
    } catch {
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
async function fetchHolidaysFromCalendar(jy, jm) {
  const months = jm ? [jm] : Array.from({ length: 12 }, (_, i) => i + 1);
  const collected = /* @__PURE__ */ new Map();
  let liveSucceeded = false;
  const daysToFetch = [];
  for (const mNum of months) {
    const dim = getJalaliMonthDays(jy, mNum);
    for (let dNum = 1; dNum <= dim; dNum++) {
      daysToFetch.push({ mNum, dNum });
    }
  }
  const ingestDay = (mNum, dNum, payload) => {
    if (!payload?.is_holiday || !Array.isArray(payload.events)) return;
    const officialTitles = payload.events.filter((ev) => ev?.is_holiday && typeof ev.description === "string").map((ev) => ev.description.trim()).filter((desc) => desc.length > 0 && desc !== "\u062C\u0645\u0639\u0647");
    if (officialTitles.length === 0) return;
    const jStr = `${jy}/${String(mNum).padStart(2, "0")}/${String(dNum).padStart(2, "0")}`;
    let gDate = "";
    try {
      gDate = jalaliToGregorian(jStr);
    } catch {
      return;
    }
    collected.set(gDate, Array.from(new Set(officialTitles)).join(" / "));
  };
  if (daysToFetch.length > 0) {
    const probe = daysToFetch[0];
    const probeData = await fetchHolidayApiDay(jy, probe.mNum, probe.dNum);
    if (probeData && typeof probeData.is_holiday === "boolean") {
      liveSucceeded = true;
      ingestDay(probe.mNum, probe.dNum, probeData);
      const rest = daysToFetch.slice(1);
      const batchSize = 18;
      let okCount = 1;
      for (let i = 0; i < rest.length; i += batchSize) {
        const batch = rest.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async ({ mNum, dNum }) => {
            const data = await fetchHolidayApiDay(jy, mNum, dNum);
            if (data && typeof data.is_holiday === "boolean") {
              okCount++;
              ingestDay(mNum, dNum, data);
            }
          })
        );
      }
      if (okCount < Math.floor(daysToFetch.length * 0.85)) {
        liveSucceeded = false;
      }
    }
  }
  if (liveSucceeded && (collected.size > 0 || jm !== void 0)) {
    const list = Array.from(collected.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([h_date, title]) => ({ h_date, title, source: "api" }));
    const scopeLabel = jm ? `\u0645\u0627\u0647 ${jm} \u0633\u0627\u0644 ${jy}` : `\u0633\u0627\u0644 ${jy}`;
    return {
      holidays: list,
      source: "api",
      message: `${list.length} \u062A\u0639\u0637\u06CC\u0644 \u0631\u0633\u0645\u06CC \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0622\u0646\u0644\u0627\u06CC\u0646 \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062A\u0642\u0648\u06CC\u0645 \u0628\u0631\u0627\u06CC ${scopeLabel} \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.`
    };
  }
  const fallback = getOfficialHolidaysForJalaliYear(jy, jm);
  return {
    holidays: fallback,
    source: "official",
    message: fallback.length > 0 ? `\u062F\u0633\u062A\u0631\u0633\u06CC \u0622\u0646\u0644\u0627\u06CC\u0646 \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 \u062A\u0642\u0648\u06CC\u0645 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F\u061B ${fallback.length} \u062A\u0639\u0637\u06CC\u0644 \u0631\u0633\u0645\u06CC \u0627\u0632 \u0628\u0627\u0646\u06A9 \u062A\u0642\u0648\u06CC\u0645 \u062F\u0627\u062E\u0644\u06CC \u0633\u0627\u0644 ${jy} \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0634\u062F.` : `\u0628\u0631\u0627\u06CC \u0633\u0627\u0644 ${jy} \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062A\u0639\u0637\u06CC\u0644\u06CC \u062F\u0631 \u0628\u0627\u0646\u06A9 \u062F\u0627\u062E\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.`
  };
}
function buildExcelWorkbook(report, appDb) {
  const wb = new ExcelJS2.Workbook();
  wb.creator = appDb.settings.company_name || "ST-Face 130 Attendance";
  wb.created = /* @__PURE__ */ new Date();
  const headerFill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A8A" }
  };
  const headerFont = {
    name: "Tahoma",
    size: 10,
    bold: true,
    color: { argb: "FFFFFFFF" }
  };
  const titleFont = {
    name: "Tahoma",
    size: 13,
    bold: true,
    color: { argb: "FF0F172A" }
  };
  const bodyFont = {
    name: "Tahoma",
    size: 9.5,
    color: { argb: "FF0F172A" }
  };
  const zebraFill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF8FAFC" }
  };
  const totalFill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE2E8F0" }
  };
  const thinBorder = {
    top: { style: "thin", color: { argb: "FFE2E8F0" } },
    left: { style: "thin", color: { argb: "FFE2E8F0" } },
    bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
    right: { style: "thin", color: { argb: "FFE2E8F0" } }
  };
  const styleSheetHeader = (ws, title, subtitle, headers, colWidths) => {
    ws.views = [{ rightToLeft: true, state: "frozen", ySplit: 4 }];
    ws.mergeCells(1, 1, 1, headers.length);
    const tCell = ws.getCell(1, 1);
    tCell.value = title;
    tCell.font = titleFont;
    tCell.alignment = { horizontal: "right", vertical: "middle" };
    ws.getRow(1).height = 28;
    ws.mergeCells(2, 1, 2, headers.length);
    const sCell = ws.getCell(2, 1);
    sCell.value = subtitle;
    sCell.font = { name: "Tahoma", size: 9, color: { argb: "FF475569" } };
    sCell.alignment = { horizontal: "right", vertical: "middle" };
    ws.getRow(2).height = 20;
    ws.getRow(3).height = 8;
    const hRow = ws.getRow(4);
    hRow.values = headers;
    hRow.height = 26;
    hRow.eachCell((cell) => {
      cell.fill = headerFill;
      cell.font = headerFont;
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = thinBorder;
    });
    colWidths.forEach((w, idx) => {
      ws.getColumn(idx + 1).width = w;
    });
  };
  const applyA4PageSetup = (ws, orientation, fitSinglePageHeight) => {
    ws.pageSetup = {
      paperSize: 9,
      // A4
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: fitSinglePageHeight ? 1 : 0,
      horizontalCentered: true,
      verticalCentered: false,
      printTitlesRow: "1:4",
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15
      }
    };
    ws.headerFooter.oddFooter = "&C\u0635\u0641\u062D\u0647 &P \u0627\u0632 &N \u2014 \u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628 ST-Face 130";
  };
  const statusColors = {
    "\u0639\u0627\u062F\u06CC": { bg: "FFDCFCE7", fg: "FF166534" },
    "\u062A\u0639\u0637\u06CC\u0644\u200C\u06A9\u0627\u0631\u06CC": { bg: "FFDCFCE7", fg: "FF166534" },
    "\u062A\u0623\u062E\u06CC\u0631/\u062A\u0639\u062C\u06CC\u0644": { bg: "FFFEF3C7", fg: "FF92400E" },
    "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635": { bg: "FFFEE2E2", fg: "FF991B1B" },
    "\u063A\u06CC\u0628\u062A": { bg: "FFFEE2E2", fg: "FF991B1B" },
    "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647": { bg: "FFE0F2FE", fg: "FF075985" },
    "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A": { bg: "FFE0F2FE", fg: "FF075985" },
    "\u062A\u0639\u0637\u06CC\u0644": { bg: "FFF1F5F9", fg: "FF475569" }
  };
  const ws1 = wb.addWorksheet("\u062E\u0644\u0627\u0635\u0647 \u062C\u0627\u0645\u0639 \u06A9\u0627\u0631\u06A9\u0631\u062F");
  styleSheetHeader(
    ws1,
    `\u06AF\u0632\u0627\u0631\u0634 \u062C\u0627\u0645\u0639 \u06A9\u0627\u0631\u06A9\u0631\u062F \u067E\u0631\u0633\u0646\u0644 \u2014 ${appDb.settings.company_name}`,
    `\u0628\u0627\u0632\u0647 \u06AF\u0632\u0627\u0631\u0634: ${report.jalali_from} \u062A\u0627 ${report.jalali_to} | \u062A\u0627\u0631\u06CC\u062E \u0635\u062F\u0648\u0631: ${gregorianToJalali(getLocalTodayIso())}`,
    [
      "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC",
      "\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC",
      "\u0633\u0645\u062A",
      "\u06AF\u0631\u0648\u0647 \u06A9\u0627\u0631\u06CC",
      "\u0648\u0627\u062D\u062F",
      "\u0634\u06CC\u0641\u062A \u0648 \u0633\u0627\u0639\u062A \u06A9\u0627\u0631",
      "\u0648\u0636\u0639\u06CC\u062A \u067E\u0631\u0633\u0646\u0644",
      "\u0631\u0648\u0632 \u062D\u0636\u0648\u0631",
      "\u0631\u0648\u0632 \u063A\u06CC\u0628\u062A",
      "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647",
      "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A",
      "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635",
      "\u062A\u0639\u0637\u06CC\u0644\u200C\u06A9\u0627\u0631\u06CC (\u0631\u0648\u0632)",
      "\u06A9\u0627\u0631\u06A9\u0631\u062F \u0645\u0641\u06CC\u062F",
      "\u0645\u0648\u0638\u0641\u06CC",
      "\u062A\u0623\u062E\u06CC\u0631",
      "\u062A\u0639\u062C\u06CC\u0644",
      "\u0627\u0636\u0627\u0641\u0647\u200C\u06A9\u0627\u0631\u06CC",
      "\u062A\u0631\u0627\u0632 \u06A9\u0627\u0631\u06A9\u0631\u062F",
      "\u0646\u0631\u062E \u062D\u0636\u0648\u0631 (%)"
    ],
    [11, 20, 18, 16, 14, 22, 12, 10, 10, 11, 10, 10, 12, 14, 14, 12, 12, 14, 14, 12]
  );
  report.monthly.forEach((m, i) => {
    const r = ws1.addRow([
      m.emp_id,
      m.name,
      m.role_title,
      m.group_name,
      m.department,
      `${m.shift_name} (${m.shift_window})`,
      m.active ? "\u0641\u0639\u0627\u0644" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644",
      m.present_days,
      m.absent_days,
      m.leave_days,
      m.mission_days,
      m.incomplete_days,
      m.holiday_work_days,
      formatDurationFa(m.worked_mins, "0"),
      formatDurationFa(m.expected_mins, "0"),
      formatDurationFa(m.late_mins, "0"),
      formatDurationFa(m.early_mins, "0"),
      formatDurationFa(m.overtime_mins, "0"),
      m.balance_mins >= 0 ? `+${formatDurationFa(m.balance_mins, "0")}` : `-${formatDurationFa(Math.abs(m.balance_mins), "0")}`,
      m.attendance_rate
    ]);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: "center", vertical: "middle" };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });
  if (report.monthly.length > 0) {
    const tot = ws1.addRow([
      "\u062C\u0645\u0639 \u06A9\u0644",
      `${report.monthly.length} \u0646\u0641\u0631`,
      "",
      "",
      "",
      "",
      "",
      report.monthly.reduce((s, x) => s + x.present_days, 0),
      report.monthly.reduce((s, x) => s + x.absent_days, 0),
      report.monthly.reduce((s, x) => s + x.leave_days, 0),
      report.monthly.reduce((s, x) => s + x.mission_days, 0),
      report.monthly.reduce((s, x) => s + x.incomplete_days, 0),
      report.monthly.reduce((s, x) => s + x.holiday_work_days, 0),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.worked_mins, 0), "0"),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.expected_mins, 0), "0"),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.late_mins, 0), "0"),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.early_mins, 0), "0"),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.overtime_mins, 0), "0"),
      "",
      Math.round(
        report.monthly.reduce((s, x) => s + x.attendance_rate, 0) / report.monthly.length
      )
    ]);
    tot.height = 24;
    tot.eachCell((cell) => {
      cell.fill = totalFill;
      cell.font = { name: "Tahoma", size: 10, bold: true, color: { argb: "FF0F172A" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = thinBorder;
    });
  }
  const ws2 = wb.addWorksheet("\u0631\u06CC\u0632 \u062A\u0631\u062F\u062F \u0631\u0648\u0632\u0627\u0646\u0647");
  styleSheetHeader(
    ws2,
    "\u0631\u06CC\u0632 \u062A\u0631\u062F\u062F\u0647\u0627\u06CC \u0631\u0648\u0632\u0627\u0646\u0647 \u067E\u0631\u0633\u0646\u0644",
    `\u0628\u0627\u0632\u0647 \u06AF\u0632\u0627\u0631\u0634: ${report.jalali_from} \u062A\u0627 ${report.jalali_to} | \u062A\u0639\u062F\u0627\u062F \u0631\u06A9\u0648\u0631\u062F: ${report.daily.length}`,
    [
      "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC",
      "\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC",
      "\u06AF\u0631\u0648\u0647 \u06A9\u0627\u0631\u06CC",
      "\u062A\u0627\u0631\u06CC\u062E \u0634\u0645\u0633\u06CC",
      "\u0631\u0648\u0632 \u0647\u0641\u062A\u0647",
      "\u0648\u0631\u0648\u062F \u0627\u0648\u0644",
      "\u0631\u0648\u0634 \u0648\u0631\u0648\u062F",
      "\u062E\u0631\u0648\u062C \u0622\u062E\u0631",
      "\u0631\u0648\u0634 \u062E\u0631\u0648\u062C",
      "\u06A9\u0644 \u062A\u0631\u062F\u062F\u0647\u0627\u06CC \u0631\u0648\u0632 (\u0628\u0627 \u0631\u0648\u0634 \u0627\u062D\u0631\u0627\u0632)",
      "\u0631\u0648\u0634 \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A",
      "\u06A9\u0627\u0631\u06A9\u0631\u062F \u0645\u0641\u06CC\u062F",
      "\u0645\u0648\u0638\u0641\u06CC",
      "\u062A\u0623\u062E\u06CC\u0631",
      "\u062A\u0639\u062C\u06CC\u0644",
      "\u0627\u0636\u0627\u0641\u0647\u200C\u06A9\u0627\u0631\u06CC",
      "\u0648\u0636\u0639\u06CC\u062A",
      "\u062A\u0648\u0636\u06CC\u062D\u0627\u062A"
    ],
    [11, 20, 16, 13, 12, 10, 13, 10, 13, 30, 18, 13, 13, 12, 12, 13, 14, 30]
  );
  report.daily.forEach((d, i) => {
    const detailedPunchesText = d.punch_details && d.punch_details.length > 0 ? d.punch_details.map((p) => `${p.time} (${p.method})`).join(" | ") : d.all_punches;
    const r = ws2.addRow([
      d.emp_id,
      d.name,
      d.group_name,
      d.jalali_date,
      d.weekday_name,
      d.in_time,
      d.in_verify_method || "-",
      d.out_time,
      d.out_verify_method || "-",
      detailedPunchesText,
      d.verify_summary,
      formatDurationFa(d.worked_mins, "-"),
      formatDurationFa(d.expected_mins, "-"),
      formatDurationFa(d.late_mins, "-"),
      formatDurationFa(d.early_mins, "-"),
      formatDurationFa(d.overtime_mins, "-"),
      d.status,
      d.note
    ]);
    r.height = 21;
    r.eachCell((cell, colNum) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = {
        horizontal: colNum === 18 ? "right" : "center",
        vertical: "middle"
      };
      if (colNum === 17 && statusColors[d.status]) {
        const sc = statusColors[d.status];
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: sc.bg } };
        cell.font = { name: "Tahoma", size: 9.5, bold: true, color: { argb: sc.fg } };
      } else if (i % 2 === 1) {
        cell.fill = zebraFill;
      }
    });
  });
  const ws3 = wb.addWorksheet("\u06AF\u0632\u0627\u0631\u0634 \u06AF\u0631\u0648\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u06CC");
  styleSheetHeader(
    ws3,
    "\u062E\u0644\u0627\u0635\u0647 \u0639\u0645\u0644\u06A9\u0631\u062F \u06AF\u0631\u0648\u0647\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u06CC",
    `\u0628\u0627\u0632\u0647 \u06AF\u0632\u0627\u0631\u0634: ${report.jalali_from} \u062A\u0627 ${report.jalali_to}`,
    [
      "\u0646\u0627\u0645 \u06AF\u0631\u0648\u0647 \u06A9\u0627\u0631\u06CC",
      "\u0634\u06CC\u0641\u062A \u067E\u06CC\u0634\u200C\u0641\u0631\u0636",
      "\u062A\u0639\u062F\u0627\u062F \u067E\u0631\u0633\u0646\u0644",
      "\u0631\u0648\u0632\u0647\u0627\u06CC \u062D\u0636\u0648\u0631",
      "\u0631\u0648\u0632\u0647\u0627\u06CC \u063A\u06CC\u0628\u062A",
      "\u0645\u0631\u062E\u0635\u06CC/\u0645\u0623\u0645\u0648\u0631\u06CC\u062A",
      "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635",
      "\u0645\u062C\u0645\u0648\u0639 \u06A9\u0627\u0631\u06A9\u0631\u062F",
      "\u0645\u062C\u0645\u0648\u0639 \u062A\u0623\u062E\u06CC\u0631",
      "\u0645\u062C\u0645\u0648\u0639 \u062A\u0639\u062C\u06CC\u0644",
      "\u0645\u062C\u0645\u0648\u0639 \u0627\u0636\u0627\u0641\u0647\u200C\u06A9\u0627\u0631\u06CC",
      "\u0646\u0631\u062E \u062D\u0636\u0648\u0631 (%)"
    ],
    [20, 22, 12, 12, 12, 14, 12, 15, 14, 14, 15, 12]
  );
  report.groups.forEach((g, i) => {
    const r = ws3.addRow([
      g.group_name,
      g.shift_name,
      g.employee_count,
      g.present_rows,
      g.absent_rows,
      g.leave_rows,
      g.incomplete_rows,
      formatDurationFa(g.worked_mins, "0"),
      formatDurationFa(g.late_mins, "0"),
      formatDurationFa(g.early_mins, "0"),
      formatDurationFa(g.overtime_mins, "0"),
      g.attendance_rate
    ]);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: "center", vertical: "middle" };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });
  const ws4 = wb.addWorksheet("\u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u200C\u0647\u0627");
  styleSheetHeader(
    ws4,
    "\u0644\u06CC\u0633\u062A \u0645\u0631\u062E\u0635\u06CC\u200C\u0647\u0627 \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A\u200C\u0647\u0627",
    `\u0628\u0627\u0632\u0647 \u06AF\u0632\u0627\u0631\u0634: ${report.jalali_from} \u062A\u0627 ${report.jalali_to}`,
    ["\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC", "\u0646\u0627\u0645 \u067E\u0631\u0633\u0646\u0644", "\u0646\u0648\u0639", "\u0627\u0632 \u062A\u0627\u0631\u06CC\u062E (\u0634\u0645\u0633\u06CC)", "\u062A\u0627 \u062A\u0627\u0631\u06CC\u062E (\u0634\u0645\u0633\u06CC)", "\u0633\u0627\u0639\u062A", "\u062A\u0648\u0636\u06CC\u062D\u0627\u062A"],
    [12, 22, 16, 15, 15, 10, 32]
  );
  const empNameMap = new Map(appDb.employees.map((e) => [e.emp_id, e.name]));
  const filteredLeaves = appDb.leaves.filter(
    (lv) => lv.date_to >= report.date_from && lv.date_from <= report.date_to
  );
  filteredLeaves.forEach((lv, i) => {
    const r = ws4.addRow([
      lv.emp_id,
      empNameMap.get(lv.emp_id) || lv.emp_id,
      lv.leave_type,
      gregorianToJalali(lv.date_from),
      gregorianToJalali(lv.date_to),
      lv.hours || "-",
      lv.note || ""
    ]);
    r.height = 21;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: "center", vertical: "middle" };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });
  const ws5 = wb.addWorksheet("\u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u062A\u0642\u0648\u06CC\u0645 \u0634\u0645\u0633\u06CC");
  styleSheetHeader(
    ws5,
    "\u0641\u0647\u0631\u0633\u062A \u062A\u0639\u0637\u06CC\u0644\u0627\u062A \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 \u062A\u0642\u0648\u06CC\u0645 \u0634\u0645\u0633\u06CC",
    `\u062A\u0639\u062F\u0627\u062F \u06A9\u0644 \u0631\u0648\u0632\u0647\u0627\u06CC \u062A\u0639\u0637\u06CC\u0644 \u062B\u0628\u062A\u200C\u0634\u062F\u0647: ${appDb.holidays.length}`,
    ["\u062A\u0627\u0631\u06CC\u062E \u0634\u0645\u0633\u06CC", "\u062A\u0627\u0631\u06CC\u062E \u0645\u06CC\u0644\u0627\u062F\u06CC", "\u0639\u0646\u0648\u0627\u0646 \u0645\u0646\u0627\u0633\u0628\u062A", "\u0645\u0646\u0628\u0639"],
    [15, 15, 42, 16]
  );
  [...appDb.holidays].sort((a, b) => a.h_date.localeCompare(b.h_date)).forEach((h, i) => {
    const srcLabel = h.source === "api" ? "\u062A\u0642\u0648\u06CC\u0645 \u0622\u0646\u0644\u0627\u06CC\u0646" : h.source === "official" ? "\u062A\u0639\u0637\u06CC\u0644 \u0631\u0633\u0645\u06CC" : "\u062A\u0639\u0631\u06CC\u0641 \u0634\u0631\u06A9\u062A";
    const r = ws5.addRow([gregorianToJalali(h.h_date), h.h_date, h.title, srcLabel]);
    r.height = 21;
    r.eachCell((cell, colNum) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: colNum === 3 ? "right" : "center", vertical: "middle" };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });
  const ws6 = wb.addWorksheet("\u062A\u062D\u0644\u06CC\u0644 \u0648 \u0631\u062A\u0628\u0647\u200C\u0628\u0646\u062F\u06CC");
  styleSheetHeader(
    ws6,
    "\u06AF\u0632\u0627\u0631\u0634 \u062A\u062D\u0644\u06CC\u0644\u06CC \u0648 \u0631\u062A\u0628\u0647\u200C\u0628\u0646\u062F\u06CC \u0646\u0638\u0645 \u067E\u0631\u0633\u0646\u0644",
    `\u0628\u0627\u0632\u0647 \u06AF\u0632\u0627\u0631\u0634: ${report.jalali_from} \u062A\u0627 ${report.jalali_to} | \u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u0648\u0631\u0648\u062F: ${report.analytics.avg_in_time} | \u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u062E\u0631\u0648\u062C: ${report.analytics.avg_out_time} | \u0646\u0631\u062E \u062D\u0636\u0648\u0631: ${report.analytics.overall_attendance_rate}%`,
    [
      "\u0631\u062A\u0628\u0647",
      "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC",
      "\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC",
      "\u06AF\u0631\u0648\u0647 \u06A9\u0627\u0631\u06CC",
      "\u0631\u0648\u0632 \u062D\u0636\u0648\u0631",
      "\u0631\u0648\u0632 \u0628\u0647\u200C\u0645\u0648\u0642\u0639",
      "\u063A\u06CC\u0628\u062A",
      "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635",
      "\u062A\u0623\u062E\u06CC\u0631/\u062A\u0639\u062C\u06CC\u0644",
      "\u06A9\u0627\u0631\u06A9\u0631\u062F \u0645\u0641\u06CC\u062F",
      "\u0627\u0636\u0627\u0641\u0647\u200C\u06A9\u0627\u0631\u06CC",
      "\u0646\u0631\u062E \u062D\u0636\u0648\u0631 (%)",
      "\u0627\u0645\u062A\u06CC\u0627\u0632 \u0646\u0638\u0645 (\u0627\u0632 \u06F1\u06F0\u06F0)"
    ],
    [8, 12, 22, 16, 10, 11, 9, 10, 14, 14, 14, 12, 16]
  );
  report.analytics.rankings.forEach((rk, i) => {
    const r = ws6.addRow([
      rk.rank,
      rk.emp_id,
      rk.name,
      rk.group_name,
      rk.present_days,
      rk.on_time_days,
      rk.absent_days,
      rk.incomplete_days,
      formatDurationFa(rk.late_early_mins, "0"),
      formatDurationFa(rk.worked_mins, "0"),
      formatDurationFa(rk.overtime_mins, "0"),
      rk.attendance_rate,
      rk.punctuality_score
    ]);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: "center", vertical: "middle" };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });
  applyA4PageSetup(ws1, "landscape", report.monthly.length <= 28);
  applyA4PageSetup(ws2, "landscape", report.daily.length <= 28);
  applyA4PageSetup(ws3, "landscape", report.groups.length <= 28);
  applyA4PageSetup(ws4, "portrait", filteredLeaves.length <= 36);
  applyA4PageSetup(ws5, "portrait", appDb.holidays.length <= 38);
  applyA4PageSetup(ws6, "landscape", report.analytics.rankings.length <= 28);
  return wb;
}
var BACKUP_FILE_RE = /^backup_[a-zA-Z0-9_-]+\.zip$/;
var ARCHIVE_FILE_RE = /^archive_(\d{4})_[a-zA-Z0-9_-]+\.zip$/;
var FORBIDDEN_ROOTS = [
  "/",
  "/etc",
  "/bin",
  "/sbin",
  "/usr",
  "/proc",
  "/sys",
  "/dev",
  "/boot",
  "/lib",
  "/lib64",
  "/root"
];
function resolveAndValidateBackupDir(rawInput) {
  const trimmed = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!trimmed) {
    const resolved2 = path.resolve(DEFAULT_BACKUP_DIR);
    return { configured: "data/backups", resolved: resolved2, ok: true };
  }
  if (trimmed.includes("\0") || trimmed.length > 300) {
    return {
      configured: trimmed,
      resolved: path.resolve(DEFAULT_BACKUP_DIR),
      ok: false,
      error: "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
    };
  }
  const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(__dirname, trimmed);
  for (const root of FORBIDDEN_ROOTS) {
    if (resolved === root || root !== "/" && resolved.startsWith(`${root}/`)) {
      return {
        configured: trimmed,
        resolved,
        ok: false,
        error: "\u0627\u0645\u06A9\u0627\u0646 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0633\u06CC\u0633\u062A\u0645\u06CC \u0628\u0647 \u0639\u0646\u0648\u0627\u0646 \u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F."
      };
    }
  }
  return { configured: trimmed, resolved, ok: true };
}
function resolveAndValidateSharedAppsDir(rawInput) {
  const trimmed = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!trimmed) {
    return { configured: "", resolved: "", ok: true };
  }
  if (trimmed.includes("\0") || trimmed.length > 300) {
    return {
      configured: trimmed,
      resolved: "",
      ok: false,
      error: "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627\u06CC \u0627\u0634\u062A\u0631\u0627\u06A9\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
    };
  }
  const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(__dirname, trimmed);
  for (const root of FORBIDDEN_ROOTS) {
    if (resolved === root || root !== "/" && resolved.startsWith(`${root}/`)) {
      return {
        configured: trimmed,
        resolved,
        ok: false,
        error: "\u0627\u0645\u06A9\u0627\u0646 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0633\u06CC\u0633\u062A\u0645\u06CC \u0628\u0647 \u0639\u0646\u0648\u0627\u0646 \u067E\u0648\u0634\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627\u06CC \u0627\u0634\u062A\u0631\u0627\u06A9\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F."
      };
    }
  }
  return { configured: trimmed, resolved, ok: true };
}
function listSharedAppFiles(currentDb) {
  const check = resolveAndValidateSharedAppsDir(currentDb.settings.shared_apps_dir);
  if (!check.ok || !check.configured) {
    return { ok: check.ok, configured: check.configured, resolved: check.resolved, error: check.error, files: [] };
  }
  if (!fs.existsSync(check.resolved)) {
    return {
      ok: false,
      configured: check.configured,
      resolved: check.resolved,
      error: "\u067E\u0648\u0634\u0647 \u062A\u0639\u0631\u06CC\u0641\u200C\u0634\u062F\u0647 \u0631\u0648\u06CC \u0633\u06CC\u0633\u062A\u0645 \u0627\u0635\u0644\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.",
      files: []
    };
  }
  try {
    const entries = fs.readdirSync(check.resolved, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink() || !entry.isFile()) continue;
      if (entry.name.endsWith(".tmp") || entry.name.endsWith(".part")) continue;
      const fullPath = path.join(check.resolved, entry.name);
      try {
        const st = fs.statSync(fullPath);
        if (!st.isFile()) continue;
        files.push({
          filename: entry.name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
          ext: path.extname(entry.name).toLowerCase().replace(/^\./, "")
        });
      } catch {
      }
    }
    files.sort((a, b) => a.filename.localeCompare(b.filename, "fa"));
    return { ok: true, configured: check.configured, resolved: check.resolved, files };
  } catch (err) {
    return {
      ok: false,
      configured: check.configured,
      resolved: check.resolved,
      error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0648\u0634\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627\u06CC \u0627\u0634\u062A\u0631\u0627\u06A9\u06CC.",
      files: []
    };
  }
}
function getBackupStatusPayload(currentDb) {
  const check = resolveAndValidateBackupDir(currentDb.settings.backup_dir);
  let isWritable = false;
  let error = check.error;
  const backups = [];
  if (check.ok) {
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      const probe = path.join(check.resolved, `.write_probe_${Date.now()}`);
      fs.writeFileSync(probe, "ok", "utf-8");
      fs.unlinkSync(probe);
      isWritable = true;
      const entries = fs.readdirSync(check.resolved, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || entry.isSymbolicLink() || !BACKUP_FILE_RE.test(entry.name)) {
          continue;
        }
        const abs = path.join(check.resolved, entry.name);
        const st = fs.statSync(abs);
        backups.push({
          filename: entry.name,
          sizeBytes: st.size,
          createdAt: st.mtime.toISOString()
        });
      }
      backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (err) {
      isWritable = false;
      error = err instanceof Error ? `\u062F\u0633\u062A\u0631\u0633\u06CC \u0646\u0648\u0634\u062A\u0646 \u062F\u0631 \u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u06CC\u0633\u062A: ${err.message}` : "\u062F\u0633\u062A\u0631\u0633\u06CC \u0646\u0648\u0634\u062A\u0646 \u062F\u0631 \u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u06CC\u0633\u062A.";
    }
  }
  const rawInterval = Number(currentDb.settings.auto_backup_interval_mins);
  const intervalMins = Number.isFinite(rawInterval) && rawInterval >= 5 && rawInterval <= 1440 ? Math.round(rawInterval) : 20;
  return {
    backup_dir: check.configured,
    resolved_dir: check.resolved,
    auto_backup_enabled: Boolean(currentDb.settings.auto_backup_enabled),
    auto_backup_interval_mins: intervalMins,
    ...currentDb.settings.last_auto_backup_at ? { last_auto_backup_at: currentDb.settings.last_auto_backup_at } : {},
    ...currentDb.settings.last_auto_backup_file ? { last_auto_backup_file: currentDb.settings.last_auto_backup_file } : {},
    is_writable: isWritable,
    error,
    backups
  };
}
function pruneOldAutoBackups(targetDir, keepLatest = 72) {
  try {
    const entries = fs.readdirSync(targetDir, { withFileTypes: true }).filter((e) => e.isFile() && !e.isSymbolicLink() && /^backup_.*_auto\.zip$/.test(e.name)).map((e) => {
      const abs = path.join(targetDir, e.name);
      return { abs, mtimeMs: fs.statSync(abs).mtimeMs };
    }).sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = keepLatest; i < entries.length; i++) {
      fs.unlinkSync(entries[i].abs);
    }
  } catch {
  }
}
function makeBackupFilename(prefix = "full") {
  const now = /* @__PURE__ */ new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours()
  )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "");
  return `backup_${stamp}_${safePrefix}.zip`;
}
async function createFullBackupZip(targetDir, prefix = "full") {
  fs.mkdirSync(targetDir, { recursive: true });
  const filename = makeBackupFilename(prefix);
  const fullPath = path.join(targetDir, filename);
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(fullPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    out.on("close", () => resolve());
    out.on("error", reject);
    archive.on("error", reject);
    archive.pipe(out);
    const manifest = {
      app: "ST-Face 130 Attendance System",
      created_at: (/* @__PURE__ */ new Date()).toISOString(),
      created_jalali: toPersianDigits(gregorianToJalali(getLocalTodayIso())),
      employee_count: db.employees.length,
      log_count: db.logs.length,
      leave_count: db.leaves.length,
      holiday_count: db.holidays.length,
      shift_count: db.shifts.length,
      group_count: db.groups.length
    };
    archive.append(JSON.stringify(db, null, 2), { name: "attendance-db.json" });
    archive.append(JSON.stringify(manifest, null, 2), { name: "manifest.json" });
    const assetsDir = path.join(__dirname, "src", "assets");
    if (fs.existsSync(assetsDir)) {
      const addDir = (dir, prefixPath) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (ent.name.startsWith(".") || ent.isSymbolicLink()) continue;
          const abs = path.join(dir, ent.name);
          const rel = `${prefixPath}/${ent.name}`;
          if (ent.isDirectory()) addDir(abs, rel);
          else if (ent.isFile()) archive.file(abs, { name: rel });
        }
      };
      addDir(assetsDir, "assets");
    }
    archive.finalize().catch(reject);
  });
  const st = fs.statSync(fullPath);
  return { filename, sizeBytes: st.size, fullPath };
}
function getJalaliYearFromIso(isoDate) {
  const j = gregorianToJalali(isoDate);
  const yr = Number(String(j).split("/")[0]);
  return Number.isFinite(yr) && yr > 1300 ? yr : 0;
}
function getJalaliYearBoundsIso(jalaliYear) {
  const dateFrom = jalaliToGregorian(`${jalaliYear}/01/01`);
  const lastDay = getJalaliMonthDays(jalaliYear, 12);
  const dateTo = jalaliToGregorian(`${jalaliYear}/12/${String(lastDay).padStart(2, "0")}`);
  return { dateFrom, dateTo };
}
function listArchiveFiles(targetDir) {
  const archives = [];
  if (!fs.existsSync(targetDir)) return archives;
  try {
    const entries = fs.readdirSync(targetDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      const m = entry.name.match(ARCHIVE_FILE_RE);
      if (!m) continue;
      const abs = path.join(targetDir, entry.name);
      const st = fs.statSync(abs);
      archives.push({
        filename: entry.name,
        jalaliYear: Number(m[1]),
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString()
      });
    }
    archives.sort((a, b) => b.jalaliYear - a.jalaliYear || b.createdAt.localeCompare(a.createdAt));
  } catch {
  }
  return archives;
}
function buildStorageStatsPayload() {
  const todayIso = getLocalTodayIso();
  const currentJalaliYear = getJalaliYearFromIso(todayIso);
  let dbSizeBytes = 0;
  try {
    if (fs.existsSync(DB_PATH)) dbSizeBytes = fs.statSync(DB_PATH).size;
  } catch {
    dbSizeBytes = 0;
  }
  const yearMap = /* @__PURE__ */ new Map();
  const ensureYear = (y) => {
    let row = yearMap.get(y);
    if (!row) {
      row = { logCount: 0, leaveCount: 0, holidayCount: 0 };
      yearMap.set(y, row);
    }
    return row;
  };
  for (const log of db.logs) {
    const y = getJalaliYearFromIso(log.punch_date);
    if (y > 0) ensureYear(y).logCount += 1;
  }
  for (const lv of db.leaves) {
    const y = getJalaliYearFromIso(lv.date_from);
    if (y > 0) ensureYear(y).leaveCount += 1;
  }
  for (const h of db.holidays) {
    const y = getJalaliYearFromIso(h.h_date);
    if (y > 0) ensureYear(y).holidayCount += 1;
  }
  const years = Array.from(yearMap.entries()).sort((a, b) => b[0] - a[0]).map(([jalaliYear, counts]) => {
    const { dateFrom, dateTo } = getJalaliYearBoundsIso(jalaliYear);
    const estBytes = counts.logCount * 150 + counts.leaveCount * 160 + counts.holidayCount * 90;
    return {
      jalaliYear,
      dateFrom,
      dateTo,
      logCount: counts.logCount,
      leaveCount: counts.leaveCount,
      holidayCount: counts.holidayCount,
      estBytes,
      isCurrentYear: jalaliYear === currentJalaliYear
    };
  });
  const check = resolveAndValidateBackupDir(db.settings.backup_dir);
  const archives = check.ok ? listArchiveFiles(check.resolved) : [];
  return {
    dbSizeBytes,
    employeeCount: db.employees.length,
    activeEmployeeCount: db.employees.filter((e) => e.active).length,
    logCount: db.logs.length,
    leaveCount: db.leaves.length,
    holidayCount: db.holidays.length,
    userCount: Array.isArray(db.users) ? db.users.length : 0,
    // 120 employees × ~3 punches/day × 300 workdays × ~150 bytes compact JSON ≈ 16 MB/year
    estYearBytesFor120: 120 * 3 * 300 * 150,
    currentJalaliYear,
    years,
    archives
  };
}
async function createYearArchiveZip(targetDir, jalaliYear) {
  fs.mkdirSync(targetDir, { recursive: true });
  const { dateFrom, dateTo } = getJalaliYearBoundsIso(jalaliYear);
  const logs = db.logs.filter((l) => l.punch_date >= dateFrom && l.punch_date <= dateTo);
  const leaves = db.leaves.filter((lv) => lv.date_from >= dateFrom && lv.date_to <= dateTo);
  const holidays = db.holidays.filter((h) => h.h_date >= dateFrom && h.h_date <= dateTo);
  const now = /* @__PURE__ */ new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours()
  )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const filename = `archive_${jalaliYear}_${stamp}.zip`;
  const fullPath = path.join(targetDir, filename);
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(fullPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    out.on("close", () => resolve());
    out.on("error", reject);
    archive.on("error", reject);
    archive.pipe(out);
    const yearData = {
      type: "yearly-archive",
      jalaliYear,
      dateFrom,
      dateTo,
      logs,
      leaves,
      holidays,
      employees_snapshot: db.employees,
      shifts_snapshot: db.shifts,
      groups_snapshot: db.groups
    };
    const manifest = {
      app: "ST-Face 130 Attendance System",
      type: "yearly-archive",
      jalali_year: jalaliYear,
      date_from: dateFrom,
      date_to: dateTo,
      created_at: (/* @__PURE__ */ new Date()).toISOString(),
      log_count: logs.length,
      leave_count: leaves.length,
      holiday_count: holidays.length,
      employee_count: db.employees.length
    };
    archive.append(JSON.stringify(yearData), { name: "year-data.json" });
    archive.append(JSON.stringify(manifest, null, 2), { name: "manifest.json" });
    archive.finalize().catch(reject);
  });
  const st = fs.statSync(fullPath);
  return {
    filename,
    sizeBytes: st.size,
    fullPath,
    archivedLogs: logs.length,
    archivedLeaves: leaves.length,
    archivedHolidays: holidays.length,
    dateFrom,
    dateTo
  };
}
function readEntryFromZip(zipBuffer, entryName) {
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 101010256) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;
  const cdEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  for (let i = 0; i < cdEntries; i++) {
    if (cdOffset + 46 > zipBuffer.length) break;
    if (zipBuffer.readUInt32LE(cdOffset) !== 33639248) break;
    const method = zipBuffer.readUInt16LE(cdOffset + 10);
    const compSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);
    const fileName = zipBuffer.toString("utf-8", cdOffset + 46, cdOffset + 46 + nameLen);
    if (fileName === entryName) {
      if (localHeaderOffset + 30 > zipBuffer.length) return null;
      if (zipBuffer.readUInt32LE(localHeaderOffset) !== 67324752) return null;
      const lNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
      const lExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > zipBuffer.length) return null;
      const compData = zipBuffer.subarray(dataStart, dataStart + compSize);
      if (method === 0) return Buffer.from(compData);
      if (method === 8) return zlib2.inflateRawSync(compData);
      return null;
    }
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}
var SESSION_TTL_MS = 24 * 60 * 60 * 1e3;
var sessions = /* @__PURE__ */ new Map();
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function timingSafeStringMatch(a, b) {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
function normalizePermissions(raw, role) {
  if (role === "admin") return { ...ALL_PERMISSIONS };
  if (role === "employee") return { ...DEFAULT_USER_PERMISSIONS, view_reports: false };
  const obj = raw && typeof raw === "object" ? raw : {};
  return {
    view_reports: typeof obj.view_reports === "boolean" ? obj.view_reports : DEFAULT_USER_PERMISSIONS.view_reports,
    manage_employees: typeof obj.manage_employees === "boolean" ? obj.manage_employees : false,
    manage_groups: typeof obj.manage_groups === "boolean" ? obj.manage_groups : false,
    manage_calendar: typeof obj.manage_calendar === "boolean" ? obj.manage_calendar : false,
    manage_alerts: typeof obj.manage_alerts === "boolean" ? obj.manage_alerts : false,
    manage_device: typeof obj.manage_device === "boolean" ? obj.manage_device : false,
    manage_settings: typeof obj.manage_settings === "boolean" ? obj.manage_settings : false,
    edit_punches: typeof obj.edit_punches === "boolean" ? obj.edit_punches : false,
    approve_requests: typeof obj.approve_requests === "boolean" ? obj.approve_requests : false,
    manage_supplies: typeof obj.manage_supplies === "boolean" ? obj.manage_supplies : false,
    manage_meals: typeof obj.manage_meals === "boolean" ? obj.manage_meals : false,
    manage_meetings: typeof obj.manage_meetings === "boolean" ? obj.manage_meetings : false,
    manage_vehicles: typeof obj.manage_vehicles === "boolean" ? obj.manage_vehicles : false
  };
}
function toPublicUser(u) {
  const pub = {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    role: u.role,
    active: u.active,
    permissions: u.role === "admin" ? { ...ALL_PERMISSIONS } : normalizePermissions(u.permissions, u.role),
    created_at: u.created_at
  };
  if (u.emp_id) {
    pub.emp_id = u.emp_id;
  }
  if (u.role === "user" && Array.isArray(u.approver_group_ids) && u.approver_group_ids.length > 0) {
    pub.approver_group_ids = u.approver_group_ids;
  }
  if (u.delegate_approver_user_id) {
    pub.delegate_approver_user_id = u.delegate_approver_user_id;
  }
  return pub;
}
function buildApproverDirectory(database) {
  const users = Array.isArray(database.users) ? database.users : [];
  const routing = database.settings.request_routing;
  return users.filter((u) => u.active && u.role !== "employee").map((u) => {
    const perms = normalizePermissions(u.permissions, u.role);
    const isAdmin = u.role === "admin";
    return {
      id: u.id,
      display_name: u.display_name,
      role: u.role,
      approver_group_ids: Array.isArray(u.approver_group_ids) ? u.approver_group_ids : [],
      delegate_approver_user_id: u.delegate_approver_user_id || null,
      can_approve_leaves: isAdmin || Boolean(perms.approve_requests),
      can_manage_supplies: isAdmin || Boolean(perms.manage_supplies) || Boolean(routing?.supply_handler_user_ids?.includes(u.id)),
      can_manage_meals: isAdmin || Boolean(perms.manage_meals) || Boolean(routing?.meal_handler_user_ids?.includes(u.id)),
      can_manage_meetings: isAdmin || Boolean(perms.manage_meetings) || Boolean(routing?.meeting_handler_user_ids?.includes(u.id)),
      can_manage_vehicles: isAdmin || Boolean(perms.manage_vehicles) || Boolean(routing?.vehicle_handler_user_ids?.includes(u.id))
    };
  });
}
function userCanAccessAnyOfficeCartable(user) {
  if (user.role === "admin") return true;
  if (user.role === "employee") return false;
  const routing = db.settings.request_routing;
  const pub = toPublicUser(user);
  return canUserManageOfficeCategory(pub, "supply", routing) || canUserManageOfficeCategory(pub, "meal", routing) || canUserManageOfficeCategory(pub, "meeting", routing) || canUserManageOfficeCategory(pub, "vehicle", routing) || Array.isArray(routing?.deputy_approver_user_ids) && routing.deputy_approver_user_ids.includes(user.id) || Boolean(user.permissions?.approve_requests) && Array.isArray(db.office_requests) && db.office_requests.some((r) => r.status === "pending" && r.approval_stage === "deputy") || Array.isArray(db.office_requests) && db.office_requests.some(
    (r) => r.assigned_handler_user_id === user.id || r.referred_from_user_id === user.id
  );
}
function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [tok, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) sessions.delete(tok);
  }
}
function revokeUserSessions(userId) {
  for (const [tok, sess] of sessions.entries()) {
    if (sess.userId === userId) sessions.delete(tok);
  }
}
function createSessionToken(userId) {
  cleanupExpiredSessions();
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { userId, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}
function extractBearerToken(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return "";
  return header.slice(7).trim();
}
function getSessionUser(req) {
  const token = extractBearerToken(req);
  if (!token) return null;
  const sess = sessions.get(token);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  const users = Array.isArray(db.users) ? db.users : [];
  const user = users.find((u) => u.id === sess.userId);
  if (!user || !user.active) return null;
  return user;
}
function userHasPerm(user, perm) {
  if (user.role === "admin") return true;
  return Boolean(user.permissions?.[perm]);
}
function isDeputyAllowedForOffice(user) {
  if (user.role === "admin") return true;
  const deputyIds = db.settings.request_routing?.deputy_approver_user_ids || [];
  if (deputyIds.includes(user.id)) return true;
  return deputyIds.length === 0 && Boolean(user.permissions?.approve_requests);
}
function findLinkedVehicleForLeave(leave) {
  const all = Array.isArray(db.office_requests) ? db.office_requests : [];
  if (leave.vehicle_request_id) {
    const byId = all.find((o) => o.id === leave.vehicle_request_id);
    if (byId) return byId;
  }
  return all.find((o) => o.mission_request_id === leave.id);
}
function enrichOfficeWithMission(office) {
  if (office.category !== "vehicle" || !office.mission_request_id) return office;
  const lv = (db.leave_requests || []).find((l) => l.id === office.mission_request_id);
  if (!lv) return office;
  return {
    ...office,
    linked_mission: {
      id: lv.id,
      emp_id: lv.emp_id,
      emp_name: lv.emp_name,
      date_from: lv.date_from,
      date_to: lv.date_to,
      ...lv.time_from ? { time_from: lv.time_from } : {},
      ...lv.time_to ? { time_to: lv.time_to } : {},
      ...lv.destination ? { destination: lv.destination } : {},
      ...lv.letter_number ? { letter_number: lv.letter_number } : {},
      status: lv.status,
      ...lv.transport_mode ? { transport_mode: lv.transport_mode } : {}
    }
  };
}
function syncLinkedMissionFromVehicle(office, actorName, nowIso) {
  if (office.category !== "vehicle") return { changed: false };
  const leave = (db.leave_requests || []).find(
    (l) => l.id === office.mission_request_id || l.vehicle_request_id && l.vehicle_request_id === office.id
  );
  if (!leave) return { changed: false };
  if (!Array.isArray(leave.timeline)) leave.timeline = [];
  if (leave.status === "pending" && office.status === "rejected") {
    leave.status = "rejected";
    leave.reviewed_by_user_id = office.handled_by_user_id;
    leave.reviewed_by_name = actorName;
    leave.reviewed_at = nowIso;
    leave.review_note = `\u0639\u062F\u0645 \u062A\u0623\u06CC\u06CC\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u2014 ${office.handler_note || "\u0631\u062F \u062A\u0648\u0633\u0637 \u0628\u0631\u0631\u0633\u06CC\u200C\u06A9\u0646\u0646\u062F\u0647"}`;
    leave.timeline.push({
      action: "rejected",
      by_name: actorName,
      at: nowIso,
      note: `\u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0631\u062F \u0634\u062F\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 (#${office.id}) \u0631\u062F \u0634\u062F.`
    });
    return { changed: true, rejected: true };
  }
  const gate = evaluateMissionVehicleGate(leave, office);
  if (leave.status === "pending" && gate.ready) {
    const conflictCheck = detectLeaveConflicts(db, {
      emp_id: leave.emp_id,
      date_from: leave.date_from,
      date_to: leave.date_to,
      leave_type: leave.leave_type
    });
    if (conflictCheck.hasBlockingConflict) {
      const firstMsg = conflictCheck.conflicts.find((c) => c.severity === "blocking")?.message || "";
      const lastNote = leave.timeline[leave.timeline.length - 1]?.note || "";
      if (!lastNote.includes("\u062A\u062F\u0627\u062E\u0644 \u0632\u0645\u0627\u0646\u06CC")) {
        leave.timeline.push({
          action: "referred",
          by_name: actorName,
          at: nowIso,
          note: `\u0645\u0634\u062E\u0635\u0627\u062A \u062E\u0648\u062F\u0631\u0648 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F \u0627\u0645\u0627 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0628\u0647 \u062F\u0644\u06CC\u0644 \u062A\u062F\u0627\u062E\u0644 \u0632\u0645\u0627\u0646\u06CC \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062A\u0623\u06CC\u06CC\u062F \u062F\u0633\u062A\u06CC \u0645\u062F\u06CC\u0631/\u0645\u0639\u0627\u0648\u0646 \u0627\u0633\u062A. ${firstMsg}`.slice(0, 240)
        });
        return { changed: true };
      }
      return { changed: false };
    }
    const specsLine = formatAssignedVehicleLine(office);
    const noteParts = [
      `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0623\u0645\u0648\u0631\u06CC\u062A #${leave.id}`,
      leave.destination ? `\u0645\u0642\u0635\u062F: ${leave.destination}` : "",
      leave.letter_number ? `\u0634\u0645\u0627\u0631\u0647 \u0646\u0627\u0645\u0647: ${leave.letter_number}` : "",
      leave.time_from && leave.time_to ? `\u0633\u0627\u0639\u062A ${leave.time_from} \u062A\u0627 ${leave.time_to}` : "",
      specsLine ? `\u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 (${office.transport_mode === "personal" ? "\u0634\u062E\u0635\u06CC" : "\u062F\u0648\u0644\u062A\u06CC"}): ${specsLine}` : "",
      office.deputy_approved_by_name ? `\u0645\u062C\u0648\u0632/\u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646: ${office.deputy_approved_by_name}` : "",
      `\u062A\u0623\u06CC\u06CC\u062F \u06A9\u0627\u0631\u0634\u0646\u0627\u0633: ${office.handled_by_name || actorName}`,
      leave.reason ? leave.reason : ""
    ].filter(Boolean);
    const lv = {
      id: db.nextLeaveId++,
      emp_id: leave.emp_id,
      date_from: leave.date_from,
      date_to: leave.date_to,
      leave_type: leave.leave_type,
      hours: leave.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && Number(leave.hours) > 0 ? Number(leave.hours) : 0,
      note: noteParts.join(" | ").slice(0, 200)
    };
    db.leaves.push(lv);
    leave.status = "approved";
    leave.reviewed_by_user_id = office.handled_by_user_id || office.deputy_approved_by_user_id;
    leave.reviewed_by_name = `\u06AF\u0631\u062F\u0634\u200C\u06A9\u0627\u0631 \u062E\u0648\u062F\u0631\u0648 (${actorName})`;
    leave.reviewed_at = nowIso;
    leave.review_note = `\u0642\u0637\u0639\u06CC \u0634\u062F\u0646 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u0633 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646 \u0648 \u062B\u0628\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 (${specsLine})`;
    leave.approved_leave_id = lv.id;
    leave.timeline.push({
      action: "approved",
      by_name: actorName,
      at: nowIso,
      note: `\u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0642\u0637\u0639\u06CC \u0634\u062F\u061B \u0645\u0634\u062E\u0635\u0627\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647: ${specsLine}${leave.review_note ? ` \u2014 ${office.handler_note || ""}`.slice(0, 80) : ""}`
    });
    return { changed: true, finalized: true };
  }
  return { changed: false };
}
function checkRoutePermission(req, user) {
  const p = req.path;
  const m = req.method.toUpperCase();
  if (p === "/api/version" || p === "/api/auth/me" || p === "/api/auth/change-password" || p === "/api/system/save-and-exit") {
    return { allowed: true };
  }
  if (p === "/api/portal/me") {
    return user.emp_id ? { allowed: true } : { allowed: false, reason: "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0634\u0645\u0627 \u0628\u0647 \u0647\u06CC\u0686 \u067E\u0631\u0648\u0646\u062F\u0647 \u067E\u0631\u0633\u0646\u0644\u06CC \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/approvers" && m === "GET") {
    return { allowed: true };
  }
  if (p === "/api/leave-requests") {
    if (m === "GET") {
      return user.emp_id || userHasPerm(user, "approve_requests") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u06A9\u0627\u0631\u062A\u0627\u0628\u0644 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
    }
    if (m === "POST") {
      return user.emp_id || user.role === "admin" ? { allowed: true } : { allowed: false, reason: "\u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u060C \u0627\u0628\u062A\u062F\u0627 \u067E\u0631\u0648\u0646\u062F\u0647 \u067E\u0631\u0633\u0646\u0644\u06CC \u0631\u0627 \u0628\u0647 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u062A\u0635\u0644 \u06A9\u0646\u06CC\u062F." };
    }
  }
  if (/^\/api\/leave-requests\/\d+\/cancel$/.test(p) && m === "POST") {
    return user.emp_id || user.role === "admin" ? { allowed: true } : { allowed: false, reason: "\u0644\u063A\u0648 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0641\u0642\u0637 \u062A\u0648\u0633\u0637 \u0635\u0627\u062D\u0628 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A." };
  }
  if (/^\/api\/leave-requests\/\d+\/(review|refer)$/.test(p) && m === "POST") {
    return userHasPerm(user, "approve_requests") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0631\u0631\u0633\u06CC \u06CC\u0627 \u0627\u0631\u062C\u0627\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/shared-apps/files" && m === "GET") {
    return { allowed: true };
  }
  if (p.startsWith("/api/shared-apps/download/") && m === "GET") {
    return { allowed: true };
  }
  if (p === "/api/office-requests") {
    if (m === "GET") {
      return user.emp_id || userCanAccessAnyOfficeCartable(user) ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u06A9\u0627\u0631\u062A\u0627\u0628\u0644 \u062E\u062F\u0645\u0627\u062A \u062F\u0627\u062E\u0644\u06CC (\u0627\u0642\u0644\u0627\u0645\u060C \u063A\u0630\u0627 \u0648 \u062C\u0644\u0633\u0627\u062A) \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
    }
    if (m === "POST") {
      return user.emp_id || user.role === "admin" ? { allowed: true } : { allowed: false, reason: "\u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u060C \u0627\u0628\u062A\u062F\u0627 \u067E\u0631\u0648\u0646\u062F\u0647 \u067E\u0631\u0633\u0646\u0644\u06CC \u0631\u0627 \u0628\u0647 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u062A\u0635\u0644 \u06A9\u0646\u06CC\u062F." };
    }
  }
  if (/^\/api\/office-requests\/\d+\/cancel$/.test(p) && m === "POST") {
    return user.emp_id || user.role === "admin" ? { allowed: true } : { allowed: false, reason: "\u0644\u063A\u0648 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0641\u0642\u0637 \u062A\u0648\u0633\u0637 \u0635\u0627\u062D\u0628 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627 \u0645\u062F\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A." };
  }
  if (/^\/api\/office-requests\/\d+\/(review|refer)$/.test(p) && m === "POST") {
    return userCanAccessAnyOfficeCartable(user) ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0631\u0631\u0633\u06CC \u06CC\u0627 \u0627\u0631\u062C\u0627\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062E\u062F\u0645\u0627\u062A \u062F\u0627\u062E\u0644\u06CC \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (user.role === "employee") {
    return { allowed: false, reason: "\u062D\u0633\u0627\u0628 \u067E\u0631\u0633\u0646\u0644\u06CC \u0641\u0642\u0637 \u0628\u0647 \u067E\u0646\u0644 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0631\u062E\u0635\u06CC \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u062F\u0633\u062A\u0631\u0633\u06CC \u062F\u0627\u0631\u062F." };
  }
  if (p === "/api/bootstrap") {
    return { allowed: true };
  }
  if (p === "/api/diagnostics/connection") {
    if (req.query.scope === "device") {
      return userHasPerm(user, "manage_device") ? { allowed: true } : {
        allowed: false,
        reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 ST-Face 130 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u06CC\u0627 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0627\u0631\u0627\u06CC \u0645\u062C\u0648\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A."
      };
    }
    return userHasPerm(user, "manage_alerts") || userHasPerm(user, "manage_device") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062A\u0633\u062A \u06A9\u0627\u0645\u0644 \u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/export/excel") {
    return userHasPerm(user, "view_reports") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062E\u0631\u0648\u062C\u06CC \u0627\u06A9\u0633\u0644 \u06AF\u0632\u0627\u0631\u0634 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/reset" || p.startsWith("/api/users") || p === "/api/network-info") {
    return user.role === "admin" ? { allowed: true } : { allowed: false, reason: "\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 (\u0627\u062F\u0645\u06CC\u0646) \u0645\u062C\u0627\u0632 \u0627\u0633\u062A." };
  }
  if (p === "/api/employees/bulk-shad-ids") {
    return userHasPerm(user, "manage_employees") || userHasPerm(user, "manage_alerts") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0622\u06CC\u062F\u06CC\u200C\u0647\u0627\u06CC \u0634\u0627\u062F \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/employees/bonus-leave") {
    return userHasPerm(user, "manage_employees") || userHasPerm(user, "manage_calendar") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062A\u062E\u0635\u06CC\u0635 \u0645\u0631\u062E\u0635\u06CC \u0647\u062F\u06CC\u0647 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/settings/leave-policy") {
    return userHasPerm(user, "manage_calendar") || userHasPerm(user, "manage_settings") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062A\u0646\u0638\u06CC\u0645 \u0633\u0647\u0645\u06CC\u0647 \u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0644\u0627\u0646\u0647 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/settings/portal-links" || p === "/api/settings/shared-apps-config" || p === "/api/settings/routing") {
    return userHasPerm(user, "manage_settings") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0627\u0645\u0627\u0646\u0647 \u0648 \u0645\u0633\u06CC\u0631\u06CC\u0627\u0628\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p.startsWith("/api/employees") && m !== "GET") {
    return userHasPerm(user, "manage_employees") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0645\u062F\u06CC\u0631\u06CC\u062A \u067E\u0631\u0633\u0646\u0644 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if ((p.startsWith("/api/groups") || p.startsWith("/api/shifts") || p.startsWith("/api/schedule-overrides")) && m !== "GET") {
    return userHasPerm(user, "manage_groups") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u06AF\u0631\u0648\u0647\u200C\u0647\u0627 \u0648 \u0633\u0627\u0639\u0627\u062A \u06A9\u0627\u0631\u06CC \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p.startsWith("/api/messenger")) {
    return userHasPerm(user, "manage_alerts") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0648 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u0634\u0627\u062F \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if ((p.startsWith("/api/leaves") || p.startsWith("/api/holidays")) && m !== "GET") {
    return userHasPerm(user, "manage_calendar") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062A\u0642\u0648\u06CC\u0645 \u0648 \u0645\u0631\u062E\u0635\u06CC \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/logs/manual" || p === "/api/logs/day" || p.startsWith("/api/logs/")) {
    return userHasPerm(user, "edit_punches") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06CC\u0627 \u062B\u0628\u062A \u062A\u0631\u062F\u062F \u062F\u0633\u062A\u06CC/\u0627\u0635\u0644\u0627\u062D\u06CC \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p === "/api/settings" || p === "/api/device/sync" || p === "/api/import-file" || p === "/api/import-backup") {
    return userHasPerm(user, "manage_device") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0648 \u0641\u0627\u06CC\u0644 \u0641\u0644\u0634 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  if (p.startsWith("/api/backups")) {
    return userHasPerm(user, "manage_settings") ? { allowed: true } : { allowed: false, reason: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u200C\u06AF\u06CC\u0631\u06CC \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." };
  }
  return { allowed: true };
}
function isPublicApiPath(p) {
  return p === "/api/auth/status" || p === "/api/auth/setup" || p === "/api/auth/login" || p === "/api/auth/logout" || p === "/api/export/project-zip";
}
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));
  app.use("/src/assets", express.static(path.resolve(__dirname, "src/assets")));
  app.get("/api/auth/status", (req, res) => {
    const users = Array.isArray(db.users) ? db.users : [];
    const needsSetup = users.length === 0;
    const sessionUser = getSessionUser(req);
    res.json({
      needsSetup,
      envPasscodeEnabled: Boolean((process.env.ADMIN_PASSCODE || "").trim()),
      authenticated: Boolean(sessionUser),
      user: sessionUser ? toPublicUser(sessionUser) : null,
      appVersion: APP_VERSION
    });
  });
  app.post("/api/auth/setup", (req, res) => {
    if (!Array.isArray(db.users)) db.users = [];
    if (db.users.length > 0) {
      res.status(403).json({ error: "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0627\u0648\u0644\u06CC\u0647 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0642\u0628\u0644\u0627\u064B \u0627\u0646\u062C\u0627\u0645 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F." });
      return;
    }
    const rawUsername = sanitizeText(req.body?.username, 40).toLowerCase();
    const displayName = sanitizeText(req.body?.display_name, 80) || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!/^[a-z0-9_.-]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F3 \u062A\u0627 \u06F3\u06F2 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 (\u062D\u0631\u0648\u0641 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC\u060C \u0639\u062F\u062F \u06CC\u0627 _ . -) \u0628\u0627\u0634\u062F." });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F6 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
      return;
    }
    const adminUser = {
      id: db.nextUserId || 1,
      username: rawUsername,
      display_name: displayName,
      role: "admin",
      active: true,
      permissions: { ...ALL_PERMISSIONS },
      password_hash: hashPassword(password),
      created_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.users.push(adminUser);
    db.nextUserId = adminUser.id + 1;
    saveDatabase(db);
    const token = createSessionToken(adminUser.id);
    res.json({ ok: true, token, user: toPublicUser(adminUser) });
  });
  app.post("/api/auth/login", (req, res) => {
    const rawUsername = sanitizeText(req.body?.username, 40).toLowerCase();
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!rawUsername || !password) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." });
      return;
    }
    const users = Array.isArray(db.users) ? db.users : [];
    const envPasscode = (process.env.ADMIN_PASSCODE || "").trim();
    const found = users.find((u) => u.username.toLowerCase() === rawUsername);
    if (!found) {
      res.status(401).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A." });
      return;
    }
    if (!found.active) {
      res.status(403).json({ error: "\u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    const hashMatches = verifyPassword(password, found.password_hash);
    const envMatches = found.role === "admin" && envPasscode.length > 0 && timingSafeStringMatch(password, envPasscode);
    if (!hashMatches && !envMatches) {
      res.status(401).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A." });
      return;
    }
    const token = createSessionToken(found.id);
    res.json({ ok: true, token, user: toPublicUser(found) });
  });
  app.post("/api/auth/logout", (req, res) => {
    const token = extractBearerToken(req);
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api/") || isPublicApiPath(req.path)) {
      next();
      return;
    }
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0628\u0631\u0627\u06CC \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0633\u0627\u0645\u0627\u0646\u0647 \u0628\u0627\u06CC\u062F \u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0634\u0648\u06CC\u062F." });
      return;
    }
    const check = checkRoutePermission(req, user);
    if (!check.allowed) {
      res.status(403).json({ error: check.reason || "\u0634\u0645\u0627 \u0627\u062C\u0627\u0632\u0647 \u0627\u0646\u062C\u0627\u0645 \u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      return;
    }
    next();
  });
  app.get("/api/auth/me", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    res.json({ user: toPublicUser(user) });
  });
  app.post("/api/auth/change-password", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    if (!verifyPassword(currentPassword, user.password_hash)) {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0641\u0639\u0644\u06CC \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A." });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F6 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
      return;
    }
    user.password_hash = hashPassword(newPassword);
    saveDatabase(db);
    res.json({ ok: true, message: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0634\u0645\u0627 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F." });
  });
  app.get("/api/users", (_req, res) => {
    const users = (Array.isArray(db.users) ? db.users : []).map(toPublicUser);
    res.json({ users });
  });
  app.post("/api/users", (req, res) => {
    if (!Array.isArray(db.users)) db.users = [];
    const currentUser = getSessionUser(req);
    const body = req.body || {};
    const editId = body.id ? Number(body.id) : 0;
    const rawUsername = sanitizeText(body.username, 40).toLowerCase();
    const displayName = sanitizeText(body.display_name, 80);
    const role = body.role === "admin" ? "admin" : body.role === "employee" ? "employee" : "user";
    const active = typeof body.active === "boolean" ? body.active : true;
    const password = typeof body.password === "string" ? body.password : "";
    const permissions = normalizePermissions(body.permissions, role);
    const rawEmpId = sanitizeText(body.emp_id, 32);
    const validGroupIds = new Set(db.groups.map((g) => g.id));
    const approverGroupIds = role === "user" && Array.isArray(body.approver_group_ids) ? Array.from(
      new Set(
        body.approver_group_ids.map((x) => Number(x)).filter((id) => Number.isFinite(id) && validGroupIds.has(id))
      )
    ) : [];
    const rawDelegateId = body.delegate_approver_user_id ? Number(body.delegate_approver_user_id) : 0;
    const validDelegateId = rawDelegateId > 0 && rawDelegateId !== editId && db.users.some((u) => u.id === rawDelegateId && u.active && u.role !== "employee") ? rawDelegateId : null;
    if (role === "employee" && !rawEmpId) {
      res.status(400).json({ error: "\u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u067E\u0631\u0633\u0646\u0644\u06CC\u060C \u0627\u0646\u062A\u062E\u0627\u0628 \u06CC\u06A9 \u067E\u0631\u0633\u0646\u0644 \u0645\u0639\u062A\u0628\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    if (rawEmpId) {
      if (!db.employees.some((e) => e.emp_id === rawEmpId)) {
        res.status(400).json({ error: "\u067E\u0631\u0633\u0646\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u062F\u0631 \u0633\u0627\u0645\u0627\u0646\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      const duplicateEmpUser = db.users.find((u) => u.emp_id === rawEmpId && u.id !== editId);
      if (duplicateEmpUser) {
        res.status(400).json({
          error: `\u0627\u06CC\u0646 \u067E\u0631\u0648\u0646\u062F\u0647 \u067E\u0631\u0633\u0646\u0644\u06CC \u0642\u0628\u0644\u0627\u064B \u0628\u0647 \u062D\u0633\u0627\u0628 \xAB${duplicateEmpUser.username}\xBB \u0645\u062A\u0635\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A.`
        });
        return;
      }
    }
    if (!displayName) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0646\u0645\u0627\u06CC\u0634\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    if (editId > 0) {
      const existing = db.users.find((u) => u.id === editId);
      if (!existing) {
        res.status(404).json({ error: "\u06A9\u0627\u0631\u0628\u0631 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      if (rawUsername && rawUsername !== existing.username) {
        if (!/^[a-z0-9_.-]{3,32}$/.test(rawUsername)) {
          res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
          return;
        }
        if (db.users.some((u) => u.id !== editId && u.username.toLowerCase() === rawUsername)) {
          res.status(400).json({ error: "\u0627\u06CC\u0646 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0642\u0628\u0644\u0627\u064B \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A." });
          return;
        }
        existing.username = rawUsername;
      }
      if (existing.role === "admin" && existing.active && (role !== "admin" || !active)) {
        const otherActiveAdmins = db.users.filter((u) => u.id !== editId && u.role === "admin" && u.active);
        if (otherActiveAdmins.length === 0) {
          res.status(400).json({ error: "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 (\u0627\u062F\u0645\u06CC\u0646) \u0641\u0639\u0627\u0644 \u0628\u0627\u06CC\u062F \u0628\u0627\u0642\u06CC \u0628\u0645\u0627\u0646\u062F." });
          return;
        }
      }
      if (currentUser && existing.id === currentUser.id && !active) {
        res.status(400).json({ error: "\u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0641\u0639\u0644\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC\u062F." });
        return;
      }
      existing.display_name = displayName;
      existing.role = role;
      existing.active = active;
      existing.permissions = permissions;
      if (rawEmpId) {
        existing.emp_id = rawEmpId;
      } else {
        delete existing.emp_id;
      }
      if (role === "user") {
        existing.approver_group_ids = approverGroupIds;
      } else {
        delete existing.approver_group_ids;
      }
      if (role !== "employee" && validDelegateId) {
        existing.delegate_approver_user_id = validDelegateId;
      } else {
        delete existing.delegate_approver_user_id;
      }
      if (password) {
        if (password.length < 6) {
          res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F6 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
          return;
        }
        existing.password_hash = hashPassword(password);
      }
      if (!active) revokeUserSessions(existing.id);
      saveDatabase(db);
      res.json({ ok: true, user: toPublicUser(existing) });
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F3 \u062A\u0627 \u06F3\u06F2 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 (\u062D\u0631\u0648\u0641 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC\u060C \u0639\u062F\u062F \u06CC\u0627 _ . -) \u0628\u0627\u0634\u062F." });
      return;
    }
    if (db.users.some((u) => u.username.toLowerCase() === rawUsername)) {
      res.status(400).json({ error: "\u0627\u06CC\u0646 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0642\u0628\u0644\u0627\u064B \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F6 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
      return;
    }
    const created = {
      id: db.nextUserId || 1,
      username: rawUsername,
      display_name: displayName,
      role,
      active,
      permissions,
      ...rawEmpId ? { emp_id: rawEmpId } : {},
      ...role === "user" && approverGroupIds.length > 0 ? { approver_group_ids: approverGroupIds } : {},
      ...role !== "employee" && validDelegateId ? { delegate_approver_user_id: validDelegateId } : {},
      password_hash: hashPassword(password),
      created_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.users.push(created);
    db.nextUserId = created.id + 1;
    saveDatabase(db);
    res.json({ ok: true, user: toPublicUser(created) });
  });
  app.delete("/api/users/:id", (req, res) => {
    if (!Array.isArray(db.users)) db.users = [];
    const targetId = Number(req.params.id);
    const currentUser = getSessionUser(req);
    if (currentUser && currentUser.id === targetId) {
      res.status(400).json({ error: "\u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0641\u0639\u0644\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0627 \u062D\u0630\u0641 \u06A9\u0646\u06CC\u062F." });
      return;
    }
    const target = db.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: "\u06A9\u0627\u0631\u0628\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (target.role === "admin" && target.active) {
      const otherActiveAdmins = db.users.filter((u) => u.id !== targetId && u.role === "admin" && u.active);
      if (otherActiveAdmins.length === 0) {
        res.status(400).json({ error: "\u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0622\u062E\u0631\u06CC\u0646 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0641\u0639\u0627\u0644 \u0631\u0627 \u062D\u0630\u0641 \u06A9\u0646\u06CC\u062F." });
        return;
      }
    }
    db.users = db.users.filter((u) => u.id !== targetId);
    revokeUserSessions(targetId);
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.get("/api/version", (_req, res) => {
    res.json({ version: dbVersion, updatedAt: dbUpdatedAt, appVersion: APP_VERSION });
  });
  app.get("/api/network-info", (_req, res) => {
    const port = Number(process.env.PORT) || 3e3;
    const urls = extractLanUrls(os.networkInterfaces(), port);
    res.json({
      port,
      hostname: os.hostname(),
      urls,
      deviceSyncInProgress,
      dbVersion,
      dbUpdatedAt,
      appVersion: APP_VERSION
    });
  });
  app.get("/api/bootstrap", (req, res) => {
    const sessionUser = getSessionUser(req);
    const canManageDevice = Boolean(sessionUser && userHasPerm(sessionUser, "manage_device"));
    const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
    const pendingRequestsCount = sessionUser ? filterRequestsForUser(toPublicUser(sessionUser), allReqs).filter((r) => r.status === "pending").length : 0;
    res.json({
      settings: sanitizeSettingsForUser(db.settings, canManageDevice),
      shifts: db.shifts,
      groups: db.groups,
      employees: db.employees,
      logs: db.logs,
      leaves: db.leaves,
      holidays: db.holidays,
      schedule_overrides: db.schedule_overrides || [],
      messenger: db.messenger ? { ...db.messenger, provider: "shad" } : {
        provider: "shad",
        default_chat_id: "",
        notify_incomplete: true,
        notify_absent: true,
        notify_delay: false,
        message_template: DEFAULT_MESSENGER_TEMPLATE
      },
      messenger_logs: (db.messenger_logs || []).slice(-100).reverse(),
      messenger_status: getMessengerProviderStatus(),
      todayIso: getLocalTodayIso(),
      pending_requests_count: pendingRequestsCount,
      pending_minutes_count: (Array.isArray(db.minutes) ? db.minutes : []).filter(
        (m) => m.status === "pending_signatures" && sessionUser && m.members.some(
          (mb) => mb.status === "pending" && (sessionUser.emp_id && mb.emp_id === sessionUser.emp_id || mb.name && mb.name === sessionUser.display_name)
        )
      ).length,
      db_version: dbVersion,
      app_version: APP_VERSION
    });
  });
  const getQuotaOptionsForEmployee = (emp, todayIso) => {
    const [ty, tm, td] = todayIso.split("-").map(Number);
    const jy = gregorianToJalaliParts(ty, tm, td).jy;
    const baseEarnedDays = Number(db.settings.annual_earned_leave_days) > 0 ? Number(db.settings.annual_earned_leave_days) : DEFAULT_ANNUAL_EARNED_LEAVE_DAYS;
    const hoursPerDay = Number(db.settings.leave_hours_per_day) > 0 ? Number(db.settings.leave_hours_per_day) : DEFAULT_LEAVE_HOURS_PER_DAY;
    const bonusEarnedDays = getEmployeeBonusLeaveForYear(emp?.bonus_leave_by_year, jy);
    return { baseEarnedDays, bonusEarnedDays, hoursPerDay };
  };
  app.get("/api/approvers", (_req, res) => {
    res.json({
      approvers: buildApproverDirectory(db),
      routing: db.settings.request_routing || {
        default_approver_user_id: null,
        supply_handler_user_ids: [],
        meal_handler_user_ids: [],
        meeting_handler_user_ids: []
      }
    });
  });
  app.get("/api/portal/me", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser || !sessionUser.emp_id) {
      res.status(403).json({ error: "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0647 \u067E\u0631\u0633\u0646\u0644\u06CC \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const emp = db.employees.find((e) => e.emp_id === sessionUser.emp_id);
    if (!emp) {
      res.status(404).json({ error: "\u067E\u0631\u0648\u0646\u062F\u0647 \u067E\u0631\u0633\u0646\u0644\u06CC \u0645\u062A\u0635\u0644 \u0628\u0647 \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F." });
      return;
    }
    const todayIso = getLocalTodayIso();
    const group = db.groups.find((g) => g.id === emp.group_id) || null;
    const shift = db.shifts.find((s) => s.id === (emp.shift_id || group?.default_shift_id)) || null;
    const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
    const myRequests = allReqs.filter((r) => r.emp_id === emp.emp_id).slice().sort((a, b) => b.id - a.id);
    const myLeaves = db.leaves.filter((lv) => lv.emp_id === emp.emp_id).slice().sort((a, b) => b.date_from.localeCompare(a.date_from));
    const quota = summarizeEmployeeQuota(
      emp.emp_id,
      db.leaves,
      allReqs,
      todayIso,
      getQuotaOptionsForEmployee(emp, todayIso)
    );
    const yearAnalytics = buildEmployeeYearlyAnalytics(db, emp, todayIso, quota);
    const [ty, tm, td] = todayIso.split("-").map(Number);
    const todayJalali = gregorianToJalaliParts(ty, tm, td);
    const monthRange = getJalaliMonthRangeIso(todayJalali.jy, todayJalali.jm);
    const calc = calculateReport(
      {
        ...db,
        employees: [emp],
        logs: db.logs.filter((l) => l.emp_id === emp.emp_id),
        leaves: myLeaves
      },
      {
        dateFrom: monthRange.from,
        dateTo: todayIso < monthRange.to ? todayIso : monthRange.to,
        empId: emp.emp_id,
        includeInactive: true,
        todayIso
      }
    );
    const summary = calc.monthly[0];
    const payload = {
      company_name: db.settings.company_name || "\u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0636\u0648\u0631 \u0648 \u063A\u06CC\u0627\u0628",
      app_version: APP_VERSION,
      todayIso,
      employee: emp,
      group,
      shift,
      requests: myRequests.map((r) => {
        const veh = r.vehicle_request_id || r.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? findLinkedVehicleForLeave(r) : void 0;
        return veh ? { ...r, vehicle_request_summary: summarizeVehicleForLeave(veh) } : r;
      }),
      leaves: myLeaves.slice(0, 60),
      holidays: db.holidays,
      quota,
      yearAnalytics,
      portal_links: resolvePortalLinks(db.settings),
      shared_app_files: listSharedAppFiles(db).files,
      available_approvers: buildApproverDirectory(db).filter((a) => a.can_approve_leaves),
      default_approver_user_id: db.settings.request_routing?.default_approver_user_id || null,
      recentRows: calc.daily.slice().reverse(),
      monthStats: {
        present_days: summary?.present_days || 0,
        absent_days: summary?.absent_days || 0,
        late_mins: summary?.late_mins || 0,
        early_mins: summary?.early_mins || 0,
        overtime_mins: summary?.overtime_mins || 0,
        worked_mins: summary?.worked_mins || 0,
        leave_days: summary?.leave_days || 0,
        mission_days: summary?.mission_days || 0,
        incomplete_days: summary?.incomplete_days || 0
      }
    };
    res.json(payload);
  });
  app.get("/api/leave-requests", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const pubUser = toPublicUser(sessionUser);
    const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
    const scoped = filterRequestsForUser(pubUser, allReqs).slice().sort((a, b) => {
      if (a.status === "pending" && b.status !== "pending") return -1;
      if (a.status !== "pending" && b.status === "pending") return 1;
      return b.id - a.id;
    });
    const todayIso = getLocalTodayIso();
    const enriched = scoped.map((r) => {
      const conflictCheck = r.status === "pending" ? detectLeaveConflicts(db, {
        emp_id: r.emp_id,
        date_from: r.date_from,
        date_to: r.date_to,
        leave_type: r.leave_type
      }) : { hasBlockingConflict: false, hasWarning: false, conflicts: [] };
      const emp = db.employees.find((e) => e.emp_id === r.emp_id);
      const quota = summarizeEmployeeQuota(
        r.emp_id,
        db.leaves,
        allReqs,
        todayIso,
        getQuotaOptionsForEmployee(emp, todayIso)
      );
      const linkedVeh = r.vehicle_request_id || r.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? findLinkedVehicleForLeave(r) : void 0;
      return {
        ...r,
        ...linkedVeh ? { vehicle_request_summary: summarizeVehicleForLeave(linkedVeh) } : {},
        quota,
        conflicts: conflictCheck.conflicts,
        hasBlockingConflict: conflictCheck.hasBlockingConflict
      };
    });
    res.json({
      requests: enriched,
      stats: computeRequestStats(scoped),
      groups: db.groups
    });
  });
  app.post("/api/leave-requests", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];
    const targetEmpId = sessionUser.role === "admin" && req.body?.emp_id ? sanitizeText(req.body?.emp_id, 32) : sessionUser.emp_id || "";
    const emp = db.employees.find((e) => e.emp_id === targetEmpId);
    if (!emp) {
      res.status(400).json({ error: "\u067E\u0631\u0633\u0646\u0644 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (!emp.active && sessionUser.role === "employee") {
      res.status(403).json({ error: "\u067E\u0631\u0648\u0646\u062F\u0647 \u067E\u0631\u0633\u0646\u0644\u06CC \u0634\u0645\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A." });
      return;
    }
    const validated = validateLeaveRequestInput(req.body || {});
    if (!validated.ok || !validated.data) {
      res.status(400).json({ error: validated.error || "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const overlap = hasOverlappingActiveRequest(db.leave_requests, {
      emp_id: emp.emp_id,
      date_from: validated.data.date_from,
      date_to: validated.data.date_to,
      leave_type: validated.data.leave_type,
      time_from: validated.data.time_from,
      time_to: validated.data.time_to
    });
    if (overlap) {
      res.status(409).json({
        error: `\u0634\u0645\u0627 \u0642\u0628\u0644\u0627\u064B \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0647\u0645\u200C\u067E\u0648\u0634\u0627\u0646 (${overlap.leave_type} \u2014 ${overlap.status === "pending" ? "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F" : "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F\u0647"}) \u062F\u0631 \u0627\u06CC\u0646 \u0628\u0627\u0632\u0647 \u062B\u0628\u062A \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u062F.`
      });
      return;
    }
    const group = db.groups.find((g) => g.id === emp.group_id);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const dirApprovers = buildApproverDirectory(db).filter((a) => a.can_approve_leaves);
    const requestedApproverId = req.body?.assigned_approver_user_id ? Number(req.body.assigned_approver_user_id) : 0;
    let chosenApprover = requestedApproverId > 0 ? dirApprovers.find((a) => a.id === requestedApproverId && a.id !== sessionUser.id) : void 0;
    if (!chosenApprover && !requestedApproverId) {
      const groupDeputy = dirApprovers.find(
        (a) => a.id !== sessionUser.id && a.approver_group_ids.length > 0 && a.approver_group_ids.includes(emp.group_id)
      );
      const defaultId = db.settings.request_routing?.default_approver_user_id;
      const defaultApprover = defaultId ? dirApprovers.find((a) => a.id === defaultId && a.id !== sessionUser.id) : void 0;
      chosenApprover = groupDeputy || defaultApprover;
    }
    const newReq = {
      id: db.nextLeaveRequestId || 1,
      emp_id: emp.emp_id,
      emp_name: emp.name,
      group_id: emp.group_id,
      group_name: group?.name || "\u0628\u062F\u0648\u0646 \u06AF\u0631\u0648\u0647",
      leave_type: validated.data.leave_type,
      ...validated.data.leave_subtype ? { leave_subtype: validated.data.leave_subtype } : {},
      date_from: validated.data.date_from,
      date_to: validated.data.date_to,
      hours: validated.data.hours,
      ...validated.data.time_from ? { time_from: validated.data.time_from } : {},
      ...validated.data.time_to ? { time_to: validated.data.time_to } : {},
      ...validated.data.province ? { province: validated.data.province } : {},
      ...validated.data.city ? { city: validated.data.city } : {},
      ...validated.data.letter_number ? { letter_number: validated.data.letter_number } : {},
      ...validated.data.destination ? { destination: validated.data.destination } : {},
      ...validated.data.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && parseMissionTransportMode(req.body?.transport_mode) !== "none" ? { transport_mode: parseMissionTransportMode(req.body?.transport_mode) } : {},
      reason: sanitizeText(validated.data.reason, 300),
      status: "pending",
      submitted_by_user_id: sessionUser.id,
      ...chosenApprover ? {
        assigned_approver_user_id: chosenApprover.id,
        assigned_approver_name: chosenApprover.display_name
      } : {},
      created_at: nowIso,
      timeline: [
        {
          action: "created",
          by_name: sessionUser.display_name,
          at: nowIso,
          note: [
            chosenApprover ? `\u0627\u0631\u0633\u0627\u0644 \u0628\u0647 ${chosenApprover.display_name}` : "",
            validated.data.reason || ""
          ].filter(Boolean).join(" \u2014 ") || void 0
        }
      ]
    };
    db.leave_requests.push(newReq);
    db.nextLeaveRequestId = newReq.id + 1;
    let linkedVehicleReq;
    if (newReq.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && newReq.transport_mode && newReq.transport_mode !== "none") {
      if (!Array.isArray(db.office_requests)) db.office_requests = [];
      const pref = req.body?.vehicle_preferences && typeof req.body.vehicle_preferences === "object" ? req.body.vehicle_preferences : {};
      const clockOk = (v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim() : void 0;
      const rawPax = Number(pref.passenger_count ?? 1);
      const passengerCount = Number.isInteger(rawPax) && rawPax >= 1 && rawPax <= 60 ? rawPax : 1;
      const routingVeh = db.settings.request_routing;
      const vehRouted = getRoutingListForCategory(routingVeh, "vehicle");
      const vehicleKindPref = sanitizeText(pref.vehicle_kind, 60);
      const destinationLabel = newReq.destination || sanitizeText(pref.vehicle_destination, 150) || `${newReq.province || ""} ${newReq.city || ""}`.trim() || "\u0645\u0642\u0635\u062F \u0645\u0623\u0645\u0648\u0631\u06CC\u062A (\u0628\u0647 \u0634\u0631\u062D \u0645\u0623\u0645\u0648\u0631\u06CC\u062A)";
      const departTime = clockOk(pref.vehicle_depart_time) || clockOk(newReq.time_from);
      const returnTime = clockOk(pref.vehicle_return_time) || clockOk(newReq.time_to);
      const prefNote = sanitizeText(pref.note, 200);
      linkedVehicleReq = {
        id: db.nextOfficeRequestId || 1,
        category: "vehicle",
        emp_id: emp.emp_id,
        emp_name: emp.name,
        group_id: emp.group_id,
        group_name: group?.name || "\u0628\u062F\u0648\u0646 \u06AF\u0631\u0648\u0647",
        target_date: newReq.date_from,
        items: [],
        vehicle_kind: vehicleKindPref || (newReq.transport_mode === "personal" ? "\u062E\u0648\u062F\u0631\u0648\u06CC \u0634\u062E\u0635\u06CC" : "\u062E\u0648\u062F\u0631\u0648\u06CC \u0627\u062F\u0627\u0631\u06CC"),
        vehicle_origin: sanitizeText(pref.vehicle_origin, 120) || "\u0645\u062D\u0644 \u0627\u062F\u0627\u0631\u0647",
        vehicle_destination: destinationLabel,
        ...departTime ? { vehicle_depart_time: departTime } : {},
        ...returnTime && (!departTime || returnTime > departTime) ? { vehicle_return_time: returnTime } : {},
        passenger_count: passengerCount,
        transport_mode: newReq.transport_mode,
        mission_request_id: newReq.id,
        note: sanitizeText(
          `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062E\u0648\u062F\u0631\u0648 \u0628\u0631\u0627\u06CC \u0645\u0623\u0645\u0648\u0631\u06CC\u062A #${newReq.id} \u0628\u0647 \u0645\u0642\u0635\u062F ${destinationLabel}${prefNote ? ` \u2014 ${prefNote}` : ""}`,
          400
        ),
        status: "pending",
        submitted_by_user_id: sessionUser.id,
        approval_stage: "deputy",
        ...vehRouted.length > 0 ? { assigned_handler_user_id: vehRouted[0] } : {},
        created_at: nowIso
      };
      db.office_requests.push(linkedVehicleReq);
      db.nextOfficeRequestId = linkedVehicleReq.id + 1;
      newReq.vehicle_request_id = linkedVehicleReq.id;
      newReq.timeline.push({
        action: "referred",
        by_name: sessionUser.display_name,
        at: nowIso,
        note: newReq.transport_mode === "government" ? `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062E\u0648\u062F\u0631\u0648\u06CC \u062F\u0648\u0644\u062A\u06CC (#${linkedVehicleReq.id}) \u0628\u0647 \u0645\u0639\u0627\u0648\u0646 \u0648 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u0627\u0631\u062C\u0627\u0639 \u0634\u062F\u061B \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u067E\u0633 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646 \u0648 \u062A\u0639\u06CC\u06CC\u0646 \u0645\u0634\u062E\u0635\u0627\u062A \u0648\u0633\u06CC\u0644\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0642\u0637\u0639\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.` : `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u062C\u0648\u0632 \u062E\u0648\u062F\u0631\u0648\u06CC \u0634\u062E\u0635\u06CC (#${linkedVehicleReq.id}) \u0628\u0647 \u0645\u0639\u0627\u0648\u0646 (\u0627\u062E\u0630 \u0645\u062C\u0648\u0632) \u0648 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC \u0627\u0631\u062C\u0627\u0639 \u0634\u062F\u061B \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u067E\u0633 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646 \u0648 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0642\u0637\u0639\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.`
      });
    }
    saveDatabase(db);
    const conflictCheck = detectLeaveConflicts(db, {
      emp_id: emp.emp_id,
      date_from: newReq.date_from,
      date_to: newReq.date_to,
      leave_type: newReq.leave_type
    });
    res.json({
      ok: true,
      request: newReq,
      ...linkedVehicleReq ? { vehicle_request: enrichOfficeWithMission(linkedVehicleReq) } : {},
      warnings: conflictCheck.conflicts
    });
  });
  app.post("/api/leave-requests/:id/cancel", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];
    const id = Number(req.params.id);
    const target = db.leave_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (sessionUser.role !== "admin" && target.emp_id !== sessionUser.emp_id) {
      res.status(403).json({ error: "\u0641\u0642\u0637 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0627 \u0644\u063A\u0648 \u06A9\u0646\u06CC\u062F." });
      return;
    }
    if (target.status !== "pending") {
      res.status(409).json({ error: "\u0641\u0642\u0637 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \xAB\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F\xBB \u0642\u0627\u0628\u0644 \u0644\u063A\u0648 \u0647\u0633\u062A\u0646\u062F." });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    target.status = "cancelled";
    target.timeline.push({
      action: "cancelled",
      by_name: sessionUser.display_name,
      at: nowIso
    });
    const linkedVehCancel = findLinkedVehicleForLeave(target);
    if (linkedVehCancel && linkedVehCancel.status === "pending") {
      linkedVehCancel.status = "cancelled";
      linkedVehCancel.handled_by_user_id = sessionUser.id;
      linkedVehCancel.handled_by_name = sessionUser.display_name;
      linkedVehCancel.handled_at = nowIso;
      linkedVehCancel.handler_note = `\u0644\u063A\u0648 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0644\u063A\u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A #${target.id} \u062A\u0648\u0633\u0637 \u0645\u062A\u0642\u0627\u0636\u06CC`;
    }
    saveDatabase(db);
    res.json({ ok: true, request: target });
  });
  app.post("/api/leave-requests/:id/review", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];
    const id = Number(req.params.id);
    const target = db.leave_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (!canUserReviewRequest(toPublicUser(sessionUser), target)) {
      res.status(403).json({ error: "\u0634\u0645\u0627 \u0627\u062C\u0627\u0632\u0647 \u0628\u0631\u0631\u0633\u06CC \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      return;
    }
    if (sessionUser.role !== "admin" && sessionUser.emp_id && target.emp_id === sessionUser.emp_id) {
      res.status(403).json({
        error: "\u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0631\u062E\u0635\u06CC \u06CC\u0627 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u0646\u06CC\u062F\u061B \u0622\u0646 \u0631\u0627 \u0628\u0647 \u0645\u0639\u0627\u0648\u0646 \u062F\u06CC\u06AF\u0631 \u06CC\u0627 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0627\u0631\u062C\u0627\u0639 \u062F\u0647\u06CC\u062F."
      });
      return;
    }
    if (target.status !== "pending") {
      res.status(409).json({ error: "\u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0642\u0628\u0644\u0627\u064B \u0628\u0631\u0631\u0633\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    const decision = req.body?.decision;
    if (decision !== "approve" && decision !== "reject") {
      res.status(400).json({ error: "\u062A\u0635\u0645\u06CC\u0645 \u0628\u0631\u0631\u0633\u06CC \u0628\u0627\u06CC\u062F approve \u06CC\u0627 reject \u0628\u0627\u0634\u062F." });
      return;
    }
    const reviewNote = sanitizeText(req.body?.review_note, 250);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    if (decision === "reject") {
      target.status = "rejected";
      target.reviewed_by_user_id = sessionUser.id;
      target.reviewed_by_name = sessionUser.display_name;
      target.reviewed_at = nowIso;
      target.review_note = reviewNote;
      target.timeline.push({
        action: "rejected",
        by_name: sessionUser.display_name,
        at: nowIso,
        note: reviewNote || void 0
      });
      const linkedVehReject = findLinkedVehicleForLeave(target);
      if (linkedVehReject && linkedVehReject.status === "pending") {
        linkedVehReject.status = "cancelled";
        linkedVehReject.handled_by_user_id = sessionUser.id;
        linkedVehReject.handled_by_name = sessionUser.display_name;
        linkedVehReject.handled_at = nowIso;
        linkedVehReject.handler_note = `\u0644\u063A\u0648 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0631\u062F \u0645\u0623\u0645\u0648\u0631\u06CC\u062A #${target.id} \u062A\u0648\u0633\u0637 ${sessionUser.display_name}`;
      }
      saveDatabase(db);
      res.json({ ok: true, request: target });
      return;
    }
    const vehicleGate = evaluateMissionVehicleGate(target, findLinkedVehicleForLeave(target));
    if (!vehicleGate.ready) {
      res.status(409).json({
        error: vehicleGate.reason || "\u0641\u0631\u0622\u06CC\u0646\u062F \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u0627\u06CC\u0646 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0647\u0646\u0648\u0632 \u062A\u06A9\u0645\u06CC\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0641\u0642\u0637 \u067E\u0633 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646 \u0648 \u062A\u0639\u06CC\u06CC\u0646/\u062A\u0623\u06CC\u06CC\u062F \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0642\u0637\u0639\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.",
        vehicleGateBlocked: true,
        vehicleStage: vehicleGate.stageLabel
      });
      return;
    }
    const conflictCheck = detectLeaveConflicts(db, {
      emp_id: target.emp_id,
      date_from: target.date_from,
      date_to: target.date_to,
      leave_type: target.leave_type
    });
    if (conflictCheck.hasBlockingConflict && !req.body?.confirm_override) {
      const firstBlocking = conflictCheck.conflicts.find((c) => c.severity === "blocking");
      res.status(409).json({
        error: firstBlocking?.message || "\u062A\u062F\u0627\u062E\u0644 \u0628\u0627 \u0648\u0636\u0639\u06CC\u062A \u062D\u0636\u0648\u0631 \u06CC\u0627 \u0645\u0631\u062E\u0635\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F.",
        conflicts: conflictCheck.conflicts,
        requiresOverride: true
      });
      return;
    }
    const resolvedSubtype = target.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? void 0 : target.leave_subtype || inferLeaveSubtype({ leave_type: target.leave_type, note: target.reason });
    const noteParts = [
      `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0622\u0646\u0644\u0627\u06CC\u0646 #${target.id}`,
      resolvedSubtype ? resolvedSubtype : "",
      target.destination ? `\u0645\u0642\u0635\u062F: ${target.destination}` : "",
      target.letter_number ? `\u0634\u0645\u0627\u0631\u0647 \u0646\u0627\u0645\u0647: ${target.letter_number}` : "",
      target.time_from && target.time_to ? `\u0633\u0627\u0639\u062A ${target.time_from} \u062A\u0627 ${target.time_to}` : "",
      target.reason ? target.reason : "",
      `\u062A\u0623\u06CC\u06CC\u062F: ${sessionUser.display_name}`,
      reviewNote ? `\u06CC\u0627\u062F\u062F\u0627\u0634\u062A: ${reviewNote}` : ""
    ].filter(Boolean);
    const lv = {
      id: db.nextLeaveId++,
      emp_id: target.emp_id,
      date_from: target.date_from,
      date_to: target.date_to,
      leave_type: target.leave_type,
      ...resolvedSubtype ? { leave_subtype: resolvedSubtype } : {},
      hours: target.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? Math.max(0.5, Number(target.hours) || 1) : target.leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && Number(target.hours) > 0 ? Number(target.hours) : 0,
      note: noteParts.join(" | ").slice(0, 200)
    };
    db.leaves.push(lv);
    target.status = "approved";
    target.reviewed_by_user_id = sessionUser.id;
    target.reviewed_by_name = sessionUser.display_name;
    target.reviewed_at = nowIso;
    target.review_note = reviewNote;
    target.approved_leave_id = lv.id;
    target.timeline.push({
      action: "approved",
      by_name: sessionUser.display_name,
      at: nowIso,
      note: reviewNote || void 0
    });
    saveDatabase(db);
    res.json({ ok: true, request: target, leave: lv, warnings: conflictCheck.conflicts });
  });
  app.post("/api/leave-requests/:id/refer", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];
    const rid = Number(req.params.id);
    const tReq = db.leave_requests.find((r) => r.id === rid);
    if (!tReq) {
      res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (!canUserReviewRequest(toPublicUser(sessionUser), tReq)) {
      res.status(403).json({ error: "\u0634\u0645\u0627 \u0627\u062C\u0627\u0632\u0647 \u0627\u0631\u062C\u0627\u0639 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      return;
    }
    if (tReq.status !== "pending") {
      res.status(409).json({ error: "\u0641\u0642\u0637 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \xAB\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F\xBB \u0642\u0627\u0628\u0644 \u0627\u0631\u062C\u0627\u0639 \u0647\u0633\u062A\u0646\u062F." });
      return;
    }
    const toUserId = Number(req.body?.to_user_id);
    const targetApprover = (db.users || []).find(
      (u) => u.id === toUserId && u.active && u.role !== "employee" && (u.role === "admin" || u.permissions?.approve_requests)
    );
    if (!targetApprover) {
      res.status(400).json({ error: "\u0645\u0639\u0627\u0648\u0646 \u06CC\u0627 \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647 \u0645\u0642\u0635\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const note = sanitizeText(req.body?.note, 250);
    const ts = (/* @__PURE__ */ new Date()).toISOString();
    tReq.referred_from_user_id = sessionUser.id;
    tReq.referred_from_name = sessionUser.display_name;
    tReq.assigned_approver_user_id = targetApprover.id;
    tReq.assigned_approver_name = targetApprover.display_name;
    tReq.timeline.push({
      action: "referred",
      by_name: sessionUser.display_name,
      at: ts,
      note: `\u0627\u0631\u062C\u0627\u0639 \u0628\u0647 ${targetApprover.display_name}${note ? ` \u2014 ${note}` : ""}`
    });
    saveDatabase(db);
    res.json({ ok: true, request: tReq });
  });
  app.post("/api/settings", (req, res) => {
    const {
      device_ip,
      device_port,
      comm_key,
      auto_sync_minutes,
      company_name,
      device_punch_map
    } = req.body || {};
    const parseCodes = (arr, fallback) => {
      if (!Array.isArray(arr)) return fallback;
      return Array.from(
        new Set(arr.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 255))
      );
    };
    const nextPunchMap = device_punch_map && typeof device_punch_map === "object" ? {
      leave_out_codes: parseCodes(device_punch_map.leave_out_codes, [2]),
      leave_in_codes: parseCodes(device_punch_map.leave_in_codes, [3]),
      mission_out_codes: parseCodes(device_punch_map.mission_out_codes, [4]),
      mission_in_codes: parseCodes(device_punch_map.mission_in_codes, [5])
    } : db.settings.device_punch_map;
    db.settings = {
      ...db.settings,
      device_ip: typeof device_ip === "string" ? sanitizeText(device_ip, 64) : db.settings.device_ip,
      device_port: Math.max(1, Math.min(65535, Number(device_port) || 4370)),
      comm_key: Math.max(0, Number(comm_key) || 0),
      auto_sync_minutes: Math.max(0.5, Math.min(120, Number(auto_sync_minutes) || 5)),
      company_name: typeof company_name === "string" ? sanitizeText(company_name, 120) : db.settings.company_name,
      ...nextPunchMap ? { device_punch_map: nextPunchMap } : {}
    };
    saveDatabase(db);
    res.json({ ok: true, settings: db.settings });
  });
  const isPlaceholderEmpName = (name, empId) => {
    const clean = (name || "").trim();
    return !clean || clean === `\u067E\u0631\u0633\u0646\u0644 ${empId}` || clean.startsWith("\u067E\u0631\u0633\u0646\u0644 ");
  };
  const formatLocalDateTimeNow = (d = /* @__PURE__ */ new Date()) => {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  async function performDeviceSync(trigger) {
    if (deviceSyncInProgress) {
      return {
        ok: false,
        busy: true,
        message: "\u06CC\u06A9 \u0639\u0645\u0644\u06CC\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u0627 \u062F\u0633\u062A\u06AF\u0627\u0647 ST-Face 130 \u0647\u0645\u200C\u0627\u06A9\u0646\u0648\u0646 \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062A\u0627 \u067E\u0627\u06CC\u0627\u0646 \u0622\u0646 \u0635\u0628\u0631 \u06A9\u0646\u06CC\u062F.",
        settings: db.settings
      };
    }
    const nowStr = formatLocalDateTimeNow();
    const ip = (db.settings.device_ip || "").trim();
    const port = Number(db.settings.device_port) || 4370;
    const commKey = Number(db.settings.comm_key) || 0;
    if (!ip) {
      const msg = "\u0627\u0628\u062A\u062F\u0627 \u0622\u06CC\u200C\u067E\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647 ST-Face 130 \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0628\u0627\u0644\u0627 \u0648\u0627\u0631\u062F \u0648 \u0630\u062E\u06CC\u0631\u0647 \u06A9\u0646\u06CC\u062F.";
      if (trigger === "manual") {
        db.settings.last_sync_at = nowStr;
        db.settings.last_sync_status = msg;
        saveDatabase(db);
      }
      return { ok: false, message: msg, settings: db.settings };
    }
    lastDeviceSyncAttemptMs = Date.now();
    deviceSyncInProgress = true;
    try {
      const result = await syncFromZkDevice({ ip, port, commKey, timeoutMs: 2e4, totalBudgetMs: 15e4 });
      const defaultGroup = db.groups[0];
      const defaultGroupId = defaultGroup?.id || 0;
      const defaultShiftId = defaultGroup?.default_shift_id || db.shifts[0]?.id || 0;
      const existingLogMap = new Map(db.logs.map((l) => [`${l.emp_id}|${l.punch_datetime}`, l]));
      let addedUsers = 0;
      let updatedNames = 0;
      let enrichedLogs = 0;
      let addedLogs = 0;
      for (const u of result.users) {
        const existingEmp = db.employees.find((e) => e.emp_id === u.userId);
        if (existingEmp) {
          if (u.name && !u.name.startsWith("\u067E\u0631\u0633\u0646\u0644 ") && isPlaceholderEmpName(existingEmp.name, existingEmp.emp_id)) {
            existingEmp.name = u.name;
            updatedNames++;
          }
        } else {
          db.employees.push({
            emp_id: u.userId,
            name: u.name,
            role_title: "\u067E\u0631\u0633\u0646\u0644",
            phone: "",
            department: defaultGroup?.name || "\u0639\u0645\u0648\u0645\u06CC",
            group_id: defaultGroupId,
            shift_id: defaultShiftId,
            photo_url: "",
            active: true,
            hire_date: getLocalTodayIso()
          });
          addedUsers++;
        }
      }
      for (const l of result.logs) {
        if (!db.employees.some((e) => e.emp_id === l.userId)) {
          db.employees.push({
            emp_id: l.userId,
            name: `\u067E\u0631\u0633\u0646\u0644 ${l.userId}`,
            role_title: "\u067E\u0631\u0633\u0646\u0644",
            phone: "",
            department: defaultGroup?.name || "\u0639\u0645\u0648\u0645\u06CC",
            group_id: defaultGroupId,
            shift_id: defaultShiftId,
            photo_url: "",
            active: true,
            hire_date: l.punchDate
          });
          addedUsers++;
        }
        const key = `${l.userId}|${l.punchDatetime}`;
        const existing = existingLogMap.get(key);
        if (!existing) {
          const entry = {
            id: db.nextLogId++,
            emp_id: l.userId,
            punch_date: l.punchDate,
            punch_time: l.punchTime,
            punch_datetime: l.punchDatetime,
            source: "device",
            verify_type: l.verifyType,
            punch_state: l.punchState,
            work_code: l.workCode
          };
          existingLogMap.set(key, entry);
          db.logs.push(entry);
          addedLogs++;
        } else {
          const hadCorruptedMeta = existing.punch_state === 255 || existing.punch_state === void 0;
          let touched = false;
          if (l.verifyType !== void 0 && (existing.verify_type === void 0 || existing.source === "device" && hadCorruptedMeta)) {
            existing.verify_type = l.verifyType;
            touched = true;
          }
          if (l.punchState !== void 0 && (existing.punch_state === void 0 || existing.punch_state === 255)) {
            existing.punch_state = l.punchState;
            touched = true;
          }
          if (existing.work_code === void 0 && l.workCode !== void 0) {
            existing.work_code = l.workCode;
            touched = true;
          }
          if (touched) enrichedLogs++;
        }
      }
      let cleanedSentinel = 0;
      for (const log of db.logs) {
        if (log.punch_state !== void 0 && (log.punch_state === 255 || log.punch_state < 0 || log.punch_state > 63)) {
          log.punch_state = void 0;
          cleanedSentinel++;
        }
      }
      const allDates = db.logs.map((l) => l.punch_date).sort();
      const dateSpan = allDates.length > 0 ? ` | \u0628\u0627\u0632\u0647 \u062A\u0631\u062F\u062F\u0647\u0627: ${gregorianToJalali(allDates[0])} \u062A\u0627 ${gregorianToJalali(allDates[allDates.length - 1])}` : "";
      const attSizeInfo = result.expectedAttBytes > 0 ? `${result.attBytes} \u0627\u0632 ${result.expectedAttBytes} \u0628\u0627\u06CC\u062A` : `${result.attBytes} \u0628\u0627\u06CC\u062A`;
      const methodLabel = result.attMethod === "buffer" ? "\u0628\u0627\u0641\u0631" : result.attMethod === "rrq" ? "\u0645\u0633\u062A\u0642\u06CC\u0645" : "\u0646\u0627\u0645\u0634\u062E\u0635";
      const fmtLabel = result.attRecordSize > 0 ? `\u060C \u0642\u0627\u0644\u0628 ${result.attRecordSize} \u0628\u0627\u06CC\u062A\u06CC` : "";
      const truncWarn = result.attTruncated || result.userTruncated ? ` \u26A0\uFE0F \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0627\u0642\u0635 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F${result.deviceRecords > 0 ? ` (\u062F\u0633\u062A\u06AF\u0627\u0647 ${result.deviceRecords} \u0631\u06A9\u0648\u0631\u062F \u062F\u0627\u0631\u062F \u0627\u0645\u0627 ${result.logs.length} \u0645\u0648\u0631\u062F \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F)` : ""}\u061B \u062A\u0644\u0627\u0634 \u0645\u062C\u062F\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F \u06CC\u0627 \u0627\u0632 \u0641\u0627\u06CC\u0644 \u0641\u0644\u0634 (attlog.dat / backupdata.dat) \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u0645\u0627\u06CC\u06CC\u062F.` : "";
      const clockWarn = result.deviceClockOffsetSec !== void 0 && Math.abs(result.deviceClockOffsetSec) > 120 ? ` \u26A0\uFE0F \u0627\u062E\u062A\u0644\u0627\u0641 \u0633\u0627\u0639\u062A \u062F\u0633\u062A\u06AF\u0627\u0647 \u0628\u0627 \u0633\u0631\u0648\u0631 \u062D\u062F\u0648\u062F ${Math.round(Math.abs(result.deviceClockOffsetSec) / 60)} \u062F\u0642\u06CC\u0642\u0647 \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u0635\u062D\u062A \u062A\u062D\u0644\u06CC\u0644 \u062A\u0631\u062F\u062F\u0647\u0627 \u0633\u0627\u0639\u062A \u062F\u0633\u062A\u06AF\u0627\u0647 \u0631\u0627 \u062A\u0646\u0638\u06CC\u0645 \u06A9\u0646\u06CC\u062F.` : "";
      const deviceCountLabel = result.deviceRecords > 0 ? ` \u0627\u0632 ${result.deviceRecords} \u0631\u06A9\u0648\u0631\u062F \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0631\u0648\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647` : "";
      const enrichLabel = enrichedLogs > 0 || cleanedSentinel > 0 ? ` | \u062A\u06A9\u0645\u06CC\u0644/\u0627\u0635\u0644\u0627\u062D \u0645\u062A\u0627\u062F\u06CC\u062A\u0627\u06CC ${enrichedLogs + cleanedSentinel} \u0631\u06A9\u0648\u0631\u062F \u0642\u0628\u0644\u06CC` : "";
      const nameLabel = updatedNames > 0 ? ` \u0648 ${updatedNames} \u0646\u0627\u0645 \u067E\u0631\u0633\u0646\u0644\u06CC \u062A\u06A9\u0645\u06CC\u0644 \u0634\u062F` : "";
      const modePrefix = trigger === "auto" ? "[\u062E\u0648\u062F\u06A9\u0627\u0631] " : "";
      const hasData = addedLogs > 0 || result.logs.length > 0;
      const msg = hasData ? `${modePrefix}\u0627\u062A\u0635\u0627\u0644 \u0645\u0648\u0641\u0642 (${result.protocol} / ${methodLabel}${fmtLabel}): ${addedLogs} \u062A\u0631\u062F\u062F \u062C\u062F\u06CC\u062F (\u062F\u0631\u06CC\u0627\u0641\u062A\u06CC \u0627\u06CC\u0646 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC: ${result.logs.length} \u0631\u06A9\u0648\u0631\u062F${deviceCountLabel} / ${attSizeInfo}) \u0648 ${addedUsers} \u067E\u0631\u0633\u0646\u0644 \u062C\u062F\u06CC\u062F (\u06A9\u0644 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646: ${result.users.length}${result.deviceUsers > 0 ? ` \u0627\u0632 ${result.deviceUsers}` : ""})${enrichLabel}${nameLabel}${dateSpan}${truncWarn}${clockWarn}` : `${modePrefix}\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0642\u0631\u0627\u0631 \u0634\u062F (${result.protocol} / ${methodLabel}) \u0627\u0645\u0627 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0631\u06A9\u0648\u0631\u062F \u062A\u0631\u062F\u062F\u06CC \u0628\u0631\u0646\u06AF\u0631\u062F\u0627\u0646\u062F (\u06A9\u0627\u0631\u0628\u0631\u0627\u0646: ${result.users.length} \u0646\u0641\u0631${result.deviceUsers > 0 ? ` \u0627\u0632 ${result.deviceUsers}` : ""}\u060C \u062A\u0631\u062F\u062F: ${attSizeInfo}${deviceCountLabel}). \u0644\u0637\u0641\u0627\u064B \u0627\u062A\u0635\u0627\u0644 \u0634\u0628\u06A9\u0647 \u0628\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06CC\u0627 \u0627\u0632 \u0641\u0627\u06CC\u0644 \u062E\u0631\u0648\u062C\u06CC \u0641\u0644\u0634 (attlog.dat) \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.`;
      db.settings.last_sync_at = formatLocalDateTimeNow();
      db.settings.last_sync_status = msg;
      saveDatabase(db);
      return {
        ok: (hasData || result.users.length > 0) && !result.attTruncated,
        message: msg,
        addedLogs,
        addedUsers,
        deviceRecords: result.deviceRecords,
        truncated: result.attTruncated || result.userTruncated,
        minDate: allDates[0] || "",
        maxDate: allDates[allDates.length - 1] || "",
        settings: db.settings
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const modePrefix = trigger === "auto" ? "[\u062E\u0648\u062F\u06A9\u0627\u0631] " : "";
      const msg = `${modePrefix}${detail} \u2014 \u0627\u06AF\u0631 \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u0633\u06CC\u0633\u062A\u0645 \u0645\u062D\u0644\u06CC \u0647\u0633\u062A\u06CC\u062F\u060C \u0622\u06CC\u200C\u067E\u06CC\u060C \u067E\u0648\u0631\u062A\u060C \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0648 Comm Key \u062F\u0633\u062A\u06AF\u0627\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0627\u0632 \u0641\u0627\u06CC\u0644 \u062E\u0631\u0648\u062C\u06CC \u0641\u0644\u0634 (attlog.dat) \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u0645\u0627\u06CC\u06CC\u062F.`;
      db.settings.last_sync_at = nowStr;
      db.settings.last_sync_status = msg;
      saveDatabase(db);
      return { ok: false, message: msg, settings: db.settings };
    } finally {
      deviceSyncInProgress = false;
    }
  }
  app.post("/api/device/sync", async (_req, res) => {
    const out = await performDeviceSync("manual");
    if (out.busy) {
      res.status(409).json({ ok: false, error: out.message, settings: out.settings });
      return;
    }
    res.json(out);
  });
  app.post("/api/reset", (_req, res) => {
    db = createEmptyDatabase();
    saveDatabase(db);
    res.json({ ok: true, message: "\u062A\u0645\u0627\u0645 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0634\u062F \u0648 \u0633\u0627\u0645\u0627\u0646\u0647 \u0628\u0647 \u062D\u0627\u0644\u062A \u062E\u0627\u0645 \u0628\u0627\u0632\u06AF\u0634\u062A." });
  });
  app.post("/api/employees", (req, res) => {
    const body = req.body || {};
    const emp_id = sanitizeText(body.emp_id, 32);
    const name = sanitizeText(body.name, 120);
    if (!emp_id || !name) {
      res.status(400).json({ error: "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC \u0648 \u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0647\u0633\u062A\u0646\u062F." });
      return;
    }
    const group_id = Number(body.group_id) || 0;
    const grp = db.groups.find((g) => g.id === group_id);
    const shift_id = Number(body.shift_id) || grp?.default_shift_id || 0;
    const photo_url = typeof body.photo_url === "string" && body.photo_url.length < 4e6 ? body.photo_url : "";
    const existingIdx = db.employees.findIndex((e) => e.emp_id === emp_id);
    const emp = {
      emp_id,
      name,
      role_title: sanitizeText(body.role_title, 100) || "\u067E\u0631\u0633\u0646\u0644",
      phone: sanitizeText(body.phone, 32),
      department: sanitizeText(body.department, 80) || grp?.name || "\u0639\u0645\u0648\u0645\u06CC",
      group_id,
      shift_id,
      photo_url,
      active: typeof body.active === "boolean" ? body.active : true,
      hire_date: isValidIsoDate(body.hire_date) ? body.hire_date : getLocalTodayIso(),
      messenger_chat_id: sanitizeText(body.messenger_chat_id, 64),
      ...body.bonus_leave_by_year && typeof body.bonus_leave_by_year === "object" ? { bonus_leave_by_year: body.bonus_leave_by_year } : {}
    };
    if (existingIdx >= 0) {
      if (body.photo_url === void 0) {
        emp.photo_url = db.employees[existingIdx].photo_url;
      }
      if (body.messenger_chat_id === void 0) {
        emp.messenger_chat_id = db.employees[existingIdx].messenger_chat_id || "";
      }
      if (body.bonus_leave_by_year === void 0 && db.employees[existingIdx].bonus_leave_by_year) {
        emp.bonus_leave_by_year = db.employees[existingIdx].bonus_leave_by_year;
      }
      db.employees[existingIdx] = emp;
    } else {
      db.employees.push(emp);
    }
    saveDatabase(db);
    res.json({ ok: true, employee: emp });
  });
  app.post("/api/employees/bonus-leave", (req, res) => {
    const body = req.body || {};
    const jalaliYear = Number(toEnglishDigits(String(body.jalaliYear ?? "")));
    const days = Number(toEnglishDigits(String(body.days ?? "")));
    const mode = body.mode === "all_active" ? "all_active" : "single";
    const empId = sanitizeText(body.emp_id, 32);
    if (!Number.isInteger(jalaliYear) || jalaliYear < 1390 || jalaliYear > 1500) {
      res.status(400).json({ error: "\u0633\u0627\u0644 \u0634\u0645\u0633\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Number.isFinite(days) || days < 0 || days > 30) {
      res.status(400).json({ error: "\u062A\u0639\u062F\u0627\u062F \u0631\u0648\u0632 \u0645\u0631\u062E\u0635\u06CC \u0647\u062F\u06CC\u0647 \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F0 \u062A\u0627 \u06F3\u06F0 \u0631\u0648\u0632 \u0628\u0627\u0634\u062F." });
      return;
    }
    const cleanDays = Math.round(days * 10) / 10;
    const yearKey = String(jalaliYear);
    let updatedCount = 0;
    if (mode === "all_active") {
      for (const emp of db.employees) {
        if (!emp.active) continue;
        emp.bonus_leave_by_year = { ...emp.bonus_leave_by_year || {}, [yearKey]: cleanDays };
        updatedCount += 1;
      }
    } else {
      const emp = db.employees.find((e) => e.emp_id === empId);
      if (!emp) {
        res.status(404).json({ error: "\u067E\u0631\u0633\u0646\u0644 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      emp.bonus_leave_by_year = { ...emp.bonus_leave_by_year || {}, [yearKey]: cleanDays };
      updatedCount = 1;
    }
    saveDatabase(db);
    res.json({
      ok: true,
      updatedCount,
      jalaliYear,
      days: cleanDays,
      message: mode === "all_active" ? `\u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC \u0647\u062F\u06CC\u0647 (${toPersianDigits(cleanDays)} \u0631\u0648\u0632) \u0628\u0631\u0627\u06CC ${toPersianDigits(updatedCount)} \u067E\u0631\u0633\u0646\u0644 \u0641\u0639\u0627\u0644 \u062F\u0631 \u0633\u0627\u0644 ${toPersianDigits(jalaliYear)} \u062B\u0628\u062A \u0634\u062F.` : `\u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC \u0647\u062F\u06CC\u0647 (${toPersianDigits(cleanDays)} \u0631\u0648\u0632) \u0628\u0631\u0627\u06CC \u0633\u0627\u0644 ${toPersianDigits(jalaliYear)} \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.`
    });
  });
  app.post("/api/settings/leave-policy", (req, res) => {
    const annualDays = Number(req.body?.annual_earned_leave_days);
    const hoursPerDay = Number(req.body?.leave_hours_per_day);
    if (!Number.isFinite(annualDays) || annualDays < 1 || annualDays > 60) {
      res.status(400).json({ error: "\u0633\u0647\u0645\u06CC\u0647 \u067E\u0627\u06CC\u0647 \u0645\u0631\u062E\u0635\u06CC \u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC \u0633\u0627\u0644\u0627\u0646\u0647 \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F6\u06F0 \u0631\u0648\u0632 \u0628\u0627\u0634\u062F." });
      return;
    }
    if (!Number.isFinite(hoursPerDay) || hoursPerDay < 4 || hoursPerDay > 12) {
      res.status(400).json({ error: "\u0645\u0639\u0627\u062F\u0644 \u0633\u0627\u0639\u062A \u0647\u0631 \u0631\u0648\u0632 \u0645\u0631\u062E\u0635\u06CC \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F4 \u062A\u0627 \u06F1\u06F2 \u0633\u0627\u0639\u062A \u0628\u0627\u0634\u062F." });
      return;
    }
    db.settings.annual_earned_leave_days = Math.round(annualDays * 10) / 10;
    db.settings.leave_hours_per_day = Math.round(hoursPerDay * 10) / 10;
    saveDatabase(db);
    res.json({
      ok: true,
      settings: db.settings,
      message: "\u0633\u06CC\u0627\u0633\u062A \u0633\u0647\u0645\u06CC\u0647 \u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0644\u0627\u0646\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F."
    });
  });
  app.post("/api/settings/portal-links", (req, res) => {
    const rawOffice = req.body?.office_automation_url;
    const rawOfficeLabel = req.body?.office_automation_label;
    const rawMyMedu = req.body?.my_medu_url;
    const rawApps = req.body?.essential_apps;
    const officeUrl = normalizeSafeExternalUrl(rawOffice);
    if (officeUrl === null) {
      res.status(400).json({
        error: "\u0622\u062F\u0631\u0633 \u0627\u062A\u0648\u0645\u0627\u0633\u06CC\u0648\u0646 \u0627\u062F\u0627\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A (\u0645\u062B\u0627\u0644: 172.21.15.2 \u06CC\u0627 dabir.goledu.ir)."
      });
      return;
    }
    const myMeduUrl = normalizeSafeExternalUrl(rawMyMedu);
    if (myMeduUrl === null) {
      res.status(400).json({
        error: "\u0622\u062F\u0631\u0633 \u0633\u0627\u0645\u0627\u0646\u0647 \u0645\u0627\u06CC \u0645\u062F\u06CC\u0648 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A (\u0645\u062B\u0627\u0644: my.medu.ir)."
      });
      return;
    }
    if (Array.isArray(rawApps)) {
      for (const item of rawApps) {
        if (!item || typeof item !== "object") continue;
        const u = item.url;
        if (typeof u === "string" && u.trim() && normalizeSafeExternalUrl(u) === null) {
          res.status(400).json({
            error: `\u0622\u062F\u0631\u0633 \u06CC\u06A9\u06CC \u0627\u0632 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627\u06CC \u0636\u0631\u0648\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A: ${u.trim()}`
          });
          return;
        }
      }
    }
    const label = typeof rawOfficeLabel === "string" && rawOfficeLabel.trim() ? rawOfficeLabel.trim().slice(0, 50) : DEFAULT_OFFICE_AUTOMATION_LABEL;
    db.settings.office_automation_url = officeUrl;
    db.settings.office_automation_label = label;
    db.settings.my_medu_url = myMeduUrl;
    db.settings.essential_apps = sanitizeEssentialApps(rawApps);
    saveDatabase(db);
    res.json({
      ok: true,
      settings: db.settings,
      portal_links: resolvePortalLinks(db.settings),
      message: "\u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC \u067E\u0646\u0644 \u067E\u0631\u0633\u0646\u0644 (\u0627\u062A\u0648\u0645\u0627\u0633\u06CC\u0648\u0646 \u0627\u062F\u0627\u0631\u06CC\u060C \u0645\u0627\u06CC \u0645\u062F\u06CC\u0648 \u0648 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627\u06CC \u0636\u0631\u0648\u0631\u06CC) \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F."
    });
  });
  app.post("/api/settings/shared-apps-config", (req, res) => {
    const rawDir = typeof req.body?.shared_apps_dir === "string" ? req.body.shared_apps_dir.trim() : "";
    const check = resolveAndValidateSharedAppsDir(rawDir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    db.settings.shared_apps_dir = check.configured;
    saveDatabase(db);
    const scanned = listSharedAppFiles(db);
    res.json({
      ok: true,
      settings: db.settings,
      shared_apps: scanned,
      message: check.configured ? scanned.ok ? `\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F (${toPersianDigits(scanned.files.length)} \u0641\u0627\u06CC\u0644 \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0634\u062F).` : `\u0645\u0633\u06CC\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F \u0627\u0645\u0627 \u0647\u0646\u0648\u0632 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A: ${scanned.error || ""}` : "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627\u06CC \u0627\u0634\u062A\u0631\u0627\u06A9\u06CC \u067E\u0627\u06A9 \u0634\u062F."
    });
  });
  app.get("/api/shared-apps/files", (_req, res) => {
    res.json(listSharedAppFiles(db));
  });
  app.get("/api/shared-apps/download/:filename", (req, res) => {
    const check = resolveAndValidateSharedAppsDir(db.settings.shared_apps_dir);
    if (!check.ok || !check.configured || !fs.existsSync(check.resolved)) {
      res.status(404).json({ error: "\u067E\u0648\u0634\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631\u0647\u0627\u06CC \u0627\u0634\u062A\u0631\u0627\u06A9\u06CC \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u06CC\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const rawName = decodeURIComponent(String(req.params.filename || ""));
    const safeName = path.basename(rawName);
    if (!safeName || safeName !== rawName || safeName.startsWith(".") || safeName.includes("\0")) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    const targetPath = path.resolve(check.resolved, safeName);
    const allowedPrefix = check.resolved.endsWith(path.sep) ? check.resolved : `${check.resolved}${path.sep}`;
    if (!targetPath.startsWith(allowedPrefix) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    try {
      const lstat = fs.lstatSync(targetPath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        res.status(403).json({ error: "\u062F\u0627\u0646\u0644\u0648\u062F \u0627\u06CC\u0646 \u0645\u0648\u0631\u062F \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A." });
        return;
      }
      res.download(targetPath, safeName);
    } catch {
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644." });
    }
  });
  app.post("/api/settings/routing", (req, res) => {
    const body = req.body || {};
    const validUserIds = new Set(
      (db.users || []).filter((u) => u.active && u.role !== "employee").map((u) => u.id)
    );
    const cleanIds = (arr) => Array.isArray(arr) ? Array.from(
      new Set(
        arr.map((x) => Number(x)).filter((id) => Number.isFinite(id) && validUserIds.has(id))
      )
    ) : [];
    const defaultId = body.default_approver_user_id ? Number(body.default_approver_user_id) : null;
    const routing = {
      default_approver_user_id: defaultId && validUserIds.has(defaultId) ? defaultId : null,
      supply_handler_user_ids: cleanIds(body.supply_handler_user_ids),
      meal_handler_user_ids: cleanIds(body.meal_handler_user_ids),
      meeting_handler_user_ids: cleanIds(body.meeting_handler_user_ids),
      vehicle_handler_user_ids: cleanIds(body.vehicle_handler_user_ids),
      deputy_approver_user_ids: cleanIds(body.deputy_approver_user_ids)
    };
    db.settings.request_routing = routing;
    saveDatabase(db);
    res.json({
      ok: true,
      routing,
      message: "\u0645\u0633\u06CC\u0631\u06CC\u0627\u0628\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0628\u0647 \u0645\u0639\u0627\u0648\u0646\u0627\u0646 \u0648 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633\u0627\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F."
    });
  });
  app.get("/api/office-requests", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const allReqs = Array.isArray(db.office_requests) ? db.office_requests : [];
    const personalOnly = req.query.scope === "mine";
    const visible = filterOfficeRequestsForUser(
      toPublicUser(sessionUser),
      allReqs,
      db.settings.request_routing,
      { personalOnly }
    ).slice().sort((a, b) => b.id - a.id);
    const todayIso = getLocalTodayIso();
    res.json({
      todayIso,
      requests: visible.map(enrichOfficeWithMission),
      stats: computeOfficeRequestStats(visible, todayIso)
    });
  });
  app.post("/api/office-requests", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];
    const targetEmpId = sessionUser.role === "admin" && req.body?.emp_id ? sanitizeText(req.body?.emp_id, 32) : sessionUser.emp_id || "";
    const emp = db.employees.find((e) => e.emp_id === targetEmpId);
    if (!emp) {
      res.status(400).json({ error: "\u067E\u0631\u0633\u0646\u0644 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const validated = validateOfficeRequestInput(req.body || {});
    if (!validated.ok || !validated.data) {
      res.status(400).json({ error: validated.error || "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    let hallWarning = "";
    if (validated.data.category === "meeting" && validated.data.meeting_hall && validated.data.meeting_time_from && validated.data.meeting_time_to) {
      const conflict = hasMeetingHallConflict(db.office_requests, {
        target_date: validated.data.target_date,
        meeting_hall: validated.data.meeting_hall,
        meeting_time_from: validated.data.meeting_time_from,
        meeting_time_to: validated.data.meeting_time_to
      });
      if (conflict) {
        hallWarning = `\u0647\u0634\u062F\u0627\u0631 \u062A\u062F\u0627\u062E\u0644 \u0632\u0645\u0627\u0646\u06CC: \u0633\u0627\u0644\u0646 \xAB${validated.data.meeting_hall}\xBB \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0627\u0632 \u0633\u0627\u0639\u062A ${toPersianDigits(conflict.meeting_time_from || "")} \u062A\u0627 ${toPersianDigits(conflict.meeting_time_to || "")} \u0628\u0631\u0627\u06CC \xAB${conflict.meeting_title || "\u062C\u0644\u0633\u0647 \u062F\u06CC\u06AF\u0631"}\xBB \u0631\u0632\u0631\u0648 \u0627\u0633\u062A.`;
      }
    }
    const routing = db.settings.request_routing;
    const routedList = getRoutingListForCategory(routing, validated.data.category);
    const activeDeputyIds = Array.isArray(routing?.deputy_approver_user_ids) ? routing.deputy_approver_user_ids.filter((id) => (db.users || []).some((u) => u.id === id && u.active && u.role !== "employee")) : [];
    const needsDeputyStage = activeDeputyIds.length > 0;
    const reqHandlerId = req.body?.assigned_handler_user_id ? Number(req.body.assigned_handler_user_id) : routedList.length === 1 ? routedList[0] : 0;
    const handlerUser = reqHandlerId > 0 ? (db.users || []).find((u) => u.id === reqHandlerId && u.active && u.role !== "employee") : void 0;
    const group = db.groups.find((g) => g.id === emp.group_id);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const newReq = {
      id: db.nextOfficeRequestId || 1,
      category: validated.data.category,
      emp_id: emp.emp_id,
      emp_name: emp.name,
      group_id: emp.group_id,
      group_name: group?.name || "\u0628\u062F\u0648\u0646 \u06AF\u0631\u0648\u0647",
      target_date: validated.data.target_date,
      items: validated.data.items,
      ...validated.data.meal_type ? { meal_type: validated.data.meal_type } : {},
      ...validated.data.meal_count ? { meal_count: validated.data.meal_count } : {},
      ...validated.data.meeting_title ? { meeting_title: validated.data.meeting_title } : {},
      ...validated.data.meeting_hall ? { meeting_hall: validated.data.meeting_hall } : {},
      ...validated.data.meeting_time_from ? { meeting_time_from: validated.data.meeting_time_from } : {},
      ...validated.data.meeting_time_to ? { meeting_time_to: validated.data.meeting_time_to } : {},
      ...validated.data.attendee_count ? { attendee_count: validated.data.attendee_count } : {},
      ...validated.data.meeting_services && validated.data.meeting_services.length > 0 ? { meeting_services: validated.data.meeting_services } : {},
      note: sanitizeText(validated.data.note, 400),
      status: "pending",
      submitted_by_user_id: sessionUser.id,
      ...validated.data.category === "vehicle" ? {
        vehicle_kind: validated.data.vehicle_kind,
        vehicle_origin: validated.data.vehicle_origin,
        vehicle_destination: validated.data.vehicle_destination,
        vehicle_depart_time: validated.data.vehicle_depart_time,
        vehicle_return_time: validated.data.vehicle_return_time,
        passenger_count: validated.data.passenger_count
      } : {},
      ...handlerUser && !needsDeputyStage ? { assigned_handler_user_id: handlerUser.id, assigned_handler_name: handlerUser.display_name } : {},
      ...needsDeputyStage ? { approval_stage: "deputy" } : { approval_stage: "specialist" },
      created_at: nowIso
    };
    db.office_requests.push(newReq);
    db.nextOfficeRequestId = newReq.id + 1;
    saveDatabase(db);
    res.json({ ok: true, request: newReq, ...hallWarning ? { warning: hallWarning } : {} });
  });
  app.post("/api/office-requests/:id/cancel", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];
    const id = Number(req.params.id);
    const target = db.office_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (sessionUser.role !== "admin" && target.emp_id !== sessionUser.emp_id) {
      res.status(403).json({ error: "\u0641\u0642\u0637 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0627 \u0644\u063A\u0648 \u06A9\u0646\u06CC\u062F." });
      return;
    }
    if (target.status !== "pending") {
      res.status(409).json({ error: "\u0641\u0642\u0637 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \xAB\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC\xBB \u0642\u0627\u0628\u0644 \u0644\u063A\u0648 \u0647\u0633\u062A\u0646\u062F." });
      return;
    }
    target.status = "cancelled";
    target.handled_by_user_id = sessionUser.id;
    target.handled_by_name = sessionUser.display_name;
    target.handled_at = (/* @__PURE__ */ new Date()).toISOString();
    syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.handled_at);
    saveDatabase(db);
    res.json({ ok: true, request: enrichOfficeWithMission(target) });
  });
  app.post("/api/office-requests/:id/refer", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];
    const id = Number(req.params.id);
    const target = db.office_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const routingRef = db.settings.request_routing;
    const isDeputyForReq = isDeputyAllowedForOffice(sessionUser);
    if (target.approval_stage === "deputy" && target.status === "pending") {
      if (!isDeputyForReq) {
        res.status(403).json({ error: "\u0641\u0642\u0637 \u0645\u0639\u0627\u0648\u0646 \u062A\u0623\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0628\u0647 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0627\u0631\u062C\u0627\u0639 \u062F\u0647\u062F." });
        return;
      }
    } else if (!canUserHandleOfficeRequest(toPublicUser(sessionUser), target, routingRef)) {
      res.status(403).json({ error: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0627\u0631\u062C\u0627\u0639 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      return;
    }
    const toUserId = Number(req.body?.to_user_id);
    const nextHandler = (db.users || []).find(
      (u) => u.id === toUserId && u.active && u.role !== "employee"
    );
    if (!nextHandler) {
      res.status(400).json({ error: "\u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0645\u0642\u0635\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const note = sanitizeText(req.body?.note, 250);
    target.referred_from_user_id = sessionUser.id;
    target.referred_from_name = sessionUser.display_name;
    target.assigned_handler_user_id = nextHandler.id;
    target.assigned_handler_name = nextHandler.display_name;
    target.approval_stage = "specialist";
    if (target.deputy_approved_by_user_id === void 0 && isDeputyForReq && target.status === "pending") {
      target.deputy_approved_by_user_id = sessionUser.id;
      target.deputy_approved_by_name = sessionUser.display_name;
      target.deputy_approved_at = (/* @__PURE__ */ new Date()).toISOString();
    }
    target.handler_note = `\u0627\u0631\u062C\u0627\u0639 \u0627\u0632 ${sessionUser.display_name} \u0628\u0647 ${nextHandler.display_name}${note ? `: ${note}` : ""}`;
    syncLinkedMissionFromVehicle(target, sessionUser.display_name, (/* @__PURE__ */ new Date()).toISOString());
    saveDatabase(db);
    res.json({ ok: true, request: enrichOfficeWithMission(target) });
  });
  app.post("/api/office-requests/:id/review", (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];
    const id = Number(req.params.id);
    const target = db.office_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const routing = db.settings.request_routing;
    const decision = req.body?.decision;
    if (decision !== "approve" && decision !== "fulfill" && decision !== "reject") {
      res.status(400).json({ error: "\u062A\u0635\u0645\u06CC\u0645 \u0628\u0627\u06CC\u062F approve\u060C fulfill \u06CC\u0627 reject \u0628\u0627\u0634\u062F." });
      return;
    }
    const handlerNote = sanitizeText(req.body?.handler_note, 250);
    if (target.status === "pending" && target.approval_stage === "deputy") {
      const isDeputyAllowed = isDeputyAllowedForOffice(sessionUser);
      if (!isDeputyAllowed) {
        res.status(403).json({ error: "\u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u0627\u0648\u0646 \u0627\u0633\u062A \u0648 \u0641\u0642\u0637 \u0645\u0639\u0627\u0648\u0646\u0627\u0646 \u062A\u0639\u06CC\u06CC\u0646\u200C\u0634\u062F\u0647 \u062F\u0631 \u0645\u0633\u06CC\u0631\u06CC\u0627\u0628\u06CC \u0645\u062C\u0648\u0632 \u0628\u0631\u0631\u0633\u06CC \u0622\u0646 \u0631\u0627 \u062F\u0627\u0631\u0646\u062F." });
        return;
      }
      if (decision === "reject") {
        target.status = "rejected";
        target.handled_by_user_id = sessionUser.id;
        target.handled_by_name = sessionUser.display_name;
        target.handled_at = (/* @__PURE__ */ new Date()).toISOString();
        target.handler_note = `\u0631\u062F \u062A\u0648\u0633\u0637 \u0645\u0639\u0627\u0648\u0646 (${sessionUser.display_name})${handlerNote ? `: ${handlerNote}` : ""}`;
        const syncR = syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.handled_at);
        saveDatabase(db);
        res.json({
          ok: true,
          request: enrichOfficeWithMission(target),
          message: syncR.rejected ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u062A\u0648\u0633\u0637 \u0645\u0639\u0627\u0648\u0646 \u0631\u062F \u0634\u062F \u0648 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0645\u0631\u062A\u0628\u0637 \u0646\u06CC\u0632 \u0631\u062F \u0634\u062F." : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0648\u0633\u0637 \u0645\u0639\u0627\u0648\u0646 \u0631\u062F \u0634\u062F \u0648 \u0628\u0647 \u0645\u062A\u0642\u0627\u0636\u06CC \u0627\u0639\u0644\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F."
        });
        return;
      }
      if (decision === "fulfill") {
        res.status(400).json({ error: "\u062F\u0631 \u0645\u0631\u062D\u0644\u0647 \u0645\u0639\u0627\u0648\u0646 \u0627\u0628\u062A\u062F\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0631\u062C\u0627\u0639 \u0627\u0646\u062C\u0627\u0645 \u0634\u0648\u062F\u061B \u062B\u0628\u062A \u062A\u062D\u0648\u06CC\u0644 \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u067E\u0633 \u0627\u0632 \u0627\u0631\u062C\u0627\u0639 \u0627\u0633\u062A." });
        return;
      }
      const reqSpecialistId = Number(req.body?.assign_specialist_user_id) || 0;
      let specialistUser = reqSpecialistId > 0 ? (db.users || []).find((u) => u.id === reqSpecialistId && u.active && u.role !== "employee") : void 0;
      if (!specialistUser) {
        const routedIds = getRoutingListForCategory(routing, target.category);
        const autoId = target.assigned_handler_user_id && routedIds.includes(target.assigned_handler_user_id) ? target.assigned_handler_user_id : routedIds[0] || (target.assigned_handler_user_id || 0);
        if (autoId > 0) {
          specialistUser = (db.users || []).find((u) => u.id === autoId && u.active && u.role !== "employee");
        }
      }
      target.approval_stage = "specialist";
      target.deputy_approved_by_user_id = sessionUser.id;
      target.deputy_approved_by_name = sessionUser.display_name;
      target.deputy_approved_at = (/* @__PURE__ */ new Date()).toISOString();
      target.referred_from_user_id = sessionUser.id;
      target.referred_from_name = sessionUser.display_name;
      if (specialistUser) {
        target.assigned_handler_user_id = specialistUser.id;
        target.assigned_handler_name = specialistUser.display_name;
      }
      target.handler_note = `\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0631\u062C\u0627\u0639 \u062A\u0648\u0633\u0637 \u0645\u0639\u0627\u0648\u0646 (${sessionUser.display_name}) \u0628\u0647 ${specialistUser ? specialistUser.display_name : "\u06A9\u0627\u0631\u0634\u0646\u0627\u0633\u0627\u0646 \u0645\u0631\u0628\u0648\u0637\u0647"}${handlerNote ? `: ${handlerNote}` : ""}`;
      syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.deputy_approved_at || (/* @__PURE__ */ new Date()).toISOString());
      saveDatabase(db);
      res.json({
        ok: true,
        request: enrichOfficeWithMission(target),
        message: target.mission_request_id ? `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062E\u0648\u062F\u0631\u0648 \u062A\u0648\u0633\u0637 \u0645\u0639\u0627\u0648\u0646 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0628\u0647 \u06A9\u0627\u0631\u062A\u0627\u0628\u0644 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC${specialistUser ? ` (\xAB${specialistUser.display_name}\xBB)` : ""} \u0627\u0631\u062C\u0627\u0639 \u0634\u062F\u061B \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u067E\u0633 \u0627\u0632 \u0627\u0642\u062F\u0627\u0645 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0642\u0637\u0639\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.` : `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0648\u0633\u0637 \u0645\u0639\u0627\u0648\u0646 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0628\u0647 \u06A9\u0627\u0631\u062A\u0627\u0628\u0644 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633${specialistUser ? ` (\xAB${specialistUser.display_name}\xBB)` : ""} \u0627\u0631\u062C\u0627\u0639 \u0634\u062F.`
      });
      return;
    }
    if (!canUserHandleOfficeRequest(toPublicUser(sessionUser), target, routing)) {
      res.status(403).json({ error: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0628\u0631\u0631\u0633\u06CC \u0627\u06CC\u0646 \u0646\u0648\u0639 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      return;
    }
    if (target.status === "cancelled") {
      res.status(409).json({ error: "\u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0642\u0628\u0644\u0627\u064B \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631 \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    const specsCheck = validateSpecialistVehicleSpecs({
      category: target.category,
      transport_mode: target.transport_mode,
      mission_request_id: target.mission_request_id,
      decision,
      assigned_vehicle_type: req.body?.assigned_vehicle_type,
      vehicle_plate: req.body?.vehicle_plate,
      existing_vehicle_kind: target.vehicle_kind,
      assigned_vehicles: req.body?.assigned_vehicles
    });
    if (!specsCheck.ok) {
      res.status(400).json({ error: specsCheck.error || "\u0645\u0634\u062E\u0635\u0627\u062A \u0648\u0633\u06CC\u0644\u0647 \u0646\u0642\u0644\u06CC\u0647 \u06A9\u0627\u0645\u0644 \u0646\u06CC\u0633\u062A." });
      return;
    }
    target.status = decision === "approve" ? "approved" : decision === "fulfill" ? "fulfilled" : "rejected";
    target.approval_stage = "specialist";
    target.handled_by_user_id = sessionUser.id;
    target.handled_by_name = sessionUser.display_name;
    target.handled_at = (/* @__PURE__ */ new Date()).toISOString();
    if (target.category === "vehicle") {
      if (Array.isArray(req.body?.assigned_vehicles)) {
        const rows = normalizeAssignedVehicleSpecs(req.body.assigned_vehicles);
        if ((decision === "approve" || decision === "fulfill") && rows.length > 0) {
          target.assigned_vehicles = rows;
          target.assigned_vehicle_type = rows.map((v) => v.type).filter(Boolean).join("\u060C ");
          target.vehicle_plate = rows.map((v) => v.plate).filter(Boolean).join(" / ");
          const drivers = rows.map((v) => v.driver).filter(Boolean).join("\u060C ");
          if (drivers) target.vehicle_driver = drivers;
        }
      } else {
        const specType = sanitizeText(req.body?.assigned_vehicle_type, 80);
        const specPlate = sanitizeText(req.body?.vehicle_plate, 40);
        const specDriver = sanitizeText(req.body?.vehicle_driver, 80);
        if (specType) target.assigned_vehicle_type = specType;
        if (specPlate) target.vehicle_plate = specPlate;
        if (specDriver) target.vehicle_driver = specDriver;
        if ((decision === "approve" || decision === "fulfill") && target.vehicle_plate) {
          target.assigned_vehicles = [
            {
              type: target.assigned_vehicle_type || target.vehicle_kind || "",
              plate: target.vehicle_plate,
              ...target.vehicle_driver ? { driver: target.vehicle_driver } : {}
            }
          ];
        }
      }
      if (decision === "approve" || decision === "fulfill") {
        target.specialist_specs_by_name = sessionUser.display_name;
        target.specialist_specs_at = target.handled_at;
      }
    }
    const specsSummary = target.category === "vehicle" && decision !== "reject" ? formatAssignedVehicleLine(target) : "";
    target.handler_note = [
      handlerNote,
      specsSummary ? `\u0645\u0634\u062E\u0635\u0627\u062A \u0648\u0633\u06CC\u0644\u0647 \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u062E\u062F\u0645\u0627\u062A \u0648 \u06A9\u0627\u0631\u067E\u0631\u062F\u0627\u0632\u06CC: ${specsSummary}` : ""
    ].filter(Boolean).join(" | ");
    const syncRes = syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.handled_at);
    saveDatabase(db);
    const baseMsg = decision === "approve" ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F." : decision === "fulfill" ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 / \u062A\u062D\u0648\u06CC\u0644 \u0634\u062F\u0647 \u062B\u0628\u062A \u0634\u062F." : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062F \u0634\u062F.";
    const missionMsg = syncRes.finalized ? " \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0645\u0631\u062A\u0628\u0637 \u0646\u06CC\u0632 \u0642\u0637\u0639\u06CC \u0634\u062F \u0648 \u062F\u0631 \u0633\u0627\u0628\u0642\u0647 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u062B\u0628\u062A \u06AF\u0631\u062F\u06CC\u062F." : syncRes.rejected ? " \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0645\u0631\u062A\u0628\u0637 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062E\u0648\u062F\u0631\u0648\u060C \u0631\u062F \u0634\u062F." : "";
    res.json({ ok: true, request: enrichOfficeWithMission(target), message: `${baseMsg}${missionMsg}`, ...syncRes.finalized ? { missionFinalized: true } : {} });
  });
  app.patch("/api/employees/:empId/status", (req, res) => {
    const empId = decodeURIComponent(req.params.empId);
    const emp = db.employees.find((e) => e.emp_id === empId);
    if (!emp) {
      res.status(404).json({ error: "\u067E\u0631\u0633\u0646\u0644 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    emp.active = Boolean(req.body?.active);
    saveDatabase(db);
    res.json({ ok: true, employee: emp });
  });
  app.delete("/api/employees/:empId", (req, res) => {
    const empId = decodeURIComponent(req.params.empId);
    const exists = db.employees.some((e) => e.emp_id === empId);
    if (!exists) {
      res.status(404).json({ error: "\u067E\u0631\u0633\u0646\u0644 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    db.employees = db.employees.filter((e) => e.emp_id !== empId);
    db.logs = db.logs.filter((l) => l.emp_id !== empId);
    db.leaves = db.leaves.filter((lv) => lv.emp_id !== empId);
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.post("/api/employees/bulk-shad-ids", (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: "\u0647\u06CC\u0686 \u0631\u06A9\u0648\u0631\u062F\u06CC \u0628\u0631\u0627\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    if (rawItems.length > 500) {
      res.status(400).json({ error: "\u062D\u062F\u0627\u06A9\u062B\u0631 \u06F5\u06F0\u06F0 \u0631\u062F\u06CC\u0641 \u062F\u0631 \u0647\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0642\u0627\u0628\u0644 \u0630\u062E\u06CC\u0631\u0647 \u0627\u0633\u062A." });
      return;
    }
    let updatedCount = 0;
    const empById = new Map(db.employees.map((e) => [e.emp_id, e]));
    for (const item of rawItems) {
      const empId = sanitizeText(item?.emp_id, 32);
      if (!empId) continue;
      const emp = empById.get(empId);
      if (!emp) continue;
      const nextId = sanitizeText(item?.messenger_chat_id, 64);
      if ((emp.messenger_chat_id || "") !== nextId) {
        emp.messenger_chat_id = nextId;
        updatedCount++;
      }
    }
    saveDatabase(db);
    res.json({
      ok: true,
      updatedCount,
      message: updatedCount > 0 ? `\u0622\u06CC\u062F\u06CC \u0634\u0627\u062F ${updatedCount} \u0646\u0641\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.` : "\u062A\u063A\u06CC\u06CC\u0631 \u062C\u062F\u06CC\u062F\u06CC \u0628\u0631\u0627\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A."
    });
  });
  app.post("/api/groups", (req, res) => {
    const body = req.body || {};
    const name = sanitizeText(body.name, 100);
    if (!name) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06AF\u0631\u0648\u0647 \u06A9\u0627\u0631\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const default_shift_id = Number(body.default_shift_id) || 0;
    const color = sanitizeText(body.color, 16) || "#1d4ed8";
    const description = sanitizeText(body.description, 200);
    if (body.id) {
      const idx = db.groups.findIndex((g) => g.id === Number(body.id));
      if (idx === -1) {
        res.status(404).json({ error: "\u06AF\u0631\u0648\u0647 \u06A9\u0627\u0631\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      db.groups[idx] = { ...db.groups[idx], name, description, color, default_shift_id };
      saveDatabase(db);
      res.json({ ok: true, group: db.groups[idx] });
      return;
    }
    const group = {
      id: db.nextGroupId++,
      name,
      description,
      color,
      default_shift_id
    };
    db.groups.push(group);
    saveDatabase(db);
    res.json({ ok: true, group });
  });
  app.delete("/api/groups/:id", (req, res) => {
    const id = Number(req.params.id);
    const exists = db.groups.some((g) => g.id === id);
    if (!exists) {
      res.status(404).json({ error: "\u06AF\u0631\u0648\u0647 \u06A9\u0627\u0631\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const remaining = db.groups.filter((g) => g.id !== id);
    const fallbackId = remaining[0]?.id || 0;
    db.employees.forEach((e) => {
      if (e.group_id === id) e.group_id = fallbackId;
    });
    db.groups = remaining;
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.post("/api/shifts", (req, res) => {
    const body = req.body || {};
    const name = sanitizeText(body.name, 100);
    if (!name || !isValidTime(body.start_time) || !isValidTime(body.end_time)) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0634\u06CC\u0641\u062A\u060C \u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 \u0648 \u0633\u0627\u0639\u062A \u067E\u0627\u06CC\u0627\u0646 \u0645\u0639\u062A\u0628\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const thursday_mode = body.thursday_mode === "off" || body.thursday_mode === "half" || body.thursday_mode === "work" ? body.thursday_mode : "half";
    const shiftData = {
      name,
      start_time: body.start_time,
      end_time: body.end_time,
      grace_minutes: Math.max(0, Math.min(180, Number(body.grace_minutes) || 0)),
      early_grace_minutes: Math.max(0, Math.min(180, Number(body.early_grace_minutes) || 0)),
      min_overtime_minutes: Math.max(0, Math.min(240, Number(body.min_overtime_minutes) || 0)),
      break_minutes: Math.max(0, Math.min(180, Number(body.break_minutes) || 0)),
      thursday_mode,
      thursday_end_time: isValidTime(body.thursday_end_time) ? body.thursday_end_time : "13:00",
      friday_off: Boolean(body.friday_off)
    };
    if (body.id) {
      const idx = db.shifts.findIndex((s) => s.id === Number(body.id));
      if (idx === -1) {
        res.status(404).json({ error: "\u0634\u06CC\u0641\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      db.shifts[idx] = { id: Number(body.id), ...shiftData };
      saveDatabase(db);
      res.json({ ok: true, shift: db.shifts[idx] });
      return;
    }
    const shift = { id: db.nextShiftId++, ...shiftData };
    db.shifts.push(shift);
    saveDatabase(db);
    res.json({ ok: true, shift });
  });
  app.delete("/api/shifts/:id", (req, res) => {
    const id = Number(req.params.id);
    const exists = db.shifts.some((s) => s.id === id);
    if (!exists) {
      res.status(404).json({ error: "\u0634\u06CC\u0641\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const remaining = db.shifts.filter((s) => s.id !== id);
    const fallbackId = remaining[0]?.id || 0;
    db.employees.forEach((e) => {
      if (e.shift_id === id) e.shift_id = fallbackId;
    });
    db.groups.forEach((g) => {
      if (g.default_shift_id === id) g.default_shift_id = fallbackId;
    });
    db.shifts = remaining;
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.post("/api/schedule-overrides", (req, res) => {
    const body = req.body || {};
    const title = sanitizeText(body.title, 120);
    if (!title || !isValidIsoDate(body.date_from) || !isValidIsoDate(body.date_to) || !isValidTime(body.start_time) || !isValidTime(body.end_time)) {
      res.status(400).json({ error: "\u0639\u0646\u0648\u0627\u0646\u060C \u0628\u0627\u0632\u0647 \u062A\u0627\u0631\u06CC\u062E \u0645\u0639\u062A\u0628\u0631 \u0648 \u0633\u0627\u0639\u062A \u0634\u0631\u0648\u0639 \u0648 \u067E\u0627\u06CC\u0627\u0646 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    if (body.date_to < body.date_from) {
      res.status(400).json({ error: "\u062A\u0627\u0631\u06CC\u062E \u067E\u0627\u06CC\u0627\u0646 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0642\u0628\u0644 \u0627\u0632 \u062A\u0627\u0631\u06CC\u062E \u0634\u0631\u0648\u0639 \u0628\u0627\u0634\u062F." });
      return;
    }
    const scope = body.scope === "group" || body.scope === "shift" ? body.scope : "all";
    const target_id = scope === "all" ? 0 : Math.max(0, Number(body.target_id) || 0);
    const thursday_mode = body.thursday_mode === "off" || body.thursday_mode === "half" || body.thursday_mode === "work" ? body.thursday_mode : "half";
    if (!Array.isArray(db.schedule_overrides)) db.schedule_overrides = [];
    if (!db.nextScheduleOverrideId) {
      db.nextScheduleOverrideId = db.schedule_overrides.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    }
    const dataObj = {
      title,
      date_from: body.date_from,
      date_to: body.date_to,
      scope,
      target_id,
      start_time: body.start_time,
      end_time: body.end_time,
      grace_minutes: Math.max(0, Math.min(180, Number(body.grace_minutes) || 0)),
      early_grace_minutes: Math.max(0, Math.min(180, Number(body.early_grace_minutes) || 0)),
      min_overtime_minutes: Math.max(0, Math.min(240, Number(body.min_overtime_minutes) || 0)),
      break_minutes: Math.max(0, Math.min(180, Number(body.break_minutes) || 0)),
      thursday_mode,
      thursday_end_time: isValidTime(body.thursday_end_time) ? body.thursday_end_time : "13:00",
      friday_off: Boolean(body.friday_off)
    };
    if (body.id) {
      const idx = db.schedule_overrides.findIndex((o) => o.id === Number(body.id));
      if (idx === -1) {
        res.status(404).json({ error: "\u0628\u0627\u0632\u0647 \u0633\u0627\u0639\u062A \u06A9\u0627\u0631\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      db.schedule_overrides[idx] = { id: Number(body.id), ...dataObj };
      saveDatabase(db);
      res.json({ ok: true, override: db.schedule_overrides[idx] });
      return;
    }
    const created = { id: db.nextScheduleOverrideId++, ...dataObj };
    db.schedule_overrides.push(created);
    saveDatabase(db);
    res.json({ ok: true, override: created });
  });
  app.delete("/api/schedule-overrides/:id", (req, res) => {
    const id = Number(req.params.id);
    if (!Array.isArray(db.schedule_overrides)) db.schedule_overrides = [];
    db.schedule_overrides = db.schedule_overrides.filter((o) => o.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.post("/api/messenger/settings", (req, res) => {
    const body = req.body || {};
    const current = db.messenger || {
      provider: "shad",
      default_chat_id: "",
      group_name: "",
      group_send_mode: "combined",
      notify_incomplete: true,
      notify_absent: true,
      notify_delay: false,
      message_template: DEFAULT_MESSENGER_TEMPLATE
    };
    const nextGroupMode = body.group_send_mode === "individual" || body.group_send_mode === "combined" ? body.group_send_mode : current.group_send_mode || "combined";
    db.messenger = {
      provider: "shad",
      default_chat_id: typeof body.default_chat_id === "string" ? sanitizeText(body.default_chat_id, 64) : current.default_chat_id,
      group_name: typeof body.group_name === "string" ? sanitizeText(body.group_name, 120) : current.group_name || "",
      group_send_mode: nextGroupMode,
      notify_incomplete: typeof body.notify_incomplete === "boolean" ? body.notify_incomplete : current.notify_incomplete,
      notify_absent: typeof body.notify_absent === "boolean" ? body.notify_absent : current.notify_absent,
      notify_delay: typeof body.notify_delay === "boolean" ? body.notify_delay : current.notify_delay,
      message_template: typeof body.message_template === "string" && body.message_template.trim() ? body.message_template.trim().slice(0, 1200) : current.message_template
    };
    saveDatabase(db);
    res.json({ ok: true, messenger: db.messenger });
  });
  app.post("/api/messenger/send", async (req, res) => {
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: "\u0647\u06CC\u0686 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    if (rawItems.length > 50) {
      res.status(400).json({ error: "\u062F\u0631 \u0647\u0631 \u0627\u0631\u0633\u0627\u0644 \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F5\u06F0 \u067E\u06CC\u0627\u0645 \u0642\u0627\u0628\u0644 \u0627\u0631\u0633\u0627\u0644 \u0627\u0633\u062A." });
      return;
    }
    const validProviders = ["shad", "bale", "telegram", "eitaa", "webhook"];
    const provider = validProviders.includes(body.provider) ? body.provider : db.messenger?.provider || "shad";
    const defaultChatId = db.messenger?.default_chat_id || "";
    if (!Array.isArray(db.messenger_logs)) db.messenger_logs = [];
    if (!db.nextMessengerLogId) {
      db.nextMessengerLogId = db.messenger_logs.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    }
    const nowStr = (/* @__PURE__ */ new Date()).toISOString().replace("T", " ").slice(0, 19);
    let sentCount = 0;
    let failedCount = 0;
    const results = [];
    for (const item of rawItems) {
      const empId = sanitizeText(item?.emp_id, 32);
      const empRecord = db.employees.find((e) => e.emp_id === empId);
      const empName = sanitizeText(item?.emp_name, 120) || empRecord?.name || empId;
      const dateStr = isValidIsoDate(item?.date) ? item.date : getLocalTodayIso();
      const status = sanitizeText(item?.status, 40) || "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635";
      const message = sanitizeText(item?.message, 1500);
      const chatId = sanitizeText(item?.chat_id, 64) || empRecord?.messenger_chat_id || defaultChatId;
      if (!message) {
        failedCount++;
        results.push({ emp_id: empId, emp_name: empName, ok: false, detail: "\u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u062E\u0627\u0644\u06CC \u0627\u0633\u062A." });
        continue;
      }
      const sendRes = await sendMessengerMessage({
        provider,
        chatId,
        text: message,
        empId,
        date: dateStr,
        status
      });
      if (sendRes.ok) sentCount++;
      else failedCount++;
      results.push({ emp_id: empId, emp_name: empName, ok: sendRes.ok, detail: sendRes.detail });
      db.messenger_logs.push({
        id: db.nextMessengerLogId++,
        sent_at: nowStr,
        emp_id: empId,
        emp_name: empName,
        date: dateStr,
        status,
        provider,
        chat_id: chatId || "\u2014",
        message,
        ok: sendRes.ok,
        detail: sendRes.detail
      });
    }
    if (db.messenger_logs.length > 300) {
      db.messenger_logs = db.messenger_logs.slice(-300);
    }
    saveDatabase(db);
    res.json({
      ok: sentCount > 0 && failedCount === 0,
      sentCount,
      failedCount,
      results,
      message: failedCount === 0 ? `${sentCount} \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.` : sentCount > 0 ? `${sentCount} \u067E\u06CC\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F \u0648 ${failedCount} \u067E\u06CC\u0627\u0645 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.` : results[0]?.detail || "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F."
    });
  });
  app.delete("/api/messenger/logs", (_req, res) => {
    db.messenger_logs = [];
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.post("/api/messenger/record-results", (req, res) => {
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: "\u0645\u0648\u0631\u062F\u06CC \u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F." });
      return;
    }
    if (rawItems.length > 200) {
      res.status(400).json({ error: "\u062D\u062F\u0627\u06A9\u062B\u0631 \u06F2\u06F0\u06F0 \u0645\u0648\u0631\u062F \u062F\u0631 \u0647\u0631 \u0628\u0627\u0631 \u0642\u0627\u0628\u0644 \u062B\u0628\u062A \u0627\u0633\u062A." });
      return;
    }
    const validProviders = ["shad", "bale", "telegram", "eitaa", "webhook"];
    const provider = validProviders.includes(body.provider) ? body.provider : "shad";
    if (!Array.isArray(db.messenger_logs)) db.messenger_logs = [];
    if (!db.nextMessengerLogId) {
      db.nextMessengerLogId = db.messenger_logs.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    }
    const nowStr = (/* @__PURE__ */ new Date()).toISOString().replace("T", " ").slice(0, 19);
    let recordedCount = 0;
    for (const item of rawItems) {
      const empId = sanitizeText(item?.emp_id, 32);
      const empRecord = db.employees.find((e) => e.emp_id === empId);
      const empName = sanitizeText(item?.emp_name, 120) || empRecord?.name || empId;
      const dateStr = isValidIsoDate(item?.date) ? item.date : getLocalTodayIso();
      const status = sanitizeText(item?.status, 40) || "\u062A\u0631\u062F\u062F \u0646\u0627\u0642\u0635";
      const message = sanitizeText(item?.message, 1500);
      const chatId = sanitizeText(item?.chat_id, 64) || empRecord?.messenger_chat_id || "\u2014";
      const ok = Boolean(item?.ok);
      const detail = sanitizeText(item?.detail, 300) || (ok ? "\u0627\u0631\u0633\u0627\u0644 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0634\u0627\u062F \u0648\u0628 \u062B\u0628\u062A \u0634\u062F." : "\u0627\u0631\u0633\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642 \u06CC\u0627 \u0631\u062F \u0634\u062F\u0647.");
      db.messenger_logs.push({
        id: db.nextMessengerLogId++,
        sent_at: nowStr,
        emp_id: empId || "\u2014",
        emp_name: empName || "\u2014",
        date: dateStr,
        status,
        provider,
        chat_id: chatId,
        message,
        ok,
        detail
      });
      recordedCount++;
    }
    if (db.messenger_logs.length > 300) {
      db.messenger_logs = db.messenger_logs.slice(-300);
    }
    saveDatabase(db);
    res.json({
      ok: true,
      recordedCount,
      message: `${recordedCount} \u06AF\u0632\u0627\u0631\u0634 \u0627\u0631\u0633\u0627\u0644 \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u062B\u0628\u062A \u0634\u062F.`
    });
  });
  app.get("/api/messenger/shad-helper", (_req, res) => {
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="shad-web-sender.zip"');
    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on("error", (err) => {
      console.error("Shad helper ZIP error:", err);
      if (!res.headersSent) {
        res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0633\u0627\u062E\u062A \u0628\u0633\u062A\u0647 \u0627\u0628\u0632\u0627\u0631 \u0645\u062D\u0644\u06CC \u0634\u0627\u062F \u0648\u0628" });
      } else {
        res.end();
      }
    });
    archive.pipe(res);
    archive.append(SHAD_SENDER_PY, { name: "shad-web-sender/shad_sender.py" });
    archive.append(SHAD_REQUIREMENTS_TXT, { name: "shad-web-sender/requirements-shad.txt" });
    archive.append(SHAD_RUN_BAT, { name: "shad-web-sender/run_shad.bat" });
    archive.append(SHAD_README_TXT, { name: "shad-web-sender/README-SHAD.txt" });
    archive.finalize().catch((err) => {
      console.error("Shad helper finalize error:", err);
      res.end();
    });
  });
  app.post("/api/diagnostics/connection", async (req, res) => {
    const sessionUser = getSessionUser(req);
    const canManageDevice = Boolean(sessionUser && userHasPerm(sessionUser, "manage_device"));
    const scope = req.query.scope === "device" ? "device" : "all";
    const skipDeviceProbe = !canManageDevice || deviceSyncInProgress;
    const skipDeviceReason = !canManageDevice ? "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0634\u0645\u0627 \u0628\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 ST-Face 130 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0646\u062F\u0627\u0631\u062F \u0648 \u0641\u0642\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0627\u062F\u0645\u06CC\u0646 \u062A\u0628\u0627\u062F\u0644 \u062F\u0627\u062F\u0647 \u062F\u0627\u0631\u062F." : deviceSyncInProgress ? "\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647 \u0647\u0645\u200C\u0627\u06A9\u0646\u0648\u0646 \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u062A\u062F\u0627\u062E\u0644\u060C \u0628\u0631\u0631\u0633\u06CC \u0627\u062A\u0635\u0627\u0644 \u0645\u0648\u0642\u062A\u0627\u064B \u0631\u062F \u0634\u062F." : void 0;
    const result = await runConnectionDiagnostics({
      scope,
      deviceIp: canManageDevice ? db.settings.device_ip || "" : "",
      devicePort: canManageDevice ? Number(db.settings.device_port) || 4370 : 0,
      messengerProvider: "shad",
      recordCount: db.logs.length,
      skipDeviceProbe,
      skipDeviceReason
    });
    res.json(result);
  });
  app.post("/api/leaves", (req, res) => {
    const body = req.body || {};
    const emp_id = sanitizeText(body.emp_id, 32);
    const leave_type = body.leave_type;
    if (!emp_id || !isValidIsoDate(body.date_from) || !isValidIsoDate(body.date_to)) {
      res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u0631\u062E\u0635\u06CC \u06CC\u0627 \u0645\u0623\u0645\u0648\u0631\u06CC\u062A \u0646\u0627\u0642\u0635 \u0627\u0633\u062A." });
      return;
    }
    if (body.date_to < body.date_from) {
      res.status(400).json({ error: "\u062A\u0627\u0631\u06CC\u062E \u067E\u0627\u06CC\u0627\u0646 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0642\u0628\u0644 \u0627\u0632 \u062A\u0627\u0631\u06CC\u062E \u0634\u0631\u0648\u0639 \u0628\u0627\u0634\u062F." });
      return;
    }
    if (leave_type !== "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647" && leave_type !== "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" && leave_type !== "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A") {
      res.status(400).json({ error: "\u0646\u0648\u0639 \u0645\u0631\u062E\u0635\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const conflictCheck = detectLeaveConflicts(db, {
      emp_id,
      date_from: body.date_from,
      date_to: body.date_to,
      leave_type
    });
    if (conflictCheck.hasBlockingConflict && !body.confirm_override) {
      const firstBlocking = conflictCheck.conflicts.find((c) => c.severity === "blocking");
      res.status(409).json({
        error: firstBlocking?.message || "\u062A\u062F\u0627\u062E\u0644 \u0628\u0627 \u0648\u0636\u0639\u06CC\u062A \u062D\u0636\u0648\u0631 \u06CC\u0627 \u0645\u0631\u062E\u0635\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F.",
        conflicts: conflictCheck.conflicts,
        requiresOverride: true
      });
      return;
    }
    const subtype = leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? void 0 : body.leave_subtype === "\u0627\u0633\u062A\u0639\u0644\u0627\u062C\u06CC" || body.leave_subtype === "\u0627\u0633\u062A\u062D\u0642\u0627\u0642\u06CC" ? body.leave_subtype : inferLeaveSubtype({ leave_type, note: sanitizeText(body.note, 200) });
    const hours = leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? Math.max(0.5, Number(body.hours) || 1) : leave_type === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" && Number(body.hours) > 0 ? Math.min(720, Math.round(Number(body.hours) * 10) / 10) : 0;
    const lv = {
      id: db.nextLeaveId++,
      emp_id,
      date_from: body.date_from,
      date_to: body.date_to,
      leave_type,
      ...subtype ? { leave_subtype: subtype } : {},
      hours,
      note: sanitizeText(body.note, 200)
    };
    db.leaves.push(lv);
    saveDatabase(db);
    res.json({ ok: true, leave: lv, warnings: conflictCheck.conflicts });
  });
  app.delete("/api/leaves/:id", (req, res) => {
    const id = Number(req.params.id);
    db.leaves = db.leaves.filter((lv) => lv.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.post("/api/leaves/import-excel", (req, res) => {
    try {
      const body = req.body || {};
      const fileBase64 = typeof body.fileBase64 === "string" ? body.fileBase64 : "";
      const fileName = sanitizeText(body.fileName, 160) || "leaves.xls";
      const mode = body.mode === "commit" ? "commit" : "preview";
      const approvedOnly = body.approvedOnly !== false;
      const createMissingEmployees = body.createMissingEmployees !== false;
      const rawOverride = body.overrideType;
      const overrideType = rawOverride === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" || rawOverride === "\u0645\u0631\u062E\u0635\u06CC \u0631\u0648\u0632\u0627\u0646\u0647" || rawOverride === "\u0645\u0623\u0645\u0648\u0631\u06CC\u062A" ? rawOverride : void 0;
      if (!fileBase64) {
        res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
        return;
      }
      const buf = Buffer.from(fileBase64, "base64");
      if (buf.length === 0) {
        res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644 \u062E\u0627\u0644\u06CC \u0627\u0633\u062A." });
        return;
      }
      if (buf.length > 15 * 1024 * 1024) {
        res.status(400).json({ error: "\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644 \u0646\u0628\u0627\u06CC\u062F \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u06F1\u06F5 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A \u0628\u0627\u0634\u062F." });
        return;
      }
      const parsed = parseHourlyLeaveExcel(buf, fileName, overrideType);
      const empById = new Map(db.employees.map((e) => [e.emp_id, e]));
      const previewRows = parsed.rows.map((row) => {
        const employeeExists = empById.has(row.emp_id);
        const isDuplicate = db.leaves.some((lv) => isExistingLeaveDuplicate(lv, row));
        let skipReason;
        if (isDuplicate) {
          skipReason = "duplicate";
        } else if (approvedOnly && !row.is_approved) {
          skipReason = "unapproved";
        }
        return {
          ...row,
          employee_exists: employeeExists,
          is_duplicate: isDuplicate,
          will_import: !skipReason,
          skip_reason: skipReason
        };
      });
      const readyCount = previewRows.filter((r) => r.will_import).length;
      const duplicateDbCount = previewRows.filter((r) => r.is_duplicate).length;
      const unapprovedSkipCount = previewRows.filter((r) => r.skip_reason === "unapproved").length;
      const missingEmpIds = new Set(
        previewRows.filter((r) => r.will_import && !r.employee_exists).map((r) => r.emp_id)
      );
      if (mode === "preview") {
        res.json({
          ok: true,
          mode: "preview",
          title: parsed.title,
          sheetName: parsed.sheetName,
          detectedCategory: parsed.detectedCategory,
          detectedLabel: parsed.detectedLabel,
          hourlyCount: parsed.hourlyCount,
          dailyCount: parsed.dailyCount,
          missionCount: parsed.missionCount,
          totalParsed: parsed.totalParsed,
          approvedCount: parsed.approvedCount,
          pendingCount: parsed.pendingCount,
          duplicateInFileCount: parsed.duplicateInFileCount,
          duplicateDbCount,
          unapprovedSkipCount,
          readyCount,
          missingEmployeesCount: missingEmpIds.size,
          warnings: parsed.warnings,
          rows: previewRows
        });
        return;
      }
      const defaultGroup = db.groups[0];
      let addedLeaves = 0;
      let addedEmployees = 0;
      let updatedNames = 0;
      let skippedDuplicates = 0;
      let skippedUnapproved = 0;
      const addedDates = [];
      for (const row of previewRows) {
        if (row.is_duplicate) {
          skippedDuplicates++;
          continue;
        }
        if (approvedOnly && !row.is_approved) {
          skippedUnapproved++;
          continue;
        }
        let emp = empById.get(row.emp_id);
        if (!emp) {
          if (createMissingEmployees) {
            emp = {
              emp_id: row.emp_id,
              name: row.requester_name || `\u067E\u0631\u0633\u0646\u0644 ${row.emp_id}`,
              role_title: "\u067E\u0631\u0633\u0646\u0644",
              phone: "",
              department: defaultGroup?.name || "\u0639\u0645\u0648\u0645\u06CC",
              group_id: defaultGroup?.id || 0,
              shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
              photo_url: "",
              active: true,
              hire_date: row.use_date_iso,
              messenger_chat_id: ""
            };
            db.employees.push(emp);
            empById.set(emp.emp_id, emp);
            addedEmployees++;
          }
        } else if (row.requester_name && /^پرسنل\s*\d+$/.test((emp.name || "").trim()) && !/^پرسنل\s*\d+$/.test(row.requester_name)) {
          emp.name = row.requester_name;
          updatedNames++;
        }
        db.leaves.push({
          id: db.nextLeaveId++,
          emp_id: row.emp_id,
          leave_type: row.leave_type,
          date_from: row.use_date_iso,
          date_to: row.date_to_iso || row.use_date_iso,
          hours: row.leave_type === "\u0645\u0631\u062E\u0635\u06CC \u0633\u0627\u0639\u062A\u06CC" ? row.hours : 0,
          note: row.note
        });
        addedLeaves++;
        addedDates.push(row.use_date_iso);
        if (row.date_to_iso) addedDates.push(row.date_to_iso);
      }
      if (addedLeaves > 0 || addedEmployees > 0 || updatedNames > 0) {
        saveDatabase(db);
      }
      addedDates.sort();
      const extraParts = [];
      if (addedEmployees > 0) extraParts.push(`${addedEmployees} \u067E\u0631\u0633\u0646\u0644 \u062C\u062F\u06CC\u062F \u0633\u0627\u062E\u062A\u0647 \u0634\u062F`);
      if (updatedNames > 0) extraParts.push(`\u0646\u0627\u0645 ${updatedNames} \u067E\u0631\u0633\u0646\u0644 \u062A\u06A9\u0645\u06CC\u0644 \u0634\u062F`);
      if (skippedDuplicates + parsed.duplicateInFileCount > 0) {
        extraParts.push(`${skippedDuplicates + parsed.duplicateInFileCount} \u0645\u0648\u0631\u062F \u062A\u06A9\u0631\u0627\u0631\u06CC \u0631\u062F \u0634\u062F`);
      }
      if (skippedUnapproved > 0) {
        extraParts.push(`${skippedUnapproved} \u0645\u0648\u0631\u062F \u062A\u0627\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647 \u0631\u062F \u0634\u062F`);
      }
      const message = addedLeaves > 0 ? `${addedLeaves} \u0631\u06A9\u0648\u0631\u062F \xAB${parsed.detectedLabel}\xBB \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F${extraParts.length ? ` (${extraParts.join("\u060C ")})` : ""}.` : `\u0645\u0648\u0631\u062F \u062C\u062F\u06CC\u062F\u06CC \u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A${extraParts.length ? ` (${extraParts.join("\u060C ")})` : ""}.`;
      res.json({
        ok: true,
        mode: "commit",
        detectedCategory: parsed.detectedCategory,
        detectedLabel: parsed.detectedLabel,
        addedLeaves,
        addedEmployees,
        updatedNames,
        skippedDuplicates: skippedDuplicates + parsed.duplicateInFileCount,
        skippedUnapproved,
        minDate: addedDates[0] || "",
        maxDate: addedDates[addedDates.length - 1] || "",
        warnings: parsed.warnings,
        message
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u067E\u0631\u062F\u0627\u0632\u0634 \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644.";
      res.status(400).json({ error: msg });
    }
  });
  app.post("/api/holidays", (req, res) => {
    const { h_date, title, source } = req.body || {};
    if (!isValidIsoDate(h_date) || !sanitizeText(title, 160)) {
      res.status(400).json({ error: "\u062A\u0627\u0631\u06CC\u062E \u0648 \u0639\u0646\u0648\u0627\u0646 \u062A\u0639\u0637\u06CC\u0644\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const item = {
      h_date,
      title: sanitizeText(title, 160),
      source: source === "official" || source === "api" ? source : "custom"
    };
    const idx = db.holidays.findIndex((h) => h.h_date === h_date);
    if (idx >= 0) db.holidays[idx] = item;
    else db.holidays.push(item);
    saveDatabase(db);
    res.json({ ok: true, holiday: item });
  });
  app.delete("/api/holidays/:hDate", (req, res) => {
    const hDate = req.params.hDate;
    db.holidays = db.holidays.filter((h) => h.h_date !== hDate);
    saveDatabase(db);
    res.json({ ok: true });
  });
  app.post("/api/holidays/fetch", async (req, res) => {
    const jy = Number(req.body?.year);
    const jm = req.body?.month ? Number(req.body.month) : void 0;
    if (!Number.isInteger(jy) || jy < 1390 || jy > 1420) {
      res.status(400).json({ error: "\u0633\u0627\u0644 \u0634\u0645\u0633\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    if (jm !== void 0 && (!Number.isInteger(jm) || jm < 1 || jm > 12)) {
      res.status(400).json({ error: "\u0645\u0627\u0647 \u0634\u0645\u0633\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    const result = await fetchHolidaysFromCalendar(jy, jm);
    let addedCount = 0;
    let updatedCount = 0;
    for (const h of result.holidays) {
      const idx = db.holidays.findIndex((x) => x.h_date === h.h_date);
      if (idx === -1) {
        db.holidays.push(h);
        addedCount++;
      } else if (db.holidays[idx].source !== "custom") {
        if (db.holidays[idx].title !== h.title || db.holidays[idx].source !== h.source) {
          db.holidays[idx] = h;
          updatedCount++;
        }
      }
    }
    saveDatabase(db);
    res.json({
      ok: true,
      source: result.source,
      addedCount,
      updatedCount,
      totalFetched: result.holidays.length,
      message: result.message,
      holidays: db.holidays
    });
  });
  app.get("/api/logs/day", (req, res) => {
    const emp_id = sanitizeText(req.query.emp_id, 32);
    const date = typeof req.query.date === "string" ? req.query.date : "";
    if (!emp_id || !isValidIsoDate(date)) {
      res.status(400).json({ error: "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC \u0648 \u062A\u0627\u0631\u06CC\u062E \u0645\u0639\u062A\u0628\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const logs = db.logs.filter((l) => l.emp_id === emp_id && l.punch_date === date).slice().sort((a, b) => a.punch_time.localeCompare(b.punch_time));
    res.json({ logs });
  });
  app.post("/api/logs/manual", (req, res) => {
    const { emp_id, date, time, punch_state, verify_type } = req.body || {};
    const cleanEmpId = sanitizeText(emp_id, 32);
    const cleanTime = typeof time === "string" ? toEnglishDigits(time).trim().slice(0, 5) : "";
    if (!cleanEmpId || !isValidIsoDate(date) || !isValidTime(cleanTime)) {
      res.status(400).json({ error: "\u06A9\u062F \u067E\u0631\u0633\u0646\u0644\u06CC\u060C \u062A\u0627\u0631\u06CC\u062E \u0648 \u0633\u0627\u0639\u062A \u0645\u0639\u062A\u0628\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const punch_time = `${cleanTime}:00`;
    const punch_datetime = `${date} ${punch_time}`;
    const hasState = punch_state !== void 0 && punch_state !== null && punch_state !== "" && Number.isInteger(Number(punch_state)) && Number(punch_state) >= 0 && Number(punch_state) <= 63 && Number(punch_state) !== 255;
    const cleanState = hasState ? Number(punch_state) : void 0;
    const dup = db.logs.some((l) => l.emp_id === cleanEmpId && l.punch_datetime === punch_datetime);
    if (!dup) {
      const log = {
        id: db.nextLogId++,
        emp_id: cleanEmpId,
        punch_date: date,
        punch_time,
        punch_datetime,
        source: "manual",
        ...cleanState !== void 0 ? { punch_state: cleanState } : {},
        ...verify_type !== void 0 && Number.isInteger(Number(verify_type)) ? { verify_type: Number(verify_type) } : {}
      };
      db.logs.push(log);
      saveDatabase(db);
      res.json({ ok: true, log, message: "\u062A\u0631\u062F\u062F \u0627\u0635\u0644\u0627\u062D\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
      return;
    }
    res.json({ ok: true, message: "\u0627\u06CC\u0646 \u062A\u0631\u062F\u062F \u0642\u0628\u0644\u0627\u064B \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A." });
  });
  app.put("/api/logs/:id", (req, res) => {
    const id = Number(req.params.id);
    const target = db.logs.find((l) => l.id === id);
    if (!target) {
      res.status(404).json({ error: "\u0631\u06A9\u0648\u0631\u062F \u062A\u0631\u062F\u062F \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const body = req.body || {};
    const rawTime = typeof body.time === "string" ? toEnglishDigits(body.time).trim() : "";
    if (rawTime) {
      const hhmm = rawTime.slice(0, 5);
      if (!isValidTime(hhmm)) {
        res.status(400).json({ error: "\u0641\u0631\u0645\u062A \u0633\u0627\u0639\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A (\u0645\u062B\u0627\u0644: 08:30)." });
        return;
      }
      const nextTime = /^\d{2}:\d{2}:\d{2}$/.test(rawTime) ? rawTime : `${hhmm}:00`;
      target.punch_time = nextTime;
      target.punch_datetime = `${target.punch_date} ${nextTime}`;
    }
    if ("punch_state" in body) {
      if (body.punch_state === null || body.punch_state === "" || body.punch_state === void 0) {
        delete target.punch_state;
      } else {
        const st = Number(body.punch_state);
        if (!Number.isInteger(st) || st < 0 || st > 63 || st === 255) {
          res.status(400).json({ error: "\u06A9\u062F \u0648\u0636\u0639\u06CC\u062A \u062A\u0631\u062F\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
          return;
        }
        target.punch_state = st;
      }
    }
    target.source = "manual";
    saveDatabase(db);
    res.json({ ok: true, log: target, message: "\u062A\u0631\u062F\u062F \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0634\u062F." });
  });
  app.delete("/api/logs/:id", (req, res) => {
    const id = Number(req.params.id);
    const idx = db.logs.findIndex((l) => l.id === id);
    if (idx === -1) {
      res.status(404).json({ error: "\u0631\u06A9\u0648\u0631\u062F \u062A\u0631\u062F\u062F \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    db.logs.splice(idx, 1);
    saveDatabase(db);
    res.json({ ok: true, message: "\u0631\u06A9\u0648\u0631\u062F \u062A\u0631\u062F\u062F \u062D\u0630\u0641 \u0634\u062F." });
  });
  app.post("/api/import-file", (req, res) => {
    const content = typeof req.body?.content === "string" ? req.body.content : "";
    if (!content.trim()) {
      res.status(400).json({ error: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u062E\u0627\u0644\u06CC \u0627\u0633\u062A." });
      return;
    }
    const parsed = parseUsbAttlog(content);
    let addedLogs = 0;
    let addedEmployees = 0;
    const existingLogMap = new Map(db.logs.map((l) => [`${l.emp_id}|${l.punch_datetime}`, l]));
    const defaultGroup = db.groups[0];
    for (const row of parsed) {
      if (!db.employees.some((e) => e.emp_id === row.emp_id)) {
        db.employees.push({
          emp_id: row.emp_id,
          name: `\u067E\u0631\u0633\u0646\u0644 ${row.emp_id}`,
          role_title: "\u067E\u0631\u0633\u0646\u0644 \u062F\u0633\u062A\u06AF\u0627\u0647",
          phone: "",
          department: defaultGroup?.name || "\u0639\u0645\u0648\u0645\u06CC",
          group_id: defaultGroup?.id || 0,
          shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
          photo_url: "",
          active: true,
          hire_date: row.punch_date
        });
        addedEmployees++;
      }
      const key = `${row.emp_id}|${row.punch_datetime}`;
      const existing = existingLogMap.get(key);
      if (!existing) {
        const entry = {
          id: db.nextLogId++,
          emp_id: row.emp_id,
          punch_date: row.punch_date,
          punch_time: row.punch_time,
          punch_datetime: row.punch_datetime,
          source: "usb",
          verify_type: row.verify_type,
          punch_state: row.punch_state,
          work_code: row.work_code
        };
        existingLogMap.set(key, entry);
        db.logs.push(entry);
        addedLogs++;
      } else {
        if (existing.verify_type === void 0 && row.verify_type !== void 0) {
          existing.verify_type = row.verify_type;
        }
        if ((existing.punch_state === void 0 || existing.punch_state === 255) && row.punch_state !== void 0 && row.punch_state !== 255) {
          existing.punch_state = row.punch_state;
        } else if (existing.punch_state === 255) {
          existing.punch_state = void 0;
        }
        if (existing.work_code === void 0 && row.work_code !== void 0) {
          existing.work_code = row.work_code;
        }
      }
    }
    saveDatabase(db);
    const allDates = db.logs.map((l) => l.punch_date).sort();
    const dateSpan = allDates.length > 0 ? ` | \u0628\u0627\u0632\u0647 \u062A\u0631\u062F\u062F\u0647\u0627: ${gregorianToJalali(allDates[0])} \u062A\u0627 ${gregorianToJalali(allDates[allDates.length - 1])}` : "";
    res.json({
      ok: true,
      addedLogs,
      addedEmployees,
      parsedCount: parsed.length,
      minDate: allDates[0] || "",
      maxDate: allDates[allDates.length - 1] || "",
      message: `${addedLogs} \u062A\u0631\u062F\u062F \u062C\u062F\u06CC\u062F \u0648 ${addedEmployees} \u067E\u0631\u0633\u0646\u0644 \u062C\u062F\u06CC\u062F \u0627\u0632 \u0641\u0627\u06CC\u0644 \u0648\u0627\u0631\u062F \u0634\u062F${dateSpan}`
    });
  });
  app.post("/api/import-backup", (req, res) => {
    try {
      const contentBase64 = typeof req.body?.contentBase64 === "string" ? req.body.contentBase64 : "";
      const includeDeleted = Boolean(req.body?.includeDeleted);
      if (!contentBase64) {
        res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u062E\u0627\u0644\u06CC \u0627\u0633\u062A." });
        return;
      }
      const buf = Buffer.from(contentBase64, "base64");
      const parsed = parseZkBackupFile(buf);
      const selectedLogs = includeDeleted ? [...parsed.liveLogs, ...parsed.deletedLogs] : parsed.liveLogs;
      const defaultGroup = db.groups[0];
      const existingLogMap = new Map(db.logs.map((l) => [`${l.emp_id}|${l.punch_datetime}`, l]));
      let addedUsers = 0;
      let addedLogs = 0;
      for (const u of parsed.users) {
        const existingEmp = db.employees.find((e) => e.emp_id === u.userId);
        if (existingEmp) {
          if (u.name && !u.name.startsWith("\u067E\u0631\u0633\u0646\u0644 ") && isPlaceholderEmpName(existingEmp.name, existingEmp.emp_id)) {
            existingEmp.name = u.name;
          }
        } else {
          db.employees.push({
            emp_id: u.userId,
            name: u.name,
            role_title: "\u067E\u0631\u0633\u0646\u0644 \u062F\u0633\u062A\u06AF\u0627\u0647",
            phone: "",
            department: defaultGroup?.name || "\u0639\u0645\u0648\u0645\u06CC",
            group_id: defaultGroup?.id || 0,
            shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
            photo_url: "",
            active: true,
            hire_date: getLocalTodayIso()
          });
          addedUsers++;
        }
      }
      for (const l of selectedLogs) {
        if (!db.employees.some((e) => e.emp_id === l.userId)) {
          db.employees.push({
            emp_id: l.userId,
            name: `\u067E\u0631\u0633\u0646\u0644 ${l.userId}`,
            role_title: "\u067E\u0631\u0633\u0646\u0644 \u062F\u0633\u062A\u06AF\u0627\u0647",
            phone: "",
            department: defaultGroup?.name || "\u0639\u0645\u0648\u0645\u06CC",
            group_id: defaultGroup?.id || 0,
            shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
            photo_url: "",
            active: true,
            hire_date: l.punchDate
          });
          addedUsers++;
        }
        const key = `${l.userId}|${l.punchDatetime}`;
        const existing = existingLogMap.get(key);
        if (!existing) {
          const entry = {
            id: db.nextLogId++,
            emp_id: l.userId,
            punch_date: l.punchDate,
            punch_time: l.punchTime,
            punch_datetime: l.punchDatetime,
            source: "usb",
            verify_type: l.verifyType,
            punch_state: l.punchState,
            work_code: l.workCode
          };
          existingLogMap.set(key, entry);
          db.logs.push(entry);
          addedLogs++;
        } else {
          if (existing.verify_type === void 0 && l.verifyType !== void 0) {
            existing.verify_type = l.verifyType;
          }
          if ((existing.punch_state === void 0 || existing.punch_state === 255) && l.punchState !== void 0 && l.punchState !== 255) {
            existing.punch_state = l.punchState;
          } else if (existing.punch_state === 255) {
            existing.punch_state = void 0;
          }
          if (existing.work_code === void 0 && l.workCode !== void 0) {
            existing.work_code = l.workCode;
          }
        }
      }
      saveDatabase(db);
      const importedDates = selectedLogs.map((l) => l.punchDate).sort();
      const dateSpan = importedDates.length > 0 ? ` | \u0628\u0627\u0632\u0647: ${gregorianToJalali(importedDates[0])} \u062A\u0627 ${gregorianToJalali(importedDates[importedDates.length - 1])}` : "";
      const deletedNote = parsed.deletedLogs.length > 0 ? includeDeleted ? ` (\u0634\u0627\u0645\u0644 ${parsed.deletedLogs.length} \u0631\u06A9\u0648\u0631\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC\u200C\u0634\u062F\u0647 \u0627\u0632 \u0635\u0641\u062D\u0627\u062A \u062D\u0630\u0641\u200C\u0634\u062F\u0647)` : ` \u2014 \u0647\u0645\u0686\u0646\u06CC\u0646 ${parsed.deletedLogs.length} \u0631\u06A9\u0648\u0631\u062F \u062D\u0630\u0641\u200C\u0634\u062F\u0647 \u062F\u0631 \u0635\u0641\u062D\u0627\u062A \u062E\u0627\u0644\u06CC \u0628\u06A9\u0627\u067E \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0634\u062F\u061B \u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0622\u0646\u200C\u0647\u0627 \u062A\u06CC\u06A9 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0627 \u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC\u062F.` : "";
      const serialNote = parsed.deviceSerial ? `\u0633\u0631\u06CC\u0627\u0644 ${parsed.deviceSerial}: ` : "";
      res.json({
        ok: true,
        deviceSerial: parsed.deviceSerial,
        backupTimestamp: parsed.backupTimestamp,
        liveCount: parsed.liveLogs.length,
        deletedCount: parsed.deletedLogs.length,
        addedLogs,
        addedEmployees: addedUsers,
        minDate: importedDates[0] || "",
        maxDate: importedDates[importedDates.length - 1] || "",
        message: `${serialNote}${addedLogs} \u062A\u0631\u062F\u062F \u062C\u062F\u06CC\u062F (\u0632\u0646\u062F\u0647: ${parsed.liveLogs.length}) \u0648 ${addedUsers} \u067E\u0631\u0633\u0646\u0644 \u062C\u062F\u06CC\u062F \u0648\u0627\u0631\u062F \u0634\u062F${dateSpan}${deletedNote}`
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u067E\u0631\u062F\u0627\u0632\u0634 \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u062F\u0633\u062A\u06AF\u0627\u0647.";
      res.status(400).json({ error: msg });
    }
  });
  app.get("/api/export/excel", async (req, res) => {
    try {
      const today = getLocalTodayIso();
      const dateFrom = isValidIsoDate(req.query.date_from) ? req.query.date_from : addDaysIso(today, -21);
      const dateTo = isValidIsoDate(req.query.date_to) ? req.query.date_to : today;
      const empId = typeof req.query.emp_id === "string" && req.query.emp_id.trim() ? req.query.emp_id.trim() : void 0;
      const groupIdParam = req.query.group_id;
      const groupId = typeof groupIdParam === "string" && groupIdParam !== "all" && groupIdParam !== "" ? Number(groupIdParam) : "all";
      const includeInactive = req.query.include_inactive === "1";
      const report = calculateReport(db, {
        dateFrom,
        dateTo,
        empId,
        groupId,
        includeInactive,
        todayIso: today
      });
      const wb = buildExcelWorkbook(report, db);
      const safeName = empId ? `attendance_${empId}_${dateFrom}_to_${dateTo}.xlsx` : `attendance_full_${dateFrom}_to_${dateTo}.xlsx`;
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062A\u0648\u0644\u06CC\u062F \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644";
      res.status(400).json({ error: msg });
    }
  });
  const nowLocalStamp = () => {
    const d = /* @__PURE__ */ new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  const ensureMinutesStore = () => {
    if (!Array.isArray(db.minutes)) db.minutes = [];
    if (!db.minutes_next_num || db.minutes_next_num < 1) db.minutes_next_num = db.minutes.length + 1;
    return db.minutes;
  };
  const isSafeImageDataUrl = (val, maxChars = 18e5) => typeof val === "string" && val.length <= maxChars && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(val);
  const makeFallbackSignatureSvgDataUrl = (name) => {
    const safe = String(name || "\u0627\u0645\u0636\u0627").replace(/[<>&"]/g, "").slice(0, 60);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="80" viewBox="0 0 260 80"><text x="130" y="46" text-anchor="middle" font-family="Tahoma, sans-serif" font-size="22" font-style="italic" fill="#1d4ed8">${safe}</text><path d="M30 64 Q130 72 230 60" stroke="#1d4ed8" stroke-width="1.6" fill="none"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };
  const getMinutesExportFolderCheck = (override) => resolveAndValidateBackupDir(
    typeof override === "string" && override.trim() ? override.trim() : db.settings.minutes_export_dir || "data/minutes-files"
  );
  const persistMinuteHtmlBestEffort = (m) => {
    try {
      const check = getMinutesExportFolderCheck();
      if (!check.ok) return;
      fs.mkdirSync(check.resolved, { recursive: true });
      const html = buildMinuteHtmlDoc(m, db.settings.company_name || "");
      const fname = `Minutes-${m.doc_number.replace(/[^0-9A-Za-z_-]/g, "_")}.html`;
      fs.writeFileSync(path.join(check.resolved, fname), html, "utf-8");
    } catch (err) {
      console.warn("Auto-export of minute file skipped:", err instanceof Error ? err.message : err);
    }
  };
  const minutesVisibleTo = (user) => {
    const all = ensureMinutesStore();
    const sorted = [...all].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    if (user.role !== "employee") return sorted;
    return sorted.filter(
      (m) => m.created_by_user_id === user.id || m.members.some((mb) => mb.emp_id === user.emp_id || mb.name === user.display_name)
    );
  };
  app.get("/api/minutes/directory", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    res.json({
      employees: db.employees.filter((e) => e.active).map((e) => ({ emp_id: e.emp_id, name: e.name, role_title: e.role_title || "" }))
    });
  });
  app.get("/api/minutes", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const folderCheck = getMinutesExportFolderCheck();
    res.json({
      minutes: minutesVisibleTo(user),
      export_folder: db.settings.minutes_export_dir || "data/minutes-files",
      export_folder_resolved: folderCheck.ok ? folderCheck.resolved : ""
    });
  });
  app.get("/api/my-signature", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    res.json({ signature_data_url: user.signature_data_url || "" });
  });
  app.post("/api/my-signature", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const val = typeof req.body?.signature_data_url === "string" ? req.body.signature_data_url : "";
    if (val && !isSafeImageDataUrl(val, 9e5)) {
      res.status(400).json({ error: "\u0641\u0631\u0645\u062A \u062A\u0635\u0648\u06CC\u0631 \u0627\u0645\u0636\u0627 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u062D\u062C\u0645 \u0622\u0646 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A." });
      return;
    }
    user.signature_data_url = val || void 0;
    saveDatabase(db);
    res.json({ ok: true, signature_data_url: user.signature_data_url || "", message: val ? "\u0627\u0645\u0636\u0627\u06CC \u0634\u0645\u0627 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F \u0648 \u062F\u0631 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0627\u062A \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F." : "\u0627\u0645\u0636\u0627\u06CC \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u062D\u0630\u0641 \u0634\u062F." });
  });
  app.post("/api/minutes/settings/folder", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const raw = typeof req.body?.folder === "string" ? req.body.folder.trim() : "";
    if (!raw) {
      res.status(400).json({ error: "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F (\u0645\u062B\u0644\u0627\u064B C:////Users////Documents////\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0627\u062A)." });
      return;
    }
    const check = resolveAndValidateBackupDir(raw);
    if (!check.ok) {
      res.status(400).json({ error: check.error || "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u06CC\u0627 \u0633\u06CC\u0633\u062A\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      db.settings.minutes_export_dir = raw;
      saveDatabase(db);
      res.json({ ok: true, folder: raw, resolved: check.resolved, message: `\u067E\u0648\u0634\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0627\u062A \u062A\u0646\u0638\u06CC\u0645 \u0634\u062F: ${check.resolved}` });
    } catch (err) {
      res.status(400).json({ error: `\u0627\u0645\u06A9\u0627\u0646 \u0633\u0627\u062E\u062A \u06CC\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u067E\u0648\u0634\u0647 \u0646\u06CC\u0633\u062A: ${err instanceof Error ? err.message : String(err)}` });
    }
  });
  const sanitizeMinuteMembers = (raw) => {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const item of raw.slice(0, 60)) {
      const empId = sanitizeText(item?.emp_id, 32);
      if (!empId || seen.has(empId)) continue;
      seen.add(empId);
      const emp = db.employees.find((e) => e.emp_id === empId);
      const name = emp ? emp.name : sanitizeText(item?.name, 80);
      const roleTitle = sanitizeText(item?.role_title, 60) || (emp?.role_title || "");
      if (!name) continue;
      out.push({
        id: `m-${empId}`,
        emp_id: empId,
        name,
        role_title: roleTitle,
        status: "pending"
      });
    }
    return out;
  };
  const sanitizeMinutePhotos = (raw) => {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const p of raw.slice(0, 10)) {
      if (isSafeImageDataUrl(p?.data_url, 25e5)) {
        out.push({
          id: sanitizeText(p?.id, 40) || `p-${out.length + 1}`,
          name: sanitizeText(p?.name, 120) || `\u0639\u06A9\u0633 \u062C\u0644\u0633\u0647 ${out.length + 1}`,
          data_url: p.data_url
        });
      }
    }
    return out;
  };
  const sanitizeMinuteActions = (raw) => {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const a of raw.slice(0, 80)) {
      const title = sanitizeText(a?.title, 500);
      if (!title) continue;
      const st = a?.status;
      out.push({
        id: sanitizeText(a?.id, 40) || `a-${out.length + 1}`,
        title,
        assignee_emp_id: sanitizeText(a?.assignee_emp_id, 32) || void 0,
        assignee_name: sanitizeText(a?.assignee_name, 80) || "\u0646\u0627\u0645\u0634\u062E\u0635",
        due_date: isValidIsoDate(a?.due_date) ? a.due_date : void 0,
        status: st === "done" || st === "in_progress" ? st : "open",
        note: sanitizeText(a?.note, 500) || void 0
      });
    }
    return out;
  };
  app.post("/api/minutes", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const body = req.body || {};
    const title = sanitizeText(body.title, 200);
    if (!title) {
      res.status(400).json({ error: "\u0639\u0646\u0648\u0627\u0646 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const meetingDate = isValidIsoDate(body.meeting_date) ? body.meeting_date : getLocalTodayIso();
    const members = sanitizeMinuteMembers(body.members);
    if (!members || members.length === 0) {
      res.status(400).json({ error: "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0639\u0636\u0648 (\u062D\u0627\u0636\u0631 \u062F\u0631 \u062C\u0644\u0633\u0647 / \u0627\u0645\u0636\u0627\u06A9\u0646\u0646\u062F\u0647) \u0627\u0632 \u0644\u06CC\u0633\u062A \u067E\u0631\u0633\u0646\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F." });
      return;
    }
    const status = body.status === "pending_signatures" ? "pending_signatures" : "draft";
    const store = ensureMinutesStore();
    const seq = db.minutes_next_num || 1;
    const jYear = gregorianToJalaliParts(
      Number(meetingDate.slice(0, 4)),
      Number(meetingDate.slice(5, 7)),
      Number(meetingDate.slice(8, 10))
    ).jy;
    const nowStamp = nowLocalStamp();
    const rec = {
      id: `min-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      doc_number: `${jYear}-${String(seq).padStart(4, "0")}`,
      title,
      meeting_date: meetingDate,
      meeting_time: typeof body.meeting_time === "string" ? body.meeting_time.slice(0, 5) : "",
      location: sanitizeText(body.location, 200),
      agenda: String(body.agenda || "").slice(0, 1e4),
      summary: String(body.summary || "").slice(0, 4e4),
      status,
      created_by_user_id: user.id,
      created_by_name: user.display_name,
      created_by_emp_id: user.emp_id || void 0,
      created_at: nowStamp,
      updated_at: nowStamp,
      members,
      action_items: sanitizeMinuteActions(body.action_items),
      photos: sanitizeMinutePhotos(body.photos)
    };
    db.minutes_next_num = seq + 1;
    store.push(rec);
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: `\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0628\u0627 \u0634\u0645\u0627\u0631\u0647 ${rec.doc_number} \u062B\u0628\u062A \u0634\u062F${status === "pending_signatures" ? " \u0648 \u0628\u0631\u0627\u06CC \u0627\u0639\u0636\u0627 \u062C\u0647\u062A \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0645\u0636\u0627 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F" : " (\u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633)"}.` });
  });
  app.put("/api/minutes/:id", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (rec.created_by_user_id !== user.id && user.role !== "admin") {
      res.status(403).json({ error: "\u0641\u0642\u0637 \u0633\u0627\u0632\u0646\u062F\u0647 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0622\u0646 \u0631\u0627 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06A9\u0646\u062F." });
      return;
    }
    if (rec.status !== "draft" && rec.status !== "rejected") {
      res.status(400).json({ error: "\u0641\u0642\u0637 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647\u200C\u0647\u0627\u06CC \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u06CC\u0627 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u0635\u0644\u0627\u062D \u0642\u0627\u0628\u0644 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06A9\u0627\u0645\u0644 \u0647\u0633\u062A\u0646\u062F." });
      return;
    }
    const body = req.body || {};
    if (typeof body.title === "string" && body.title.trim()) rec.title = sanitizeText(body.title, 200);
    if (isValidIsoDate(body.meeting_date)) rec.meeting_date = body.meeting_date;
    if (typeof body.meeting_time === "string") rec.meeting_time = body.meeting_time.slice(0, 5);
    if (typeof body.location === "string") rec.location = sanitizeText(body.location, 200);
    if (typeof body.agenda === "string") rec.agenda = body.agenda.slice(0, 1e4);
    if (typeof body.summary === "string") rec.summary = body.summary.slice(0, 4e4);
    if (body.members !== void 0) {
      const members = sanitizeMinuteMembers(body.members);
      if (!members || members.length === 0) {
        res.status(400).json({ error: "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0639\u0636\u0648 \u0628\u0631\u0627\u06CC \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F." });
        return;
      }
      rec.members = members;
    }
    if (body.action_items !== void 0) rec.action_items = sanitizeMinuteActions(body.action_items);
    if (body.photos !== void 0) rec.photos = sanitizeMinutePhotos(body.photos);
    if (body.submit === true) rec.status = "pending_signatures";
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." });
  });
  app.post("/api/minutes/:id/submit", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (rec.created_by_user_id !== user.id && user.role !== "admin") {
      res.status(403).json({ error: "\u0641\u0642\u0637 \u0633\u0627\u0632\u0646\u062F\u0647 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0622\u0646 \u0631\u0627 \u0628\u0631\u0627\u06CC \u0627\u0645\u0636\u0627 \u0627\u0631\u0633\u0627\u0644 \u06A9\u0646\u062F." });
      return;
    }
    rec.status = "pending_signatures";
    rec.members.forEach((mb) => {
      if (mb.status !== "approved") {
        mb.status = "pending";
        mb.signed_at = void 0;
        mb.signature_data_url = void 0;
      }
    });
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0628\u0631\u0627\u06CC \u0627\u0639\u0636\u0627 \u062C\u0647\u062A \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0645\u0636\u0627 \u062F\u0631 \u06A9\u0627\u0631\u062A\u0627\u0628\u0644 \u0622\u0646\u200C\u0647\u0627 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F." });
  });
  app.post("/api/minutes/:id/sign", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (rec.status !== "pending_signatures") {
      res.status(400).json({ error: "\u0627\u06CC\u0646 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u062F\u0631 \u0648\u0636\u0639\u06CC\u062A \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0645\u0636\u0627 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const idx = rec.members.findIndex(
      (mb) => user.emp_id && mb.emp_id === user.emp_id || !user.emp_id && mb.name === user.display_name
    );
    if (idx === -1) {
      res.status(403).json({ error: "\u0634\u0645\u0627 \u062C\u0632\u0648 \u0627\u0639\u0636\u0627\u06CC \u0627\u0645\u0636\u0627\u06A9\u0646\u0646\u062F\u0647 \u0627\u06CC\u0646 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0646\u06CC\u0633\u062A\u06CC\u062F." });
      return;
    }
    const body = req.body || {};
    const decision = body.decision === "reject" ? "reject" : "approve";
    const member = rec.members[idx];
    const customSig = isSafeImageDataUrl(body.signature_data_url, 9e5) ? body.signature_data_url : "";
    member.status = decision === "approve" ? "approved" : "rejected";
    member.signed_at = nowLocalStamp();
    member.signature_data_url = customSig || user.signature_data_url || makeFallbackSignatureSvgDataUrl(member.name);
    member.comment = sanitizeText(body.comment, 400) || void 0;
    if (customSig && body.save_master_signature === true) {
      user.signature_data_url = customSig;
    }
    if (decision === "reject") {
      rec.status = "rejected";
    } else {
      const allApproved = rec.members.every((mb) => mb.status === "approved");
      if (allApproved) rec.status = "approved";
    }
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({
      ok: true,
      minute: rec,
      message: decision === "reject" ? "\u0646\u0638\u0631 \u0627\u0635\u0644\u0627\u062D\u06CC/\u0631\u062F \u0634\u0645\u0627 \u062B\u0628\u062A \u0634\u062F \u0648 \u0628\u0647 \u0633\u0627\u0632\u0646\u062F\u0647 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0627\u0637\u0644\u0627\u0639 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F." : rec.status === "approved" ? "\u0627\u0645\u0636\u0627\u06CC \u0634\u0645\u0627 \u062B\u0628\u062A \u0634\u062F \u2014 \u0628\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0647\u0645\u0647 \u0627\u0639\u0636\u0627 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u0646\u0647\u0627\u06CC\u06CC \u0634\u062F." : "\u0627\u0645\u0636\u0627\u06CC \u0634\u0645\u0627 \u0631\u0648\u06CC \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u062B\u0628\u062A \u0634\u062F."
    });
  });
  app.post("/api/minutes/:id/action-status", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const action = rec.action_items.find((a) => a.id === req.body?.action_id);
    if (!action) {
      res.status(404).json({ error: "\u0645\u0648\u0631\u062F \u0627\u0642\u062F\u0627\u0645 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const isAssignee = Boolean(user.emp_id && action.assignee_emp_id === user.emp_id);
    if (!isAssignee && rec.created_by_user_id !== user.id && user.role !== "admin") {
      res.status(403).json({ error: "\u0641\u0642\u0637 \u0645\u0633\u0626\u0648\u0644 \u0627\u0642\u062F\u0627\u0645\u060C \u0633\u0627\u0632\u0646\u062F\u0647 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627 \u0645\u062F\u06CC\u0631 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0648\u0636\u0639\u06CC\u062A \u0627\u0642\u062F\u0627\u0645 \u0631\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0647\u062F." });
      return;
    }
    const st = req.body?.status;
    action.status = st === "done" || st === "in_progress" ? st : "open";
    if (typeof req.body?.note === "string") action.note = sanitizeText(req.body.note, 500) || void 0;
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: "\u0648\u0636\u0639\u06CC\u062A \u0627\u0642\u062F\u0627\u0645 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." });
  });
  app.delete("/api/minutes/:id", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const list = ensureMinutesStore();
    const idx = list.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const rec = list[idx];
    if (rec.created_by_user_id !== user.id && user.role !== "admin") {
      res.status(403).json({ error: "\u0641\u0642\u0637 \u0633\u0627\u0632\u0646\u062F\u0647 \u06CC\u0627 \u0645\u062F\u06CC\u0631 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u062D\u0630\u0641 \u06A9\u0646\u062F." });
      return;
    }
    list.splice(idx, 1);
    saveDatabase(db);
    res.json({ ok: true, message: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u062D\u0630\u0641 \u0634\u062F." });
  });
  app.post("/api/minutes/:id/export-file", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const folderOverride = typeof req.body?.folder === "string" ? req.body.folder : void 0;
    const check = getMinutesExportFolderCheck(folderOverride);
    if (!check.ok) {
      res.status(400).json({ error: check.error || "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      const fname = `Minutes-${rec.doc_number.replace(/[^0-9A-Za-z_-]/g, "_")}.html`;
      const fullPath = path.join(check.resolved, fname);
      fs.writeFileSync(fullPath, buildMinuteHtmlDoc(rec, db.settings.company_name || ""), "utf-8");
      res.json({ ok: true, file_path: fullPath, folder: check.resolved, message: `\u0641\u0627\u06CC\u0644 \u06A9\u0627\u0645\u0644 \u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 (\u0647\u0645\u0631\u0627\u0647 \u0639\u06A9\u0633 \u0648 \u0627\u0645\u0636\u0627\u0647\u0627) \u062F\u0631 \u0645\u0633\u06CC\u0631 \u0632\u06CC\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F:
${fullPath}` });
    } catch (err) {
      res.status(400).json({ error: `\u0630\u062E\u06CC\u0631\u0647 \u0641\u0627\u06CC\u0644 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${err instanceof Error ? err.message : String(err)}` });
    }
  });
  app.get("/api/minutes/:id/download", (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: "\u0635\u0648\u0631\u062A\u062C\u0644\u0633\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    const asciiNum = rec.doc_number.replace(/[^0-9A-Za-z_-]/g, "_");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="Minutes-${asciiNum}.html"`);
    res.send(buildMinuteHtmlDoc(rec, db.settings.company_name || ""));
  });
  app.get("/api/export/office-requests.xlsx", async (req, res) => {
    try {
      const sessionUser = getSessionUser(req);
      if (!sessionUser) {
        res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
        return;
      }
      const allReqs = Array.isArray(db.office_requests) ? db.office_requests : [];
      const visible = filterOfficeRequestsForUser(
        toPublicUser(sessionUser),
        allReqs,
        db.settings.request_routing,
        { personalOnly: req.query.scope === "mine" }
      );
      const idsParam = typeof req.query.ids === "string" ? req.query.ids : "";
      const idSet = idsParam ? new Set(idsParam.split(",").map((x) => Number(x)).filter((n) => Number.isFinite(n))) : null;
      const filtered = visible.filter((r) => !idSet || idSet.has(r.id)).sort((a, b) => b.id - a.id);
      const wb = await buildOfficeRequestsListWorkbook(filtered, db.settings.company_name || "");
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="office-requests-official.xlsx"');
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644" });
    }
  });
  app.get("/api/export/leave-requests.xlsx", async (req, res) => {
    try {
      const sessionUser = getSessionUser(req);
      if (!sessionUser) {
        res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
        return;
      }
      const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
      const visible = filterRequestsForUser(toPublicUser(sessionUser), allReqs);
      const idsParam = typeof req.query.ids === "string" ? req.query.ids : "";
      const idSet = idsParam ? new Set(idsParam.split(",").map((x) => Number(x)).filter((n) => Number.isFinite(n))) : null;
      const filtered = visible.filter((r) => !idSet || idSet.has(r.id)).sort((a, b) => b.id - a.id);
      const wb = await buildLeaveRequestsListWorkbook(filtered, db.settings.company_name || "");
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="leave-requests-official.xlsx"');
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644" });
    }
  });
  app.get("/api/export/request-slip.xlsx", async (req, res) => {
    try {
      const sessionUser = getSessionUser(req);
      if (!sessionUser) {
        res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
        return;
      }
      const kind = req.query.kind === "office" ? "office" : "leave";
      const id = Number(req.query.id);
      if (kind === "leave") {
        const all = Array.isArray(db.leave_requests) ? db.leave_requests : [];
        const r = all.find((x) => x.id === id);
        if (!r) {
          res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
          return;
        }
        const visible = filterRequestsForUser(toPublicUser(sessionUser), all).some((x) => x.id === id);
        if (!visible && r.emp_id !== sessionUser.emp_id && sessionUser.role !== "admin") {
          res.status(403).json({ error: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u062F\u0627\u0631\u06CC\u062F." });
          return;
        }
        const wb = await buildOfficialSlipWorkbook({ kind: "leave", request: r }, db.settings.company_name || "");
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="official-leave-${id}.xlsx"`);
        await wb.xlsx.write(res);
        res.end();
      } else {
        const all = Array.isArray(db.office_requests) ? db.office_requests : [];
        const r = all.find((x) => x.id === id);
        if (!r) {
          res.status(404).json({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
          return;
        }
        const visible = filterOfficeRequestsForUser(
          toPublicUser(sessionUser),
          all,
          db.settings.request_routing,
          { personalOnly: false }
        ).some((x) => x.id === id);
        if (!visible && r.emp_id !== sessionUser.emp_id && sessionUser.role !== "admin") {
          res.status(403).json({ error: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u062F\u0627\u0631\u06CC\u062F." });
          return;
        }
        const wb = await buildOfficialSlipWorkbook({ kind: "office", request: r }, db.settings.company_name || "");
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="official-office-${id}.xlsx"`);
        await wb.xlsx.write(res);
        res.end();
      }
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644" });
    }
  });
  app.get("/api/export/project-zip", (_req, res) => {
    const allowedRootFiles = [
      "index.html",
      "metadata.json",
      "package.json",
      "server.ts",
      "tsconfig.json",
      "vite.config.ts",
      ".env.example",
      ".gitignore",
      "README.md",
      "ELECTRON_SETUP.md",
      "electron-builder.json"
    ];
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="st-face-130-attendance-v${APP_VERSION}.zip"`
    );
    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on("error", (err) => {
      console.error("ZIP archive error:", err);
      if (!res.headersSent) {
        res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644 \u0641\u0634\u0631\u062F\u0647 \u0628\u0631\u0646\u0627\u0645\u0647" });
      } else {
        res.end();
      }
    });
    archive.pipe(res);
    const rootFolder = "st-face-130-attendance";
    for (const fileName of allowedRootFiles) {
      const fullPath = path.join(__dirname, fileName);
      if (fs.existsSync(fullPath) && fs.lstatSync(fullPath).isFile()) {
        archive.file(fullPath, { name: `${rootFolder}/${fileName}` });
      }
    }
    const addSafeDirectory = (dirPath, zipPrefix) => {
      if (!fs.existsSync(dirPath)) return;
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
        const absPath = path.join(dirPath, entry.name);
        const relZipPath = `${zipPrefix}/${entry.name}`;
        if (entry.isDirectory()) {
          addSafeDirectory(absPath, relZipPath);
        } else if (entry.isFile() && !entry.name.endsWith(".tmp")) {
          archive.file(absPath, { name: relZipPath });
        }
      }
    };
    addSafeDirectory(path.join(__dirname, "src"), `${rootFolder}/src`);
    addSafeDirectory(path.join(__dirname, "electron"), `${rootFolder}/electron`);
    archive.finalize().catch((err) => {
      console.error("ZIP finalize error:", err);
      res.end();
    });
  });
  app.get("/api/backups", (_req, res) => {
    res.json(getBackupStatusPayload(db));
  });
  app.post("/api/backups/config", (req, res) => {
    const rawDir = typeof req.body?.backup_dir === "string" ? req.body.backup_dir : "";
    const autoEnabled = Boolean(req.body?.auto_backup_enabled);
    const rawInterval = Number(toEnglishDigits(String(req.body?.auto_backup_interval_mins ?? 20)));
    const autoIntervalMins = Number.isFinite(rawInterval) && rawInterval >= 5 && rawInterval <= 1440 ? Math.round(rawInterval) : 20;
    const check = resolveAndValidateBackupDir(rawDir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      const probe = path.join(check.resolved, `.write_probe_${Date.now()}`);
      fs.writeFileSync(probe, "ok", "utf-8");
      fs.unlinkSync(probe);
    } catch (err) {
      const msg = err instanceof Error ? `\u0627\u0645\u06A9\u0627\u0646 \u0627\u06CC\u062C\u0627\u062F \u06CC\u0627 \u0646\u0648\u0634\u062A\u0646 \u062F\u0631 \u067E\u0648\u0634\u0647 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F: ${err.message}` : "\u0627\u0645\u06A9\u0627\u0646 \u0627\u06CC\u062C\u0627\u062F \u06CC\u0627 \u0646\u0648\u0634\u062A\u0646 \u062F\u0631 \u067E\u0648\u0634\u0647 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.";
      res.status(400).json({ error: msg });
      return;
    }
    db.settings.backup_dir = check.configured;
    db.settings.auto_backup_enabled = autoEnabled;
    db.settings.auto_backup_interval_mins = autoIntervalMins;
    saveDatabase(db);
    const status = getBackupStatusPayload(db);
    res.json({
      ok: true,
      message: `\u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0630\u062E\u06CC\u0631\u0647 \u0648 \u0628\u0631\u0631\u0633\u06CC \u0634\u062F (${status.resolved_dir})${autoEnabled ? ` \u2014 \u0630\u062E\u06CC\u0631\u0647 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0647\u0631 ${toPersianDigits(autoIntervalMins)} \u062F\u0642\u06CC\u0642\u0647 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.` : ""}`,
      ...status
    });
  });
  app.post("/api/backups/create", async (_req, res) => {
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    try {
      const created = await createFullBackupZip(check.resolved, "full");
      const status = getBackupStatusPayload(db);
      res.json({
        ok: true,
        filename: created.filename,
        sizeBytes: created.sizeBytes,
        message: `\u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06A9\u0627\u0645\u0644 \u0628\u0627 \u0646\u0627\u0645 ${created.filename} \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.`,
        status
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u06CC\u062C\u0627\u062F \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646";
      res.status(500).json({ error: msg });
    }
  });
  const resolveSafeBackupFile = (filename, allowArchive = false) => {
    const valid = BACKUP_FILE_RE.test(filename) || allowArchive && ARCHIVE_FILE_RE.test(filename);
    if (!valid) return null;
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) return null;
    const abs = path.resolve(check.resolved, filename);
    if (path.dirname(abs) !== check.resolved) return null;
    if (!fs.existsSync(abs) || fs.lstatSync(abs).isSymbolicLink()) return null;
    return abs;
  };
  app.get("/api/backups/year-stats", (_req, res) => {
    res.json(buildStorageStatsPayload());
  });
  app.post("/api/backups/archive-year", async (req, res) => {
    const jalaliYear = Number(req.body?.jalaliYear);
    const pruneActive = Boolean(req.body?.pruneActive);
    if (!Number.isInteger(jalaliYear) || jalaliYear < 1380 || jalaliYear > 1450) {
      res.status(400).json({ error: "\u0633\u0627\u0644 \u0634\u0645\u0633\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || "\u0645\u0633\u06CC\u0631 \u067E\u0648\u0634\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    try {
      const { dateFrom, dateTo } = getJalaliYearBoundsIso(jalaliYear);
      const matchingLogs = db.logs.filter((l) => l.punch_date >= dateFrom && l.punch_date <= dateTo);
      const matchingLeaves = db.leaves.filter((lv) => lv.date_from >= dateFrom && lv.date_to <= dateTo);
      if (matchingLogs.length === 0 && matchingLeaves.length === 0) {
        res.status(400).json({ error: `\u0628\u0631\u0627\u06CC \u0633\u0627\u0644 ${toPersianDigits(jalaliYear)} \u062A\u0631\u062F\u062F \u06CC\u0627 \u0645\u0631\u062E\u0635\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647\u200C\u0627\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.` });
        return;
      }
      if (pruneActive) {
        await createFullBackupZip(check.resolved, "pre_archive");
      }
      const created = await createYearArchiveZip(check.resolved, jalaliYear);
      let prunedLogs = 0;
      let prunedLeaves = 0;
      if (pruneActive) {
        const prevLogs = db.logs.length;
        const prevLeaves = db.leaves.length;
        db.logs = db.logs.filter((l) => l.punch_date < dateFrom || l.punch_date > dateTo);
        db.leaves = db.leaves.filter((lv) => !(lv.date_from >= dateFrom && lv.date_to <= dateTo));
        prunedLogs = prevLogs - db.logs.length;
        prunedLeaves = prevLeaves - db.leaves.length;
        saveDatabase(db);
      }
      res.json({
        ok: true,
        filename: created.filename,
        sizeBytes: created.sizeBytes,
        archivedLogs: created.archivedLogs,
        archivedLeaves: created.archivedLeaves,
        prunedLogs,
        prunedLeaves,
        message: pruneActive ? `\u0622\u0631\u0634\u06CC\u0648 \u0633\u0627\u0644 ${toPersianDigits(jalaliYear)} \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F (${created.filename}) \u0648 ${toPersianDigits(prunedLogs)} \u062A\u0631\u062F\u062F \u0648 ${toPersianDigits(prunedLeaves)} \u0645\u0631\u062E\u0635\u06CC \u0627\u0632 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u0641\u0639\u0627\u0644 \u0633\u0628\u06A9\u200C\u0633\u0627\u0632\u06CC \u0634\u062F.` : `\u06A9\u067E\u06CC \u0622\u0631\u0634\u06CC\u0648 \u0633\u0627\u0644 ${toPersianDigits(jalaliYear)} \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F (${created.filename}).`,
        stats: buildStorageStatsPayload()
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u06CC\u062C\u0627\u062F \u0622\u0631\u0634\u06CC\u0648 \u0633\u0627\u0644\u0627\u0646\u0647";
      res.status(500).json({ error: msg });
    }
  });
  app.post("/api/backups/restore-archive/:filename", async (req, res) => {
    const filename = String(req.params.filename || "");
    if (!ARCHIVE_FILE_RE.test(filename)) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u0622\u0631\u0634\u06CC\u0648 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    const abs = resolveSafeBackupFile(filename, true);
    if (!abs) {
      res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u0622\u0631\u0634\u06CC\u0648 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    try {
      const zipBuf = fs.readFileSync(abs);
      const dataBuf = readEntryFromZip(zipBuf, "year-data.json");
      if (!dataBuf) {
        res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 year-data.json \u062F\u0627\u062E\u0644 \u0627\u06CC\u0646 \u0622\u0631\u0634\u06CC\u0648 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      const yearData = JSON.parse(dataBuf.toString("utf-8"));
      const existingLogKeys = new Set(db.logs.map((l) => `${l.emp_id}|${l.punch_date}|${l.punch_time}`));
      let addedLogs = 0;
      for (const l of Array.isArray(yearData.logs) ? yearData.logs : []) {
        const key = `${l.emp_id}|${l.punch_date}|${l.punch_time}`;
        if (existingLogKeys.has(key)) continue;
        existingLogKeys.add(key);
        db.logs.push({ ...l, id: db.nextLogId++ });
        addedLogs += 1;
      }
      const existingLeaveKeys = new Set(
        db.leaves.map((lv) => `${lv.emp_id}|${lv.date_from}|${lv.date_to}|${lv.leave_type}|${lv.hours}`)
      );
      let addedLeaves = 0;
      for (const lv of Array.isArray(yearData.leaves) ? yearData.leaves : []) {
        const key = `${lv.emp_id}|${lv.date_from}|${lv.date_to}|${lv.leave_type}|${lv.hours}`;
        if (existingLeaveKeys.has(key)) continue;
        existingLeaveKeys.add(key);
        db.leaves.push({ ...lv, id: db.nextLeaveId++ });
        addedLeaves += 1;
      }
      const existingHolidays = new Set(db.holidays.map((h) => h.h_date));
      let addedHolidays = 0;
      for (const h of Array.isArray(yearData.holidays) ? yearData.holidays : []) {
        if (!h?.h_date || existingHolidays.has(h.h_date)) continue;
        existingHolidays.add(h.h_date);
        db.holidays.push(h);
        addedHolidays += 1;
      }
      saveDatabase(db);
      res.json({
        ok: true,
        addedLogs,
        addedLeaves,
        addedHolidays,
        message: `\u0622\u0631\u0634\u06CC\u0648 \xAB${filename}\xBB \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u062F\u063A\u0627\u0645 \u0634\u062F: ${toPersianDigits(addedLogs)} \u062A\u0631\u062F\u062F\u060C ${toPersianDigits(addedLeaves)} \u0645\u0631\u062E\u0635\u06CC \u0648 ${toPersianDigits(addedHolidays)} \u062A\u0639\u0637\u06CC\u0644\u06CC \u0627\u0641\u0632\u0648\u062F\u0647 \u0634\u062F.`,
        stats: buildStorageStatsPayload()
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0622\u0631\u0634\u06CC\u0648 \u0633\u0627\u0644\u0627\u0646\u0647";
      res.status(400).json({ error: msg });
    }
  });
  app.get("/api/backups/download/:filename", (req, res) => {
    const abs = resolveSafeBackupFile(String(req.params.filename || ""), true);
    if (!abs) {
      res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${path.basename(abs)}"`);
    fs.createReadStream(abs).pipe(res);
  });
  app.post("/api/backups/restore/:filename", async (req, res) => {
    const abs = resolveSafeBackupFile(String(req.params.filename || ""));
    if (!abs) {
      res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    try {
      const zipBuf = fs.readFileSync(abs);
      const dbBuf = readEntryFromZip(zipBuf, "attendance-db.json");
      if (!dbBuf) {
        res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 attendance-db.json \u062F\u0627\u062E\u0644 \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      const parsed = JSON.parse(dbBuf.toString("utf-8"));
      if (!parsed || !Array.isArray(parsed.employees) || !Array.isArray(parsed.shifts)) {
        res.status(400).json({ error: "\u0633\u0627\u062E\u062A\u0627\u0631 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
        return;
      }
      const check = resolveAndValidateBackupDir(db.settings.backup_dir);
      if (check.ok) {
        await createFullBackupZip(check.resolved, "pre_restore").catch(() => void 0);
      }
      const preservedBackupDir = db.settings.backup_dir;
      const preservedAutoBackup = db.settings.auto_backup_enabled;
      const preservedUsers = Array.isArray(db.users) ? db.users : [];
      const preservedNextUserId = db.nextUserId;
      parsed.settings = {
        ...parsed.settings,
        backup_dir: preservedBackupDir ?? parsed.settings.backup_dir,
        auto_backup_enabled: preservedAutoBackup ?? parsed.settings.auto_backup_enabled
      };
      if (!Array.isArray(parsed.schedule_overrides)) parsed.schedule_overrides = [];
      if (!Array.isArray(parsed.messenger_logs)) parsed.messenger_logs = [];
      if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
        parsed.users = preservedUsers;
        parsed.nextUserId = preservedNextUserId;
      }
      if (!parsed.nextUserId) {
        parsed.nextUserId = parsed.users.reduce((m, x) => Math.max(m, x.id), 0) + 1;
      }
      db = parsed;
      saveDatabase(db);
      res.json({
        ok: true,
        message: `\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0633\u0627\u0645\u0627\u0646\u0647 \u0627\u0632 \u0628\u06A9\u0627\u067E ${path.basename(abs)} \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0634\u062F (\u06CC\u06A9 \u0646\u0633\u062E\u0647 \u0627\u06CC\u0645\u0646\u06CC \u0642\u0628\u0644 \u0627\u0632 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0646\u06CC\u0632 \u0630\u062E\u06CC\u0631\u0647 \u06AF\u0631\u062F\u06CC\u062F).`
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646";
      res.status(400).json({ error: msg });
    }
  });
  app.delete("/api/backups/:filename", (req, res) => {
    const abs = resolveSafeBackupFile(String(req.params.filename || ""), true);
    if (!abs) {
      res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    try {
      fs.unlinkSync(abs);
      res.json({ ok: true, message: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627 \u0622\u0631\u0634\u06CC\u0648 \u062D\u0630\u0641 \u0634\u062F." });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062D\u0630\u0641 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646";
      res.status(500).json({ error: msg });
    }
  });
  app.post("/api/system/save-and-exit", async (req, res) => {
    const user = getSessionUser(req);
    if (!user || user.role !== "admin") {
      res.status(403).json({ error: "\u0639\u0645\u0644\u06CC\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0648 \u062E\u0631\u0648\u062C \u0627\u0645\u0646 \u0633\u06CC\u0633\u062A\u0645 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 (\u0627\u062F\u0645\u06CC\u0646) \u0645\u062C\u0627\u0632 \u0627\u0633\u062A." });
      return;
    }
    try {
      saveDatabase(db);
      let backupFilename;
      const shouldBackup = Boolean(req.body?.createBackup) && Boolean(userHasPerm(user, "manage_settings"));
      if (shouldBackup || userHasPerm(user, "manage_settings") && db.settings.auto_backup_enabled) {
        const check = resolveAndValidateBackupDir(db.settings.backup_dir);
        if (check.ok) {
          try {
            const created = await createFullBackupZip(check.resolved, "exit");
            backupFilename = created.filename;
          } catch {
          }
        }
      }
      res.json({
        ok: true,
        savedAt: (/* @__PURE__ */ new Date()).toISOString(),
        appVersion: APP_VERSION,
        ...backupFilename ? { backupFilename } : {},
        message: backupFilename ? `\u062A\u0645\u0627\u0645 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0648 \u06CC\u06A9 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 (${backupFilename}) \u0627\u06CC\u062C\u0627\u062F \u0634\u062F.` : "\u062A\u0645\u0627\u0645 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F."
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0627\u0637\u0644\u0627\u0639\u0627\u062A";
      res.status(500).json({ error: msg });
    }
  });
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa"
    });
    app.get("/@vite/client", (_req, res) => {
      res.type("application/javascript").send(
        `const styleMap = new Map();
export function updateStyle(id, content) {
  let style = styleMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    styleMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = styleMap.get(id);
  if (style) {
    style.remove();
    styleMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const [pathname, search] = url.split('?');
  return pathname + '?' + queryToInject + (search ? '&' + search : '');
}
export class ErrorOverlay {}
`
      );
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }
  const PORT = Number(process.env.PORT) || 3e3;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Attendance server running on http://localhost:${PORT}`);
  });
  const syncTimer = setInterval(() => {
    if (deviceSyncInProgress) return;
    const ip = (db.settings.device_ip || "").trim();
    if (!ip) return;
    const mins = Math.max(0.5, Math.min(120, Number(db.settings.auto_sync_minutes) || 1));
    if (Date.now() - lastDeviceSyncAttemptMs < mins * 6e4) return;
    performDeviceSync("auto").catch((err) => {
      console.warn("Auto sync error:", err);
    });
  }, 15e3);
  syncTimer.unref?.();
  let autoBackupInProgress = false;
  const backupTimer = setInterval(async () => {
    if (autoBackupInProgress || !db.settings.auto_backup_enabled) return;
    const intervalMins = Math.max(5, Math.min(1440, Number(db.settings.auto_backup_interval_mins) || 20));
    if (Date.now() - lastAutoBackupMs < intervalMins * 6e4) return;
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) return;
    autoBackupInProgress = true;
    lastAutoBackupMs = Date.now();
    try {
      const created = await createFullBackupZip(check.resolved, "auto");
      pruneOldAutoBackups(check.resolved, 72);
      db.settings.last_auto_backup_at = (/* @__PURE__ */ new Date()).toISOString();
      db.settings.last_auto_backup_file = created.filename;
      saveDatabase(db);
    } catch (err) {
      console.warn("Scheduled auto-backup failed:", err);
    } finally {
      autoBackupInProgress = false;
    }
  }, 6e4);
  backupTimer.unref?.();
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
