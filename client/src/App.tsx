import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  Building2,
  Coins,
  Crown,
  Sparkles,
  Users,
  Bot,
  Play,
  RotateCcw,
  ShieldAlert,
  ArrowLeftRight,
  Landmark,
  Layers,
  CheckCircle2,
  XCircle,
  Flame,
  UserX,
  Volume2,
  VolumeX,
  Lock,
  Download,
} from 'lucide-react';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';

type SoundCue = 'card' | 'property' | 'lock' | 'dark' | 'kick' | 'win';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function createSoundPlayer() {
  let ctx: AudioContext | null = null;

  const ensureCtx = () => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    return ctx;
  };

  const tone = (
    c: AudioContext,
    freq: number,
    duration: number,
    delay = 0,
    type: OscillatorType = 'triangle',
    gainPeak = 0.08
  ) => {
    const start = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  };

  return (cue: SoundCue, muted: boolean) => {
    if (muted) return;
    const c = ensureCtx();
    if (!c) return;

    if (cue === 'card') {
      tone(c, 520, 0.09, 0, 'sine', 0.06);
    } else if (cue === 'property') {
      tone(c, 440, 0.1, 0, 'triangle', 0.07);
      tone(c, 660, 0.12, 0.07, 'triangle', 0.07);
    } else if (cue === 'lock') {
      tone(c, 330, 0.11, 0, 'square', 0.05);
      tone(c, 494, 0.14, 0.08, 'triangle', 0.07);
    } else if (cue === 'dark') {
      tone(c, 220, 0.18, 0, 'sawtooth', 0.06);
      tone(c, 165, 0.22, 0.1, 'sawtooth', 0.05);
    } else if (cue === 'kick') {
      tone(c, 280, 0.12, 0, 'sawtooth', 0.06);
      tone(c, 140, 0.18, 0.09, 'sawtooth', 0.06);
    } else if (cue === 'win') {
      tone(c, 523.25, 0.14, 0, 'triangle', 0.08);
      tone(c, 659.25, 0.14, 0.12, 'triangle', 0.08);
      tone(c, 783.99, 0.22, 0.24, 'triangle', 0.09);
    }
  };
}

type CardKind = 'MONEY' | 'PROPERTY' | 'ACTION';
type PropertyColor =
  | 'BROWN'
  | 'LIGHT_BLUE'
  | 'PINK'
  | 'ORANGE'
  | 'RED'
  | 'YELLOW'
  | 'GREEN'
  | 'DARK_BLUE';

type ActionType =
  | 'PASS_GO'
  | 'DEBT_COLLECTOR'
  | 'BIRTHDAY'
  | 'SLY_DEAL'
  | 'FORCED_DEAL'
  | 'DEAL_BREAKER'
  | 'RENT'
  | 'DOUBLE_THE_RENT'
  | 'JUST_SAY_NO'
  | 'MARKET_SHUFFLE'
  | 'SHADOW_SWAP'
  | 'LOCK_BREAKER'
  | 'RENT_BLACKOUT'
  | 'NIGHT_RAID'
  | 'DARK_CONTRACT';

interface Card {
  id: string;
  title: string;
  kind: CardKind;
  value: number;
  color?: PropertyColor;
  actionType?: ActionType;
  isBlackCard?: boolean;
}

interface PublicPlayer {
  id: string;
  name: string;
  isConnected: boolean;
  isBot?: boolean;
  handCount: number;
  bank: Card[];
  bankTotal: number;
  properties: Partial<Record<PropertyColor, Card[]>>;
  lockedColors?: PropertyColor[];
  completedSetsCount: number;
  rentMultiplier?: number;
  rentBlackout?: boolean;
}

interface GameState {
  roomId: string;
  hostId: string;
  started: boolean;
  winnerId?: string;
  winSetsRequired?: number;
  currentTurnPlayerId: string;
  actionsRemaining: number;
  mustDiscard: boolean;
  deckCount: number;
  myHand: Card[];
  players: PublicPlayer[];
  logs: { id: string; text: string }[];
}

