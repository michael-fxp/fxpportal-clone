"use client";
import { CvPdfViewer } from "./cv-pdf-modal";

/** The confirmed partner copy on the partner page (plan 0113): no copy link, no Download, no retry. */
export function CvPartnerViewer({ src }: { src: string }) {
  return <CvPdfViewer src={src} title="Player CV" errorTitle="CV not available" errorText="This CV cannot be shown right now." retry={false} />;
}
