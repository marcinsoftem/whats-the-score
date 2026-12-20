"use client"

import AuthGuard from "@/components/auth/AuthGuard";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { useState, useEffect } from "react";
import pkg from "@/../package.json";

import { PwaInstallationSteps } from "@/components/pwa/PwaInstallationSteps";
import { getAuthorProfile } from "@/lib/actions/players";
import { APP_CONFIG } from "@/lib/config";

export default function AboutSettingsPage() {
  return (
    <AuthGuard>
      <AboutSettingsContent />
    </AuthGuard>
  );
}

function AboutSettingsContent() {
  const { t } = useLanguage();
  const [authorProfile, setAuthorProfile] = useState<{ nickname: string; avatarUrl: string | null } | null>(null);
  // Wersja z tagu gita, wkompilowana przy budowaniu obrazu (deploy.sh); lokalnie — z package.json.
  const version = process.env.NEXT_PUBLIC_APP_VERSION || pkg.version;
  const author = APP_CONFIG.author;

  useEffect(() => {
    getAuthorProfile()
      .then((data) => setAuthorProfile(data ?? { nickname: author.nickname, avatarUrl: null }))
      .catch(() => setAuthorProfile({ nickname: author.nickname, avatarUrl: null }));
  }, [author.nickname]);

  return (
    <div className="flex flex-col gap-8 pb-32">
      <header className="flex items-center gap-4 animate-in fade-in duration-500">
        <Link 
          href="/settings"
          className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center active:scale-90 transition-transform text-foreground"
        >
          <ChevronLeft className="w-6 h-6" />
        </Link>
        <h1 className="text-2xl flex-1 font-bold tracking-tight uppercase italic text-primary">
          {t.settings.about}
        </h1>
      </header>

      <div className="flex flex-col gap-6">
        <div className="card p-6 bg-accent/10 border-white/5 flex flex-col gap-4 animate-in slide-in-from-bottom-4 duration-500 delay-50">
          <p className="text-sm text-muted leading-relaxed font-medium whitespace-pre-line">
            {t.settings.aboutDesc}
          </p>
        </div>

        <div className="flex flex-col gap-3">
          {/* Author Section */}
          <h2 className="text-sm font-black uppercase tracking-widest italic text-muted px-1">
            {t.settings.author}
          </h2>
          <div className="card p-6 bg-primary/5 border-primary/10 flex items-center gap-4 text-left">
            <div className="w-16 h-16 rounded-full bg-accent/20 border-2 border-white/5 flex items-center justify-center relative overflow-hidden shrink-0">
              {authorProfile ? (
                <img 
                  src={authorProfile.avatarUrl || APP_CONFIG.avatars.generateUrl(author.email)} 
                  alt={authorProfile.nickname} 
                  className="w-full h-full object-cover animate-in fade-in" 
                />
              ) : (
                <div className="w-full h-full animate-pulse bg-white/5" />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-bold text-foreground">{authorProfile?.nickname || author.nickname}</p>
              <a 
                href={`mailto:${author.email}`}
                className="text-sm text-muted/60 hover:text-primary transition-all"
              >
                {author.email}
              </a>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {/* PWA Section */}
          <h2 className="text-sm font-black uppercase tracking-widest italic text-muted px-1">
            {t.settings.installPwa}
          </h2>
          <div className="card p-6 bg-primary/5 border-primary/10">
            <PwaInstallationSteps />
          </div>
        </div>

        <footer className="flex flex-col items-center gap-2 opacity-50 text-center">
          <div className="flex items-center gap-2">
            <span className="text-xs font-black uppercase tracking-[0.2em] italic text-muted">
              {t.settings.version}
            </span>
            <span className="text-xs font-black text-primary italic">
              {version}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
