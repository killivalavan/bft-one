import { formatCafeName, capitalizeWords } from "./bakerUtils.ts";
import { summarizeB2BSlip, formatSlipDateWithTime, formatDispatchNumber } from "./b2bSlipWhatsapp.ts";
import { numberToIndianRupeesWords } from "./numberToWords.ts";

export type PrintPaperSize =
  | "A4"
  | "A5"
  | "80x80mm"
  | "80x70mm"
  | "80x60mm"
  | "80x50mm"
  | "57x70mm"
  | "57x50mm"
  | "57x40mm"
  | "57x30mm";

export type PrintPaperGroup = "Sheet Printers" | "80mm Thermal Rolls" | "57mm Thermal Rolls";

export const PRINT_PAPER_SIZES: Array<{
  id: PrintPaperSize;
  label: string;
  shortLabel: string;
  hint: string;
  group: PrintPaperGroup;
  widthMm: 57 | 80 | 148 | 210;
}> = [
  { id: "A4", label: "A4 (210 × 297mm)", shortLabel: "A4", hint: "Full-page laser/inkjet", group: "Sheet Printers", widthMm: 210 },
  { id: "A5", label: "A5 (148 × 210mm)", shortLabel: "A5", hint: "Half-sheet challan", group: "Sheet Printers", widthMm: 148 },
  { id: "80x80mm", label: "80×80mm Thermal", shortLabel: "80×80", hint: "Full 3″ POS roll", group: "80mm Thermal Rolls", widthMm: 80 },
  { id: "80x70mm", label: "80×70mm Thermal", shortLabel: "80×70", hint: "Standard 3″ POS roll", group: "80mm Thermal Rolls", widthMm: 80 },
  { id: "80x60mm", label: "80×60mm Thermal", shortLabel: "80×60", hint: "Medium 3″ POS roll", group: "80mm Thermal Rolls", widthMm: 80 },
  { id: "80x50mm", label: "80×50mm Thermal", shortLabel: "80×50", hint: "Compact 3″ POS roll", group: "80mm Thermal Rolls", widthMm: 80 },
  { id: "57x70mm", label: "57×70mm Thermal", shortLabel: "57×70", hint: "Large 2″ counter roll", group: "57mm Thermal Rolls", widthMm: 57 },
  { id: "57x50mm", label: "57×50mm Thermal", shortLabel: "57×50", hint: "Standard 2″ Bluetooth", group: "57mm Thermal Rolls", widthMm: 57 },
  { id: "57x40mm", label: "57×40mm Thermal", shortLabel: "57×40", hint: "Compact mobile POS", group: "57mm Thermal Rolls", widthMm: 57 },
  { id: "57x30mm", label: "57×30mm Thermal", shortLabel: "57×30", hint: "Mini pocket roll", group: "57mm Thermal Rolls", widthMm: 57 },
];

const VALID_PRINT_SIZE_SET = new Set<string>(PRINT_PAPER_SIZES.map((p) => p.id));

const PRINT_PAPER_STORAGE_KEY = "bftone_b2b_print_paper_size";

export function loadSavedPrintPaperSize(): PrintPaperSize {
  if (typeof window === "undefined") return "A4";
  try {
    const raw = window.localStorage.getItem(PRINT_PAPER_STORAGE_KEY);
    if (raw && VALID_PRINT_SIZE_SET.has(raw)) {
      return raw as PrintPaperSize;
    }
    // Migrate legacy short keys cleanly
    if (raw === "80mm") return "80x80mm";
    if (raw === "58mm") return "57x50mm";
  } catch {}
  return "A4";
}

