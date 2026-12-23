"use client";

import { useEffect } from "react";

interface Props {
    title: string;
    onClose: () => void;
    children: React.ReactNode;
    footer?: React.ReactNode;
}

// 画面の下から出る選択用のシート。外側のタップ・ESC・「閉じる」で閉じる
export default function BottomSheet({ title, onClose, children, footer }: Props) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        // 後ろの画面が一緒に動かないようにする
        const before = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            window.removeEventListener("keydown", onKey);
            document.body.style.overflow = before;
        };
    }, [onClose]);

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onClick={(e) => e.stopPropagation()}
                className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl bg-slate-900"
            >
                <div className="flex items-center justify-between px-4 pt-3">
                    <h2 className="text-lg font-extrabold text-white">{title}</h2>
                    <button type="button" onClick={onClose} className="min-h-11 px-2 text-[15px] font-semibold text-sky-400">
                        閉じる
                    </button>
                </div>
                <div className="space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 pt-2">{children}</div>
                <div
                    className={footer ? "border-t border-slate-700 px-4 pt-2.5" : ""}
                    style={{ paddingBottom: footer ? "calc(0.75rem + env(safe-area-inset-bottom))" : "env(safe-area-inset-bottom)" }}
                >
                    {footer}
                </div>
            </div>
        </div>
    );
}
