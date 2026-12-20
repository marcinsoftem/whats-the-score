"use client"

import type { ReactNode } from "react";
import { AppWindow, Check, CheckCircle2, Download, Monitor, MoreHorizontal, MoreVertical, PlusSquare, ScreenShare, Share } from "lucide-react";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { usePwaInstall } from "@/lib/pwa/usePwaInstall";

type Tone = "primary" | "secondary";

const toneClasses: Record<Tone, { box: string; icon: string; label: string }> = {
  primary: { box: "bg-primary/10 border-primary/20", icon: "text-primary", label: "text-primary" },
  secondary: { box: "bg-secondary/10 border-secondary/20", icon: "text-secondary", label: "text-secondary" },
};

type Step = { icon: ReactNode; text: string };

function StepGroup({ title, tone, steps, note }: { title?: string; tone: Tone; steps: Step[]; note?: string }) {
  const c = toneClasses[tone];
  return (
    <div className="flex flex-col gap-3">
      {title && <span className={`text-xs font-black uppercase tracking-widest italic ${c.label}`}>{title}</span>}
      <div className="flex flex-col gap-2 px-1">
        {steps.map((step, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${c.box} ${c.icon}`}>
              {step.icon}
            </div>
            <span className="text-sm font-bold text-foreground">{step.text}</span>
          </div>
        ))}
      </div>
      {note && <p className="text-xs text-muted/70 leading-relaxed px-1">{note}</p>}
    </div>
  );
}

const Divider = () => <div className="w-full h-px bg-white/5" />;

/**
 * Instrukcja instalacji dopasowana do urządzenia: przycisk instalacji (gdy przeglądarka na to pozwala), kroki dla
 * iOS lub Androida, a na komputerze i innych platformach — uniwersalny opis. Gdy aplikacja jest zainstalowana,
 * pokazuje tylko informację o tym.
 */
export function PwaInstallationSteps({ onInstalled }: { onInstalled?: () => void }) {
  const { t } = useLanguage();
  const p = t.settings.pwa;
  const pwa = usePwaInstall();

  if (!pwa.ready) return null;

  if (pwa.installed) {
    return (
      <div className="flex items-center gap-3">
        <CheckCircle2 className="w-6 h-6 text-primary shrink-0" />
        <p className="text-sm font-bold text-foreground leading-snug">
          {pwa.standalone ? p.standalone : p.installed}
        </p>
      </div>
    );
  }

  const icon = (Icon: typeof Share) => <Icon className="w-4 h-4" />;
  // iOS 26: ••• obok paska adresu → Udostępnij → Do ekranu początkowego → Dodaj (przełącznik „Otwórz jako
  // aplikację” jest domyślnie włączony). Starsze Safari: Udostępnij na dolnym pasku.
  const iosSafari: Step[] = [
    { icon: icon(MoreHorizontal), text: p.more },
    { icon: icon(Share), text: p.share },
    { icon: icon(PlusSquare), text: p.addToHome },
    { icon: icon(AppWindow), text: p.confirmWebApp },
  ];
  const iosSafariLegacy: Step[] = [
    { icon: icon(Share), text: p.shareToolbar },
    { icon: icon(PlusSquare), text: p.addToHome },
    { icon: icon(Check), text: p.confirm },
  ];
  const iosOther: Step[] = [
    { icon: icon(Share), text: p.shareAddressBar },
    { icon: icon(PlusSquare), text: p.addToHome },
    { icon: icon(Check), text: p.confirm },
  ];
  const android: Step[] = [
    { icon: icon(MoreVertical), text: p.androidMenu },
    { icon: icon(ScreenShare), text: p.androidInstall },
  ];
  const desktop: Step[] = [
    { icon: icon(Download), text: p.desktopChromium },
    { icon: icon(Monitor), text: p.desktopSafari },
  ];

  let steps: ReactNode;
  if (pwa.canInstall) {
    steps = (
      <button
        onClick={async () => {
          if (await pwa.install()) onInstalled?.();
        }}
        className="btn-primary w-full h-[52px] flex items-center justify-center gap-2 text-base"
      >
        <Download className="w-5 h-5" />
        {p.installButton}
      </button>
    );
  } else if (pwa.platform === "ios") {
    steps = <StepGroup tone="primary" steps={pwa.legacySafari ? iosSafariLegacy : iosSafari} />;
  } else if (pwa.platform === "ios-other") {
    steps = <StepGroup tone="primary" steps={iosOther} note={p.openInSafari} />;
  } else if (pwa.platform === "android") {
    steps = <StepGroup tone="secondary" steps={android} />;
  } else {
    steps = (
      <div className="space-y-4">
        <p className="text-sm text-muted/80 leading-relaxed font-medium">{p.universalIntro}</p>
        <StepGroup title="iPhone / iPad · Safari" tone="primary" steps={iosSafari} />
        <Divider />
        <StepGroup title="Android · Chrome" tone="secondary" steps={android} />
        <Divider />
        <StepGroup title={p.desktop} tone="primary" steps={desktop} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted/80 leading-relaxed font-medium">{t.settings.pwaDesc}</p>
      {steps}
    </div>
  );
}
