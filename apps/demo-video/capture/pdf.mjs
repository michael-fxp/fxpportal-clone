import crypto from "node:crypto";

/** The sha256 of a PDF without the parts jsPDF changes on every export (creation date, /ID), so two exports of the same CV hash the same. */
export const pdfContentDigest = bytes => crypto.createHash("sha256").update(Buffer.from(bytes).toString("latin1").replace(/D:\d{14}[^)]*/g, "").replace(/\/ID\s*\[[^\]]*\]/g, "")).digest("hex");