const COLOR_BADGES: Record<PropertyColor, { label: string; bg: string; req: number }> = {
  BROWN: { label: 'بني', bg: 'bg-amber-800 text-amber-100', req: 2 },
  DARK_BLUE: { label: 'أزرق غامق', bg: 'bg-blue-900 text-blue-100', req: 2 },
  LIGHT_BLUE: { label: 'سماوي', bg: 'bg-sky-500/80 text-white', req: 3 },
  PINK: { label: 'وردي', bg: 'bg-pink-600/80 text-white', req: 3 },
  ORANGE: { label: 'برتقالي', bg: 'bg-orange-500/80 text-white', req: 3 },
  RED: { label: 'أحمر', bg: 'bg-rose-600/80 text-white', req: 3 },
  YELLOW: { label: 'أصفر', bg: 'bg-yellow-500/80 text-slate-950', req: 3 },
  GREEN: { label: 'أخضر', bg: 'bg-emerald-600/80 text-white', req: 3 },
};

const ACTION_DESCRIPTIONS: Partial<Record<ActionType, string>> = {
  PASS_GO: 'تسحب كرتين إضافيين فوراً',
  MARKET_SHUFFLE: 'يعيد خلط السوق مع كومة الرمي وتسحب كرتين',
  RENT: 'تحصّل 2M / 4M / 7M إيجاراً من الخصم حسب عقاراتك',
  DOUBLE_THE_RENT: 'يضاعف قيمة كرت الإيجار القادم (x2)',
  FORCED_DEAL: 'يبادل عقارك غير المكتمل بعقار للخصم',
  DEAL_BREAKER: 'يسرق مجموعة عقارية مكتملة غير مقفلة من الخصم',
  SLY_DEAL: 'يسرق عقاراً غير مكتمل وغير مقفل من الخصم',
  DEBT_COLLECTOR: 'يطلب 5M مباشرة من الخصم المستهدف',
  BIRTHDAY: 'يجمع 2M من كل لاعب آخر على الطاولة',
  SHADOW_SWAP: 'يبدّل كامل رصيد البنك بينك وبين الخصم المستهدف',
  LOCK_BREAKER: 'يكسر قفل مجموعة مكتملة للخصم ويسرقها بالكامل',
  RENT_BLACKOUT: 'يمنع الخصم المستهدف من تحصيل الإيجار حتى دوره القادم',
  NIGHT_RAID: 'يسحب ورقة عشوائية من يد الخصم المستهدف',
  DARK_CONTRACT: 'تدفع 3M من بنكك مقابل سحب 3 كروت إضافية',
  JUST_SAY_NO: 'يصد أي هجوم أو دين تلقائياً عند استهدافك',
};

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [playerName, setPlayerName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [roomId, setRoomId] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [token, setToken] = useState('');
  const [state, setState] = useState<GameState | null>(null);
  const [targetId, setTargetId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [muted, setMuted] = useState(false);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [installTip, setInstallTip] = useState('');

  const playSoundRef = useRef(createSoundPlayer());
  const prevTopLogIdRef = useRef<string | null>(null);
  const prevWinnerIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) setIsInstalled(true);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      setInstallTip('');
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setInstallTip('');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    const s = io(SERVER_URL);
    setSocket(s);

    s.on('room:created', (data: { roomId: string; playerId: string; token: string }) => {
      setRoomId(data.roomId);
      setPlayerId(data.playerId);
      setToken(data.token);
      setErrorMsg('');
      playSoundRef.current('card', muted);
    });

    s.on('room:kicked', (data?: { reason?: string }) => {
      playSoundRef.current('kick', muted);
      setState(null);
      setRoomId('');
      setPlayerId('');
      setToken('');
      setTargetId('');
      setErrorMsg(data?.reason || 'تم طردك من الغرفة بواسطة المضيف.');
      setTimeout(() => setErrorMsg(''), 4500);
    });

    s.on('state:sync', (newState: GameState) => {
      setState(newState);
      setRoomId(newState.roomId);
      setErrorMsg('');

      if (newState.winnerId && newState.winnerId !== prevWinnerIdRef.current) {
        playSoundRef.current('win', muted);
      } else {
        const topLog = newState.logs[0];
        if (topLog && topLog.id !== prevTopLogIdRef.current) {
          const txt = topLog.text;
          if (txt.includes('🔒')) playSoundRef.current('lock', muted);
          else if (txt.includes('⚫') || txt.includes('🔀')) playSoundRef.current('dark', muted);
          else if (txt.includes('أنزل')) playSoundRef.current('property', muted);
          else playSoundRef.current('card', muted);
        }
      }

      prevWinnerIdRef.current = newState.winnerId;
      prevTopLogIdRef.current = newState.logs[0]?.id ?? null;
    });

    s.on('action:error', (err: { message: string }) => {
      setErrorMsg(err.message);
      setTimeout(() => setErrorMsg(''), 3500);
    });

    return () => {
      s.disconnect();
    };
  }, [muted]);

  const winTarget = state?.winSetsRequired ?? 5;
  const me = state?.players.find((p) => p.id === playerId);
  const opponents = state?.players.filter((p) => p.id !== playerId) || [];
  const isMyTurn = state?.currentTurnPlayerId === playerId;
  const isHost = state?.hostId === playerId;
  const winner = state?.players.find((p) => p.id === state?.winnerId);

  useEffect(() => {
    if (opponents.length > 0 && (!targetId || !opponents.some((o) => o.id === targetId))) {
      setTargetId(opponents[0].id);
    } else if (opponents.length === 0 && targetId) {
      setTargetId('');
    }
  }, [opponents, targetId]);

  const handleInstallApp = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        setInstallPrompt(null);
        setInstallTip('');
      }
      return;
    }

    setInstallTip(
      'إذا لم تظهر نافذة التثبيت تلقائياً: افتح قائمة المتصفح (⋯ أو ⋮) واختر "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية".'
    );
    setTimeout(() => setInstallTip(''), 5000);
  };

  const handleCreate = () => {
    socket?.emit('room:create', { playerName });
  };

  const handleJoin = () => {
    if (!joinCode.trim()) return;
    socket?.emit('room:join', { roomId: joinCode, playerName });
  };

  const handleAddBot = () => {
    socket?.emit('room:add_bot', { roomId, token });
  };

  const handleKickPlayer = (targetPlayerId: string) => {
    if (!isHost || !targetPlayerId || targetPlayerId === playerId) return;
    playSoundRef.current('kick', muted);
    socket?.emit('room:kick', { roomId, token, targetPlayerId });
  };

  const handleStart = () => {
    socket?.emit('game:start', { roomId, token });
  };

  const handleRestart = () => {
    prevWinnerIdRef.current = undefined;
    socket?.emit('game:restart', { roomId, token });
  };

  const playCard = (cardId: string, playAs: 'BANK' | 'PROPERTY' | 'ACTION') => {
    socket?.emit('turn:play_card', {
      roomId,
      token,
      cardId,
      playAs,
      targetPlayerId: targetId,
    });
  };

  const discardCard = (cardId: string) => {
    socket?.emit('turn:discard', { roomId, token, cardId });
  };

  const passTurn = () => {
    socket?.emit('turn:pass', { roomId, token });
  };

  const installAppButton = !isInstalled ? (
    <button
      type="button"
      onClick={handleInstallApp}
      className="rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
      title="تثبيت Dark Deals كتطبيق على الجهاز"
    >
      <Download className="w-4 h-4 text-sky-300" />
      <span>تثبيت التطبيق</span>
    </button>
  ) : null;

  const soundToggleButton = (
    <button
      type="button"
      onClick={() => setMuted((prev) => !prev)}
      className="rounded-xl bg-slate-200/10 hover:bg-slate-200/20 border border-slate-200/15 text-slate-200 px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
      title={muted ? 'تشغيل المؤثرات الصوتية' : 'كتم المؤثرات الصوتية'}
    >
      {muted ? (
        <VolumeX className="w-4 h-4 text-rose-300" />
      ) : (
        <Volume2 className="w-4 h-4 text-sky-300" />
      )}
      <span>{muted ? 'الصوت مكتوم' : 'الصوت مفعّل'}</span>
    </button>
  );

  if (!state) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-gradient-to-br from-[#060B19] via-[#0B152C] to-[#112042] text-slate-100 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md rounded-3xl bg-slate-900/75 border border-slate-200/15 backdrop-blur-xl p-8 shadow-2xl space-y-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">الفوز: {winTarget} مجموعات مقفلة</span>
            <div className="flex items-center gap-2">
              {installAppButton}
              {soundToggleButton}
            </div>
          </div>

          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-300/20 text-sky-300 mb-1">
              <Building2 className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-50">Dark Deals</h1>
            <p className="text-sm text-slate-300/80">
              أكمل واقفل {winTarget} مجموعات من الأحياء والمحطات السعودية قبل خصومك للفوز!
            </p>
          </div>

          {installTip && (
            <div className="rounded-xl bg-sky-500/15 border border-sky-400/30 px-4 py-2.5 text-xs text-sky-200">
              {installTip}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                اسمك في اللعبة
              </label>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="مثال: حمزة"
                className="w-full rounded-xl bg-slate-950/70 border border-slate-200/15 px-4 py-3 text-sm text-slate-100 placeholder-slate-400/60 focus:outline-none focus:border-sky-400/60"
              />
            </div>

            <button
              onClick={handleCreate}
              className="w-full rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-bold py-3 text-sm shadow-lg shadow-sky-900/40 transition cursor-pointer"
            >
              إنشاء غرفة جديدة
            </button>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-slate-200/15" />
              <span className="shrink mx-3 text-xs text-slate-400">أو انضم لغرفة</span>
              <div className="flex-grow border-t border-slate-200/15" />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                maxLength={4}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="رمز الغرفة"
                className="flex-1 rounded-xl bg-slate-950/70 border border-slate-200/15 px-4 py-3 text-sm text-center font-mono tracking-widest uppercase text-slate-100 placeholder-slate-400/60 focus:outline-none focus:border-sky-400/60"
              />
              <button
                onClick={handleJoin}
                className="rounded-xl bg-slate-200/90 hover:bg-white text-slate-900 font-bold px-5 py-3 text-sm transition cursor-pointer"
              >
                دخول
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!state.started) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-gradient-to-br from-[#060B19] via-[#0B152C] to-[#112042] text-slate-100 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-lg rounded-3xl bg-slate-900/75 border border-slate-200/15 backdrop-blur-xl p-7 shadow-2xl space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200/10 pb-4 gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                <Users className="w-5 h-5 text-sky-400" />
                صالة الانتظار • Dark Deals
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                يزيد حجم الورق تلقائياً مع زيادة اللاعبين • الفوز بـ {winTarget} مجموعات مقفلة
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {installAppButton}
              {soundToggleButton}
              <div className="rounded-2xl bg-slate-200/10 border border-slate-200/20 px-4 py-2 text-center">
                <div className="text-[10px] text-slate-300">رمز الغرفة</div>
                <div className="text-xl font-black font-mono tracking-widest text-sky-300">
                  {state.roomId}
                </div>
              </div>
            </div>
          </div>

          {installTip && (
            <div className="rounded-xl bg-sky-500/15 border border-sky-400/30 px-4 py-2.5 text-xs text-sky-200">
              {installTip}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-4 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2.5">
            {state.players.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-2xl bg-slate-950/60 border border-slate-200/10 px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-300/20 flex items-center justify-center text-sky-300 font-bold">
                    {p.isBot ? <Bot className="w-4 h-4" /> : p.name.charAt(0)}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-100 flex items-center gap-2">
                      <span>{p.name}</span>
                      {p.id === state.hostId && (
                        <span className="text-[10px] rounded-full bg-amber-400/15 text-amber-300 px-2 py-0.5 border border-amber-300/20">
                          المضيف
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    جاهز
                  </span>
                  {isHost && p.id !== state.hostId && (
                    <button
                      onClick={() => handleKickPlayer(p.id)}
                      className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 px-2.5 py-1 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                      title={`طرد ${p.name}`}
                    >
                      <UserX className="w-3.5 h-3.5" />
                      طرد
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {isHost ? (
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                onClick={handleAddBot}
                className="flex-1 rounded-xl bg-slate-200/10 hover:bg-slate-200/20 border border-slate-200/20 text-slate-100 font-semibold py-3 text-sm flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Bot className="w-4 h-4 text-sky-300" />
                إضافة بوت ذكي
              </button>
              <button
                onClick={handleStart}
                className="flex-1 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-bold py-3 text-sm flex items-center justify-center gap-2 shadow-lg shadow-sky-900/40 transition cursor-pointer"
              >
                <Play className="w-4 h-4" />
                بدء اللعبة
              </button>
            </div>
          ) : (
            <div className="text-center text-xs text-slate-400 py-2">
              بانتظار المضيف لبدء اللعبة...
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-gradient-to-br from-[#060B19] via-[#0B152C] to-[#112042] text-slate-100 p-4 md:p-6 space-y-5"
    >
      {/* Winner Overlay */}
      {winner && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-sky-300/25 p-8 text-center shadow-2xl space-y-5">
            <div className="w-16 h-16 rounded-2xl bg-amber-400/15 border border-amber-300/30 text-amber-300 flex items-center justify-center mx-auto">
              <Crown className="w-9 h-9" />
            </div>
            <div className="space-y-1">
              <h2 className="text-2xl font-black text-white">انتهت الجولة!</h2>
              <p className="text-base text-sky-300 font-bold">🏆 الفائز هو {winner.name}</p>
              <p className="text-xs text-slate-400">
                أكمل وقفل {winTarget} مجموعات عقارية بنجاح
              </p>
            </div>
            {isHost ? (
              <button
                onClick={handleRestart}
                className="w-full rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-bold py-3 text-sm flex items-center justify-center gap-2 shadow-lg transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                لعب جولة جديدة
              </button>
            ) : (
              <p className="text-xs text-slate-400">بانتظار المضيف لبدء جولة جديدة...</p>
            )}
          </div>
        </div>
      )}

      {/* Top Bar */}
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900/70 border border-slate-200/15 px-5 py-3.5 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-black text-slate-100 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-sky-400" />
            Dark Deals
          </span>
          <span className="text-xs rounded-lg bg-slate-200/10 px-2.5 py-1 font-mono text-sky-300">
            غرفة: {state.roomId}
          </span>
          <span className="text-xs rounded-lg bg-slate-200/10 px-2.5 py-1 text-slate-300 flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-sky-300" />
            المتبقي: {state.deckCount}
          </span>
          <span className="text-xs rounded-lg bg-amber-400/10 border border-amber-300/20 px-2.5 py-1 text-amber-300 font-semibold">
            الفوز: {winTarget} مجموعات مقفلة
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {installAppButton}
          {soundToggleButton}

          {isMyTurn ? (
            <span className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 px-3.5 py-1.5 text-xs font-bold">
              دورك الآن • الحركات المتبقية: {state.actionsRemaining}
            </span>
          ) : (
            <span className="rounded-xl bg-slate-200/10 text-slate-300 px-3.5 py-1.5 text-xs">
              بانتظار دور الخصم...
            </span>
          )}

          {isMyTurn && (
            <button
              onClick={passTurn}
              className="rounded-xl bg-slate-200/90 hover:bg-white text-slate-950 font-bold px-4 py-1.5 text-xs transition cursor-pointer"
            >
              إنهاء الدور
            </button>
          )}
        </div>
      </div>

      {installTip && (
        <div className="max-w-7xl mx-auto rounded-xl bg-sky-500/15 border border-sky-400/30 px-4 py-2.5 text-xs text-sky-200">
          {installTip}
        </div>
      )}

      {errorMsg && (
        <div className="max-w-7xl mx-auto rounded-xl bg-rose-500/15 border border-rose-400/30 px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Opponents */}
      <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {opponents.map((opp) => {
          const isSelected = targetId === opp.id;
          const locked = opp.lockedColors || [];
          return (
            <div
              key={opp.id}
              onClick={() => setTargetId(opp.id)}
              className={`rounded-2xl p-4 border transition cursor-pointer ${
                isSelected
                  ? 'bg-slate-900/90 border-sky-400/60 shadow-lg shadow-sky-950/50'
                  : 'bg-slate-900/55 border-slate-200/10 hover:border-slate-200/25'
              }`}
            >
              <div className="flex items-center justify-between mb-3 gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-sm text-slate-100">{opp.name}</span>
                  {isSelected && (
                    <span className="text-[10px] rounded-full bg-sky-500/20 text-sky-300 px-2 py-0.5 border border-sky-400/30">
                      الهدف المحدد
                    </span>
                  )}
                  {opp.rentBlackout && (
                    <span className="text-[10px] rounded-full bg-zinc-800 text-amber-300 px-2 py-0.5 border border-amber-400/30">
                      حظر إيجار
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-300 shrink-0">
                  <span className="text-sky-300 font-bold">
                    {opp.completedSetsCount}/{winTarget}
                  </span>
                  <span className="flex items-center gap-1 text-emerald-300 font-bold">
                    <Coins className="w-3.5 h-3.5" />
                    {opp.bankTotal}M
                  </span>
                  <span>• {opp.handCount}</span>
                  {isHost && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleKickPlayer(opp.id);
                      }}
                      className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 px-2 py-0.5 text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer"
                      title={`طرد ${opp.name}`}
                    >
                      <UserX className="w-3 h-3" />
                      طرد
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 min-h-[28px]">
                {Object.entries(opp.properties).map(([color, cards]) => {
                  const pColor = color as PropertyColor;
                  const cfg = COLOR_BADGES[pColor];
                  const count = cards?.length || 0;
                  if (count === 0) return null;
                  const isLocked = locked.includes(pColor);
                  return (
                    <span
                      key={color}
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1 ${cfg.bg}`}
                    >
                      {isLocked && <Lock className="w-3 h-3" />}
                      {cfg.label} ({count}/{cfg.req})
                    </span>
                  );
                })}
                {Object.keys(opp.properties).length === 0 && (
                  <span className="text-xs text-slate-500">لا توجد عقارات بعد</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* My Board + Logs */}
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-slate-900/75 border border-slate-200/15 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/10 pb-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-bold text-slate-100">ممتلكاتي وبنكي</h3>
              {me && (me.rentMultiplier || 1) > 1 && (
                <span className="text-xs rounded-lg bg-amber-400/15 border border-amber-300/30 text-amber-300 px-2.5 py-0.5 font-bold">
                  ⚡ مضاعف الإيجار نشط (x{me.rentMultiplier})
                </span>
              )}
              {me?.rentBlackout && (
                <span className="text-xs rounded-lg bg-zinc-800 border border-amber-400/30 text-amber-300 px-2.5 py-0.5 font-bold">
                  ⚫ حظر إيجار نشط عليك
                </span>
              )}
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-emerald-300 font-bold">
                <Landmark className="w-4 h-4" />
                البنك: {me?.bankTotal ?? 0}M
              </span>
              <span className="text-sky-300 font-bold">
                المجموعات المقفلة: {me?.completedSetsCount ?? 0} / {winTarget}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {me &&
              Object.entries(me.properties).map(([color, cards]) => {
                const pColor = color as PropertyColor;
                const cfg = COLOR_BADGES[pColor];
                const count = cards?.length || 0;
                if (count === 0) return null;
                const complete = count >= cfg.req;
                const isLocked = Boolean(me.lockedColors?.includes(pColor));
                return (
                  <div
                    key={color}
                    className={`rounded-xl p-3 border ${
                      isLocked || complete
                        ? 'border-amber-300/50 bg-slate-800/90'
                        : 'border-slate-200/10 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${cfg.bg}`}>
                        {cfg.label}
                      </span>
                      <span className="text-xs font-bold text-slate-200">
                        {count}/{cfg.req}
                      </span>
                    </div>
                    {(isLocked || complete) && (
                      <div className="text-[10px] text-amber-300 font-bold mt-1 flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        <span>مجموعة مقفلة</span>
                      </div>
                    )}
                  </div>
                );
              })}
            {(!me || Object.keys(me.properties).length === 0) && (
              <div className="col-span-full text-xs text-slate-400 py-4 text-center">
                أنزل كروت الأحياء والمحطات السعودية من يدك لبناء وقفل {winTarget} مجموعات هنا
              </div>
            )}
          </div>
        </div>

        {/* Activity Log */}
        <div className="rounded-2xl bg-slate-900/75 border border-slate-200/15 p-5 flex flex-col max-h-60">
          <h3 className="font-bold text-sm text-slate-200 mb-3 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            سجل الأحداث
          </h3>
          <div className="space-y-2 overflow-y-auto pr-1 text-xs text-slate-300">
            {state.logs.map((log) => (
              <div
                key={log.id}
                className="rounded-lg bg-slate-950/60 border border-slate-200/5 px-3 py-2 leading-relaxed"
              >
                {log.text}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* My Hand */}
      <div className="max-w-7xl mx-auto rounded-2xl bg-slate-900/80 border border-slate-200/15 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-slate-100">كروتي ({state.myHand.length} / 7)</h3>
          {state.mustDiscard && isMyTurn && (
            <span className="text-xs font-bold text-rose-300">
              تخلص من الكروت الزائدة عن 7 لانتقال الدور تلقائياً
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {state.myHand.map((card) => {
            const propCfg = card.color ? COLOR_BADGES[card.color] : null;
            const isMoney = card.kind === 'MONEY';
            const isProperty = card.kind === 'PROPERTY';
            const isAction = card.kind === 'ACTION';
            const isBlack = Boolean(card.isBlackCard);

            const cardShellStyle = isBlack
              ? 'bg-gradient-to-b from-zinc-950 via-neutral-950 to-black border-amber-400/50 hover:border-amber-300 shadow-amber-950/40'
              : isMoney
              ? 'bg-gradient-to-b from-emerald-950/85 via-slate-900/90 to-slate-950 border-emerald-400/35 hover:border-emerald-300/65'
              : isProperty
              ? 'bg-gradient-to-b from-slate-800/90 via-slate-900/90 to-slate-950 border-slate-200/20 hover:border-sky-300/60'
              : 'bg-gradient-to-b from-indigo-950/80 via-slate-900/90 to-slate-950 border-sky-300/30 hover:border-sky-300/65';

            return (
              <div
                key={card.id}
                className={`rounded-2xl border overflow-hidden flex flex-col justify-between shadow-lg transition duration-200 hover:-translate-y-0.5 ${cardShellStyle}`}
              >
                {isBlack ? (
                  <div className="h-2.5 w-full bg-gradient-to-r from-zinc-900 via-amber-500 to-zinc-900" />
                ) : isProperty && propCfg ? (
                  <div className={`h-2.5 w-full ${propCfg.bg}`} />
                ) : isMoney ? (
                  <div className="h-2.5 w-full bg-gradient-to-r from-emerald-500 to-teal-400" />
                ) : (
                  <div className="h-2.5 w-full bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-400" />
                )}

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold rounded-lg bg-slate-200/10 border border-slate-200/15 text-sky-200 px-2.5 py-0.5">
                        {card.value}M
                      </span>

                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider rounded-md px-2 py-0.5 border ${
                          isBlack
                            ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                            : 'bg-slate-950/70 border-slate-200/10 text-slate-300'
                        }`}
                      >
                        {isBlack
                          ? 'ورقة ظلام'
                          : isMoney
                          ? 'بنك / مال'
                          : isProperty
                          ? 'عقار سعودي'
                          : 'أكشن'}
                      </span>
                    </div>

                    <div className="rounded-xl bg-slate-950/70 border border-slate-200/10 p-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-extrabold text-white text-sm leading-snug">
                          {card.title}
                        </div>
                        {propCfg && (
                          <div className="text-[11px] text-slate-300/85 mt-0.5">
                            مجموعة {propCfg.label} (يلزم {propCfg.req})
                          </div>
                        )}
                      </div>

                      <div className="w-10 h-10 rounded-xl bg-slate-200/10 border border-slate-200/15 flex items-center justify-center shrink-0">
                        {isBlack ? (
                          <Flame className="w-5 h-5 text-amber-400" />
                        ) : isMoney ? (
                          <Coins className="w-5 h-5 text-emerald-300" />
                        ) : isProperty ? (
                          <Building2 className="w-5 h-5 text-sky-300" />
                        ) : (
                          <Sparkles className="w-5 h-5 text-amber-300" />
                        )}
                      </div>
                    </div>

                    {isAction && card.actionType && ACTION_DESCRIPTIONS[card.actionType] && (
                      <p className="text-[11px] text-slate-200/80 leading-relaxed bg-slate-950/50 rounded-lg px-2.5 py-1.5 border border-slate-200/5">
                        {ACTION_DESCRIPTIONS[card.actionType]}
                      </p>
                    )}
                  </div>

                  {isMyTurn && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {state.mustDiscard ? (
                        <button
                          onClick={() => discardCard(card.id)}
                          className="w-full rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-bold py-1.5 cursor-pointer"
                        >
                          تخلص من الكرت
                        </button>
                      ) : (
                        <>
                          {card.kind === 'PROPERTY' && (
                            <button
                              onClick={() => playCard(card.id, 'PROPERTY')}
                              className="flex-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-bold py-1.5 cursor-pointer"
                            >
                              إنزال كعقار
                            </button>
                          )}
                          {card.kind === 'ACTION' && card.actionType !== 'JUST_SAY_NO' && (
                            <button
                              onClick={() => playCard(card.id, 'ACTION')}
                              className={`flex-1 rounded-lg text-xs font-bold py-1.5 flex items-center justify-center gap-1 cursor-pointer ${
                                isBlack
                                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                  : 'bg-sky-500 hover:bg-sky-400 text-white'
                              }`}
                            >
                              <ArrowLeftRight className="w-3 h-3" />
                              تنفيذ
                            </button>
                          )}
                          {card.kind !== 'PROPERTY' && (
                            <button
                              onClick={() => playCard(card.id, 'BANK')}
                              className="flex-1 rounded-lg bg-slate-200/15 hover:bg-slate-200/25 text-slate-100 text-xs font-semibold py-1.5 cursor-pointer"
                            >
                              إيداع بالبنك
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}