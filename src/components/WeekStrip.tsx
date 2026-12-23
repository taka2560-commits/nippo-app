"use client";

import { useState } from "react";
import CalendarPicker from "./CalendarPicker";
import { formatShortDate, getMissingWeekdays, parseDate, todayStr, weekWindow } from "@/lib/dates";

interface Props {
    date: string;
    onChange: (date: string) => void;
    reportDates: string[];
    offDays: string[];
}

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];

// 画面の上に置く日付の選択。ふだんは7日分だけを見せ、ほかの日は月のカレンダーを開いて選ぶ
export default function WeekStrip({ date, onChange, reportDates, offDays }: Props) {
    const [open, setOpen] = useState(false);
    const days = weekWindow(date, todayStr());
    const missing = getMissingWeekdays(days[0], days[6], reportDates, offDays);
    const [y, m] = date.split("-").map(Number);

    const pick = (d: string) => {
        setOpen(false);
        onChange(d);
    };

    return (
        <header className="sticky top-0 z-10 border-b border-slate-700/60 bg-slate-900/95 backdrop-blur-xl">
            <div className="mx-auto max-w-lg px-3 pb-2">
                <div className="flex items-center justify-between pl-1">
                    <span className="text-sm font-semibold text-slate-300">{y}年{m}月</span>
                    <button
                        type="button"
                        onClick={() => setOpen(!open)}
                        aria-expanded={open}
                        className="min-h-11 px-2 text-sm font-semibold text-sky-400"
                    >
                        {open ? "カレンダーを閉じる" : "カレンダー"}
                    </button>
                </div>
                {open ? (
                    <CalendarPicker value={date} onChange={pick} submittedDates={reportDates} offDays={offDays} />
                ) : (
                    <div className="grid grid-cols-7 gap-1">
                        {days.map((d) => {
                            const state = reportDates.includes(d) ? "saved" : offDays.includes(d) ? "off" : missing.includes(d) ? "missing" : "";
                            const selected = d === date;
                            return (
                                <button
                                    key={d}
                                    type="button"
                                    onClick={() => pick(d)}
                                    aria-pressed={selected}
                                    aria-label={`${formatShortDate(d)}${state === "saved" ? " 入力済み" : state === "off" ? " 休み" : state === "missing" ? " 未入力" : ""}`}
                                    className={`flex h-15 flex-col items-center rounded-xl pt-1.5 text-[13px] leading-tight ${selected ? "bg-sky-600 text-white" : "text-slate-300 active:bg-slate-800"}`}
                                >
                                    {WEEK[parseDate(d).getDay()]}
                                    <b className={`text-lg leading-tight ${selected || state !== "off" ? "text-white" : "text-slate-400"}`}>{parseDate(d).getDate()}</b>
                                    {state === "off" ? (
                                        <span className="text-[10px] font-bold leading-none">休</span>
                                    ) : (
                                        <span className={`mt-0.5 h-1 w-3.5 rounded-full ${state === "saved" ? "bg-teal-300" : state === "missing" ? "bg-amber-400" : ""}`} />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        </header>
    );
}
