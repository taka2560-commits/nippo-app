"use client";

import { useState } from "react";
import { formatShortDate } from "@/lib/dates";
import { siteDisplayName } from "@/lib/monthly-sheet";
import { applyRowOvertime, findRowOvertime } from "@/lib/row-overtime";
import { getReportByDate, restoreDays, saveReport, snapshotDays, type DaysSnapshot, type StoredReport } from "@/lib/storage";

// 以前の「作業ごとの早出残業」に入れたまま、月報に出ていない時間を、1日ずつ確認して移す
export default function RowOvertimeCheck({ reports }: { reports: StoredReport[] }) {
    const [undo, setUndo] = useState<{ text: string; days: DaysSnapshot } | null>(null);
    const items = findRowOvertime(reports);
    if (items.length === 0 && !undo) return null;

    const apply = (date: string, target: "late" | "early" | "ignore") => {
        const report = getReportByDate(date);
        if (!report) return;
        const days = snapshotDays([date]);
        saveReport(applyRowOvertime(report, target));
        const how = target === "late" ? "残業に入れました" : target === "early" ? "早出に入れました" : "載せないことにしました";
        setUndo({ text: `${formatShortDate(date)}：${how}`, days });
    };

    return (
        <section className="mb-4 rounded-2xl border border-amber-400/60 p-3.5">
            {items.length > 0 ? (
                <>
                    <h2 className="text-[15px] font-bold text-amber-100">月報に出ていない残業が{items.length}日あります</h2>
                    <p className="mt-1 text-sm leading-relaxed text-slate-300">
                        以前の入力画面の「作業1」の枠に入れた時間です。月報に載せるかどうかを、1日ずつ選んでください。
                    </p>
                </>
            ) : (
                <h2 className="text-[15px] font-bold text-white">残業の確認が終わりました</h2>
            )}
            {undo && (
                <div role="status" className="mt-2 flex items-center justify-between gap-2 text-sm text-slate-200">
                    {undo.text}
                    <button
                        type="button"
                        onClick={() => {
                            restoreDays(undo.days);
                            setUndo(null);
                        }}
                        className="min-h-11 shrink-0 px-2 font-semibold text-sky-400"
                    >
                        元に戻す
                    </button>
                </div>
            )}
            <ul>
                {items.map((x) => (
                    <li key={x.date} className="border-t border-slate-700 py-3 first:mt-2 last:pb-0">
                        <p className="text-[15px] text-slate-100">
                            <b className="text-white">{formatShortDate(x.date)}</b>　{siteDisplayName(x.workSite)}
                            <span className="block text-sm text-slate-300">
                                作業の枠に {x.hours}時間{x.reported > 0 && `（早出・残業の欄には ${x.reported}時間）`}
                            </span>
                        </p>
                        <div className="mt-2 grid grid-cols-3 gap-2">
                            {([["late", x.reported > 0 ? "残業に足す" : "残業にする"], ["early", x.reported > 0 ? "早出に足す" : "早出にする"], ["ignore", "載せない"]] as const).map(([target, text]) => (
                                <button
                                    key={target}
                                    type="button"
                                    onClick={() => apply(x.date, target)}
                                    className="min-h-11 rounded-xl border border-slate-600 px-1 text-sm font-semibold text-slate-100 active:bg-slate-700"
                                >
                                    {text}
                                </button>
                            ))}
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
