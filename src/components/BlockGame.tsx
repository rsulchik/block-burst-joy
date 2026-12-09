import { memo, useCallback, useEffect, useRef, useState, forwardRef } from "react";
import {
  SIZE,
  type Board,
  type Piece,
  type Shape,
  applyClears,
  canPlace,
  clearScore,
  difficultyFromScore,
  emptyBoard,
  findClears,
  hasAnyMove,
  place,
} from "@/lib/blast";
import { generateDailyTriple, generateTriple } from "@/lib/piece-generator";
import {
  loadSoundPref,
  setSoundOn,
  sfxButton,
  sfxClear,
  sfxCombo,
  sfxGameOver,
  sfxInvalid,
  sfxNewPieces,
  sfxPickup,
  sfxPlace,
  startMenuMusic,
  stopMenuMusic,
  unlockAudio,
  sfxHover,
  sfxClick,
  sfxSuccess,
  sfxSlide,
} from "@/lib/audio";
import {
  getSessionUser,
  logout as authLogout,
  formatPhoneDisplay,
  updateProfileName,
  type AuthUser,
} from "@/lib/auth-supabase";
import {
  saveGame,
  loadGame,
  clearSave as clearGameSave,
  saveBestScore,
  loadBestScore,
  syncBestScore,
  saveDailyLeaderboardScore,
  syncDailyLeaderboardScore,
  syncGame,
  getLeaderboard,
  getAllTimeLeaderboard,
  type LeaderboardEntry,
} from "@/lib/storage-supabase";
import {
  initPushNotifications,
  scheduleDailyReminder,
  sendAchievementNotification,
  getTodayTasks,
  completeTask,
  getWalletBalance,
  claimDailyLeaderboardRewards,
  settleDailyTaskDraws,
  getPendingWalletWithdrawal,
  getAdminWithdrawalRequests,
  getPendingAdminWalletCreditEvents,
  getAdminRewardHistory,
  getAdminAdViewStats,
  getAdminScorePlayers,
  adminAddLeaderboardPoints,
  requestWalletWithdrawal,
  processWalletWithdrawal,
  getMyReferrals,
  recordReferralAdView,
  type DailyTask,
  type AdminWalletCreditEvent,
  type AdminAdViewStat,
  type AdminScorePlayer,
  type AdminScoreAdjustment,
  type WalletWithdrawalRequest,
  type AdminWithdrawalRequest,
  type ReferralPlayer,
  ADMIN_USER_ID,
} from "@/lib/notifications";
import { usePWAInstall } from "@/hooks/usePWAInstall";
import AuthScreen from "@/components/AuthScreen";
import { initializeAds, prepareStartAd, prepareUndoRewardAd, showStartAd, showUndoRewardAd } from "@/lib/ads";
import { dailyDateKey, dailySeedFor, LANGUAGE_KEY, tr, type Language } from "@/lib/i18n";
import { Capacitor } from "@capacitor/core";

const TUTORIAL_KEY = "blockblast_tutorial";
/** Matches `.board-frame` padding (`p-2` = 8px). */
const BOARD_PAD = 8;

function dailyCountdown() {
  const now = new Date();
  const nextResetUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const secondsLeft = Math.max(0, Math.ceil((nextResetUtc - now.getTime()) / 1000));
  const hours = Math.floor(secondsLeft / 3600);
  const minutes = Math.floor((secondsLeft % 3600) / 60);
  const seconds = secondsLeft % 60;

  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

const DAILY_TOP_THREE_KEY = "blockblast.daily-top-three.v1";

function notifyNewDailyTopThree(entries: LeaderboardEntry[]) {
  if (typeof window === "undefined") return;
  const storageKey = `${DAILY_TOP_THREE_KEY}:${new Date().toISOString().slice(0, 10)}`;

  const currentIds = entries
    .slice(0, 3)
    .map((entry) => entry.userId)
    .filter((id) => !id.startsWith("leaderboard-entry-"));
  if (currentIds.length === 0) return;

  let previousIds: string[] | null = null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.every((id) => typeof id === "string")) {
        previousIds = parsed;
      }
    }
    window.localStorage.setItem(storageKey, JSON.stringify(currentIds));
  } catch {
    return;
  }

  // The first load establishes a baseline and should not notify about every
  // existing winner. Later refreshes notify only for a genuinely new entrant.
  if (!previousIds) return;
  const newcomers = entries
    .slice(0, 3)
    .filter((entry) => currentIds.includes(entry.userId) && !previousIds.includes(entry.userId));
  if (newcomers.length === 0) return;

  const names = newcomers.map((entry) => entry.name).join(", ");
  void sendAchievementNotification(
    "Новый игрок в топ-3",
    `${names} вошёл в тройку лидеров дня.`,
  );
}

function boardMetrics(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  const pad = BOARD_PAD;
  const cs = (rect.width - pad * 2) / SIZE;
  return { rect, pad, cs };
}

type Screen = "menu" | "game" | "over" | "profile" | "leaderboard";
type GameTheme = "classic" | "sunset" | "ocean" | "neon";

const PROFILE_STATS_PREFIX = "blockblast.profile.v1:";
const GAME_THEMES: { id: GameTheme; name: string; description: string; colors: [string, string, string] }[] = [
  { id: "classic", name: "Klassik", description: "Ýagty we tanyş", colors: ["#ff6b5f", "#f7c948", "#34d399"] },
  { id: "sunset", name: "Gün ýaşmagy", description: "Ýyly reňkler", colors: ["#ff8b5e", "#ff4f8b", "#a855f7"] },
  { id: "ocean", name: "Okean", description: "Sowuk tolkunlar", colors: ["#38bdf8", "#2dd4bf", "#6366f1"] },
  { id: "neon", name: "Neon", description: "Gijeki şöhle", colors: ["#d946ef", "#22d3ee", "#a3e635"] },
];

function randomGameTheme(): GameTheme {
  const item = GAME_THEMES[Math.floor(Math.random() * GAME_THEMES.length)];
  return item?.id ?? "classic";
}

type DragGhost = {
  slot: number;
  piece: Piece;
  target: { row: number; col: number } | null;
  valid: boolean;
};

type DragState = DragGhost;
type TutorialStep = "drag" | "placed" | null;

type ProfileStats = {
  games: number;
  lines: number;
  combos: number;
  best: number;
};

type DailyMissionKey = "games_10" | "score_2222" | "score_3333" | "combo_2_5" | "combo_3_3";

type DailyMissionProgress = {
  date: string;
  games: number;
  combo2: number;
  combo3: number;
  score: number;
};

type DailyMission = DailyTask & {
  task_key: DailyMissionKey;
  target_value: number;
  completed: boolean;
};

const DAILY_MISSION_PROGRESS_PREFIX = "blockblast.daily-missions.v1:";

const DAILY_MISSION_DEFINITIONS = [
  { task_key: "games_10", target_value: 10, reward_points: 0, title: "Play 10 games" },
  { task_key: "score_2222", target_value: 2222, reward_points: 0, title: "Score 2222 points" },
  { task_key: "score_3333", target_value: 3333, reward_points: 0, title: "Score 3333 points" },
  { task_key: "combo_2_5", target_value: 5, reward_points: 0, title: "Make 5 double combos" },
  { task_key: "combo_3_3", target_value: 3, reward_points: 0, title: "Make 3 triple combos" },
] as const satisfies ReadonlyArray<{ task_key: DailyMissionKey; target_value: number; reward_points: number; title: string }>;

function dailyMissionDate() {
  return new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function emptyDailyMissionProgress(): DailyMissionProgress {
  return { date: dailyMissionDate(), games: 0, combo2: 0, combo3: 0, score: 0 };
}

function dailyMissionProgressKey(userId: string) {
  return `${DAILY_MISSION_PROGRESS_PREFIX}${userId}`;
}

function loadDailyMissionProgress(userId: string): DailyMissionProgress {
  const empty = emptyDailyMissionProgress();
  if (typeof window === "undefined") return empty;

  try {
    const raw = window.localStorage.getItem(dailyMissionProgressKey(userId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DailyMissionProgress>;
    if (parsed.date !== empty.date) return empty;
    return {
      date: empty.date,
      games: Math.max(0, Number(parsed.games) || 0),
      combo2: Math.max(0, Number(parsed.combo2) || 0),
      combo3: Math.max(0, Number(parsed.combo3) || 0),
      score: Math.max(0, Number(parsed.score) || 0),
    };
  } catch {
    return empty;
  }
}

function saveDailyMissionProgress(userId: string, progress: DailyMissionProgress) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(dailyMissionProgressKey(userId), JSON.stringify(progress));
  } catch {
    // The server still protects duplicate claims if local storage is unavailable.
  }
}

function missionProgressValue(progress: DailyMissionProgress, taskKey: string) {
  if (taskKey === "games_10") return progress.games;
  if (taskKey === "combo_2_5") return progress.combo2;
  if (taskKey === "combo_3_3") return progress.combo3;
  return progress.score;
}

function dailyMissionTitleKey(taskKey: string) {
  if (taskKey === "games_10") return "Play 10 games";
  if (taskKey === "score_2222") return "Score 2222 points";
  if (taskKey === "score_3333") return "Score 3333 points";
  if (taskKey === "combo_2_5") return "Make 5 double combos";
  return "Make 3 triple combos";
}

function emptyProfileStats(): ProfileStats {
  return { games: 0, lines: 0, combos: 0, best: 0 };
}

function profileStatsKey(userId: string) {
  return `${PROFILE_STATS_PREFIX}${userId}`;
}

function loadProfileStats(userId: string, best = 0): ProfileStats {
  if (typeof window === "undefined") return { ...emptyProfileStats(), best };
  try {
    const raw = window.localStorage.getItem(profileStatsKey(userId));
    if (!raw) return { ...emptyProfileStats(), best };
    const parsed = JSON.parse(raw) as Partial<ProfileStats>;
    return {
      games: Number.isFinite(parsed.games) && (parsed.games ?? 0) >= 0 ? parsed.games! : 0,
      lines: Number.isFinite(parsed.lines) && (parsed.lines ?? 0) >= 0 ? parsed.lines! : 0,
      combos: Number.isFinite(parsed.combos) && (parsed.combos ?? 0) >= 0 ? parsed.combos! : 0,
      best: Math.max(best, Number.isFinite(parsed.best) && (parsed.best ?? 0) >= 0 ? parsed.best! : 0),
    };
  } catch {
    return { ...emptyProfileStats(), best };
  }
}

function saveProfileStats(userId: string, stats: ProfileStats) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(profileStatsKey(userId), JSON.stringify(stats));
  } catch {
    // Profile statistics remain available for the current session.
  }
}

type FloatPop = {
  id: number;
  amount: number;
  combo: boolean;
  x: number;
  y: number;
};

type Particle = {
  id: number;
  x: number;
  y: number;
  color: string;
  size: number;
  tx: number;
  ty: number;
  duration: number;
};

type BoardCellProps = {
  cell: number | null;
  isClearing: boolean;
  isGhost: boolean;
  isBad: boolean;
};

const BoardCell = memo(function BoardCell({ cell, isClearing, isGhost, isBad }: BoardCellProps) {
  return (
    <div
      className={[
        "relative h-full w-full min-h-0 min-w-0 transition-[box-shadow,background-color,filter] duration-150",
        cell === null ? "cell-empty" : `block-face ${colorClass(cell)}`,
        isGhost ? "cell-ghost" : "",
        isBad ? "cell-bad" : "",
        isClearing ? "animate-cell-pop" : "",
      ].join(" ")}
    />
  );
});

function difficultyLabel(score: number): string | null {
  const d = difficultyFromScore(score);
  if (d < 0.2) return null;
  if (d < 0.45) return "Средний";
  if (d < 0.7) return "Сложный";
  return "Экстрим";
}

