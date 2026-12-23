"use client";

import { useState } from "react";
import { formatShortDate } from "@/lib/dates";

interface Props {
    days: string[];
    onOpen: (date: string) => void;
    onMarkOff: (dates: string[]) => void;
    limit?: number; // はじめに見せる日数。残りは「ほか○日」で開く
}

// 未入力の平日の一覧。タップで入力へ進む。「休みの日を選ぶ」にすると、いくつもまとめて休みにできる
export default function MissingDays({ days, onOpen, onMarkOff, limit = 6 }: Props) {
    const [picking, setPicking] = useState(false);
    const [picked, setPicked] = useState<string[]>([]);
    const [all, setAll] = useState(false);
    if (days.length === 0) return null;

    const chosen = picked.filter((d) => days.includes(d));
    const shown = all || picking ? days : days.slice(0, limit);
    const stop = () => {
        setPicking(false);
        setPicked([]);
    };

    return (
        <section>
            <div className="mb-1 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-amber-300">{picking ? "休みだった日をタップ" : `未入力の平日 ${days.length}日`}</h2>
                <button type="button" onClick={() => (picking ? stop() : setPicking(true))} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-sky-400">
                    {picking ? "やめる" : "休みの日を選ぶ"}
                </button>
            </div>
            <div className="flex flex-wrap gap-2">
                {shown.map((d) => {
                    const on = picking && chosen.includes(d);
                    return (
                        <button
                            key={d}
                            type="button"
                            aria-pressed={picking ? on : undefined}
                            onClick={() => (picking ? setPicked(on ? chosen.filter((x) => x !== d) : [...chosen, d]) : onOpen(d))}
                            className={`min-h-11 rounded-full border px-3.5 text-[15px] font-semibold ${on ? "border-sky-400 bg-sky-400 text-slate-900" : "border-slate-600 text-slate-100 active:bg-slate-700"}`}
                        >
                            {formatShortDate(d)}
                        </button>
                    );
                })}
                {shown.length < days.length && (
                    <button type="button" onClick={() => setAll(true)} className="min-h-11 px-2 text-sm font-semibold text-sky-400">
                        ほか{days.length - shown.length}日
                    </button>
                )}
            </div>
            {picking && (
                <button
                    type="button"
                    disabled={chosen.length === 0}
                    onClick={() => {
                        onMarkOff(chosen);
                        stop();
                    }}
                    className="mt-3 min-h-12 w-full rounded-2xl bg-sky-400 font-extrabold text-slate-900 active:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-300"
                >
                    {chosen.length === 0 ? "日を選んでください" : `${chosen.length}日を休みにする`}
                </button>
            )}
        </section>
    );
}
