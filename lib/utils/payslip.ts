import jsPDF from "jspdf";
import { formatCafeName } from "./bakerUtils";

export type PayslipEntry = {
    entry_date: string;
    reason: string;
    amount_cents: number;
    kind?: 'deduction' | 'addition' | 'info' | null;
};

export type PayslipData = {
    userEmail: string;
    monthLabel: string;
    baseSalary: number; // in cents
    totalDeductions: number; // in cents
    totalAdditions: number; // in cents
    netPay: number; // in cents
    entries: PayslipEntry[];
    logoUrl?: string;
    leaveDays?: number;
    businessName?: string;
};

export async function generatePayslipPdf(data: PayslipData) {
    const doc = new jsPDF();
    const {
        userEmail,
        monthLabel,
        baseSalary,
        totalDeductions,
        totalAdditions,
        netPay,
        entries,
        logoUrl = "",
        businessName = "CounterCub",
    } = data;

    const cleanLogoUrl =
        logoUrl &&
        !logoUrl.startsWith("/dummy-logo.svg") &&
        !logoUrl.startsWith("/logo_payslip")
            ? logoUrl
            : "";

    // Load Custom Tenant Logo Only (never inject another brand's logo)
    if (cleanLogoUrl) {
        try {
            const logoImg = new Image();
            logoImg.crossOrigin = "anonymous";
            logoImg.src = cleanLogoUrl;
            await new Promise((resolve, reject) => {
                logoImg.onload = resolve;
                logoImg.onerror = reject;
            });

            if (logoImg.width > 0 && logoImg.height > 0) {
                const canvas = document.createElement("canvas");
                canvas.width = logoImg.naturalWidth || logoImg.width;
                canvas.height = logoImg.naturalHeight || logoImg.height;
                const ctx = canvas.getContext("2d");
                if (ctx) {
                    ctx.drawImage(logoImg, 0, 0);
                    const pngDataUrl = canvas.toDataURL("image/png");
                    const maxW = 28;
                    const maxH = 20;
                    const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
                    const drawW = canvas.width * ratio;
                    const drawH = canvas.height * ratio;
                    doc.addImage(pngDataUrl, "PNG", 200 - drawW, 10, drawW, drawH);
                }
            }
        } catch (e) {
            console.warn("Custom logo failed to load for payslip PDF", e);
        }
    }

    doc.setFontSize(22);
    doc.setFont("helvetica", "bold");
    doc.text(formatCafeName(businessName || "CounterCub"), 10, 20);

    doc.setFontSize(14);
    doc.setFont("helvetica", "normal");
    doc.text(`Payslip - ${monthLabel}`, 10, 28);

    // Line
    doc.setDrawColor(200);
    doc.line(10, 35, 200, 35);

    // Employee Info
    const rawName = userEmail.split('@')[0];
    const empName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    doc.setFontSize(10);
    doc.text(`Employee: ${empName}`, 10, 45);
    doc.text(`Pay Period: ${monthLabel}`, 10, 50);
    doc.text(`Generated: ${new Date().toLocaleDateString()}`, 10, 55);
    if (data.leaveDays !== undefined) {
        doc.text(`Total Leaves: ${data.leaveDays}`, 150, 45);
    }

    // Summary Box
    const summaryY = 65;
    doc.setFillColor(245, 247, 250);
    doc.rect(10, summaryY, 190, 25, 'F');

    doc.setFontSize(10);
    doc.text("Base Salary", 20, summaryY + 8);
    doc.text("Additions", 70, summaryY + 8);
    doc.text("Deductions", 120, summaryY + 8);
    doc.text("Net Pay", 170, summaryY + 8);

    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text(`Rs ${(baseSalary / 100).toFixed(2)}`, 20, summaryY + 18);

    doc.setTextColor(22, 163, 74);
    doc.text(`Rs ${(totalAdditions / 100).toFixed(2)}`, 70, summaryY + 18);

    doc.setTextColor(220, 38, 38);
    doc.text(`Rs ${(totalDeductions / 100).toFixed(2)}`, 120, summaryY + 18);

    doc.setTextColor(0, 0, 0);
    doc.text(`Rs ${(netPay / 100).toFixed(2)}`, 170, summaryY + 18);

    // Entries Table
    let y = summaryY + 35;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text("Salary Details", 10, y);
    y += 5;

    // Table Header
    doc.setFillColor(240, 240, 240);
    doc.rect(10, y, 190, 8, 'F');
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text("Date", 15, y + 5);
    doc.text("Description", 50, y + 5);
    doc.text("Type", 130, y + 5);
    doc.text("Amount", 180, y + 5, { align: 'right' });
    y += 14;

    // Rows
    doc.setFont("helvetica", "normal");
    entries.forEach((e) => {
        const descLines: string[] = doc.splitTextToSize(e.reason, 75);
        const lineH = 4;
        if (y + (descLines.length - 1) * lineH > 280) { doc.addPage(); y = 20; }

        let isNegative = false;
        let isInfo = false;

        if (e.kind === 'deduction') isNegative = true;
        else if (e.kind === 'addition') isNegative = false;
        else if (e.kind === 'info') isInfo = true;
        else {
            const r = e.reason.toLowerCase();
            if (r.includes('deduction') || r.includes('advance') || r.includes('leave') || r.includes('late') || r.includes('half day')) {
                isNegative = true;
            }
        }

        doc.setTextColor(0, 0, 0);
        doc.text(e.entry_date, 15, y);
        doc.text(descLines, 50, y, { lineHeightFactor: 1.25 });

        if (isInfo) {
            doc.setTextColor(100, 116, 139);
            doc.text("Week Off", 130, y);
            doc.text("-", 180, y, { align: 'right' });
        } else if (isNegative) {
            doc.setTextColor(220, 38, 38);
            doc.text("Deduction", 130, y);
            doc.text(`- Rs ${(e.amount_cents / 100).toFixed(2)}`, 180, y, { align: 'right' });
        } else {
            doc.setTextColor(22, 163, 74);
            doc.text("Addition", 130, y);
            doc.text(`+ Rs ${(e.amount_cents / 100).toFixed(2)}`, 180, y, { align: 'right' });
        }

        y += 7 + (descLines.length - 1) * lineH;
        doc.setDrawColor(240);
        doc.line(10, y - 4, 200, y - 4);
    });

    if (entries.length === 0) {
        doc.setTextColor(150);
        doc.text("No salary entries found for this period.", 15, y);
    }

    // Footer
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text("Generated by CounterCub System", 105, 290, { align: 'center' });

    const fileName = `Payslip_${monthLabel.replace(' ', '_')}_${empName}.pdf`;
    doc.save(fileName);
    const blob = doc.output('blob');
    return { doc, fileName, blob };
}