export function savePrintPaperSize(size: PrintPaperSize): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PRINT_PAPER_STORAGE_KEY, size);
  } catch {}
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInr(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  return `₹${Math.abs(num).toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface PrintB2BSlipParams {
  slip: any;
  paperSize?: PrintPaperSize;
  businessName?: string;
  businessPhone?: string;
  businessAddress?: string;
  businessGstin?: string;
  upiId?: string;
  gpayNumber?: string;
  previousDue?: number;
  logoUrl?: string;
  signatureUrl?: string;
}

export function buildB2BPrintSlipHtml(params: PrintB2BSlipParams): string {
  const {
    slip,
    paperSize = "A4",
    businessName = "",
    businessPhone = "",
    businessAddress = "",
    businessGstin = "",
    upiId = "",
    gpayNumber = "",
    previousDue: previousDueParam,
    logoUrl = "",
    signatureUrl = "",
  } = params;

  const summary = summarizeB2BSlip(slip);
  const isRet = summary.isPureReturn || (Number(slip?.totalAmount) || 0) < 0;
  const isMixed = summary.isMixed;
  const isNarrow = paperSize.startsWith("57x");
  const isWideThermal = paperSize.startsWith("80x");
  const isThermal = isNarrow || isWideThermal;

  const title = isMixed
    ? summary.isZeroReplacement
      ? "DISPATCH & REPLACEMENT NOTE"
      : "DISPATCH & RETURN NOTE"
    : isRet
      ? "RETURN CREDIT NOTE"
      : String(slip?.title || "DISPATCH NOTE").toUpperCase();

  const bizTitle = formatCafeName(businessName || "Merchant");
  const custTitle = formatCafeName(slip?.customerName || "Client / Recipient");
  const invNo = escapeHtml(formatDispatchNumber(slip?.invoiceNumber || slip?.slip_number || ""));
  const dateStr = escapeHtml(formatSlipDateWithTime(slip) || slip?.date || "");
  const custPhone = String(slip?.customerPhone || "").trim();
  const custAddr = String(slip?.customerAddress || "").trim();

  const paidAmt = Math.max(0, Number(slip?.paidAmount ?? slip?.paid_amount ?? 0));
  const balDue = Math.max(0, Number(slip?.balanceDue ?? slip?.balance_due ?? 0));
  const isPartial = !isRet && summary.netTotal > 0 && paidAmt > 0 && balDue > 0;
  const isPaid = !isRet && (slip?.status === "paid" || (paidAmt > 0 && balDue <= 0));

  const statusText = isRet
    ? "Credited to Account Ledger"
    : summary.isZeroReplacement
      ? "Settled (1-for-1 Replacement)"
      : isPartial
        ? `Partial Paid ${formatInr(paidAmt)} · Due ${formatInr(balDue)}`
        : isPaid
          ? `Settled (Paid${slip?.paymentMode ? ` · ${slip.paymentMode}` : ""})`
          : "Credit Due (Pending Settlement)";

  const rawNet = isMixed ? summary.netTotal : (slip?.totalAmount ?? summary.netTotal ?? 0);
  const numericNet = Number(rawNet) || 0;
  const rawPrevDue = Number(previousDueParam ?? slip?.previousDue ?? slip?.previous_due ?? 0);
  const previousDue = Number.isFinite(rawPrevDue) && rawPrevDue > 0 ? Math.round(rawPrevDue * 100) / 100 : 0;
  const currentDueForCarry = isRet
    ? -Math.abs(numericNet)
    : isPaid
      ? 0
      : isPartial
        ? balDue
        : Math.max(0, numericNet);
  const totalPayableWithPrev =
    previousDue > 0
      ? Math.max(0, Math.round((previousDue + currentDueForCarry) * 100) / 100)
      : numericNet;

  const netLabel = previousDue > 0
    ? isRet
      ? "Updated Balance Due"
      : "Total Payable Due"
    : isRet
      ? "Net Credit"
      : summary.isZeroReplacement
        ? "Net Payable"
        : isMixed
          ? "Net Payable"
          : "Total Amount";
  const netDisplay = `${numericNet < 0 ? "-" : ""}${formatInr(numericNet)}`;
  const grandDisplay =
    previousDue > 0 ? formatInr(totalPayableWithPrev) : netDisplay;
  const wordsText = numberToIndianRupeesWords(
    Math.abs(previousDue > 0 ? totalPayableWithPrev : numericNet)
  );

  const cleanLogoUrl = logoUrl && !logoUrl.startsWith("/dummy-logo.svg") ? logoUrl : "";
  const cleanSigUrl = signatureUrl && !signatureUrl.startsWith("/default-signature.svg") ? signatureUrl : "";

  if (isThermal) {
    const pageRule = isNarrow ? "size: 57mm auto; margin: 2mm;" : "size: 80mm auto; margin: 3mm;";
    const widthCss = isNarrow ? "53mm" : "74mm";
    const baseFont = isNarrow ? "9.5px" : "11px";

    const itemsHtml = summary.allItems
      .map((it) => {
        const name = escapeHtml(capitalizeWords(it.name));
        const rate = formatInr(it.rate);
        const amt = `${it.isReturn ? "-" : ""}${formatInr(it.amount || it.qty * it.rate)}`;
        if (isNarrow) {
          return `
            <div class="t-item">
              <div class="t-item-name">${it.isReturn ? "[RET] " : ""}${name}</div>
              <div class="t-item-row">
                <span>${it.qty} × ${rate}</span>
                <strong>${amt}</strong>
              </div>
            </div>`;
        }
        return `
          <tr>
            <td class="col-name">${it.isReturn ? "[RET] " : ""}${name}</td>
            <td class="col-qty">${it.isReturn ? `-${it.qty}` : it.qty}</td>
            <td class="col-rate">${rate}</td>
            <td class="col-amt">${amt}</td>
          </tr>`;
      })
      .join("");

    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${invNo || "Dispatch Note"}</title>
  <style>
    @page { ${pageRule} }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto;
      padding: 2mm 0 4mm;
      width: ${widthCss};
      font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
      font-size: ${baseFont};
      line-height: 1.35;
      color: #000;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .biz { font-size: ${isNarrow ? "12px" : "14px"}; font-weight: 800; letter-spacing: 0.2px; }
    .sub { font-size: ${isNarrow ? "8.5px" : "9.5px"}; margin-top: 1px; }
    .title {
      margin: 5px 0 4px;
      padding: 2.5px 0;
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      font-size: ${isNarrow ? "9px" : "10px"};
      font-weight: 800;
      text-align: center;
      letter-spacing: 0.5px;
    }
    .meta { margin: 4px 0; font-size: ${isNarrow ? "8.5px" : "10px"}; }
    .meta-row { display: flex; justify-content: space-between; gap: 6px; }
    .hr { border-top: 1px dashed #000; margin: 5px 0; }
    .t-item { padding: 2px 0; border-bottom: 1px dotted #999; }
    .t-item-name { font-weight: 700; word-break: break-word; }
    .t-item-row { display: flex; justify-content: space-between; }
    table { width: 100%; border-collapse: collapse; margin: 3px 0; font-size: 10px; }
    th { border-bottom: 1px solid #000; padding: 2.5px 0; text-align: left; font-weight: 800; }
    td { padding: 2.5px 0; vertical-align: top; border-bottom: 1px dotted #bbb; }
    .col-name { width: 46%; word-break: break-word; padding-right: 3px; }
    .col-qty { width: 14%; text-align: center; }
    .col-rate { width: 18%; text-align: right; }
    .col-amt { width: 22%; text-align: right; font-weight: 700; }
    .tot-row { display: flex; justify-content: space-between; padding: 1.5px 0; font-size: ${isNarrow ? "9.5px" : "10.5px"}; }
    .tot-grand {
      display: flex;
      justify-content: space-between;
      margin-top: 3px;
      padding: 4px 0;
      border-top: 1px solid #000;
      border-bottom: 1px dashed #000;
      font-size: ${isNarrow ? "12px" : "13.5px"};
      font-weight: 900;
    }
    .foot { margin-top: 6px; text-align: center; font-size: ${isNarrow ? "8px" : "9px"}; }
  </style>
</head>
<body>
  <div class="center">
    <div class="biz">${escapeHtml(bizTitle)}</div>
    ${businessAddress ? `<div class="sub">${escapeHtml(businessAddress)}</div>` : ""}
    ${businessPhone ? `<div class="sub">Ph: ${escapeHtml(businessPhone)}</div>` : ""}
    ${businessGstin ? `<div class="sub">GSTIN: ${escapeHtml(businessGstin)}</div>` : ""}
  </div>

  <div class="title">${escapeHtml(title)}</div>

  <div class="meta">
    <div class="meta-row"><span>Dispatch: <strong>${invNo}</strong></span><span>${dateStr}</span></div>
    <div>To: <strong>${escapeHtml(custTitle)}</strong></div>
    ${custPhone ? `<div>Ph: ${escapeHtml(custPhone)}</div>` : ""}
  </div>

  <div class="hr"></div>

  ${
    isNarrow
      ? itemsHtml
      : `<table>
          <thead>
            <tr>
              <th class="col-name">Item</th>
              <th class="col-qty">Qty</th>
              <th class="col-rate">Rate</th>
              <th class="col-amt">Amt</th>
            </tr>
          </thead>
          <tbody>${itemsHtml}</tbody>
        </table>`
  }

  <div style="margin-top:4px;">
    ${
      isMixed
        ? `<div class="tot-row"><span>Gross Delivered (${summary.deliveredQty})</span><span>${formatInr(summary.grossDelivered)}</span></div>
           <div class="tot-row"><span>Less Returns (${summary.returnedQty})</span><span>-${formatInr(summary.returnDeduction)}</span></div>`
        : ""
    }
    ${
      previousDue > 0
        ? `<div class="tot-row"><span>${isRet ? "Return Credit" : "Current Bill"}</span><span>${netDisplay}</span></div>
           ${
             isPartial
               ? `<div class="tot-row"><span>Paid on Delivery</span><span>-${formatInr(paidAmt)}</span></div>`
               : ""
           }
           <div class="tot-row"><span>Prev. Unsettled Due</span><span>${formatInr(previousDue)}</span></div>`
        : ""
    }
    <div class="tot-grand">
      <span>${escapeHtml(netLabel)}</span>
      <span>${grandDisplay}</span>
    </div>
    ${
      isPartial && previousDue <= 0
        ? `<div class="tot-row" style="margin-top:3px;"><span>Paid on Delivery</span><span>${formatInr(paidAmt)}</span></div>
           <div class="tot-row bold"><span>Balance Due</span><span>${formatInr(balDue)}</span></div>`
        : `<div class="sub" style="margin-top:3px;"><strong>Status:</strong> ${escapeHtml(statusText)}</div>`
    }
    ${upiId ? `<div class="sub" style="margin-top:2px;"><strong>UPI:</strong> ${escapeHtml(upiId)}</div>` : ""}
    ${gpayNumber ? `<div class="sub" style="margin-top:1px;"><strong>GPay:</strong> ${escapeHtml(gpayNumber)}</div>` : ""}
    ${businessPhone ? `<div class="sub" style="margin-top:1px;"><strong>Ph:</strong> ${escapeHtml(businessPhone)}</div>` : ""}
  </div>

  <div class="foot">
    <div>Thank you for your business!</div>
  </div>
</body>
</html>`;
  }

  // Polished A5 / A4 Sheet Invoice & Delivery Challan Layout (matches PDF quality)
  const isA5 = paperSize === "A5";
  const pageSizeCss = isA5 ? "size: A5 portrait; margin: 10mm;" : "size: A4 portrait; margin: 12mm;";

  const sheetRows = summary.allItems
    .map((it, idx) => {
      const name = escapeHtml(capitalizeWords(it.name));
      const unit = it.unit ? ` <span class="unit">(${escapeHtml(it.unit)})</span>` : "";
      const retTag = it.isReturn ? ` <span class="ret-tag">RETURN</span>` : "";
      return `
        <tr class="${it.isReturn ? "ret-row" : idx % 2 === 1 ? "alt-row" : ""}">
          <td class="c-idx">${idx + 1}.</td>
          <td class="c-item">${name}${unit}${retTag}</td>
          <td class="c-qty">${it.isReturn ? `-${it.qty}` : it.qty}</td>
          <td class="c-rate">${formatInr(it.rate)}</td>
          <td class="c-amt">${it.isReturn ? "-" : ""}${formatInr(it.amount || it.qty * it.rate)}</td>
        </tr>`;
    })
    .join("");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${invNo || "Dispatch Note"}</title>
  <style>
    @page { ${pageSizeCss} }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #0F172A;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: ${isA5 ? "10.5px" : "12px"};
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      padding: ${isA5 ? "6px 4px" : "10px 6px"};
      min-height: ${isA5 ? "186mm" : "268mm"};
      display: flex;
      flex-direction: column;
    }
    .hdr {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: ${isA5 ? "12px" : "16px"};
    }
    .title {
      font-size: ${isA5 ? "19px" : "25px"};
      font-weight: 800;
      letter-spacing: 0.4px;
      margin: 0 0 6px;
      color: ${isRet ? "#B45309" : "#2563EB"};
      line-height: 1.1;
    }
    .meta-table { border-collapse: collapse; margin-top: 2px; }
    .meta-table td {
      padding: 1.5px 10px 1.5px 0;
      border: none;
      font-size: ${isA5 ? "10px" : "11.5px"};
    }
    .meta-lbl { color: #64748B; font-weight: 500; }
    .meta-val { color: #0F172A; font-weight: 700; }
    .logo-wrap { text-align: right; max-width: ${isA5 ? "90px" : "120px"}; }
    .logo-wrap img { max-height: ${isA5 ? "46px" : "60px"}; max-width: 100%; object-fit: contain; border-radius: 8px; }
    .parties {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: ${isA5 ? "10px" : "14px"};
      margin: ${isA5 ? "4px 0 14px" : "6px 0 20px"};
    }
    .card {
      background: #EFF6FF;
      border: 1px solid #DBEAFE;
      border-radius: 10px;
      padding: ${isA5 ? "10px 12px" : "12px 16px"};
      min-height: ${isA5 ? "64px" : "78px"};
    }
    .card-hdr { display: flex; align-items: baseline; gap: 6px; margin-bottom: 5px; }
    .card-lbl { font-size: ${isA5 ? "10.5px" : "12px"}; font-weight: 800; color: #2563EB; }
    .card-tag { font-size: ${isA5 ? "7.5px" : "8.5px"}; font-weight: 600; color: #64748B; text-transform: uppercase; letter-spacing: 0.4px; }
    .card-name { font-size: ${isA5 ? "11.5px" : "13px"}; font-weight: 800; color: #0F172A; margin-bottom: 2px; }
    .card-sub { font-size: ${isA5 ? "9.5px" : "10.5px"}; color: #475569; margin-top: 1px; word-break: break-word; }
    .items-table { width: 100%; border-collapse: collapse; margin-top: 4px; border-radius: 8px; overflow: hidden; }
    .items-table th {
      background: ${isRet ? "#B45309" : "#2563EB"};
      color: #fff;
      padding: ${isA5 ? "7px 10px" : "9px 12px"};
      font-size: ${isA5 ? "10px" : "11px"};
      font-weight: 700;
      text-align: left;
    }
    .items-table td {
      padding: ${isA5 ? "7px 10px" : "10px 12px"};
      border-bottom: 1px solid #E2E8F0;
      vertical-align: middle;
      font-size: ${isA5 ? "10.5px" : "11.5px"};
    }
    .alt-row td { background: #F8FAFC; }
    .ret-row td { background: #FFFBEB; color: #92400E; }
    .unit { color: #64748B; font-size: 0.92em; font-weight: 500; }
    .ret-tag { font-size: 8.5px; font-weight: 800; background: #FEF3C7; border: 1px solid #F59E0B; color: #92400E; padding: 1px 4px; border-radius: 4px; margin-left: 5px; }
    .c-idx { width: 6%; color: #64748B; }
    .c-item { width: 50%; font-weight: 600; color: #0F172A; }
    .c-qty { width: 12%; text-align: center; font-weight: 600; }
    .c-rate { width: 14%; text-align: right; color: #334155; }
    .c-amt { width: 18%; text-align: right; font-weight: 800; color: #0F172A; }
    .items-table th.c-qty { text-align: center; }
    .items-table th.c-rate, .items-table th.c-amt { text-align: right; }
    .summary-wrap {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-top: ${isA5 ? "16px" : "22px"};
      gap: 24px;
    }
    .words-box { flex: 1; font-size: ${isA5 ? "10px" : "11px"}; color: #334155; }
    .words-lbl { font-weight: 700; color: #0F172A; margin-bottom: 2px; }
    .words-val { text-transform: uppercase; letter-spacing: 0.2px; color: #475569; font-size: ${isA5 ? "9.5px" : "10.5px"}; }
    .status-pill {
      display: inline-block;
      margin-top: 10px;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: ${isA5 ? "9.5px" : "10.5px"};
      font-weight: 700;
      background: ${isRet ? "#FFFBEB" : isPaid ? "#ECFDF5" : "#FEF2F2"};
      color: ${isRet ? "#92400E" : isPaid ? "#047857" : "#B91C1C"};
      border: 1px solid ${isRet ? "#FDE68A" : isPaid ? "#A7F3D0" : "#FECACA"};
    }
    .totals { width: ${isA5 ? "50%" : "38%"}; min-width: 170px; }
    .t-row { display: flex; justify-content: space-between; padding: 3.5px 0; font-size: ${isA5 ? "10.5px" : "11.5px"}; color: #334155; }
    .t-grand {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      border-top: 1.5px solid #0F172A;
      border-bottom: 1.5px solid #0F172A;
      padding: 7px 0;
      margin-top: 5px;
      font-size: ${isA5 ? "13.5px" : "15.5px"};
      font-weight: 900;
      color: #0F172A;
    }
    .sig-section {
      margin-top: ${isA5 ? "26px" : "38px"};
      display: flex;
      justify-content: flex-end;
    }
    .sig-box { width: 175px; text-align: center; }
    .sig-img { max-height: ${isA5 ? "44px" : "56px"}; max-width: 150px; object-fit: contain; margin: 0 auto 4px; display: block; }
    .sig-space { height: ${isA5 ? "30px" : "40px"}; }
    .sig-line { border-top: 1px solid #94A3B8; padding-top: 4px; font-size: 9px; font-weight: 700; color: #64748B; letter-spacing: 0.7px; }
    .footer {
      margin-top: auto;
      padding-top: 14px;
      text-align: center;
      font-size: 9px;
      font-weight: 600;
      color: #94A3B8;
      letter-spacing: 0.2px;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div>
        <h1 class="title">${escapeHtml(title)}</h1>
        <table class="meta-table">
          <tr><td class="meta-lbl">Dispatch No #</td><td class="meta-val">${invNo}</td></tr>
          <tr><td class="meta-lbl">Dispatch Date</td><td class="meta-val">${dateStr}</td></tr>
        </table>
      </div>
      ${cleanLogoUrl ? `<div class="logo-wrap"><img src="${escapeHtml(cleanLogoUrl)}" alt="" /></div>` : `<div style="text-align:right;font-weight:800;font-size:${isA5 ? "13px" : "15px"};color:#0F172A;">${escapeHtml(bizTitle)}</div>`}
    </div>

    <div class="parties">
      <div class="card">
        <div class="card-hdr">
          <span class="card-lbl">Billed By</span>
          <span class="card-tag">Store / Merchant</span>
        </div>
        <div class="card-name">${escapeHtml(bizTitle)}</div>
        ${businessAddress ? `<div class="card-sub">${escapeHtml(businessAddress)}</div>` : ""}
        ${businessPhone ? `<div class="card-sub">Phone: ${escapeHtml(businessPhone)}</div>` : ""}
        ${businessGstin ? `<div class="card-sub">GSTIN: ${escapeHtml(businessGstin)}</div>` : ""}
      </div>
      <div class="card">
        <div class="card-hdr">
          <span class="card-lbl">Billed To</span>
          <span class="card-tag">Client / Recipient</span>
        </div>
        <div class="card-name">${escapeHtml(custTitle)}</div>
        ${custAddr ? `<div class="card-sub">${escapeHtml(custAddr)}</div>` : ""}
        ${custPhone ? `<div class="card-sub">Phone: ${escapeHtml(custPhone)}</div>` : ""}
      </div>
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th class="c-idx">#</th>
          <th class="c-item">Item</th>
          <th class="c-qty">Quantity</th>
          <th class="c-rate">Rate</th>
          <th class="c-amt">Amount</th>
        </tr>
      </thead>
      <tbody>${sheetRows}</tbody>
    </table>

    <div class="summary-wrap">
      <div class="words-box">
        <div class="words-lbl">Total (in words):</div>
        <div class="words-val">${escapeHtml(wordsText)}</div>
        <div class="status-pill">${escapeHtml(statusText)}</div>
        ${
          upiId || gpayNumber || businessPhone
            ? `<div style="margin-top:8px;padding:7px 10px;border-radius:8px;background:#EFF6FF;border:1px solid #DBEAFE;font-size:${isA5 ? "9.5px" : "10.5px"};color:#334155;line-height:1.5;">
                 <div style="font-weight:800;color:#2563EB;margin-bottom:2px;font-size:${isA5 ? "9px" : "10px"};">Payment Details</div>
                 ${upiId ? `<div><strong>UPI ID:</strong> ${escapeHtml(upiId)}</div>` : ""}
                 ${gpayNumber ? `<div><strong>GPay / UPI No:</strong> ${escapeHtml(gpayNumber)}</div>` : ""}
                 ${businessPhone ? `<div><strong>Store Phone:</strong> ${escapeHtml(businessPhone)}</div>` : ""}
               </div>`
            : ""
        }
      </div>
      <div class="totals">
        ${
          isMixed
            ? `<div class="t-row"><span>Gross Delivered (${summary.deliveredQty} pcs)</span><span>${formatInr(summary.grossDelivered)}</span></div>
               <div class="t-row" style="color:#B45309;"><span>Less Returns (${summary.returnedQty} pcs)</span><span>-${formatInr(summary.returnDeduction)}</span></div>`
            : `<div class="t-row"><span>${isRet ? "Return Credit" : "Current Bill"}</span><span>${netDisplay}</span></div>`
        }
        ${
          isPartial
            ? `<div class="t-row"><span>Paid on Delivery</span><span>-${formatInr(paidAmt)}</span></div>`
            : ""
        }
        ${
          previousDue > 0
            ? `<div class="t-row" style="font-weight:700;color:#B91C1C;"><span>Previous Unsettled Due</span><span>+${formatInr(previousDue)}</span></div>`
            : ""
        }
        <div class="t-grand">
          <span>${escapeHtml(netLabel)}</span>
          <span>${grandDisplay}</span>
        </div>
        ${
          isPartial && previousDue <= 0
            ? `<div class="t-row" style="margin-top:4px;font-weight:800;color:#B91C1C;"><span>Balance Due</span><span>${formatInr(balDue)}</span></div>`
            : ""
        }
      </div>
    </div>

    <div class="sig-section">
      <div class="sig-box">
        ${cleanSigUrl ? `<img class="sig-img" src="${escapeHtml(cleanSigUrl)}" alt="" />` : `<div class="sig-space"></div>`}
        <div class="sig-line">AUTHORISED SIGNATORY</div>
      </div>
    </div>

    <div class="footer">Powered by CounterCub • B2B Store Stock Inward &amp; Settlement Tracking</div>
  </div>
</body>
</html>`;
}

/**
 * Prints a B2B slip directly to any OS-connected printer (USB, Bluetooth, Wi-Fi, AirPrint, Laser/Inkjet)
 * using an isolated hidden iframe sized cleanly to the chosen paper format.
 */
export function printB2BSlip(params: PrintB2BSlipParams): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const html = buildB2BPrintSlipHtml(params);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      try {
        iframe.remove();
      } catch {}
    }, 1000);
  };

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    cleanup();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  };

  if (iframe.contentWindow) {
    iframe.contentWindow.onafterprint = cleanup;
  }
  setTimeout(triggerPrint, 180);
}
