import { Suspense } from "react";
import ReportForm from "@/components/ReportForm";

export default function Home() {
  return (
    // ?date= を読むため、ブラウザで表示するまでは空の画面にしておく
    <Suspense fallback={<div className="min-h-screen bg-slate-950" />}>
      <ReportForm />
    </Suspense>
  );
}
