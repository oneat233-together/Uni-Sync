/**
 * Client-side PDF generation for UniSync.
 * Uses jsPDF (dynamically imported so it doesn't bloat the bundle).
 *
 * Install: npm install jspdf jspdf-autotable
 * Falls back to printing the page if jsPDF is not installed.
 */

export interface ReceiptData {
  reference: string;
  studentName: string;
  studentId: string;
  groupCode: string;
  contributionTitle: string;
  amount: number;
  platformFee: number;
  status: string;
  timestamp: string;
}

export interface AuditRow {
  action: string;
  actorId: string;
  hash: string;
  previousHash: string;
  createdAt: string;
}

/** Download a UNI-SLIP payment receipt PDF. */
export async function downloadReceipt(data: ReceiptData): Promise<void> {
  try {
    const { jsPDF } = await import("jspdf" as string) as { jsPDF: typeof import("jspdf").jsPDF };
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });

    // Header gradient simulation via rect
    doc.setFillColor(24, 20, 51);
    doc.rect(0, 0, 148, 210, "F");

    // Title
    doc.setTextColor(0, 242, 254);
    doc.setFontSize(20);
    doc.setFont("helvetica", "bold");
    doc.text("UniSync", 14, 20);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    doc.text("Digital Payment Receipt", 14, 30);

    doc.setTextColor(167, 162, 189);
    doc.setFontSize(9);
    doc.text("UNI-SLIP — Accra Technical University", 14, 38);

    // Divider
    doc.setDrawColor(0, 242, 254);
    doc.setLineWidth(0.3);
    doc.line(14, 42, 134, 42);

    // Receipt fields
    const rows: [string, string][] = [
      ["Receipt No.", data.reference],
      ["Student", data.studentName],
      ["Student ID", data.studentId],
      ["Group Code", data.groupCode],
      ["Contribution", data.contributionTitle],
      ["Amount Paid", `GHS ${data.amount.toFixed(2)}`],
      ["Platform Fee", `GHS ${data.platformFee.toFixed(2)}`],
      ["Total Charged", `GHS ${(data.amount + data.platformFee).toFixed(2)}`],
      ["Status", data.status.toUpperCase()],
      ["Timestamp", data.timestamp],
    ];

    let y = 52;
    for (const [key, val] of rows) {
      doc.setTextColor(167, 162, 189);
      doc.setFontSize(8);
      doc.text(key, 14, y);
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.text(val, 90, y);
      doc.setFont("helvetica", "normal");
      y += 11;
    }

    // Footer
    doc.setDrawColor(0, 242, 254);
    doc.line(14, y + 4, 134, y + 4);
    doc.setTextColor(167, 162, 189);
    doc.setFontSize(7);
    doc.text("This receipt is digitally generated and valid without a signature.", 14, y + 11);
    doc.text("Powered by UniSync · unisync.app", 14, y + 17);

    doc.save(`${data.reference}.pdf`);
  } catch {
    // jsPDF not installed — trigger browser print dialog
    window.print();
  }
}

/** Download a Contribution & Audit Report PDF for supervisors. */
export async function downloadAuditReport(params: {
  groupName: string;
  groupCode: string;
  program: string;
  members: string[];
  activities: AuditRow[];
}): Promise<void> {
  try {
    const { jsPDF } = await import("jspdf" as string) as { jsPDF: typeof import("jspdf").jsPDF };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { autoTable } = await import("jspdf-autotable" as string) as any;

    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

    doc.setFillColor(24, 20, 51);
    doc.rect(0, 0, 297, 210, "F");

    doc.setTextColor(0, 242, 254);
    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.text("UniSync — Contribution & Audit Report", 14, 18);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.text(`Group: ${params.groupName}  |  Code: ${params.groupCode}  |  Program: ${params.program}`, 14, 27);
    doc.setTextColor(167, 162, 189);
    doc.setFontSize(8);
    doc.text(`Members: ${params.members.join(", ")}`, 14, 34);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 40);

    autoTable(doc, {
      startY: 46,
      head: [["Action", "Actor", "SHA-256 Hash", "Previous Hash", "Timestamp"]],
      body: params.activities.map((a) => [
        a.action,
        a.actorId.slice(0, 8) + "…",
        a.hash.slice(0, 16) + "…",
        a.previousHash === "GENESIS" ? "GENESIS" : a.previousHash.slice(0, 16) + "…",
        new Date(a.createdAt).toLocaleString(),
      ]),
      theme: "grid",
      headStyles: { fillColor: [112, 0, 255], textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fillColor: [30, 24, 60], textColor: [248, 247, 255], fontSize: 7 },
      alternateRowStyles: { fillColor: [40, 34, 74] },
    });

    doc.save(`audit-report-${params.groupCode}-${Date.now()}.pdf`);
  } catch {
    window.print();
  }
}
