"use client"

import AuthGuard from "@/components/auth/AuthGuard";
import { ChevronLeft, Trophy, Target, TrendingUp, Activity, Loader2, BarChart3 } from "lucide-react";
import Link from "next/link";
import { useSession } from "@/lib/auth/SessionContext";
import { listMyMatches, getMyMedalCounts } from "@/lib/actions/matches";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Preloader } from "@/components/ui/Preloader";

export default function StatsPage() {
  return (
    <AuthGuard>
      <StatsContent />
    </AuthGuard>
  );
}

function StatsContent() {
  const { t, language } = useLanguage();
  const [allMatches, setAllMatches] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [timeFilter, setTimeFilter] = useState<'all' | 'year' | 'month' | 'week'>('all');
  const [selectedOpponentId, setSelectedOpponentId] = useState<string>('all');
  const [opponents, setOpponents] = useState<any[]>([]);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [medals, setMedals] = useState<{ gold: number; silver: number; bronze: number }>({ gold: 0, silver: 0, bronze: 0 });
  const [activeHelp, setActiveHelp] = useState<{ title: string; desc: string } | null>(null);
  
  const { user } = useSession();

  useEffect(() => {
    async function fetchStats() {
      try {
        if (!user) return;
        setCurrentUser(user);

        // Mecze turniejowe przed rozegraniem (i po usunięciu wyniku) mają 0:0 i brak setów — nie są wynikiem,
        // więc nie liczą się ani jako remis, ani do skuteczności.
        const matches = (await listMyMatches())
          .filter((m) => (m.match_games?.length ?? 0) > 0 || Number(m.score1) + Number(m.score2) > 0)
          .sort((a, b) =>
          b.timestamp.localeCompare(a.timestamp) || b.created_at.localeCompare(a.created_at)
        );

        if (matches) {
          setAllMatches(matches);
          
          const oppsMap = new Map();
          matches.forEach(m => {
            const opp = m.player1_id === user.id ? m.player2 : m.player1;
            if (opp && !oppsMap.has(opp.id)) {
              oppsMap.set(opp.id, opp);
            }
          });
          setOpponents(Array.from(oppsMap.values()));
        }

        setMedals(await getMyMedalCounts());
      } catch (err) {
        console.error('Error fetching stats:', err);
      } finally {
        setLoading(false);
      }
    }

    fetchStats();
  }, [user?.id]);

  useEffect(() => {
    if (allMatches.length === 0 || !currentUser) return;

    let matchesByTime = [...allMatches];

    if (timeFilter !== 'all') {
      const now = new Date();
      const cutoff = new Date();
      if (timeFilter === 'week') cutoff.setDate(now.getDate() - 7);
      if (timeFilter === 'month') cutoff.setMonth(now.getMonth() - 1);
      if (timeFilter === 'year') cutoff.setFullYear(now.getFullYear() - 1);
      
      matchesByTime = matchesByTime.filter(m => new Date(m.timestamp) >= cutoff);
    }

    let filtered = [...matchesByTime];

    if (selectedOpponentId !== 'all') {
      filtered = filtered.filter(m => 
        m.player1_id === selectedOpponentId || m.player2_id === selectedOpponentId
      );
    }

    if (filtered.length > 0) {
      let wins = 0;
      let losses = 0;
      let draws = 0;
      let totalGamesWon = 0;
      let totalGamesPlayed = 0;
      let totalPointsScored = 0;
      let totalPointsPlayed = 0;

      // Sety według przewagi. Squash: gra do 11 z przewagą 2 pkt, więc różnica w secie to 2–11.
      const setMargins = {
        close: { won: 0, lost: 0 }, // 2 pkt — końcówka na przewagi (11:9, 12:10…)
        mid: { won: 0, lost: 0 },   // 3–5 pkt
        clear: { won: 0, lost: 0 }, // 6+ pkt
      };

      filtered.forEach((m: any) => {
        const isP1 = m.player1_id === currentUser.id;
        const userScore = Number(isP1 ? m.score1 : m.score2) || 0;
        const oppScore = Number(isP1 ? m.score2 : m.score1) || 0;
        
        if (userScore > oppScore) wins++;
        else if (oppScore > userScore) losses++;
        else draws++;
        
        totalGamesWon += userScore;
        totalGamesPlayed += (userScore + oppScore);

        (m.match_games || []).forEach((g: any) => {
          const userPoints = isP1 ? Number(g.p1_score) : Number(g.p2_score);
          const oppPoints = isP1 ? Number(g.p2_score) : Number(g.p1_score);
          totalPointsScored += userPoints;
          totalPointsPlayed += (userPoints + oppPoints);
          
          const diff = userPoints - oppPoints;
          if (diff !== 0) {
            const margin = Math.abs(diff);
            const bucket = margin <= 2 ? setMargins.close : margin <= 5 ? setMargins.mid : setMargins.clear;
            if (diff > 0) bucket.won++;
            else bucket.lost++;
          }
        });
      });

      const recentPerformance = filtered.slice(0, 10).map((m: any) => {
        const isP1 = m.player1_id === currentUser.id;
        const userScore = Number(isP1 ? m.score1 : m.score2) || 0;
        const oppScore = Number(isP1 ? m.score2 : m.score1) || 0;
        
        let matchPointsWon = 0;
        let matchPointsTotal = 0;
        (m.match_games || []).forEach((g: any) => {
          const uP = isP1 ? Number(g.p1_score) : Number(g.p2_score);
          const oP = isP1 ? Number(g.p2_score) : Number(g.p1_score);
          matchPointsWon += uP;
          matchPointsTotal += (uP + oP);
        });

        const matchPointWinRate = matchPointsTotal > 0 ? (matchPointsWon / matchPointsTotal) * 100 : 0;

        return {
          userScore,
          oppScore,
          // null — mecz bez zapisanych punktów w setach
          pointRate: matchPointsTotal > 0 ? Math.round(matchPointWinRate) : null,
          result: userScore > oppScore ? 'win' : userScore < oppScore ? 'loss' : 'draw',
        };
      }).reverse();

      const oppStatsObj: any = {};
      matchesByTime.forEach((m: any) => {
        const isP1 = m.player1_id === currentUser.id;
        const opponent = isP1 ? m.player2 : m.player1;
        if (!opponent) return;

        if (!oppStatsObj[opponent.id]) {
          oppStatsObj[opponent.id] = { 
            id: opponent.id,
            name: opponent.nickname, 
            avatar: opponent.avatar_url,
            won: 0, 
            total: 0, 
            matches: 0,
            wins: 0,
            draws: 0,
            losses: 0,
            lastPlayed: m.timestamp 
          };
        }

        const opp = oppStatsObj[opponent.id];
        const userSets = Number(isP1 ? m.score1 : m.score2) || 0;
        const oppSets = Number(isP1 ? m.score2 : m.score1) || 0;
        opp.matches++;
        if (userSets > oppSets) opp.wins++;
        else if (userSets < oppSets) opp.losses++;
        else opp.draws++;

        if (new Date(m.timestamp) > new Date(oppStatsObj[opponent.id].lastPlayed)) {
          oppStatsObj[opponent.id].lastPlayed = m.timestamp;
        }

        (m.match_games || []).forEach((g: any) => {
          const uP = isP1 ? Number(g.p1_score) : Number(g.p2_score);
          const oP = isP1 ? Number(g.p2_score) : Number(g.p1_score);
          oppStatsObj[opponent.id].won += uP;
          oppStatsObj[opponent.id].total += (uP + oP);
        });
      });

      // Najczęstsi rywale (przy równej liczbie meczów — ostatnio grani); wybrany w filtrze zawsze na górze.
      const sortedOpps = Object.values(oppStatsObj).sort((a: any, b: any) =>
        b.matches - a.matches || new Date(b.lastPlayed).getTime() - new Date(a.lastPlayed).getTime()
      );
      const selectedOpp = sortedOpps.find((o: any) => o.id === selectedOpponentId);
      const finalDisplaySet = selectedOpp
        ? [selectedOpp, ...sortedOpps.filter((o: any) => o !== selectedOpp).slice(0, 4)]
        : sortedOpps.slice(0, 5);

      const vsOpponents = finalDisplaySet.map((o: any) => ({
          id: o.id,
          name: o.name,
          avatar: o.avatar,
          matches: o.matches,
          wins: o.wins,
          draws: o.draws,
          losses: o.losses,
          // null — brak zapisanych punktów w setach
          rate: o.total > 0 ? Math.round((o.won / o.total) * 100) : null
      }));

      setStats({
        total: filtered.length,
        wins,
        losses,
        draws,
        winRate: Math.round((wins / filtered.length) * 100),
        gameWinRate: totalGamesPlayed > 0 ? Math.round((totalGamesWon / totalGamesPlayed) * 100) : 0,
        pointsWinRate: totalPointsPlayed > 0 ? Math.round((totalPointsScored / totalPointsPlayed) * 100) : 0,
        setsWon: totalGamesWon,
        setsLost: totalGamesPlayed - totalGamesWon,
        setsBalance: totalGamesWon - (totalGamesPlayed - totalGamesWon),
        vsOpponents,
        recentPerformance,
        setMargins,
      });
    } else {
      setStats(null);
    }
  }, [allMatches, timeFilter, selectedOpponentId, currentUser]);

  if (loading) return <Preloader />;

  if (!stats) {
    return (
      <div className="flex flex-col items-center justify-center h-screen gap-6 p-8 text-center">
        <div className="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center border border-white/10 opacity-20">
          <Activity className="w-10 h-10" />
        </div>
        <p className="text-muted font-bold uppercase tracking-widest text-sm leading-relaxed max-w-[200px]">
          {t.stats.noData}
        </p>
        <Link href="/" className="btn-primary px-8">
          {t.common.home}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-32">
      <header className="flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <Link 
            href="/"
            className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center active:scale-90 transition-transform text-foreground"
          >
            <ChevronLeft className="w-6 h-6" />
          </Link>
          <h1 className="text-2xl flex-1 font-bold tracking-tight uppercase italic text-primary">
            {t.stats.title}
          </h1>
        </div>

        <div className="flex bg-white/5 p-1 rounded-2xl border border-white/10 relative">
          {(['all', 'year', 'month', 'week'] as const).map((filter) => (
            <button
              key={filter}
              onClick={() => setTimeFilter(filter)}
              className={`flex-1 py-2 text-[10px] font-black uppercase tracking-widest rounded-xl transition-all relative z-10 ${
                timeFilter === filter ? 'text-background' : 'text-muted hover:text-foreground'
              }`}
            >
              {filter === 'all' ? t.stats.filterAll : 
               filter === 'year' ? t.stats.filterYear : 
               filter === 'month' ? t.stats.filterMonth : 
               t.stats.filterWeek}
              {timeFilter === filter && (
                <motion.div
                  layoutId="activeFilter"
                  className="absolute inset-0 bg-primary rounded-xl -z-10 shadow-[0_0_15px_rgba(198,255,0,0.3)]"
                  transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
                />
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-black uppercase tracking-widest text-muted px-2">{t.stats.opponent}</span>
          <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar px-1">
            <button
              onClick={() => setSelectedOpponentId('all')}
              className={`flex flex-col items-center gap-2 min-w-[60px] transition-all ${
                selectedOpponentId === 'all' ? 'scale-110' : 'opacity-40 grayscale'
              }`}
            >
              <div className={`w-14 h-14 rounded-full border-2 flex items-center justify-center ${
                selectedOpponentId === 'all' ? 'border-primary bg-primary/20' : 'border-white/10 bg-white/5'
              }`}>
                <Activity className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold uppercase tracking-tighter text-center">{t.stats.filterAll}</span>
            </button>
            {opponents.map((opp) => (
              <button
                key={opp.id}
                onClick={() => setSelectedOpponentId(opp.id)}
                className={`flex flex-col items-center gap-2 min-w-[60px] transition-all ${
                  selectedOpponentId === opp.id ? 'scale-110' : 'opacity-40 grayscale'
                }`}
              >
                <div className={`w-14 h-14 rounded-full border-2 overflow-hidden ${
                  selectedOpponentId === opp.id ? 'border-primary bg-primary/20' : 'border-white/10 bg-white/5'
                }`}>
                  {opp.avatar_url ? (
                    <img src={opp.avatar_url} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-black text-sm">{opp.nickname[0]}</div>
                  )}
                </div>
                <span className="text-[10px] font-bold uppercase tracking-tighter truncate w-full text-center">{opp.nickname}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Medals */}
      {(medals.gold > 0 || medals.silver > 0 || medals.bronze >= 0) && (
        <div className="flex gap-3">
          <div className="flex-1 card py-3 bg-yellow-400/5 border-yellow-400/10 flex flex-col items-center justify-center gap-1">
            <span className="text-xl">🥇</span>
            <span className="text-lg font-black text-yellow-500 font-barlow-condensed leading-none">{medals.gold}</span>
          </div>
          <div className="flex-1 card py-3 bg-zinc-400/5 border-zinc-400/10 flex flex-col items-center justify-center gap-1">
            <span className="text-xl">🥈</span>
            <span className="text-lg font-black text-zinc-300 font-barlow-condensed leading-none">{medals.silver}</span>
          </div>
          <div className="flex-1 card py-3 bg-orange-400/5 border-orange-400/10 flex flex-col items-center justify-center gap-1">
            <span className="text-xl">🥉</span>
            <span className="text-lg font-black text-orange-400 font-barlow-condensed leading-none">{medals.bronze}</span>
          </div>
        </div>
      )}

      {/* Matches Summary */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center px-2">
          <h2 className="text-sm font-black uppercase tracking-widest text-muted uppercase">
            {t.common.matches}
          </h2>
        </div>
        <div className="flex gap-3">
          <button 
            onClick={() => setActiveHelp({ title: t.stats.wins, desc: t.stats.help.wins })}
            className="flex-1 card py-2.5 bg-green-500/5 border-green-500/10 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-green-500/60 leading-tight">{t.stats.wins}</span>
            <span className="text-lg font-bold text-green-500 font-barlow-condensed leading-none">{stats.wins}</span>
          </button>
          <button
            onClick={() => setActiveHelp({ title: t.stats.draws, desc: t.stats.help.draws })}
            className="flex-1 card py-2.5 bg-white/5 border-white/5 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-muted leading-tight">{t.stats.draws}</span>
            <span className="text-lg font-bold text-foreground font-barlow-condensed leading-none">{stats.draws}</span>
          </button>
          <button
            onClick={() => setActiveHelp({ title: t.stats.losses, desc: t.stats.help.losses })}
            className="flex-1 card py-2.5 bg-red-500/5 border-red-500/10 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-red-500/60 leading-tight">{t.stats.losses}</span>
            <span className="text-lg font-bold text-red-500 font-barlow-condensed leading-none">{stats.losses}</span>
          </button>
        </div>
      </div>

      {/* Sets Summary */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center px-2">
          <h2 className="text-sm font-black uppercase tracking-widest text-muted uppercase">
            {t.stats.sets}
          </h2>
        </div>
        <div className="flex gap-3">
          <button 
            onClick={() => setActiveHelp({ title: t.stats.setsWon, desc: t.stats.help.setsWon })}
            className="flex-1 card py-2.5 bg-white/5 border-white/5 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-muted leading-tight">{t.stats.setsWon}</span>
            <span className="text-lg font-bold text-foreground font-barlow-condensed leading-none">{stats.setsWon}</span>
          </button>
          <button 
            onClick={() => setActiveHelp({ title: t.stats.setsLost, desc: t.stats.help.setsLost })}
            className="flex-1 card py-2.5 bg-white/5 border-white/5 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-muted leading-tight">{t.stats.setsLost}</span>
            <span className="text-lg font-bold text-foreground font-barlow-condensed leading-none">{stats.setsLost}</span>
          </button>
          <button 
            onClick={() => setActiveHelp({ title: t.stats.setsBalance, desc: t.stats.help.setsBalance })}
            className="flex-1 card py-2.5 bg-secondary/5 border-secondary/10 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-secondary/60 leading-tight">{t.stats.setsBalance}</span>
            <span className="text-lg font-bold text-secondary font-barlow-condensed leading-none">{stats.setsBalance > 0 ? `+${stats.setsBalance}` : stats.setsBalance}</span>
          </button>
        </div>
      </div>

      {/* Efficiency Section */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center px-2">
          <h2 className="text-sm font-black uppercase tracking-widest text-muted uppercase">
            {t.stats.winRate}
          </h2>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <button 
            onClick={() => setActiveHelp({ title: t.stats.winRate, desc: t.stats.help.winRateMatches })}
            className="card p-4 bg-primary/5 border-primary/10 flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform"
          >
            <span className="text-[10px] font-black uppercase tracking-widest text-muted">{t.common.matches}</span>
            <span className="text-2xl font-black italic tracking-tighter text-primary font-barlow-condensed leading-none">{stats.winRate}%</span>
          </button>
          <button 
            onClick={() => setActiveHelp({ title: t.stats.sets + " (" + t.stats.winRate + ")", desc: t.stats.help.winRateSets })}
            className="card p-4 bg-secondary/5 border-secondary/10 flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform"
          >
            <span className="text-[10px] font-black uppercase tracking-widest text-muted">{t.stats.sets}</span>
            <span className="text-2xl font-black italic tracking-tighter text-secondary font-barlow-condensed leading-none">{stats.gameWinRate}%</span>
          </button>
          <button 
            onClick={() => setActiveHelp({ title: t.stats.points + " (" + t.stats.winRate + ")", desc: t.stats.help.winRatePoints })}
            className="card p-4 bg-accent/5 border-accent/10 flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform"
          >
            <span className="text-[10px] font-black uppercase tracking-widest text-muted">{t.stats.points}</span>
            <span className="text-2xl font-black italic tracking-tighter text-accent font-barlow-condensed leading-none">{stats.pointsWinRate}%</span>
          </button>
        </div>
      </section>

      {/* Recent Form Strip */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center px-2">
          <h2 className="text-sm font-black uppercase tracking-widest text-muted uppercase">
            {t.stats.performance}
          </h2>
        </div>
        <button 
          onClick={() => setActiveHelp({ title: t.stats.performance, desc: t.stats.help.recentTrend })}
          className="card p-4 bg-accent/10 border-white/5 text-left active:scale-[0.98] transition-transform"
        >
          <div className="flex justify-center gap-1">
            {stats.recentPerformance.map((m: any, i: number) => {
              const style = {
                win: { box: "bg-green-500/15 border-green-500/30 text-green-500", letter: t.stats.formWin },
                draw: { box: "bg-white/5 border-white/10 text-muted", letter: t.stats.formDraw },
                loss: { box: "bg-red-500/15 border-red-500/30 text-red-500", letter: t.stats.formLoss },
              }[m.result as 'win' | 'draw' | 'loss'];
              return (
                <motion.div
                  key={i}
                  className="flex-1 max-w-12 min-w-0 flex flex-col items-center gap-1"
                  initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.05 }}
                >
                  <div className={`w-full aspect-square rounded-md border flex items-center justify-center text-base font-black font-barlow-condensed ${style.box}`}>
                    {style.letter}
                  </div>
                  <span className="text-[11px] font-bold font-barlow-condensed text-foreground leading-none">
                    {m.userScore}:{m.oppScore}
                  </span>
                  <span className={`text-[10px] font-bold font-barlow-condensed leading-none ${m.pointRate === null ? "text-muted/50" : m.pointRate >= 50 ? "text-green-500/80" : "text-red-500/80"}`}>
                    {m.pointRate === null ? "–" : `${m.pointRate}%`}
                  </span>
                </motion.div>
              );
            })}
          </div>
        </button>
      </section>

      {/* VS Sparing Partners */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center px-2">
          <h2 className="text-sm font-black uppercase tracking-widest text-muted uppercase">
            {t.stats.vsSparingPartners}
          </h2>
        </div>
        <button 
          onClick={() => setActiveHelp({ title: t.stats.vsSparingPartners, desc: t.stats.help.vsSparingPartners })}
          className="card p-4 bg-accent/5 border-white/5 flex flex-col gap-4 text-left active:scale-[0.98] transition-transform"
        >
          {stats.vsOpponents.length > 0 ? (
            stats.vsOpponents.map((opp: any, i: number) => {
              const plural = new Intl.PluralRules(language).select(opp.matches) as 'one' | 'few' | 'many' | 'other';
              const matchesLabel = t.stats.matchesCount[plural] ?? t.stats.matchesCount.other;
              const good = opp.rate !== null && opp.rate >= 50;
              return (
                <div key={opp.id} className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full border-2 border-white/10 overflow-hidden bg-white/5 flex items-center justify-center shrink-0">
                    {opp.avatar ? <img src={opp.avatar} alt="" className="w-full h-full object-cover" /> : <span className="text-[12px] font-black">{opp.name[0]}</span>}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-bold truncate">{opp.name}</span>
                      <span className={`text-lg font-black font-barlow-condensed leading-none shrink-0 ${opp.rate === null ? "text-muted" : good ? "text-primary" : "text-secondary"}`}>
                        {opp.rate === null ? "–" : `${opp.rate}%`}
                      </span>
                    </div>
                    {/* Pasek 0–100% z kreską na 50% */}
                    <div className="relative h-1.5 rounded-full bg-white/10">
                      {opp.rate !== null && (
                        <motion.div
                          initial={{ width: 0 }} animate={{ width: `${opp.rate}%` }} transition={{ duration: 0.8, delay: 0.1 * i }}
                          className="absolute inset-y-0 left-0 rounded-full"
                          style={{ backgroundColor: good ? 'var(--primary)' : 'var(--secondary)' }}
                        />
                      )}
                      <div className="absolute -top-0.5 -bottom-0.5 left-1/2 w-px bg-foreground/50" />
                    </div>
                    <span className="text-[11px] font-bold text-muted">
                      {opp.matches} {matchesLabel} ·{" "}
                      <span className="text-green-500">{opp.wins}{t.stats.formWin}</span>{" "}
                      <span>{opp.draws}{t.stats.formDraw}</span>{" "}
                      <span className="text-red-500">{opp.losses}{t.stats.formLoss}</span>
                    </span>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="py-8 text-center">
              <span className="text-muted text-[11px] font-bold uppercase tracking-widest">{t.stats.moreMatchesForPartners}</span>
            </div>
          )}
        </button>
      </section>

      {/* Sets by Margin */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center px-2">
          <h2 className="text-sm font-black uppercase tracking-widest text-muted uppercase">
            {t.stats.setsByMargin}
          </h2>
        </div>
        <button 
          onClick={() => setActiveHelp({ title: t.stats.setsByMargin, desc: t.stats.help.setsByMargin })}
          className="card p-4 bg-white/5 border-white/5 flex flex-col gap-3 text-left active:scale-[0.98] transition-transform"
        >
          {(() => {
            const rows = [
              { key: 'close', label: t.stats.marginClose, ...stats.setMargins.close },
              { key: 'mid', label: t.stats.marginMid, ...stats.setMargins.mid },
              { key: 'clear', label: t.stats.marginClear, ...stats.setMargins.clear },
            ];
            const max = Math.max(...rows.flatMap((r) => [r.won, r.lost]), 0);
            if (max === 0) {
              return (
                <div className="py-8 text-center">
                  <span className="text-muted text-[11px] font-bold uppercase tracking-widest">{t.stats.noDistributionData}</span>
                </div>
              );
            }
            return (
              <>
                <div className="grid grid-cols-2 text-[10px] font-bold uppercase tracking-widest">
                  <span className="text-right pr-2 text-red-500/70">{t.stats.losses}</span>
                  <span className="pl-2 text-green-500/70">{t.stats.wins}</span>
                </div>
                {rows.map((r, i) => {
                  const total = r.won + r.lost;
                  const rate = total > 0 ? Math.round((r.won / total) * 100) : null;
                  return (
                    <div key={r.key} className="flex flex-col gap-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{r.label}</span>
                        <span className={`text-sm font-black font-barlow-condensed leading-none ${rate === null ? "text-muted" : rate >= 50 ? "text-primary" : "text-secondary"}`}>
                          {rate === null ? "–" : `${rate}%`}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 items-center">
                        {/* Przegrane — pasek rośnie w lewo od środka */}
                        <div className="flex items-center justify-end gap-1.5 pr-px border-r border-foreground/40">
                          <span className="text-[11px] font-black font-barlow-condensed text-red-500">{r.lost}</span>
                          <motion.div
                            initial={{ width: 0 }} animate={{ width: `${(r.lost / max) * 80}%` }} transition={{ duration: 0.8, delay: 0.1 * i }}
                            className="h-3 rounded-l-sm bg-red-500/70"
                          />
                        </div>
                        {/* Wygrane — pasek rośnie w prawo od środka */}
                        <div className="flex items-center gap-1.5 pl-px">
                          <motion.div
                            initial={{ width: 0 }} animate={{ width: `${(r.won / max) * 80}%` }} transition={{ duration: 0.8, delay: 0.1 * i }}
                            className="h-3 rounded-r-sm bg-green-500/70"
                          />
                          <span className="text-[11px] font-black font-barlow-condensed text-green-500">{r.won}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </>
            );
          })()}
        </button>
      </section>

      {/* Help Modal */}
      <AnimatePresence>
        {activeHelp && (
          <div className="fixed inset-0 z-[100] flex items-end justify-center px-4 pb-20 pointer-events-none">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/40 backdrop-blur-[2px] pointer-events-auto" 
              onClick={() => setActiveHelp(null)} 
            />
            <motion.div 
              initial={{ y: "100%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="relative w-full max-w-sm bg-zinc-900/90 backdrop-blur-xl border border-white/10 rounded-[2rem] p-8 shadow-[0_20px_50px_rgba(0,0,0,0.5)] pointer-events-auto overflow-hidden"
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-primary/20 to-transparent" />
              <div className="flex flex-col gap-4">
                <div className="w-12 h-1 bg-white/10 rounded-full mx-auto mb-2" />
                <h3 className="text-xl font-black uppercase italic tracking-tighter text-primary">{activeHelp.title}</h3>
                <p className="text-muted text-sm font-medium leading-relaxed">{activeHelp.desc}</p>
                <button 
                  onClick={() => setActiveHelp(null)} 
                  className="btn-primary mt-4 w-full py-4 text-sm font-black uppercase tracking-widest active:scale-95 transition-transform"
                >
                  {t.common.understand}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
