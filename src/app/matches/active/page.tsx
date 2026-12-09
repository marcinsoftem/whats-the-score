"use client"

import AuthGuard from "@/components/auth/AuthGuard";
import { useState, useEffect, Suspense, useRef } from "react";
import { ScoreCounter } from "@/components/match/ScoreCounter";
import { PlayerCard } from "@/components/player/PlayerCard";
import { Player } from "@/types";
import { ChevronLeft, Save, Trash2, Pencil, Calendar, Loader2, Lock, LockOpen, Crown } from "lucide-react";

import { useSearchParams, useRouter } from "next/navigation";
import { useSession } from "@/lib/auth/SessionContext";
import { getPlayersData } from "@/lib/actions/players";
import { getMatch, saveMatch, deleteMatch, resetMatch } from "@/lib/actions/matches";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { Preloader } from "@/components/ui/Preloader";

// Mock data removed

export default function MatchPage() {
  return (
    <AuthGuard>
      <Suspense fallback={
        <div className="flex items-center justify-center p-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      }>
        <MatchPageContent />
      </Suspense>
    </AuthGuard>
  );
}

function MatchPageContent() {
  const { t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('id');
  const fromTournament = searchParams.get('from') === 'tournament';
  const tournamentId = searchParams.get('tournamentId');

  const [score1, setScore1] = useState(0);
  const [score2, setScore2] = useState(0);
  const [games, setGames] = useState<{ p1: number, p2: number }[]>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [actionSheetIndex, setActionSheetIndex] = useState<number | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  
  // Setup state
  const [isSetup, setIsSetup] = useState(true);
  const [availablePlayers, setAvailablePlayers] = useState<Player[]>([]);
  const [player1, setPlayer1] = useState<Player | null>(null);
  const [player2, setPlayer2] = useState<Player | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);

  // New match state
  const [matchId, setMatchId] = useState<string>("");
  const [matchDate, setMatchDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [matchTournamentId, setMatchTournamentId] = useState<string | null>(null);
  const [tournamentName, setTournamentName] = useState<string | null>(null);
  const [isTournamentFinished, setIsTournamentFinished] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const isDeletingRef = useRef(false);
  const saveInProgressRef = useRef(false);
  const [isPersisted, setIsPersisted] = useState(false);
  const [isTournamentOrganizer, setIsTournamentOrganizer] = useState(false);

  const { user } = useSession();

  // Load players and match state on mount
  useEffect(() => {
    async function init() {
      // 1. Get current user
      if (!user) return;
      const standardizedUser = {
        id: user.id,
        nickname: user.nickname,
        avatarUrl: user.avatarUrl,
        type: 'real'
      };
      setCurrentUser(standardizedUser);

      // 2. Fetch selectable profiles
      try {
        const { profiles } = await getPlayersData();

        if (profiles) {
          const playersList = profiles
            .filter((p: any) => {
              if (p.type === 'real' && p.id !== standardizedUser.id) return true;
              if (p.type === 'virtual' && p.owner_id === standardizedUser.id) return true;
              return false;
            })
            .map((p: any) => ({
              id: p.id,
              nickname: p.nickname || 'Anonim',
              type: p.type || 'real',
              avatarUrl: p.avatar_url,
              owner_id: p.owner_id
            }));
          setAvailablePlayers(playersList);
        }

        // 3. Load Match Data
        if (editId) {
          const matchToEdit = await getMatch(editId);

          if (matchToEdit) {
            setMatchId(matchToEdit.id);
            setMatchDate(matchToEdit.timestamp.split('T')[0]);
            const formattedGames = (matchToEdit.match_games || [])
              .map((g: any) => ({ p1: g.p1_score, p2: g.p2_score }));
            
            const p1 = matchToEdit.player1;
            const p2 = matchToEdit.player2;
            
            if (!p1 || !p2) {
              console.error('Match is orphaned (players deleted). Redirecting...');
              router.push('/');
              return;
            }

            const p1Formatted = { ...p1, avatarUrl: p1.avatar_url };
            const p2Formatted = { ...p2, avatarUrl: p2.avatar_url };

            const shouldSwap = p2.id === standardizedUser.id;
            
            if (shouldSwap) {
              setPlayer1(p2Formatted as any);
              setPlayer2(p1Formatted as any);
              setGames(formattedGames.map((g: any) => ({ p1: g.p2, p2: g.p1 })));
            } else {
              setPlayer1(p1Formatted as any);
              setPlayer2(p2Formatted as any);
              setGames(formattedGames);
            }
            
            setScore1(0);
            setScore2(0);
            setIsSetup(false);
            // For tournament matches: open if empty, locked if not. Regular matches lock when editing.
            const isTournamentMatch = !!matchToEdit.tournament_id;
            const hasGames = formattedGames.length > 0;
            
            if (isTournamentMatch) {
              setMatchTournamentId(matchToEdit.tournament_id);
              const tourn = matchToEdit.tournament;
              
              if (tourn) {
                const isOrganizer = tourn.created_by === standardizedUser.id;
                const isFinished = tourn.status === "finished";
                setIsTournamentOrganizer(isOrganizer);
                setIsTournamentFinished(isFinished);
                const dateStr = new Date(tourn.created_at).toLocaleDateString('pl-PL', { day: '2-digit', month: 'short' });
                setTournamentName('Turniej ' + dateStr);
                
                // Locked if tournament finished OR not organizer OR games exist
                setIsCompleted((isOrganizer && !isFinished) ? hasGames : true);
              } else {
                setIsCompleted(true);
              }
            } else {
              setIsCompleted(true); // Regular matches are always locked when editing
            }
            setIsPersisted(true);
          }
        } else {
          const savedMatch = localStorage.getItem('wts_active_match');
          if (savedMatch) {
            const data = JSON.parse(savedMatch);
            setScore1(data.score1 || 0);
            setScore2(data.score2 || 0);
            setGames(data.games || []);
            setMatchId(data.matchId || crypto.randomUUID());
            setMatchDate(data.matchDate || new Date().toISOString().split('T')[0]);
            setPlayer1(data.player1 || null);
            setPlayer2(data.player2 || null);
            setIsCompleted(data.isCompleted || false);
            setIsPersisted(data.isPersisted || false);
            if (data.player1 && data.player2) setIsSetup(false);
          }
        }
      } catch (err) {
        console.error('Error initializing match:', err);
      }
      setIsLoaded(true);
    }
    init();
  }, [editId, user?.id]);

  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Save progress to Supabase and localStorage
  const saveMatchToDb = async () => {
    if (!isLoaded || isSetup || !player1 || !player2 || isDeletingRef.current) {
      if (isDeletingRef.current) console.log('Autosave: Blocked (Deleting match)');
      return;
    }

    try {
      saveInProgressRef.current = true;
      setIsSaving(true);
      setSaveError(null);
      const isSwapped = player1?.id !== currentUser?.id && player2?.id === currentUser?.id;

      if (isDeletingRef.current) {
        console.warn('Autosave: Aborted before save');
        return;
      }

      // Save match record and all its games in one transaction (scores are computed server-side)
      await saveMatch({
        id: matchId,
        player1_id: isSwapped ? player2.id : player1.id,
        player2_id: isSwapped ? player1.id : player2.id,
        timestamp: new Date(matchDate).toISOString(),
        tournament_id: matchTournamentId,
        games: games.map(g => ({
          p1_score: isSwapped ? g.p2 : g.p1,
          p2_score: isSwapped ? g.p1 : g.p2
        }))
      });

      setIsPersisted(true);
      // Removed: Tournament matches no longer lock automatically after for first save 
      // during the session, allowing user to continue entering scores.
      // Next load will lock it because it won't be empty.

      // 3. Update local storage for temporary persistence
      const state = { score1, score2, games, matchId, matchDate, player1, player2, isCompleted, isPersisted: true };
      localStorage.setItem('wts_active_match', JSON.stringify(state));
    } catch (err: any) {
      console.error('Error saving match to DB:', err);
      setSaveError(err?.message || t.matches.active.syncError);
    } finally {
      setIsSaving(false);
      saveInProgressRef.current = false;
    }
  };

  useEffect(() => {
    if (isLoaded && !isSetup && hasInteracted && !isDeleting && !isDeletingRef.current && (isPersisted || games.length > 0)) {
      saveMatchToDb();
    }
  }, [isLoaded, isSetup, score1, score2, games, matchDate, player1, player2, currentUser, hasInteracted, isCompleted, isDeleting, isPersisted]);

  const p1Games = games.filter(g => g.p1 > g.p2).length;
  const p2Games = games.filter(g => g.p2 > g.p1).length;

  // ... (rest of validation and handlers remain the same)
  const isValidScore = (
    (score1 === 11 && score2 <= 9) || 
    (score2 === 11 && score1 <= 9) || 
    (score1 > 11 && score1 - score2 === 2) || 
    (score2 > 11 && score2 - score1 === 2)
  );

  const handleFinishGame = () => {
    if (!isValidScore) return;
    
    if (editingIndex !== null) {
      const newGames = [...games];
      newGames[editingIndex] = { p1: score1, p2: score2 };
      setGames(newGames);
      setEditingIndex(null);
    } else {
      setGames([...games, { p1: score1, p2: score2 }]);
    }
    
    setScore1(0);
    setScore2(0);
    setHasInteracted(true);
  };

  const handleDeleteGame = (index: number) => {
    const newGames = [...games];
    newGames.splice(index, 1);
    setGames(newGames);
    if (editingIndex === index) {
      setEditingIndex(null);
      setScore1(0);
      setScore2(0);
    } else if (editingIndex !== null && editingIndex > index) {
      setEditingIndex(editingIndex - 1);
    }
    setHasInteracted(true);
    setActionSheetIndex(null);
  };

  const handleEditGame = (index: number) => {
    const game = games[index];
    setScore1(game.p1);
    setScore2(game.p2);
    setEditingIndex(index);
    setActionSheetIndex(null);
  };

  const handleCancelEdit = () => {
    setEditingIndex(null);
    setScore1(0);
    setScore2(0);
  };


  const handleGoBack = () => {
    // Clear active match if we were editing specific one
    if (editId) {
      localStorage.removeItem('wts_active_match');
    }
    const from = searchParams.get('from');
    if (from === 'tournament' && tournamentId) {
      router.push(`/tournaments/${tournamentId}`);
      return;
    }
    const backUrl = from === 'players' ? '/players' : (from === 'matches' ? '/matches' : '/');
    router.push(backUrl);
  };

  const handleDeleteMatchCurrent = async () => {
    if (!matchId) return;

    try {
      isDeletingRef.current = true;
      setIsDeleting(true);
      setHasInteracted(false); 
      
      // Wait for any concurrent saveMatchToDb to finish completely 
      // BEFORE we actually issue the DELETE commands.
      // This prevents the autosave from finishing its upsert AFTER we delete the record.
      console.log('Match Detail: Waiting for any pending saves to complete...');
      while (saveInProgressRef.current) {
        await new Promise(r => setTimeout(r, 100));
      }
      
      setIsSaving(true);
      
      console.log('Match Detail: Explicitly deleting match with ID:', matchId);
      
      // Tournament match: reset to pending. Regular match: full delete (games are removed with it).
      const done = matchTournamentId ? await resetMatch(matchId) : await deleteMatch(matchId);
      if (!done) {
        throw new Error(`Nie znaleziono meczu w bazie danych (MatchID: ${matchId.substring(0,8)})`);
      }
      
      localStorage.removeItem('wts_active_match');
      
      // Redirect immediately to prevent jitter
      handleGoBack();
      return; // Stop here to prevent 'finally' from closing modal if successful
    } catch (err: any) {
      console.error('Full delete error:', err);
      alert(`BŁĄD USUWANIA: ${err.message || 'Błąd serwera'}\nID: ${matchId}\nKod: ${err.code || '?'}`);
      setIsDeleting(false);
      isDeletingRef.current = false;
      setIsSaving(false);
    } finally {
      setShowDeleteModal(false);
    }
  };

  if (!isLoaded || isDeleting) return <Preloader />;

  return (
    <div className="flex flex-col gap-4 pb-32">
      <header className="flex flex-col gap-3 relative">
        {/* Sync Status Overlay (Subtle) */}
        <div className="absolute -top-1 left-0 right-0 flex justify-center pointer-events-none z-50">
          {saveError ? (
            <div className="bg-secondary/10 border border-secondary/20 px-3 py-1 rounded-full flex items-center justify-center gap-2 animate-in fade-in slide-in-from-top-2 duration-300">
              <span className="text-[10px] font-black uppercase text-secondary italic tracking-tight">Sync Error: {saveError}</span>
            </div>
          ) : isSaving ? (
            <div className="px-3 py-1 flex items-center gap-2 bg-primary/10 rounded-full border border-primary/20 animate-in fade-in slide-in-from-top-1 duration-300">
              <Loader2 className="w-3 h-3 animate-spin text-primary" />
              <span className="text-[10px] font-black uppercase text-primary italic tracking-tight">Sync</span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-4 pt-4">
          <button 
            onClick={handleGoBack}
            className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center active:scale-90 transition-transform text-foreground"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <div className="flex-1 flex flex-col items-start px-2">
            <h1 className="text-2xl font-bold tracking-tight uppercase italic text-primary">
              MECZ
            </h1>
            {tournamentName && (
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted italic -mt-1">
                {tournamentName}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isPersisted && !isCompleted && !isTournamentFinished && (!matchTournamentId || isTournamentOrganizer) && (
              <button
                onClick={() => setShowDeleteModal(true)}
                disabled={isDeleting}
                className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center active:scale-90 transition-transform text-red-500 hover:bg-red-500/10 hover:border-red-500/30 shrink-0"
                title={matchTournamentId ? "Zresetuj mecz" : "Usuń mecz"}
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
            {matchTournamentId && !isTournamentOrganizer ? (
              <div className="w-10 h-10 rounded-full bg-white/5 border border-white/5 flex items-center justify-center opacity-40 shrink-0 cursor-default">
                {isCompleted ? <Lock className="w-5 h-5" /> : <LockOpen className="w-5 h-5" />}
              </div>
            ) : (
              <button
                onClick={() => {
                  setIsCompleted(!isCompleted);
                  setHasInteracted(true);
                }}
                className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center active:scale-90 transition-transform text-foreground"
              >
                {isCompleted ? <Lock className="w-5 h-5 text-secondary" /> : <LockOpen className="w-5 h-5 text-primary" />}
              </button>
            )}
          </div>
        </div>

        <div className={`flex items-center justify-between bg-white/5 p-3 rounded-2xl border border-white/5 group ${isCompleted ? 'opacity-80' : ''}`}>
          <div className="flex items-center gap-3">
            <div className={`w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary border border-primary/20 transition-all ${!isCompleted && 'group-hover:bg-primary/20'}`}>
              <Calendar className="w-4 h-4" />
            </div>
            <span className={`text-[11px] uppercase font-black tracking-widest text-muted transition-colors ${!isCompleted && 'group-hover:text-primary'}`}>{t.matches.active.matchDate}</span>
          </div>
          <input 
            type="date" 
            value={matchDate}
            onChange={(e) => {
              if (isCompleted) return;
              setMatchDate(e.target.value);
              setHasInteracted(true);
            }}
            disabled={isCompleted}
            className={`bg-transparent text-sm font-bold text-foreground outline-none border-none p-0 focus:ring-0 selection:bg-primary/30 ${isCompleted ? 'cursor-default' : 'cursor-pointer'}`}
          />
        </div>
      </header>


      <div className="flex justify-between items-center bg-accent/30 p-4 rounded-3xl border border-white/5 backdrop-blur-sm">
        <div className="flex flex-col items-center gap-1">
          <span className="text-5xl font-bold font-barlow-condensed leading-none text-primary">{p1Games}</span>
          <span className="text-[11px] uppercase font-black text-muted tracking-tighter">{t.matches.gamesLabel.replace(':', '')}</span>
        </div>
        <div className="text-[11px] uppercase font-black text-primary tracking-[0.2em] px-5 py-2 bg-primary/10 rounded-full border border-primary/20">
          {t.matches.active.matchResult}
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-5xl font-bold font-barlow-condensed leading-none text-secondary">{p2Games}</span>
          <span className="text-[11px] uppercase font-black text-muted tracking-tighter">{t.matches.gamesLabel.replace(':', '')}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:gap-8 items-start py-2 relative">
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[1px] h-3/4 bg-white/5 hidden sm:block" />
        
        <div className="flex flex-col gap-8">
          <button 
            onClick={() => { if (!isCompleted) { setScore1(11); setScore2(7); setHasInteracted(true); } }}
            className={`text-left transition-transform ${isCompleted ? 'cursor-default' : 'active:scale-95'}`}
          >
            <PlayerCard 
              player={player1!} 
              color="primary" 
              className="bg-transparent border-none p-0" 
              isMe={player1?.id === currentUser?.id}
              meLabel={t.common.ja}
            />
          </button>
          {!isCompleted && (
            <ScoreCounter 
              label={t.matches.active.yourScore} 
              value={score1} 
              onChange={(val) => {
                setScore1(val);
                setHasInteracted(true);
              }} 
              color="primary" 
            />
          )}
        </div>

        <div className="flex flex-col gap-8">
          <button 
            onClick={() => { if (!isCompleted) { setScore1(7); setScore2(11); setHasInteracted(true); } }}
            className={`text-right transition-transform ${isCompleted ? 'cursor-default' : 'active:scale-95'}`}
          >
            <PlayerCard 
              player={player2!} 
              color="secondary" 
              className="bg-transparent border-none p-0" 
              isMe={player2?.id === currentUser?.id}
              meLabel={t.common.ja}
              alignRight 
            />
          </button>
          {!isCompleted && (
            <ScoreCounter 
              label={t.matches.active.opponent} 
              value={score2} 
              onChange={(val) => {
                setScore2(val);
                setHasInteracted(true);
              }} 
              color="secondary" 
            />
          )}
        </div>
      </div>

      <section className="flex flex-col gap-4">
        <div className="flex justify-between items-end">
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-black uppercase tracking-widest text-muted">{t.matches.active.previousGames}</h2>
            {editingIndex !== null && (
              <button 
                onClick={handleCancelEdit}
                className="text-[11px] text-secondary font-bold hover:underline flex items-center gap-1 uppercase tracking-tighter"
              >
                {t.matches.active.cancelEdit} {editingIndex + 1}
              </button>
            )}
          </div>
          <span className="text-[11px] text-primary font-bold">{games.length} {t.matches.active.saved}</span>
        </div>
        
        <div className="flex gap-3 overflow-x-auto pb-4 no-scrollbar">
          {games.length === 0 ? (
            <div className="w-full py-8 border-2 border-dashed border-white/5 rounded-3xl flex items-center justify-center text-muted/30 text-xs uppercase font-bold tracking-widest italic">
              {t.matches.active.noGames}
            </div>
          ) : (
            games.map((game, i) => (
              <button 
                key={i} 
                onClick={() => !isCompleted && setActionSheetIndex(i)}
                className={`card min-w-[140px] flex flex-col items-center gap-1 py-4 px-4 border transition-all text-center relative ${
                  editingIndex === i 
                    ? "bg-primary/5 border-primary shadow-[0_0_15px_rgba(198,255,0,0.1)] ring-1 ring-primary/20" 
                    : `bg-white/5 border-white/5 ${isCompleted ? 'opacity-80 cursor-default' : 'hover:border-primary/30 active:scale-95'}`
                }`}
              >
                <span className={`text-[11px] uppercase font-black tracking-widest ${editingIndex === i ? "text-primary" : "text-muted"}`}>
                  Set {i+1} {editingIndex === i && `(${t.common.edit.toUpperCase()})`}
                </span>
                <span className="text-2xl font-bold font-barlow-condensed tracking-wider text-foreground">
                  <span className={game.p1 > game.p2 ? "text-primary" : ""}>{game.p1}</span>
                  <span className="mx-1 text-muted">:</span>
                  <span className={game.p2 > game.p1 ? "text-secondary" : ""}>{game.p2}</span>
                </span>
              </button>
            ))
          )}
        </div>
      </section>
      
      {(!isCompleted) && (
        <div className="fixed bottom-[62px] left-0 right-0 p-4 bg-[#121212] z-[90] max-w-md mx-auto shadow-[0_-10px_20px_rgba(0,0,0,0.5)] flex gap-3">
          <button 
            onClick={handleFinishGame}
            disabled={!isValidScore}
            className="btn-primary flex-1 py-5 text-xl tracking-tighter shadow-[0_0_30px_rgba(198,255,0,0.1)] disabled:opacity-20 disabled:grayscale disabled:shadow-none transition-all italic font-black uppercase"
          >
            {editingIndex !== null ? t.matches.active.updateGame : t.matches.active.saveGame}
          </button>
        </div>
      )}

      {/* Mobile Action Sheet */}
      {actionSheetIndex !== null && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center px-4 pb-16 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div 
            className="absolute inset-0" 
            onClick={() => setActionSheetIndex(null)}
          />
          <div className="w-full max-w-md bg-[#1a1a1a] rounded-[2.5rem] p-6 pb-14 shadow-2xl relative animate-in slide-in-from-bottom-full duration-300 border border-white/10">
            <div className="w-12 h-1.5 bg-white/10 rounded-full mx-auto mb-6" />
            <h3 className="text-center font-black uppercase tracking-widest text-muted mb-6">
              {t.matches.active.gameOptions} {actionSheetIndex + 1}
            </h3>
            <div className="flex flex-col gap-4">
              <button 
                onClick={() => handleEditGame(actionSheetIndex!)}
                className="w-full py-5 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-center gap-3 font-bold uppercase tracking-widest text-foreground transition-all active:scale-95"
              >
                <Pencil className="w-5 h-5" />
                {t.matches.active.editScore}
              </button>
              <button 
                onClick={() => handleDeleteGame(actionSheetIndex!)}
                className="w-full py-5 bg-red-500/10 border border-red-500/20 rounded-2xl flex items-center justify-center gap-3 font-bold uppercase tracking-widest text-red-500 transition-all active:scale-95"
              >
                <Trash2 className="w-5 h-5" />
                {t.matches.active.deleteGame}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Delete Confirmation Overlay */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 animate-in fade-in duration-300">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => !isDeleting && setShowDeleteModal(false)} />
          <div className="relative w-full max-w-sm bg-background border border-white/10 rounded-[2.5rem] p-8 shadow-2xl animate-in slide-in-from-bottom-8 duration-500 overflow-hidden">
            <div className="flex flex-col items-center text-center gap-6">
              <div className="w-20 h-20 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center">
                <Trash2 className="w-10 h-10" />
              </div>
              
              <div className="space-y-3">
                <h3 className="text-2xl font-black uppercase italic tracking-tighter">
                  {matchTournamentId ? "Zresetuj wyniki" : "Usuń mecz"}
                </h3>
                <p className="text-muted text-sm font-medium leading-relaxed">
                  {matchTournamentId 
                    ? "Czy na pewno chcesz usunąć wyniki tego meczu turniejowego? Mecz powróci do puli setów do rozegrania."
                    : "Czy na pewno chcesz całkowicie usunąć ten mecz? Ta operacja jest nieodwracalna."}
                </p>
              </div>

              <div className="w-full flex flex-col gap-3">
                <button
                  onClick={handleDeleteMatchCurrent}
                  disabled={isDeleting}
                  className="w-full py-4 rounded-2xl bg-red-500 text-white font-black uppercase tracking-widest text-sm transition-all active:scale-95 flex items-center justify-center gap-2"
                >
                  {isDeleting ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                    matchTournamentId ? "TAK, ZRESETUJ WYNIK" : "TAK, USUŃ MECZ"
                  )}
                </button>
                <button
                  onClick={() => setShowDeleteModal(false)}
                  disabled={isDeleting}
                  className="w-full py-4 rounded-2xl bg-white/5 border border-white/10 font-black uppercase tracking-widest text-sm hover:bg-white/10 transition-all active:scale-95"
                >
                  {t.common.cancel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
