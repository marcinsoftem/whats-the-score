"use client"

import { useState, useEffect, Suspense } from "react";
import { ChevronLeft, UserPlus, Loader2, RefreshCcw, Save, Copy, Check, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "@/lib/auth/SessionContext";
import { getProfile, createVirtualPlayer, updateVirtualPlayer } from "@/lib/actions/players";
import AuthGuard from "@/components/auth/AuthGuard";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { Preloader } from "@/components/ui/Preloader";
import { APP_CONFIG } from "@/lib/config";

function AddPlayerContent() {
  const { t } = useLanguage();
  const [nickname, setNickname] = useState("");
  const [avatarSeed, setAvatarSeed] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useSession();
  const editId = searchParams.get('id');
  const from = searchParams.get('from');
  const backUrl = from === 'players' ? '/players' : '/';

  useEffect(() => {
    if (user) {
      setCurrentUser({ id: user.id, nickname: user.nickname, type: 'real' });
    }
    setMounted(true);
    // If not editing, generate a random seed immediately
    if (!editId) {
      setAvatarSeed(crypto.randomUUID());
    }
  }, [editId, user?.id]);

  useEffect(() => {
    if (!mounted || !currentUser) return;
    
    async function loadPlayer() {
      if (editId) {
        const player = await getProfile(editId).catch(() => null);

        if (!player) {
          console.error('Error fetching player:', editId);
          router.push("/players");
          return;
        }
        
        // Ownership check
        const isOwner = player.owner_id === currentUser.id;

        if (player && player.type === 'virtual' && isOwner) {
          setNickname(player.nickname);
          // Extract seed from URL if possible
          if (player.avatar_url) {
            try {
              const url = new URL(player.avatar_url);
              const seed = url.searchParams.get('seed');
              if (seed) setAvatarSeed(seed);
            } catch (e) {
              // Fallback: if not a URL or search param not found
              setAvatarSeed(player.nickname);
            }
          }
          setIsEdit(true);
        } else if (player) {
          router.push("/players");
        }
      }
    }

    loadPlayer();
  }, [editId, mounted, currentUser]);

  if (!mounted) return null;

  const generateRandomAvatar = () => {
    setAvatarSeed(crypto.randomUUID());
  };

  const handleAddPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = nickname.trim();
    if (!cleanNick) return;
    if (cleanNick.length > 10) {
      setError(t.players.nicknameCharLimit);
      return;
    }

    setLoading(true);
    setError(null);

    if (!currentUser) {
      setError(t.players.waitingForUserData);
      setLoading(false);
      return;
    }
    async function savePlayer() {
      const avatarUrl = APP_CONFIG.avatars.generateUrl(avatarSeed);

      const result = isEdit && editId
        ? await updateVirtualPlayer(editId, cleanNick, avatarUrl)
        : await createVirtualPlayer(cleanNick, avatarUrl); // also adds the player to favorites

      if (!result.ok) {
        setError(result.error === 'exists' ? t.players.alreadyExists : t.players.saveError);
        setLoading(false);
        return;
      }

      setLoading(false);
      router.push(backUrl);
    }

    savePlayer().catch(err => {
      console.error('Database error saving player:', err);
      setError(err?.message || t.players.saveError);
      setLoading(false);
    });
  };

  const handleCopyInvite = () => {
    const baseUrl = window.location.origin;
    const inviteUrl = `${baseUrl}/register?invite_id=${editId}&nickname=${encodeURIComponent(nickname)}&seed=${avatarSeed}`;
    navigator.clipboard.writeText(inviteUrl);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  return (
    <div className="flex flex-col gap-8 pb-20 max-w-md mx-auto">
      <header className="flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <Link 
            href={backUrl}
            className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center active:scale-90 transition-transform text-foreground"
          >
            <ChevronLeft className="w-6 h-6" />
          </Link>
          <h1 className="text-2xl flex-1 font-bold tracking-tight uppercase italic text-primary">
            {isEdit ? t.players.editPlayerTitle : t.players.createVirtualTitle}
          </h1>
        </div>
        
        <div className="flex flex-col items-center gap-4">
          <button 
            type="button"
            onClick={generateRandomAvatar}
            className="group relative"
          >
            <div className="w-28 h-28 rounded-full bg-accent/20 border-2 border-white/5 mx-auto flex items-center justify-center relative overflow-hidden ring-4 ring-primary/10 transition-all duration-300 group-hover:ring-primary/30 group-active:scale-95">
              {avatarSeed ? (
                <img 
                  src={APP_CONFIG.avatars.generateUrl(avatarSeed)} 
                  alt="Avatar preview" 
                  className="w-full h-full object-cover animate-in fade-in zoom-in duration-300" 
                />
              ) : (
                <div className="w-full h-full bg-white/5 animate-pulse" />
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <RefreshCcw className="w-8 h-8 text-white animate-spin" />
              </div>
            </div>
            
          </button>
          
          <div className="text-center">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">{t.players.clickToRandomize}</p>
          </div>
        </div>
      </header>

      <form onSubmit={handleAddPlayer} className="flex flex-col gap-6 px-1 animate-in fade-in slide-in-from-bottom-2 duration-500">
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <label className="text-sm font-medium text-muted uppercase tracking-wider">{t.players.nickname}</label>
            <span className={`text-sm font-medium uppercase tracking-wider ${nickname.length > 10 ? 'text-secondary' : 'text-muted/40'}`}>
              {nickname.length}/10
            </span>
          </div>
          <input
            type="text"
            required
            autoFocus
            maxLength={10}
            className={`w-full bg-black/40 border rounded-xl p-3 text-white outline-none transition-all placeholder:text-muted/40 ${
              error ? 'border-secondary/50 bg-secondary/10' : 'border-white/10 focus:border-primary'
            }`}
            placeholder="Wpisz imię lub pseudonim..."
            value={nickname}
            onChange={(e) => {
              setNickname(e.target.value);
              setError(null);
            }}
          />
          {error && (
            <p className="text-[11px] font-bold uppercase tracking-widest text-secondary text-center animate-in fade-in zoom-in duration-300">{error}</p>
          )}
        </div>

        <button 
          type="submit"
          disabled={!nickname.trim() || loading || nickname.length > 10}
          className="btn-primary w-full py-6 text-2xl shadow-[0_10px_30px_rgba(198,255,0,0.2)] active:scale-[0.98] transition-all group disabled:opacity-20 disabled:grayscale disabled:shadow-none mt-4"
        >
          {loading ? (
            <Loader2 className="w-6 h-6 animate-spin" />
          ) : (
            <>
              {isEdit ? <Save className="w-6 h-6" /> : <UserPlus className="w-6 h-6" />}
              {isEdit ? t.players.saveChanges : t.players.createPlayer}
            </>
          )}
        </button>
      </form>

      {isEdit && (
        <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="p-6 bg-secondary/10 border border-secondary/20 rounded-3xl relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:scale-110 transition-transform">
              <Share2 className="w-12 h-12 text-secondary" />
            </div>
            
            <h3 className="text-xs font-black uppercase tracking-widest text-secondary mb-2 italic">{t.players.inviteTitle}</h3>
            <p className="text-[11px] leading-relaxed text-muted font-medium mb-4 pr-12">
              {t.players.inviteDesc}
            </p>
            
            <button
              onClick={handleCopyInvite}
              className={`w-full py-3 rounded-xl border flex items-center justify-center gap-2 font-bold text-xs transition-all ${
                copySuccess 
                  ? 'bg-green-500 border-green-500 text-white' 
                  : 'bg-white/5 border-white/10 text-white active:scale-95'
              }`}
            >
              {copySuccess ? (
                <>
                  <Check className="w-4 h-4" />
                  {t.players.copied}
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  {t.players.copyInviteLink}
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AddPlayerPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<Preloader />}>
        <AddPlayerContent />
      </Suspense>
    </AuthGuard>
  );
}