type SerializedPiece = {
  id: string;
  color: number;
  shape: {
    cells: [number, number][];
    w: number;
    h: number;
  };
};

type SavedGame = {
  board: Board;
  pieces: (SerializedPiece | null)[];
  score: number;
};

type UndoSnapshot = {
  board: Board;
  pieces: (Piece | null)[];
  score: number;
  profileStats: ProfileStats;
  dailyBatch: number;
};

function colorClass(i: number) {
  return `block-c${i}`;
}

function serializePiece(p: Piece): SerializedPiece {
  return {
    id: p.id,
    color: p.color,
    shape: {
      cells: p.shape.cells.map(([r, c]) => [r, c] as [number, number]),
      w: p.shape.w,
      h: p.shape.h,
    },
  };
}

function hydratePiece(p: SerializedPiece): Piece {
  return {
    id: p.id,
    color: p.color,
    shape: {
      cells: p.shape.cells.map(([r, c]) => [r, c] as [number, number]),
      w: p.shape.w,
      h: p.shape.h,
    },
  };
}


export default function BlockGame() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [screen, setScreen] = useState<Screen>("menu");
  const [language, setLanguage] = useState<Language>("tk");
  const [dailyMode, setDailyMode] = useState(false);
  const [board, setBoard] = useState<Board>(emptyBoard);
  const [pieces, setPieces] = useState<(Piece | null)[]>([null, null, null]);
  const [score, setScore] = useState(0);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);
  const [undoCount, setUndoCount] = useState(0);
  const [undoAdLoading, setUndoAdLoading] = useState(false);
  const [scoreAnimating, setScoreAnimating] = useState(false);
  const [best, setBest] = useState(0);
  const [dragGhost, setDragGhost] = useState<DragGhost | null>(null);
  const [clearing, setClearing] = useState<Set<string>>(new Set());
  const [shake, setShake] = useState(false);
  const [sound, setSound] = useState(true);
  const [paused, setPaused] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<TutorialStep>(null);
  const [hasSave, setHasSave] = useState(false);
  const [pops, setPops] = useState<FloatPop[]>([]);
  const [particles, setParticles] = useState<Particle[]>([]);
  const [boardFlash, setBoardFlash] = useState(false);
  const [profileStats, setProfileStats] = useState<ProfileStats>(emptyProfileStats);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [allTimeLeaderboard, setAllTimeLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardTab, setLeaderboardTab] = useState<"daily" | "allTime">("daily");
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardCountdown, setLeaderboardCountdown] = useState(dailyCountdown);
  const [walletPoints, setWalletPoints] = useState(0);
  const [withdrawalAmount, setWithdrawalAmount] = useState("");
  const [withdrawalSubmitting, setWithdrawalSubmitting] = useState(false);
  const [pendingWithdrawal, setPendingWithdrawal] = useState<WalletWithdrawalRequest | null>(null);
  const [adminWithdrawalRequests, setAdminWithdrawalRequests] = useState<AdminWithdrawalRequest[]>([]);
  const [adminRewardHistory, setAdminRewardHistory] = useState<AdminWalletCreditEvent[]>([]);
  const [adminRewardHistoryOpen, setAdminRewardHistoryOpen] = useState(false);
  const [adminAdViewStats, setAdminAdViewStats] = useState<AdminAdViewStat[]>([]);
  const [adminAdViewStatsOpen, setAdminAdViewStatsOpen] = useState(false);
  const [adminScorePlayers, setAdminScorePlayers] = useState<AdminScorePlayer[]>([]);
  const [adminScorePlayerId, setAdminScorePlayerId] = useState("");
  const [adminScoreAmount, setAdminScoreAmount] = useState("");
  const [adminScoreSubmitting, setAdminScoreSubmitting] = useState(false);
  const [adminScoreFeedback, setAdminScoreFeedback] = useState<"success" | "error" | null>(null);
  const [adminScoreResult, setAdminScoreResult] = useState<AdminScoreAdjustment | null>(null);
  const [adminScoreErrorMessage, setAdminScoreErrorMessage] = useState("");
  const [adminWithdrawalProcessing, setAdminWithdrawalProcessing] = useState<string | null>(null);
  const [adminWithdrawalActionError, setAdminWithdrawalActionError] = useState(false);
  const [withdrawalFeedback, setWithdrawalFeedback] = useState<"submitted" | "error" | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<"saved" | "error" | null>(null);
  const [referrals, setReferrals] = useState<ReferralPlayer[]>([]);
  const [referralsLoading, setReferralsLoading] = useState(false);
  const [adLoading, setAdLoading] = useState(false);
  const [adProgress, setAdProgress] = useState(0);
  const [adUnavailable, setAdUnavailable] = useState(false);
  const [dailyMissions, setDailyMissions] = useState<DailyMission[]>([]);
  const [dailyMissionProgress, setDailyMissionProgress] = useState<DailyMissionProgress>(emptyDailyMissionProgress);
  const [dailyMissionsOpen, setDailyMissionsOpen] = useState(false);
  const [gameTheme, setGameTheme] = useState<GameTheme>(randomGameTheme);
  const [comboBurst, setComboBurst] = useState<{ id: number; lines: number } | null>(null);
  const { isInstallable, install: installPWA } = usePWAInstall();
  const boardRef = useRef<HTMLDivElement | null>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragGhost | null>(null);
  const boardLive = useRef(board);
  const metricsCache = useRef<ReturnType<typeof boardMetrics> | null>(null);
  const lastPointer = useRef({ x: 0, y: 0 });
  const moveRaf = useRef(0);
  const popId = useRef(0);
  const particleId = useRef(0);
  const particleClearTimer = useRef(0);
  const comboBurstTimer = useRef(0);
  const comboBurstId = useRef(0);
  const pendingMoveTimer = useRef<number | null>(null);
  const gameOverTimer = useRef<number | null>(null);
  const undoCountRef = useRef(0);
  const gameOverContinueUsedRef = useRef(false);
  const undoAdLoadingRef = useRef(false);
  const tutorialTimer = useRef(0);
  const userRef = useRef<AuthUser | null>(null);
  const dailyMissionsRef = useRef<DailyMission[]>([]);
  const dailyMissionProgressRef = useRef<DailyMissionProgress>(emptyDailyMissionProgress());
  const dailyMissionClaiming = useRef(new Set<string>());
  const dailyChallengeRef = useRef<{ day: string; seed: number } | null>(null);
  const dailyBatchRef = useRef(0);
  const turnsSinceLastClear = useRef(0);
  userRef.current = user;

  const adIsLoading = adLoading || undoAdLoading;
  const displayedLeaderboard = leaderboardTab === "daily" ? leaderboard : allTimeLeaderboard;

  useEffect(() => {
    if (!adIsLoading) {
      setAdProgress(0);
      return;
    }

    setAdProgress((current) => current >= 100 ? 100 : 0);
    const jumpTimer = window.setTimeout(() => {
      setAdProgress((current) => current >= 100 ? 100 : Math.max(90, current));
    }, 5_000);
    const slowTimer = window.setInterval(() => {
      setAdProgress((current) => current >= 100 ? 100 : Math.min(99, Math.max(90, current + 1)));
    }, Math.ceil((60_000 - 5_000) / 9));

    return () => {
      window.clearTimeout(jumpTimer);
      window.clearInterval(slowTimer);
    };
  }, [adIsLoading]);
  boardLive.current = board;

  useEffect(() => {
    setLanguage(window.localStorage.getItem(LANGUAGE_KEY) === "ru" ? "ru" : "tk");
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    // Warm up AdMob immediately, in parallel with auth and profile loading.
    void initializeAds();
    void prepareStartAd();
    void prepareUndoRewardAd();
  }, []);

  const clearDrag = useCallback(() => {
    dragRef.current = null;
    metricsCache.current = null;
    if (moveRaf.current) {
      cancelAnimationFrame(moveRaf.current);
      moveRaf.current = 0;
    }
    setDragGhost(null);
  }, []);

  const claimCompletedDailyMissions = useCallback((progress: DailyMissionProgress) => {
    dailyMissionsRef.current.forEach((mission) => {
      const currentValue = missionProgressValue(progress, mission.task_key);
      if (
        mission.completed ||
        currentValue < mission.target_value ||
        !mission.id ||
        dailyMissionClaiming.current.has(mission.id)
      ) {
        return;
      }

      dailyMissionClaiming.current.add(mission.id);
      void completeTask(mission.id)
        .then(async (reward) => {
          if (reward === null) return;

          const nextMissions = dailyMissionsRef.current.map((item) =>
            item.id === mission.id ? { ...item, completed: true } : item,
          );
          dailyMissionsRef.current = nextMissions;
          setDailyMissions(nextMissions);

          if (reward > 0) {
            await sendAchievementNotification("Задание выполнено!", "Получен 1 билет.");
          }
        })
        .catch((error) => console.error("Error claiming daily mission:", error))
        .finally(() => dailyMissionClaiming.current.delete(mission.id));
    });
  }, []);

  const updateDailyMissionProgress = useCallback((changes: Partial<Omit<DailyMissionProgress, "date">>) => {
    const currentUser = userRef.current;
    if (!currentUser) return;

    const today = dailyMissionDate();
    const current = dailyMissionProgressRef.current.date === today
      ? dailyMissionProgressRef.current
      : emptyDailyMissionProgress();
    const next: DailyMissionProgress = {
      date: today,
      games: Math.max(current.games, changes.games ?? current.games),
      combo2: Math.max(current.combo2, changes.combo2 ?? current.combo2),
      combo3: Math.max(current.combo3, changes.combo3 ?? current.combo3),
      score: Math.max(current.score, changes.score ?? current.score),
    };
    dailyMissionProgressRef.current = next;
    saveDailyMissionProgress(currentUser.id, next);
    setDailyMissionProgress(next);

    // Keep completion tied to the server claim. Marking it locally first
    // would make claimCompletedDailyMissions skip the RPC at the threshold.
    const nextMissions = dailyMissionsRef.current.map((mission) => ({ ...mission }));
    dailyMissionsRef.current = nextMissions;
    setDailyMissions(nextMissions);
    claimCompletedDailyMissions(next);
  }, [claimCompletedDailyMissions]);

  const loadDailyMissions = useCallback(async (userId: string) => {
    const progress = loadDailyMissionProgress(userId);
    const createMissions = (tasks: DailyTask[]) => {
      const tasksByKey = new Map(tasks.map((task) => [task.task_key, task]));
      return DAILY_MISSION_DEFINITIONS.map((definition) => {
        const task = tasksByKey.get(definition.task_key);
        return {
          id: task?.id ?? "",
          title: definition.title,
          description: task?.description ?? definition.title,
          target_score: definition.target_value,
          task_key: definition.task_key,
          target_value: definition.target_value,
          reward_points: definition.reward_points,
          created_at: task?.created_at ?? "",
          // Local progress decides when to claim; this flag reflects only
          // the server-side completion state returned by Supabase.
          completed: task?.completed === true,
        } satisfies DailyMission;
      });
    };

    try {
      const tasks = await getTodayTasks();
      const missions = createMissions(tasks);

      dailyMissionProgressRef.current = progress;
      dailyMissionsRef.current = missions;
      setDailyMissionProgress(progress);
      setDailyMissions(missions);
      claimCompletedDailyMissions(progress);
    } catch (error) {
      dailyMissionProgressRef.current = progress;
      dailyMissionsRef.current = createMissions([]);
      setDailyMissionProgress(progress);
      setDailyMissions(dailyMissionsRef.current);
      console.error("Error loading daily missions:", error);
    }
  }, [claimCompletedDailyMissions]);

  const loadUserProgress = useCallback(async (u: AuthUser) => {
    const [leaderboardReward] = await Promise.all([
      claimDailyLeaderboardRewards(),
      settleDailyTaskDraws().catch((error) => {
        console.error("Error settling daily task draws:", error);
        return 0;
      }),
    ]);
    const [bestScore, balance, withdrawal] = await Promise.all([
      loadBestScore(u.id),
      getWalletBalance(u.id),
      getPendingWalletWithdrawal(u.id).catch(() => null),
    ]);
    setBest(bestScore);
    setWalletPoints(balance);
    if (leaderboardReward > 0) {
      void sendAchievementNotification(
        "Награда за рейтинг дня",
        `Вам начислено ${leaderboardReward} m в кошелёк.`,
      );
    }
    setPendingWithdrawal(withdrawal);
    if (u.id === ADMIN_USER_ID) {
      setAdminWithdrawalRequests(await getAdminWithdrawalRequests(u.id).catch(() => []));
    } else {
      setAdminWithdrawalRequests([]);
    }
    setProfileStats(loadProfileStats(u.id, bestScore));
    const savedGame = await loadGame(u.id);
    setHasSave(!!savedGame);
    setScore(0);
    setUndoSnapshot(null);
    setBoard(emptyBoard());
    setPieces([null, null, null]);
    setScreen("menu");
    setPaused(false);
    setTutorialStep(null);
    clearDrag();
    setPops([]);
    dailyMissionClaiming.current.clear();
    await loadDailyMissions(u.id);
    if (pendingMoveTimer.current !== null) window.clearTimeout(pendingMoveTimer.current);
    if (gameOverTimer.current !== null) window.clearTimeout(gameOverTimer.current);

  }, [clearDrag, loadDailyMissions]);

  useEffect(() => {
    const initAuth = async () => {
      const session = await getSessionUser();
      setUser(session);
      setSound(loadSoundPref());
      if (session) {
        await loadUserProgress(session);
        setAuthReady(true);
        // Уведомления не должны задерживать или прерывать запуск игры.
        void (async () => {
          try {
            await initPushNotifications();
            await scheduleDailyReminder();
          } catch (error) {
            console.error('Error initializing notifications:', error);
          }
        })();
        return;
      }
      setAuthReady(true);
    };
    initAuth();
  }, [loadUserProgress]);

  useEffect(() => {
    if (!user || typeof window === "undefined") return;

    const syncProgress = () => {
      void Promise.all([
        syncGame(user.id),
        syncBestScore(user.id),
        syncDailyLeaderboardScore(user.id),
      ]);
    };

    if (navigator.onLine) syncProgress();
    window.addEventListener("online", syncProgress);
    return () => window.removeEventListener("online", syncProgress);
  }, [user]);

  useEffect(() => {
    if (!user || user.id !== ADMIN_USER_ID) return;

    let active = true;
    let checking = false;
    const checkWalletCredits = async () => {
      if (!active || checking) return;
      checking = true;
      try {
        const events = await getPendingAdminWalletCreditEvents();
        if (events.length === 0) return;

        const total = events.reduce((sum, event) => sum + event.amount, 0);
        const body = events
          .map((event) => {
            const rewardType = event.reason.toLowerCase().includes("leaderboard")
              ? "рейтинг дня"
              : event.reason.toLowerCase().includes("task draw")
                ? "розыгрыш заданий"
                : event.reason;
            return `${event.playerName}: +${event.amount} м (${rewardType})`;
          })
          .join("; ");

        await sendAchievementNotification(
          "Итоги начислений за день",
          `${body}. Всего: ${total} м.`,
        );
      } catch (error) {
        console.error("Error loading admin wallet credit notifications:", error);
      } finally {
        checking = false;
      }
    };

    void checkWalletCredits();
    const interval = window.setInterval(() => void checkWalletCredits(), 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [user]);

  useEffect(() => {
    if (!user || typeof window === "undefined") return;

    let active = true;
    const checkDailyTopThree = async () => {
      if (!navigator.onLine) return;
      const data = await getLeaderboard(3);
      if (active) notifyNewDailyTopThree(data);
    };

    void checkDailyTopThree();
    const interval = window.setInterval(() => {
      void checkDailyTopThree();
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;

    let currentDay = dailyMissionDate();
    const timer = window.setInterval(() => {
      const nextDay = dailyMissionDate();
      if (nextDay === currentDay) return;
      currentDay = nextDay;
      dailyMissionClaiming.current.clear();
      void loadDailyMissions(user.id);
    }, 60_000);

    return () => window.clearInterval(timer);
  }, [loadDailyMissions, user]);

  useEffect(() => {
    if (screen !== "leaderboard") return;

    let active = true;
    let currentPeriod = new Date().toISOString().slice(0, 10);
    const refreshLeaderboard = async () => {
      setLeaderboardLoading(true);
      const [data, allTimeData] = await Promise.all([
        getLeaderboard(50),
        getAllTimeLeaderboard(50),
      ]);
      if (!active) return;
      setLeaderboard(data);
      setAllTimeLeaderboard(allTimeData);
      notifyNewDailyTopThree(data);
      setLeaderboardLoading(false);
    };
    const updateCountdown = () => {
      setLeaderboardCountdown(dailyCountdown());
      const nextPeriod = new Date().toISOString().slice(0, 10);
      if (nextPeriod !== currentPeriod) {
        currentPeriod = nextPeriod;
        void refreshLeaderboard();
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      updateCountdown();
      void refreshLeaderboard();
    };
    void refreshLeaderboard();
    updateCountdown();
    const interval = window.setInterval(updateCountdown, 1000);
    const leaderboardRefreshInterval = window.setInterval(() => {
      void refreshLeaderboard();
    }, 30_000);
    window.addEventListener("online", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.clearInterval(leaderboardRefreshInterval);
      window.removeEventListener("online", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [screen]);

  const handleAuth = (u: AuthUser) => {
    setUser(u);
    setNameDraft(u.name);
    loadUserProgress(u);
  };

  const changeLanguage = (next: Language) => {
    setLanguage(next);
    window.localStorage.setItem(LANGUAGE_KEY, next);
  };

  const handleLogout = () => {
    authLogout();
    stopMenuMusic();
    setUser(null);
    setUndoSnapshot(null);
    if (pendingMoveTimer.current !== null) window.clearTimeout(pendingMoveTimer.current);
    if (gameOverTimer.current !== null) window.clearTimeout(gameOverTimer.current);
    setPaused(false);
    setTutorialStep(null);
    setScreen("menu");
  };

  const toggleSound = () => {
    const on = !sound;
    setSound(on);
    setSoundOn(on);
    unlockAudio();
    if (on && screen === "menu") startMenuMusic();
    if (!on) stopMenuMusic();
  };

  const handleInstallPWA = async () => {
    sfxButton();
    await installPWA();
  };

  const handleButtonHover = () => {
    if (sound) sfxHover();
  };

  useEffect(() => {
    if (screen !== "menu") stopMenuMusic();
    return () => stopMenuMusic();
  }, [screen]);

  const saveBest = useCallback(async (v: number) => {
    const u = userRef.current;
    if (!u) return;
    setBest((prev) => {
      const newBest = Math.max(prev, v);
      saveBestScore(u.id, newBest);
      return newBest;
    });
  }, []);

  const recordProfileMove = useCallback((lines: number, nextScore: number, countsForBest: boolean) => {
    const u = userRef.current;
    if (!u) return;
    setProfileStats((prev) => {
      const next = {
        ...prev,
        lines: prev.lines + lines,
        combos: prev.combos + (lines > 1 ? 1 : 0),
        best: countsForBest ? Math.max(prev.best, nextScore) : prev.best,
      };
      saveProfileStats(u.id, next);
      return next;
    });
  }, []);

  const spawnPop = useCallback((amount: number, lines: number) => {
    const el = boardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const id = ++popId.current;
    setPops((prev) => [
      ...prev,
      {
        id,
        amount,
        combo: lines > 1,
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height * 0.42,
      },
    ]);
    setTimeout(() => {
      setPops((prev) => prev.filter((p) => p.id !== id));
    }, 1100);
  }, []);

  const spawnParticles = useCallback((cells: { row: number; col: number; color: number }[], lines: number) => {
    const el = boardRef.current;
    if (!el) return;
    const { rect, pad, cs } = boardMetrics(el);
    const particleCount = Math.min(7, 3 + Math.max(0, lines - 1) * 2);

    const newParticles: Particle[] = cells.flatMap(({ row, col, color }) => {
      const x = rect.left + pad + col * cs + cs / 2;
      const y = rect.top + pad + row * cs + cs / 2;

      return Array.from({ length: particleCount }, (_, i) => {
        const angle = (i / particleCount) * Math.PI * 2 + Math.random() * 0.4;
        const distance = 28 + Math.random() * 22;
        const duration = 0.45 + Math.random() * 0.25;
        return {
          id: ++particleId.current,
          x,
          y,
          color: `var(--b${color})`,
          size: 3 + Math.random() * 3,
          tx: Math.cos(angle) * distance,
          ty: Math.sin(angle) * distance,
          duration,
        };
      });
    });

    setParticles((prev) => {
      const merged = [...prev, ...newParticles];
      return merged.length > 72 ? merged.slice(merged.length - 72) : merged;
    });

    window.clearTimeout(particleClearTimer.current);
    particleClearTimer.current = window.setTimeout(() => {
      setParticles([]);
    }, 750);
  }, []);

  const showComboBurst = useCallback((lines: number) => {
    window.clearTimeout(comboBurstTimer.current);
    setComboBurst({ id: ++comboBurstId.current, lines });
    comboBurstTimer.current = window.setTimeout(() => setComboBurst(null), 780);
  }, []);

  const beginFreshGame = useCallback(() => {
    const u = userRef.current;
    if (!u) return;
    unlockAudio();
    stopMenuMusic();
    setDailyMode(false);
    dailyChallengeRef.current = null;
    setGameTheme(randomGameTheme());
    undoCountRef.current = 0;
    setUndoCount(0);
    gameOverContinueUsedRef.current = false;
    updateDailyMissionProgress({
      games: dailyMissionProgressRef.current.date === dailyMissionDate()
        ? dailyMissionProgressRef.current.games + 1
        : 1,
    });
    const nextBoard = emptyBoard();
    turnsSinceLastClear.current = 0;
    const nextPieces = generateTriple(nextBoard, 0, 0);
    setBoard(nextBoard);
    setPieces(nextPieces);
    setScore(0);
    setProfileStats((prev) => {
      const next = { ...prev, games: prev.games + 1 };
      saveProfileStats(u.id, next);
      return next;
    });
    setClearing(new Set());
    clearDrag();
    setPaused(false);
    setPops([]);
    setParticles([]);
    setUndoSnapshot(null);
    if (pendingMoveTimer.current !== null) window.clearTimeout(pendingMoveTimer.current);
    if (gameOverTimer.current !== null) window.clearTimeout(gameOverTimer.current);
    window.clearTimeout(tutorialTimer.current);
    setTutorialStep(null);
    setHasSave(false);
    setScreen("game");
    const serializedPieces = nextPieces.map((p) => (p ? serializePiece(p) : null));
    void saveGame(u.id, { board: nextBoard, pieces: serializedPieces, score: 0 })
      .then((saved) => setHasSave(saved));
  }, [clearDrag, updateDailyMissionProgress]);

  const beginDailyChallenge = useCallback((day = dailyDateKey()) => {
    const u = userRef.current;
    if (!u) return;
    unlockAudio();
    stopMenuMusic();
    const seed = dailySeedFor(day);
    setGameTheme(randomGameTheme());
    const nextBoard = emptyBoard();
    turnsSinceLastClear.current = 0;
    const nextPieces = generateDailyTriple(nextBoard, 0, 0, seed);
    dailyChallengeRef.current = { day, seed };
    dailyBatchRef.current = 0;
    setDailyMode(true);
    undoCountRef.current = 0;
    setUndoCount(0);
    gameOverContinueUsedRef.current = false;
    updateDailyMissionProgress({
      games: dailyMissionProgressRef.current.date === dailyMissionDate()
        ? dailyMissionProgressRef.current.games + 1
        : 1,
    });
    setBoard(nextBoard);
    setPieces(nextPieces);
    setScore(0);
    setProfileStats((prev) => {
      const next = { ...prev, games: prev.games + 1 };
      saveProfileStats(u.id, next);
      return next;
    });
    setClearing(new Set());
    clearDrag();
    setPaused(false);
    setPops([]);
    setParticles([]);
    setUndoSnapshot(null);
    if (pendingMoveTimer.current !== null) window.clearTimeout(pendingMoveTimer.current);
    if (gameOverTimer.current !== null) window.clearTimeout(gameOverTimer.current);
    window.clearTimeout(tutorialTimer.current);
    setTutorialStep(null);
    setHasSave(false);
    setScreen("game");
  }, [clearDrag, updateDailyMissionProgress]);

  const recordConfirmedAdView = useCallback(() => {
    // Browser mode has no real ad SDK. Count only native ad confirmations so
    // the referral reward cannot be completed by simply clicking in the PWA.
    if (!Capacitor.isNativePlatform()) return;
    void recordReferralAdView().catch((error) => console.error("Error recording referral ad view:", error));
  }, []);

  const requireStartAd = useCallback(async () => {
    if (adLoading) return false;
    setAdLoading(true);
    setAdUnavailable(false);
    const shown = await showStartAd(() => setAdProgress(100));
    setAdLoading(false);
    setAdUnavailable(!shown);
    if (!shown) return false;
    recordConfirmedAdView();
    return true;
  }, [adLoading, recordConfirmedAdView]);

  const startDailyChallenge = useCallback(async () => {
    if (!(await requireStartAd())) return;
    beginDailyChallenge();
  }, [beginDailyChallenge, requireStartAd]);

  const continueGame = useCallback(async () => {
    const u = userRef.current;
    if (!u) return;
    const saved = await loadGame(u.id);
    if (!saved) return;
    if (!(await requireStartAd())) return;
    unlockAudio();
    stopMenuMusic();
    setBoard(saved.board);
    setPieces(saved.pieces.map((p) => (p ? hydratePiece(p) : null)));
    setScore(saved.score);
    turnsSinceLastClear.current = 0;
    setClearing(new Set());
    clearDrag();
    setPaused(false);
    setPops([]);
    setParticles([]);
    setUndoSnapshot(null);
    if (pendingMoveTimer.current !== null) window.clearTimeout(pendingMoveTimer.current);
    if (gameOverTimer.current !== null) window.clearTimeout(gameOverTimer.current);
    setScreen("game");
  }, [clearDrag, requireStartAd]);

  const startGame = useCallback(async () => {
    if (!(await requireStartAd())) return;
    const seen = localStorage.getItem(TUTORIAL_KEY) === "1";
    beginFreshGame();
    if (!seen) setTutorialStep("drag");
  }, [beginFreshGame, requireStartAd]);

  const pauseGame = () => {
    if (screen !== "game" || dragRef.current) return;
    clearDrag();
    setPaused(true);
  };

  const resumeGame = () => setPaused(false);

  const quitToMenu = async () => {
    const u = userRef.current;
    setPaused(false);
    setDailyMode(false);
    dailyChallengeRef.current = null;
    clearDrag();
    setUndoSnapshot(null);
    if (pendingMoveTimer.current !== null) window.clearTimeout(pendingMoveTimer.current);
    if (gameOverTimer.current !== null) window.clearTimeout(gameOverTimer.current);
    if (u) {
      const saved = await loadGame(u.id);
      setHasSave(!!saved);
    } else {
      setHasSave(false);
    }
    setScreen("menu");
  };

  const showLeaderboard = () => {
    setLeaderboardLoading(true);
    setScreen("leaderboard");
  };

  const buzz = (ms: number | number[]) => {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(ms);
  };

  const buzzPickup = () => {
    buzz(25);
    if (sound) sfxSlide();
  };
  const buzzPlace = () => {
    buzz(35);
    if (sound) sfxClick();
  };
  const buzzClear = (lines: number) => {
    if (lines === 1) {
      buzz(50);
      if (sound) sfxSuccess();
    }
    else if (lines === 2) buzz([45, 25, 55, 25, 70]);
    else if (lines >= 3) buzz([70, 35, 85, 35, 105, 35, 130]);
  };
  const buzzInvalid = () => {
    buzz([20, 20, 20]);
    if (sound) sfxInvalid();
  };
  const buzzGameOver = () => {
    buzz([100, 50, 100, 50, 150]);
    if (sound) sfxGameOver();
  };

  const cellFromPoint = (x: number, y: number, piece: Piece) => {
    const m = metricsCache.current ?? (boardRef.current ? boardMetrics(boardRef.current) : null);
    if (!m) return null;
    metricsCache.current = m;
    const { rect, pad, cs } = m;
    const rawCol = (x - rect.left - pad - (piece.shape.w * cs) / 2) / cs;
    const rawRow = (y - rect.top - pad - (piece.shape.h * cs) / 2 - cs * 0.9) / cs;
    const col = Math.round(rawCol);
    const row = Math.round(rawRow);
    if (row < -2 || row > SIZE + 1 || col < -2 || col > SIZE + 1) return null;

    // If the nearest cell is blocked, gently pull the piece to a nearby legal
    // placement instead of making the player line it up perfectly by hand.
    if (!canPlace(boardLive.current, piece.shape, row, col)) {
      const snapRadius = 0.85;
      let nearest: { row: number; col: number; distance: number } | null = null;
      for (let candidateRow = Math.max(0, row - 1); candidateRow <= Math.min(SIZE - piece.shape.h, row + 1); candidateRow++) {
        for (let candidateCol = Math.max(0, col - 1); candidateCol <= Math.min(SIZE - piece.shape.w, col + 1); candidateCol++) {
          if (!canPlace(boardLive.current, piece.shape, candidateRow, candidateCol)) continue;
          const distance = Math.hypot(rawRow - candidateRow, rawCol - candidateCol);
          if (distance <= snapRadius && (!nearest || distance < nearest.distance)) {
            nearest = { row: candidateRow, col: candidateCol, distance };
          }
        }
      }
      if (nearest) return { row: nearest.row, col: nearest.col };
    }
    return { row, col };
  };

  const placeFloating = (x: number, y: number, piece: Piece, unit: number) => {
    const el = floatingRef.current;
    if (!el) return;
    const left = x - (piece.shape.w * unit) / 2;
    const top = y - (piece.shape.h * unit) / 2 - unit * 0.9;
    el.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  };

  const onPointerDown = (e: React.PointerEvent, slot: number) => {
    if (paused || screen !== "game") return;
    const piece = pieces[slot];
    if (!piece) return;
    unlockAudio();
    sfxPickup();
    buzzPickup();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const metrics = boardRef.current ? boardMetrics(boardRef.current) : null;
    metricsCache.current = metrics;
    lastPointer.current = { x: e.clientX, y: e.clientY };
    const t = cellFromPoint(e.clientX, e.clientY, piece);
    const next: DragGhost = {
      slot,
      piece,
      target: t,
      valid: t ? canPlace(boardLive.current, piece.shape, t.row, t.col) : false,
    };
    dragRef.current = next;
    setDragGhost(next);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || paused) return;
    e.preventDefault();
    lastPointer.current = { x: e.clientX, y: e.clientY };
    if (moveRaf.current) return;
    moveRaf.current = requestAnimationFrame(() => {
      moveRaf.current = 0;
      const d = dragRef.current;
      if (!d) return;
      const { x, y } = lastPointer.current;
      const unit = metricsCache.current?.cs ?? 40;
      placeFloating(x, y, d.piece, unit);

      const t = cellFromPoint(x, y, d.piece);
      const valid = t ? canPlace(boardLive.current, d.piece.shape, t.row, t.col) : false;
      const sameTarget =
        (t === null && d.target === null) ||
        (t !== null && d.target !== null && t.row === d.target.row && t.col === d.target.col);
      if (sameTarget && d.valid === valid) return;

      const next: DragGhost = { slot: d.slot, piece: d.piece, target: t, valid };
      dragRef.current = next;
      setDragGhost(next);
    });
  };

  const afterMove = async (finalBoard: Board, usedSlot: number, nextScore: number) => {
    const u = userRef.current;
    if (!u) return;
    const dailyRun = dailyChallengeRef.current;
    setPieces((prev) => {
      let rest: (Piece | null)[] = prev.map((p, i) => (i === usedSlot ? null : p));
      if (rest.every((p) => p === null)) {
        const challenge = dailyRun;
        if (challenge) {
          dailyBatchRef.current += 1;
          const batchSeed = (challenge.seed + Math.imul(dailyBatchRef.current, 0x9e3779b9)) >>> 0;
          rest = generateDailyTriple(finalBoard, nextScore, turnsSinceLastClear.current, batchSeed);
        } else {
          rest = generateTriple(finalBoard, nextScore, turnsSinceLastClear.current);
        }
        sfxNewPieces();
      }
      const serializedPieces = rest.map((p) => (p ? serializePiece(p) : null));
      if (!dailyRun) {
        saveGame(u.id, { board: finalBoard, pieces: serializedPieces, score: nextScore });
        setHasSave(true);
      }
      gameOverTimer.current = window.setTimeout(() => {
        gameOverTimer.current = null;
        if (!hasAnyMove(finalBoard, rest)) {
          sfxGameOver();
          buzzGameOver();
          setHasSave(false);
          setScreen("over");
          // The rolling leaderboard records regular games only; daily challenge
          // scores are separate and do not award money.
          if (!dailyRun) void saveDailyLeaderboardScore(u.id, nextScore);
          if (!dailyRun) void clearGameSave(u.id);
        }
      }, 0);
      return rest;
    });

    updateDailyMissionProgress({ score: nextScore });
  };

  const finishDrop = () => {
    const drag = dragRef.current;
    if (!drag || paused) return;
    const { piece, target, valid, slot } = drag;
    clearDrag();
    if (!target || !valid) {
      setShake(true);
      buzzInvalid();
      sfxInvalid();
      setTimeout(() => setShake(false), 320);
      return;
    }
    if (pendingMoveTimer.current !== null) window.clearTimeout(pendingMoveTimer.current);
    if (gameOverTimer.current !== null) window.clearTimeout(gameOverTimer.current);
    setUndoSnapshot({
      board: boardLive.current,
      pieces: pieces.slice(),
      score,
      profileStats,
      dailyBatch: dailyBatchRef.current,
    });
    let next = place(boardLive.current, piece, target.row, target.col);
    let gained = piece.shape.cells.length;
    const { rows, cols } = findClears(next);
    const lines = rows.length + cols.length;
    turnsSinceLastClear.current = lines > 0 ? 0 : turnsSinceLastClear.current + 1;
    sfxPlace();

    if (tutorialStep === "drag") {
      localStorage.setItem(TUTORIAL_KEY, "1");
      setTutorialStep("placed");
      window.clearTimeout(tutorialTimer.current);
      tutorialTimer.current = window.setTimeout(() => setTutorialStep(null), 1800);
    }

    if (lines > 0) {
      const marks = new Set<string>();
      const clearedCells: { row: number; col: number; color: number }[] = [];
      rows.forEach((r) => {
        for (let c = 0; c < SIZE; c++) {
          marks.add(`${r}-${c}`);
          if (next[r][c] !== null) {
            clearedCells.push({ row: r, col: c, color: next[r][c]! });
          }
        }
      });
      cols.forEach((c) => {
        for (let r = 0; r < SIZE; r++) {
          marks.add(`${r}-${c}`);
          if (next[r][c] !== null) {
            clearedCells.push({ row: r, col: c, color: next[r][c]! });
          }
        }
      });
      const bonus = clearScore(lines, score);
      gained += bonus;
      buzzClear(lines);
      sfxClear(lines);
      if (lines > 1) sfxCombo();
      spawnPop(gained, lines);
      spawnParticles(clearedCells, lines);
      if (lines > 1) {
        setBoardFlash(true);
        showComboBurst(lines);
        setTimeout(() => setBoardFlash(false), 450);
      }
      setBoard(next);
      setClearing(marks);
      const cleared = applyClears(next, rows, cols);
      const newScore = score + gained;
      setScore(newScore);
      updateDailyMissionProgress({
        score: newScore,
        combo2: dailyMissionProgressRef.current.combo2 + (lines === 2 ? 1 : 0),
        combo3: dailyMissionProgressRef.current.combo3 + (lines >= 3 ? 1 : 0),
      });
      setScoreAnimating(true);
      setTimeout(() => setScoreAnimating(false), 300);
      if (!dailyMode) saveBest(newScore);
      recordProfileMove(lines, newScore, !dailyMode);
      pendingMoveTimer.current = window.setTimeout(() => {
        pendingMoveTimer.current = null;
        setClearing(new Set());
        setBoard(cleared);
        afterMove(cleared, slot, newScore);
      }, 280);
      return;
    }

    setBoard(next);
    const newScore = score + gained;
    setScore(newScore);
    setScoreAnimating(true);
    setTimeout(() => setScoreAnimating(false), 300);
    if (!dailyMode) saveBest(newScore);
    recordProfileMove(0, newScore, !dailyMode);
    afterMove(next, slot, newScore);
  };

  const restoreLastMove = useCallback(() => {
    const snapshot = undoSnapshot;
    const u = userRef.current;
    if (!snapshot || !u) return;
    if (pendingMoveTimer.current !== null) {
      window.clearTimeout(pendingMoveTimer.current);
      pendingMoveTimer.current = null;
    }
    if (gameOverTimer.current !== null) {
      window.clearTimeout(gameOverTimer.current);
      gameOverTimer.current = null;
    }
    clearDrag();
    setBoard(snapshot.board);
    setPieces(snapshot.pieces);
    setScore(snapshot.score);
    dailyBatchRef.current = snapshot.dailyBatch;
    setClearing(new Set());
    setPops([]);
    setParticles([]);
    setBoardFlash(false);
    setPaused(false);
    const isDailyChallenge = dailyChallengeRef.current !== null;
    setHasSave(!isDailyChallenge);
    setScreen("game");
    setProfileStats(snapshot.profileStats);
    saveProfileStats(u.id, snapshot.profileStats);
    setUndoSnapshot(null);
    if (!isDailyChallenge) {
      void saveGame(u.id, {
        board: snapshot.board,
        pieces: snapshot.pieces.map((p) => (p ? serializePiece(p) : null)),
        score: snapshot.score,
      });
    }
    buzz(35);
    if (sound) sfxClick();
  }, [clearDrag, sound, undoSnapshot]);

  const undoLastMove = useCallback(async () => {
    if (!undoSnapshot || screen !== "game" || undoAdLoadingRef.current || undoCountRef.current >= 3) return;
    if (undoCountRef.current > 0) {
      undoAdLoadingRef.current = true;
      setUndoAdLoading(true);
      const rewarded = await showUndoRewardAd(() => setAdProgress(100));
      undoAdLoadingRef.current = false;
      setUndoAdLoading(false);
      if (!rewarded) {
        setAdUnavailable(true);
        return;
      }
      setAdUnavailable(false);
      recordConfirmedAdView();
    }
    undoCountRef.current += 1;
    setUndoCount(undoCountRef.current);
    restoreLastMove();
  }, [recordConfirmedAdView, restoreLastMove, screen, undoSnapshot]);

  const continueAfterGameOver = useCallback(async () => {
    if (!undoSnapshot || screen !== "over" || gameOverContinueUsedRef.current || undoAdLoadingRef.current) return;
    undoAdLoadingRef.current = true;
    setUndoAdLoading(true);
    const rewarded = await showUndoRewardAd(() => setAdProgress(100));
    undoAdLoadingRef.current = false;
    setUndoAdLoading(false);
    if (!rewarded) {
      setAdUnavailable(true);
      return;
    }
    setAdUnavailable(false);
    recordConfirmedAdView();
    gameOverContinueUsedRef.current = true;
    restoreLastMove();
  }, [recordConfirmedAdView, restoreLastMove, screen, undoSnapshot]);

  const share = async () => {
    const currentUser = userRef.current;
    if (!currentUser) return;
    const text = dailyMode
      ? tr(language, "Synag netijesi: {score}").replace("{score}", String(score))
      : `${currentUser.name} ${score} ${language === "ru" ? "очков набрал(а) в Money Blast! Рекорд:" : "puan jygnady Money Blast-da! Rekord:"} ${Math.max(best, score)}`;
    try {
      if (navigator.share) await navigator.share({ title: "Money Blast", text });
      else await navigator.clipboard.writeText(text);
    } catch {
      /* отменено пользователем */
    }
  };

  const openProfile = () => {
    setWithdrawalFeedback(null);
    setNameFeedback(null);
    setNameDraft(userRef.current?.name ?? "");
    setAdminScoreFeedback(null);
    setAdminScoreResult(null);
    setAdminScoreErrorMessage("");
    setReferralsLoading(true);
    setScreen("profile");
    const u = userRef.current;
    if (u) {
      void Promise.all([getWalletBalance(u.id), getPendingWalletWithdrawal(u.id), getMyReferrals()])
        .then(([balance, withdrawal, invitedPlayers]) => {
          setWalletPoints(balance);
          setPendingWithdrawal(withdrawal);
          setReferrals(invitedPlayers);
        })
        .catch((error) => console.error("Error refreshing profile state:", error))
        .finally(() => setReferralsLoading(false));
      if (u.id === ADMIN_USER_ID) {
        void Promise.all([
          getAdminWithdrawalRequests(u.id),
          getAdminRewardHistory(),
          getAdminAdViewStats().catch((error) => {
            console.error("Error loading admin ad view stats:", error);
            return [] as AdminAdViewStat[];
          }),
          getAdminScorePlayers().catch((error) => {
            console.error("Error loading admin score players:", error);
            return [] as AdminScorePlayer[];
          }),
        ])
          .then(([requests, rewards, adViews, scorePlayers]) => {
            setAdminWithdrawalRequests(requests);
            setAdminRewardHistory(rewards);
            setAdminAdViewStats(adViews);
            setAdminScorePlayers(scorePlayers);
            setAdminScorePlayerId((selectedId) => selectedId || scorePlayers[0]?.userId || "");
          })
          .catch((error) => console.error("Error loading admin profile notifications:", error));
      }
    }
  };

  useEffect(() => {
    if (screen !== "profile" || user?.id !== ADMIN_USER_ID) return;
    const refreshRequests = () => {
      void Promise.all([
        getAdminWithdrawalRequests(user.id),
        getAdminRewardHistory(),
        getAdminAdViewStats().catch((error) => {
          console.error("Error refreshing admin ad view stats:", error);
          return [] as AdminAdViewStat[];
        }),
        getAdminScorePlayers().catch((error) => {
          console.error("Error refreshing admin score players:", error);
          return [] as AdminScorePlayer[];
        }),
      ])
        .then(([requests, rewards, adViews, scorePlayers]) => {
          setAdminWithdrawalRequests(requests);
          setAdminRewardHistory(rewards);
          setAdminAdViewStats(adViews);
          setAdminScorePlayers(scorePlayers);
          setAdminScorePlayerId((selectedId) => {
            if (selectedId && scorePlayers.some((player) => player.userId === selectedId)) return selectedId;
            return scorePlayers[0]?.userId || "";
          });
        })
        .catch((error) => console.error("Error refreshing admin profile notifications:", error));
    };
    refreshRequests();
    const timer = window.setInterval(refreshRequests, 10000);
    return () => window.clearInterval(timer);
  }, [screen, user]);

  const saveName = async () => {
    const currentUser = userRef.current;
    if (!currentUser || nameSaving) return;

    setNameSaving(true);
    setNameFeedback(null);
    const result = await updateProfileName(currentUser.id, nameDraft);
    if (result.ok) {
      setUser(result.user);
      setNameDraft(result.user.name);
      setNameFeedback("saved");
    } else {
      setNameFeedback("error");
    }
    setNameSaving(false);
  };

  const submitWithdrawalRequest = async () => {
    const currentUser = userRef.current;
    const amount = Number(withdrawalAmount);
    if (!currentUser || withdrawalSubmitting || !Number.isInteger(amount) || amount <= 0 || amount > walletPoints || pendingWithdrawal) return;

    setWithdrawalSubmitting(true);
    setWithdrawalFeedback(null);
    try {
      await requestWalletWithdrawal(amount);
      const [balance, withdrawal] = await Promise.all([
        getWalletBalance(currentUser.id),
        getPendingWalletWithdrawal(currentUser.id),
      ]);
      setWalletPoints(balance);
      setPendingWithdrawal(withdrawal);
      setWithdrawalAmount("");
      setWithdrawalFeedback("submitted");
    } catch (error) {
      console.error("Error submitting wallet withdrawal request:", error);
      setWithdrawalFeedback("error");
      const [balance, withdrawal] = await Promise.all([
        getWalletBalance(currentUser.id),
        getPendingWalletWithdrawal(currentUser.id).catch(() => null),
      ]);
      setWalletPoints(balance);
      setPendingWithdrawal(withdrawal);
    } finally {
      setWithdrawalSubmitting(false);
    }
  };

  const processAdminWithdrawal = async (requestId: string, action: 'paid' | 'rejected') => {
    if (adminWithdrawalProcessing) return;

    setAdminWithdrawalProcessing(requestId);
    setAdminWithdrawalActionError(false);
    try {
      await processWalletWithdrawal(requestId, action);
      setAdminWithdrawalRequests((requests) => requests.filter((request) => request.id !== requestId));
    } catch (error) {
      console.error("Error processing wallet withdrawal request:", error);
      setAdminWithdrawalActionError(true);
    } finally {
      setAdminWithdrawalProcessing(null);
    }
  };

  const addAdminLeaderboardPoints = async () => {
    const points = Number(adminScoreAmount);
    if (
      adminScoreSubmitting ||
      !adminScorePlayerId ||
      !Number.isInteger(points) ||
      points < 1 ||
      points > 1_000_000
    ) {
      return;
    }

    setAdminScoreSubmitting(true);
    setAdminScoreFeedback(null);
    setAdminScoreResult(null);
    try {
      const result = await adminAddLeaderboardPoints(adminScorePlayerId, points);
      setAdminScoreResult(result);
      setAdminScoreAmount("");
      setAdminScoreFeedback("success");
      setAdminScoreErrorMessage("");
      const players = await getAdminScorePlayers().catch(() => [] as AdminScorePlayer[]);
      setAdminScorePlayers(players);
    } catch (error) {
      console.error("Error adding leaderboard points:", error);
      setAdminScoreFeedback("error");
      setAdminScoreErrorMessage(
        error instanceof Error
          ? error.message
          : typeof error === "object" && error !== null && "message" in error
            ? String(error.message)
            : String(error),
      );
    } finally {
      setAdminScoreSubmitting(false);
    }
  };

  const ghost = new Set<string>();
  if (dragGhost?.target && dragGhost.valid) {
    dragGhost.piece.shape.cells.forEach(([r, c]) =>
      ghost.add(`${dragGhost.target!.row + r}-${dragGhost.target!.col + c}`),
    );
  }
  const badGhost = new Set<string>();
  if (dragGhost?.target && !dragGhost.valid) {
    dragGhost.piece.shape.cells.forEach(([r, c]) =>
      badGhost.add(`${dragGhost.target!.row + r}-${dragGhost.target!.col + c}`),
    );
  }

  const diffLabel = screen === "game" ? tr(language, difficultyLabel(score) ?? "") : null;
  const dragUnit = metricsCache.current?.cs ?? 40;

  if (!authReady) {
    return <LoadingScreen language={language} />;
  }

  if (!user) {
    return <AuthScreen onAuth={handleAuth} language={language} onLanguageChange={changeLanguage} />;
  }

  return (
    <div
      className={[
        "game-shell relative mx-auto flex h-dvh max-h-dvh w-full max-w-md touch-none select-none flex-col overflow-hidden px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]",
        dragGhost ? "is-dragging" : "",
        `game-theme-${gameTheme}`,
      ].join(" ")}
      onPointerDown={() => {
        unlockAudio();
        if (screen === "menu" && sound) startMenuMusic();
      }}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrop}
      onPointerCancel={finishDrop}
    >
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-muted-foreground">{dailyMode ? tr(language, "Günlük synag") : tr(language, "Hasap")}</p>
          <p className={`score-hero text-5xl font-semibold leading-none text-foreground tabular-nums ${scoreAnimating ? 'animate-score-pop' : ''}`}>{score}</p>
          {diffLabel && (
            <p className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">{diffLabel}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="best-chip">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{tr(language, "Rekord")}</p>
            <p className="font-display text-lg font-semibold tabular-nums text-foreground">
              {dailyMode ? best : Math.max(best, score)}
            </p>
          </div>
          {screen === "game" && (
            <>
              <button
                type="button"
                aria-label={tr(language, undoCount === 0 ? "Soňky ädimi yzyna al" : "Soňky ädimi yzyna al (reklama bilen)")}
                title={tr(language, undoCount === 0 ? "Soňky ädimi yzyna al" : "Soňky ädimi yzyna al (reklama bilen)")}
                disabled={!undoSnapshot || undoCount >= 3 || undoAdLoading}
                onClick={() => { void undoLastMove(); sfxButton(); }}
                onMouseEnter={handleButtonHover}
                className={`icon-btn relative z-30 ${!undoSnapshot || undoCount >= 3 || undoAdLoading ? "opacity-35" : ""}`}
              >
                <IconUndo />
              </button>
              <button
                type="button"
                aria-label={tr(language, "Sež")}
                onClick={() => { pauseGame(); sfxButton(); }}
                onMouseEnter={handleButtonHover}
                className="icon-btn relative z-30"
              >
                <IconPause />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={tr(language, sound ? "Sesi öçürmek" : "Ses açmak")}
            onClick={() => { toggleSound(); sfxButton(); }}
            onMouseEnter={handleButtonHover}
            className="icon-btn relative z-30"
          >
            {sound ? <IconSoundOn /> : <IconSoundOff />}
          </button>
        </div>
      </header>

      <div className="board-wrap">
        <div
          ref={boardRef}
          className={[
            "board-frame gap-0 rounded-3xl p-2",
            shake ? "animate-board-shake" : "",
            boardFlash ? "board-flash" : "",
          ].join(" ")}
        >
          {board.map((row, r) =>
            row.map((cell, c) => {
              const key = `${r}-${c}`;
              const isClearing = clearing.has(key);
              const isGhost = ghost.has(key);
              const isBad = badGhost.has(key);
              return <BoardCell key={key} cell={cell} isClearing={isClearing} isGhost={isGhost} isBad={isBad} />;
            }),
          )}
        </div>
      </div>

      <div className="tray-rail mt-auto shrink-0 pt-6">
        {pieces.map((p, i) => (
          <div key={i} className="tray-slot" onPointerDown={(e) => onPointerDown(e, i)}>
            {p && dragGhost?.slot !== i && <PieceView piece={p} unit={20} className="animate-piece-in" />}
          </div>
        ))}
      </div>

      {dragGhost && (
        <FloatingPiece
          ref={floatingRef}
          piece={dragGhost.piece}
          x={lastPointer.current.x}
          y={lastPointer.current.y}
          unit={dragUnit}
        />
      )}

      {pops.map((p) => (
        <div
          key={p.id}
          className="animate-score-float fixed z-40 text-center"
          style={{ left: p.x, top: p.y }}
        >
          {p.combo && (
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Комбо</p>
          )}
          <p className="text-3xl font-semibold tabular-nums text-foreground drop-shadow-[0_2px_10px_oklch(0_0_0_/_45%)]">
            +{p.amount}
          </p>
        </div>
      ))}

      {particles.map((p) => (
        <div
          key={p.id}
          className="particle"
          style={{
            left: p.x,
            top: p.y,
            width: p.size,
            height: p.size,
            background: p.color,
            '--tx': `${p.tx}px`,
            '--ty': `${p.ty}px`,
            '--duration': `${p.duration}s`,
          } as React.CSSProperties}
        />
      ))}

      {comboBurst && (
        <div key={comboBurst.id} className={`combo-burst combo-burst-${Math.min(comboBurst.lines, 4)}`} aria-live="polite">
          <span>COMBO</span>
          <strong>x{comboBurst.lines}</strong>
        </div>
      )}

      {tutorialStep && screen === "game" && !paused && (
        <TutorialCoach step={tutorialStep} language={language} />
      )}

      {screen === "menu" && (
        <Overlay className="animate-screen-transition">
          <p className="brand-title text-[3.35rem] text-foreground sm:text-6xl">
            MONEY
            <span className="text-primary"> BLAST</span>
          </p>
          <p className="mt-4 text-sm font-semibold text-muted-foreground">{tr(language, "bloklary yar, yeniji bol, bayrak gazan")}</p>
          <div className="mt-5 flex items-center justify-center gap-2" aria-label={tr(language, "Dil")}>
            <button className={`rounded-full px-3 py-1 text-xs font-bold ${language === "ru" ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground"}`} onClick={() => changeLanguage("ru")}>RU</button>
            <button className={`rounded-full px-3 py-1 text-xs font-bold ${language === "tk" ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground"}`} onClick={() => changeLanguage("tk")}>TM</button>
          </div>
          <p className="mt-3 text-sm font-bold text-foreground">{tr(language, "Salam, {name}!").replace("{name}", user.name)}</p>
          <p className="mt-2 font-display text-base font-semibold tabular-nums text-foreground/80">
            {tr(language, "Rekord")} · {best}
          </p>
          {hasSave ? (
            <>
              <button className="btn-primary btn-pulse mt-8" disabled={adLoading} onClick={() => { continueGame(); sfxButton(); }}>
                {tr(language, "Dowam et")}
              </button>
              <button className="btn-ghost mt-3" disabled={adLoading} onClick={() => { startGame(); sfxButton(); }}>
                {tr(language, "Täze oýun")}
              </button>
            </>
          ) : (
            <button className="btn-primary btn-pulse mt-8" disabled={adLoading} onClick={() => { startGame(); sfxButton(); }}>
              {tr(language, "Oýnamak")}
            </button>
          )}
          <button className="btn-ghost mt-3" disabled={adLoading} onClick={() => { void startDailyChallenge(); sfxButton(); }}>
            {tr(language, "Günlük synag")}
          </button>
          <div className="mt-3 w-full max-w-xs">
            <button
              type="button"
              className="btn-ghost flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              aria-expanded={dailyMissionsOpen}
              aria-controls="daily-missions-list"
              onClick={() => { setDailyMissionsOpen((open) => !open); sfxButton(); }}
            >
              <span>{tr(language, "Daily tasks")}</span>
              <span className="text-lg leading-none" aria-hidden="true">{dailyMissionsOpen ? "⌃" : "⌄"}</span>
            </button>
            {dailyMissionsOpen && (
              <div id="daily-missions-list" className="mt-2 rounded-2xl bg-card/70 p-4 text-left">
                <p className="mb-3 text-[10px] leading-relaxed text-muted-foreground">
                  {tr(language, "Daily task draw info")}
                </p>
                <div className="space-y-2">
                  {dailyMissions.map((mission) => {
                    const progress = Math.min(mission.target_value, missionProgressValue(dailyMissionProgress, mission.task_key));
                    return (
                      <div key={`${mission.task_key}-${mission.id || "local"}`} className={`rounded-xl border p-3 ${mission.completed ? "border-primary/40 bg-primary/10" : "border-border bg-background/60"}`}>
                        <p className="text-xs font-semibold text-foreground">{tr(language, dailyMissionTitleKey(mission.task_key))}</p>
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          {mission.completed
                            ? tr(language, "Completed")
                            : tr(language, "Progress: {progress}/{target}").replace("{progress}", String(progress)).replace("{target}", String(mission.target_value))}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          {adLoading && <p className="mt-2 text-xs font-semibold text-muted-foreground" role="status">{tr(language, "Ad is loading...")}</p>}
          {adUnavailable && <p className="mt-2 max-w-xs text-xs font-semibold text-muted-foreground" role="alert">{tr(language, "Ad unavailable. Watch the ad to start the game.")}</p>}
          <button
            className="mt-5 text-sm font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => { showLeaderboard(); sfxButton(); }}
          >
            {tr(language, "Reýting")}
          </button>
          <button
            className="mt-3 text-sm font-semibold text-primary underline-offset-4 hover:text-primary/80 hover:underline"
            onClick={() => { openProfile(); sfxButton(); }}
          >
            {tr(language, "Profil")}
          </button>
          <button
            className="mt-3 text-sm font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            onClick={handleLogout}
          >
            {tr(language, "Çykmak")}
          </button>
          {isInstallable && (
            <button
              className="mt-3 text-sm font-semibold text-primary underline-offset-4 hover:text-primary/80 hover:underline"
              onClick={handleInstallPWA}
            >
              {tr(language, "Düşürmek")}
            </button>
          )}
        </Overlay>
      )}

      {screen === "over" && (
        <Overlay className="animate-screen-transition">
          <h2 className="font-display text-3xl font-semibold text-foreground">{dailyMode ? tr(language, "Synagyň netijesi") : tr(language, "Oýun gutardy")}</h2>
          <p className="score-hero mt-6 text-6xl font-semibold tabular-nums text-primary">{score}</p>
          {!dailyMode && (
            <p className="mt-2 text-sm font-semibold text-muted-foreground">{tr(language, "Rekord")} · {Math.max(best, score)}</p>
          )}
          {dailyMode && <p className="mt-2 text-xs text-muted-foreground">{tr(language, "Täze synag ertir täzelenýär")}</p>}
          <button className="btn-primary btn-pulse mt-8" disabled={adLoading} onClick={() => { dailyMode ? void startDailyChallenge() : void startGame(); sfxButton(); }}>
            {dailyMode ? tr(language, "Synagy gaýtala") : tr(language, "Gaýtadan oýnamak")}
          </button>
          {adLoading && <p className="mt-2 text-xs font-semibold text-muted-foreground" role="status">{tr(language, "Ad is loading...")}</p>}
          {adUnavailable && <p className="mt-2 max-w-xs text-xs font-semibold text-muted-foreground" role="alert">{tr(language, "Ad unavailable. Watch the ad to start the game.")}</p>}
          {undoSnapshot && !gameOverContinueUsedRef.current && (
            <button className="btn-ghost mt-3" disabled={undoAdLoading} onClick={() => { void continueAfterGameOver(); sfxButton(); }}>
              {undoAdLoading ? tr(language, "Ad is loading...") : tr(language, "Reklama görüp dowam et")}
            </button>
          )}
          {undoAdLoading && <p className="mt-2 text-xs font-semibold text-muted-foreground" role="status">{tr(language, "Ad is loading...")}</p>}
          <button className="btn-ghost mt-3" onClick={() => { share(); sfxButton(); }}>
            {tr(language, "Netijäni paýlaşmak")}
          </button>
          <button className="btn-ghost mt-3" onClick={() => { quitToMenu(); sfxButton(); }}>
            {tr(language, "Menýu")}
          </button>
        </Overlay>
      )}

      {screen === "profile" && (
        <Overlay topAligned>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">{tr(language, "Oýunçy profili")}</p>
          <h2 className="mt-2 font-display text-3xl font-semibold text-foreground">{user.name}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{formatPhoneDisplay(user.phone)}</p>
          <div className="mt-6 w-full max-w-xs rounded-2xl bg-primary/10 p-4 text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{tr(language, "Gapjyk")}</p>
            <p className="mt-1 font-display text-4xl font-semibold tabular-nums text-primary">{walletPoints} m</p>
            <p className="mt-1 text-xs font-semibold text-foreground/80">{tr(language, "Gapjykdaky balans")}</p>
          </div>
          {pendingWithdrawal ? (
            <div className="mt-3 w-full max-w-xs rounded-2xl border border-primary/30 bg-card/70 p-4 text-center">
              <p className="text-sm font-semibold text-foreground">
                {tr(language, "Pending withdrawal: {amount} m").replace("{amount}", String(pendingWithdrawal.amount))}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{tr(language, "Funds are reserved while the request is reviewed.")}</p>
            </div>
          ) : (
            <div className="mt-3 w-full max-w-xs rounded-2xl bg-card/70 p-4 text-left">
              <label className="text-xs font-bold text-foreground" htmlFor="withdrawal-amount">
                {tr(language, "Withdrawal amount")}
              </label>
              <div className="mt-2 flex items-center gap-2">
                <input
                  id="withdrawal-amount"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={walletPoints}
                  step={1}
                  value={withdrawalAmount}
                  onChange={(event) => setWithdrawalAmount(event.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-3 text-base font-semibold text-foreground outline-none focus:border-primary"
                  aria-label={tr(language, "Withdrawal amount")}
                />
                <span className="font-bold text-primary">m</span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                {tr(language, "Your game name and phone number will be visible to the admin in the game.")}
              </p>
              <button
                className="btn-primary mt-3 w-full disabled:cursor-not-allowed disabled:opacity-50"
                disabled={withdrawalSubmitting || walletPoints <= 0 || !Number.isInteger(Number(withdrawalAmount)) || Number(withdrawalAmount) <= 0 || Number(withdrawalAmount) > walletPoints}
                onClick={() => { void submitWithdrawalRequest(); sfxButton(); }}
              >
                {tr(language, withdrawalSubmitting ? "Sending withdrawal request..." : "Request withdrawal")}
              </button>
            </div>
          )}
          {withdrawalFeedback && (
            <p className={`mt-2 max-w-xs text-center text-xs font-semibold ${withdrawalFeedback === "error" ? "text-destructive" : "text-primary"}`} role="status">
              {tr(language, withdrawalFeedback === "submitted" ? "Withdrawal request sent." : "Could not submit the request. Check the amount and try again.")}
            </p>
          )}
          {user.id === ADMIN_USER_ID && (
            <>
            <div className="mt-4 w-full max-w-xs rounded-2xl bg-card/70 p-4 text-left">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">{tr(language, "Withdrawal requests")}</p>
                {adminWithdrawalRequests.length > 0 && (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">{adminWithdrawalRequests.length}</span>
                )}
              </div>
              {adminWithdrawalRequests.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">{tr(language, "No pending withdrawal requests.")}</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {adminWithdrawalRequests.map((request) => (
                    <div key={request.id} className="rounded-xl border border-border bg-background/70 p-3">
                      <p className="text-sm font-semibold text-foreground">{request.amount} m · {request.player_name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{request.player_phone}</p>
                      <p className="mt-1 break-all text-[10px] text-muted-foreground">ID: {request.user_id}</p>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          className="btn-primary min-w-0 px-2 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={adminWithdrawalProcessing !== null}
                          onClick={() => { void processAdminWithdrawal(request.id, 'paid'); sfxButton(); }}
                        >
                          {adminWithdrawalProcessing === request.id ? tr(language, "Processing...") : tr(language, "Accept")}
                        </button>
                        <button
                          type="button"
                          className="btn-ghost min-w-0 px-2 py-2 text-xs text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={adminWithdrawalProcessing !== null}
                          onClick={() => { void processAdminWithdrawal(request.id, 'rejected'); sfxButton(); }}
                        >
                          {adminWithdrawalProcessing === request.id ? tr(language, "Processing...") : tr(language, "Reject")}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {adminWithdrawalActionError && (
                <p className="mt-2 text-xs font-semibold text-destructive" role="status">{tr(language, "Could not process withdrawal request.")}</p>
              )}
            </div>
            <div className="mt-4 w-full max-w-xs rounded-2xl bg-card/70 p-4 text-left">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">{tr(language, "Add leaderboard points")}</p>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                {tr(language, "Added points appear in today's rating and the all-time top.")}
              </p>
              <label className="mt-3 block text-xs font-bold text-foreground" htmlFor="admin-score-player">
                {tr(language, "Player")}
              </label>
              <select
                id="admin-score-player"
                value={adminScorePlayerId}
                onChange={(event) => { setAdminScorePlayerId(event.target.value); setAdminScoreFeedback(null); setAdminScoreResult(null); setAdminScoreErrorMessage(""); }}
                className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-3 text-sm font-semibold text-foreground outline-none focus:border-primary"
                disabled={adminScoreSubmitting || adminScorePlayers.length === 0}
              >
                {adminScorePlayers.length === 0 ? (
                  <option value="">{tr(language, "No players found")}</option>
                ) : (
                  adminScorePlayers.map((player) => (
                    <option key={player.userId} value={player.userId}>
                      {player.playerName} · {player.playerPhone || "—"}
                    </option>
                  ))
                )}
              </select>
              {adminScorePlayerId && (() => {
                const selectedPlayer = adminScorePlayers.find((player) => player.userId === adminScorePlayerId);
                if (!selectedPlayer) return null;
                return (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {tr(language, "Today")}: {selectedPlayer.dailyScore} · {tr(language, "All-time")}: {selectedPlayer.allTimeScore}
                  </p>
                );
              })()}
              <label className="mt-3 block text-xs font-bold text-foreground" htmlFor="admin-score-amount">
                {tr(language, "Points to add")}
              </label>
              <input
                id="admin-score-amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={1000000}
                step={1}
                value={adminScoreAmount}
                onChange={(event) => { setAdminScoreAmount(event.target.value); setAdminScoreFeedback(null); setAdminScoreResult(null); setAdminScoreErrorMessage(""); }}
                className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-3 text-base font-semibold text-foreground outline-none focus:border-primary"
              />
              <button
                type="button"
                className="btn-primary mt-3 w-full disabled:cursor-not-allowed disabled:opacity-50"
                disabled={adminScoreSubmitting || !adminScorePlayerId || !Number.isInteger(Number(adminScoreAmount)) || Number(adminScoreAmount) < 1 || Number(adminScoreAmount) > 1000000}
                onClick={() => { void addAdminLeaderboardPoints(); sfxButton(); }}
              >
                {tr(language, adminScoreSubmitting ? "Adding..." : "Add points")}
              </button>
              {adminScoreFeedback === "success" && adminScoreResult && (
                <p className="mt-2 text-xs font-semibold text-primary" role="status">
                  {tr(language, "Points added: {points} · Today: {daily} · All-time: {allTime}")
                    .replace("{points}", String(adminScoreResult.pointsAdded))
                    .replace("{daily}", String(adminScoreResult.dailyScore))
                    .replace("{allTime}", String(adminScoreResult.allTimeScore))}
                </p>
              )}
              {adminScoreFeedback === "error" && (
                <p className="mt-2 break-words text-xs font-semibold text-destructive" role="status">
                  {tr(language, "Could not add points.")} {adminScoreErrorMessage}
                </p>
              )}
            </div>
            <div className="mt-4 w-full max-w-xs rounded-2xl bg-card/70 p-4 text-left">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 text-left"
                aria-expanded={adminAdViewStatsOpen}
                aria-controls="admin-ad-view-stats"
                onClick={() => { setAdminAdViewStatsOpen((open) => !open); sfxButton(); }}
              >
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-primary">{tr(language, "Ad view notifications")}</span>
                <span className="flex items-center gap-2">
                  {adminAdViewStats.length > 0 && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">{adminAdViewStats.length}</span>
                  )}
                  <span className="text-lg leading-none text-muted-foreground" aria-hidden="true">{adminAdViewStatsOpen ? "⌃" : "⌄"}</span>
                </span>
              </button>
              {adminAdViewStatsOpen && (
                <div id="admin-ad-view-stats">
                  {adminAdViewStats.length === 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">{tr(language, "No ad view notifications.")}</p>
                  ) : (
                    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                      {adminAdViewStats.map((stat) => (
                        <div key={stat.userId} className="rounded-xl border border-border bg-background/70 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground">{stat.playerName}</p>
                              {stat.playerPhone && <p className="mt-1 text-[10px] text-muted-foreground">{stat.playerPhone}</p>}
                            </div>
                            <p className="shrink-0 text-right text-xs font-bold text-primary">
                              {tr(language, "Ad views: {count}").replace("{count}", String(stat.viewCount))}
                            </p>
                          </div>
                          {stat.lastViewedAt && (
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {new Date(stat.lastViewedAt).toLocaleString(language === "ru" ? "ru-RU" : "tk-TM")}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            </>
          )}
          {user.id === ADMIN_USER_ID && (
            <div className="mt-4 w-full max-w-xs rounded-2xl bg-card/70 p-4 text-left">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 text-left"
                aria-expanded={adminRewardHistoryOpen}
                aria-controls="admin-reward-history"
                onClick={() => { setAdminRewardHistoryOpen((open) => !open); sfxButton(); }}
              >
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-primary">{tr(language, "Reward notifications")}</span>
                <span className="flex items-center gap-2">
                  {adminRewardHistory.length > 0 && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">{adminRewardHistory.length}</span>
                  )}
                  <span className="text-lg leading-none text-muted-foreground" aria-hidden="true">{adminRewardHistoryOpen ? "⌃" : "⌄"}</span>
                </span>
              </button>
              {adminRewardHistoryOpen && (
                <div id="admin-reward-history">
                  {adminRewardHistory.length === 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">{tr(language, "No reward notifications.")}</p>
                  ) : (
                    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                      {adminRewardHistory.map((event) => {
                        const reasonKey = event.reason.toLowerCase().includes("leaderboard")
                          ? "Daily leaderboard reward"
                          : event.reason.toLowerCase().includes("task draw")
                            ? "Daily task draw reward"
                            : "Wallet credit";
                        return (
                          <div key={event.id} className="rounded-xl border border-border bg-background/70 p-3">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-semibold text-foreground">{event.playerName}</p>
                              <p className="text-sm font-bold text-primary">+{event.amount} м</p>
                            </div>
                            <p className="mt-1 text-[10px] text-muted-foreground">{tr(language, reasonKey)}</p>
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {event.createdAt ? new Date(event.createdAt).toLocaleString(language === "ru" ? "ru-RU" : "tk-TM") : ""}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="mt-7 grid w-full max-w-xs grid-cols-2 gap-3">
            <div className="rounded-2xl bg-card/70 p-4 text-center">
              <p className="text-2xl font-display font-semibold tabular-nums text-primary">{profileStats.best}</p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{tr(language, "Rekord")}</p>
            </div>
            <div className="rounded-2xl bg-card/70 p-4 text-center">
              <p className="text-2xl font-display font-semibold tabular-nums text-primary">{profileStats.games}</p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{tr(language, "Oýunlar")}</p>
            </div>
            <div className="rounded-2xl bg-card/70 p-4 text-center">
              <p className="text-2xl font-display font-semibold tabular-nums text-primary">{profileStats.lines}</p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{tr(language, "Setirler")}</p>
            </div>
            <div className="rounded-2xl bg-card/70 p-4 text-center">
              <p className="text-2xl font-display font-semibold tabular-nums text-primary">{profileStats.combos}</p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{tr(language, "Kombo")}</p>
            </div>
          </div>
          <div className="mt-4 w-full max-w-xs rounded-2xl bg-card/70 p-4 text-left">
            <label className="text-xs font-bold text-foreground" htmlFor="profile-name">
              {tr(language, "Ady")}
            </label>
            <input
              id="profile-name"
              type="text"
              autoComplete="name"
              maxLength={32}
              value={nameDraft}
              onChange={(event) => { setNameDraft(event.target.value); setNameFeedback(null); }}
              className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-3 text-base font-semibold text-foreground outline-none focus:border-primary"
            />
            <button
              type="button"
              className="btn-primary mt-3 w-full disabled:cursor-not-allowed disabled:opacity-50"
              disabled={nameSaving}
              onClick={() => { void saveName(); sfxButton(); }}
            >
              {tr(language, nameSaving ? "Saving name..." : "Save name")}
            </button>
            {nameFeedback && (
              <p className={`mt-2 text-xs font-semibold ${nameFeedback === "error" ? "text-destructive" : "text-primary"}`} role="status">
                {tr(language, nameFeedback === "saved" ? "Name saved" : "Could not save name. Try again.")}
              </p>
            )}
          </div>
          <div className="mt-4 w-full rounded-2xl bg-card/70 p-4 text-left">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">{tr(language, "Invited players")}</p>
              <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-bold text-primary">{referrals.length}</span>
            </div>
            {referralsLoading ? (
              <p className="mt-3 text-xs text-muted-foreground">{tr(language, "Loading referrals...")}</p>
            ) : referrals.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">{tr(language, "No referrals yet.")}</p>
            ) : (
              <div className="mt-3 space-y-2">
                {referrals.map((referral) => {
                  const remaining = Math.max(0, 50 - referral.ad_views);
                  const displayPhone = referral.phone.startsWith("+") ? referral.phone : `+${referral.phone}`;
                  return (
                    <div key={referral.id} className="rounded-xl border border-border bg-background/70 p-3">
                      <p className="text-sm font-semibold text-foreground">{referral.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{displayPhone}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {tr(language, "Ads watched: {count}/50").replace("{count}", String(Math.min(50, referral.ad_views)))}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-primary">
                        {referral.reward_granted
                          ? tr(language, "Reward paid: 2 m")
                          : tr(language, "Reward pending: {remaining} ads left").replace("{remaining}", String(remaining))}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <button className="btn-ghost mt-4" onClick={() => { setScreen("menu"); sfxButton(); }}>
            Menýu
          </button>
        </Overlay>
      )}

      {screen === "leaderboard" && (
        <Overlay className="animate-screen-transition">
          <div className="mb-3 rounded-2xl bg-primary/10 px-5 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{tr(language, "24 sagat galýar")}</p>
            <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-primary">{leaderboardCountdown}</p>
          </div>
          <h2 className="font-display text-3xl font-semibold text-foreground">{tr(language, "Reýting")}</h2>
          <div className="mt-4 grid w-full max-w-sm grid-cols-2 gap-2 rounded-xl bg-card/70 p-1">
            <button
              type="button"
              className={`rounded-lg px-3 py-2 text-xs font-bold ${leaderboardTab === "daily" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              onClick={() => { setLeaderboardTab("daily"); sfxButton(); }}
            >
              {tr(language, "Daily leaderboard")}
            </button>
            <button
              type="button"
              className={`rounded-lg px-3 py-2 text-xs font-bold ${leaderboardTab === "allTime" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              onClick={() => { setLeaderboardTab("allTime"); sfxButton(); }}
            >
              {tr(language, "All-time top")}
            </button>
          </div>
          {leaderboardLoading ? (
            <p className="mt-8 text-sm text-muted-foreground">{tr(language, "Ýüklenýär...")}</p>
          ) : (
            <div className="mt-6 w-full max-w-sm max-h-[60vh] overflow-y-auto">
              {displayedLeaderboard.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tr(language, leaderboardTab === "daily" ? "Has ýazgy ýok" : "No all-time records")}</p>
              ) : (
                <div className="space-y-2">
                  {displayedLeaderboard.map((entry, index) => (
                    <div
                      key={`${entry.userId}-${entry.score}-${index}`}
                      className={`flex items-center justify-between rounded-lg p-3 ${
                        index === 0 ? 'bg-primary/10' : 'bg-[oklch(0.18_0.02_240_/_30%)]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-display font-bold text-lg w-6 text-center">
                          {index + 1}
                        </span>
                        <div>
                          <p className="font-semibold text-foreground">{entry.name}</p>
                        </div>
                      </div>
                      <p className="font-display font-semibold tabular-nums text-primary">
                        {entry.score.toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <button className="btn-primary mt-6" onClick={() => { setScreen('menu'); sfxButton(); }}>
            {tr(language, "Menýu")}
          </button>
        </Overlay>
      )}

      {paused && screen === "game" && (
        <Overlay>
          <h2 className="font-display text-3xl font-semibold text-foreground">{tr(language, "Sež")}</h2>
          <button className="btn-primary btn-pulse mt-8" onClick={() => { resumeGame(); sfxButton(); }}>
            {tr(language, "Dowam et")}
          </button>
          <button className="btn-ghost mt-3" onClick={() => { quitToMenu(); sfxButton(); }}>
            {tr(language, "Menýu")}
          </button>
        </Overlay>
      )}

      {adIsLoading && (
        <div className="ad-loading-overlay" role="status" aria-live="polite" aria-label={tr(language, "Ad is loading...")}>
          <div className="ad-loading-card">
            <div className="ad-loading-spinner" aria-hidden="true" />
            <p className="ad-loading-title">{tr(language, "Ad is loading...")}</p>
            <div className="ad-loading-progress-row">
              <div className="loading-progress ad-loading-progress" aria-hidden="true">
                <span style={{ width: `${adProgress}%` }} />
              </div>
              <span className="ad-loading-percent">{adProgress}%</span>
            </div>
            <p className="ad-loading-caption">{tr(language, "Please wait while the ad loads")}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Overlay({ children, topAligned = false, className = "" }: { children: React.ReactNode; topAligned?: boolean; className?: string }) {
  return (
    <div className={`animate-fade-in fixed inset-0 z-20 flex flex-col items-center ${topAligned ? "justify-start pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]" : "justify-center py-[max(1.5rem,env(safe-area-inset-bottom))]"} overflow-y-auto bg-[var(--overlay)] px-8 text-center ${className}`}>
      <div className="overlay-panel flex w-full max-w-sm flex-col items-center">{children}</div>
    </div>
  );
}

function TutorialCoach({ step, language }: { step: Exclude<TutorialStep, null>; language: Language }) {
  const placed = step === "placed";

  return (
    <aside className={`tutorial-coach ${placed ? "tutorial-coach-success" : ""}`} aria-live="polite">
      <span className="tutorial-coach-icon" aria-hidden>{placed ? "✓" : "↓"}</span>
      <div>
        <p className="tutorial-coach-title">{tr(language, placed ? "Отлично!" : "Ваш первый ход")}</p>
        <p className="tutorial-coach-text">
          {tr(language, placed ? "Продолжайте заполнять ряды и столбцы." : "Перетащите любую фигуру из нижней панели на поле.")}
        </p>
      </div>
    </aside>
  );
}

function LoadingScreen({ language }: { language: Language }) {
  return (
    <main className="loading-screen" role="status" aria-live="polite">
      <div className="loading-orb loading-orb-left" aria-hidden />
      <div className="loading-orb loading-orb-right" aria-hidden />
      <div className="loading-card">
        <div className="loading-mark" aria-hidden>
          <span className="loading-block loading-block-c1" />
          <span className="loading-block loading-block-c2" />
          <span className="loading-block loading-block-c3" />
          <span className="loading-block loading-block-c4" />
          <span className="loading-block loading-block-c5" />
          <span className="loading-block loading-block-c6" />
        </div>
        <p className="loading-kicker">MONEY BLAST</p>
        <h1 className="loading-title">{tr(language, "Ready for a")}<br /><span>{language === "ru" ? "Сделай яркий ход!" : "Ýagty ädim et!"}</span></h1>
        <div className="loading-progress" aria-hidden><span /></div>
        <p className="loading-label">{tr(language, "Loading game")}</p>
      </div>
    </main>
  );
}

function IconPause() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6" y="5" width="4" height="14" rx="1.2" />
      <rect x="14" y="5" width="4" height="14" rx="1.2" />
    </svg>
  );
}

function IconUndo() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M9 8 4 12l5 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 12h8a5 5 0 1 1 0 10h-1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function IconSoundOn() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4 10v4a1 1 0 0 0 1 1h2.4l3.3 2.6a1 1 0 0 0 1.6-.8V7.2a1 1 0 0 0-1.6-.8L7.4 9H5a1 1 0 0 0-1 1Z"
        fill="currentColor"
      />
      <path
        d="M16.2 8.2a4.5 4.5 0 0 1 0 7.6M18.5 6a7.5 7.5 0 0 1 0 12"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconSoundOff() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4 10v4a1 1 0 0 0 1 1h2.4l3.3 2.6a1 1 0 0 0 1.6-.8V7.2a1 1 0 0 0-1.6-.8L7.4 9H5a1 1 0 0 0-1 1Z"
        fill="currentColor"
      />
      <path d="M16 9.5 20.5 14M20.5 9.5 16 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

const PieceView = memo(function PieceView({ piece, unit, className = "" }: { piece: Piece; unit: number; className?: string }) {
  return (
    <div
      className={`relative ${className}`}
      style={{ width: piece.shape.w * unit, height: piece.shape.h * unit }}
    >
      {piece.shape.cells.map(([r, c]) => (
        <div
          key={`${r}-${c}`}
          className={`block-face absolute ${colorClass(piece.color)}`}
          style={{
            position: "absolute",
            left: c * unit,
            top: r * unit,
            width: unit - 2,
            height: unit - 2,
          }}
        />
      ))}
    </div>
  );
});

const FloatingPiece = forwardRef<
  HTMLDivElement,
  { piece: Piece; x: number; y: number; unit: number }
>(function FloatingPiece({ piece, x, y, unit }, ref) {
  const left = x - (piece.shape.w * unit) / 2;
  const top = y - (piece.shape.h * unit) / 2 - unit * 0.9;
  return (
    <div
      ref={ref}
      className="pointer-events-none fixed z-30 opacity-95"
      style={{
        left: 0,
        top: 0,
        width: piece.shape.w * unit,
        height: piece.shape.h * unit,
        transform: `translate3d(${left}px, ${top}px, 0)`,
        willChange: "transform",
        boxShadow: "0 10px 22px oklch(0 0 0 / 35%)",
      }}
    >
      <PieceView piece={piece} unit={unit} />
    </div>
  );
});
