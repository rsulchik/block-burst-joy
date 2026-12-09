import { PushNotifications, Token } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import { supabase } from './supabase';

// FCM requires android/app/google-services.json. Keep it opt-in so an APK
// without that file never calls Firebase during startup and cannot crash.
const pushNotificationsEnabled = import.meta.env['VITE_ENABLE_PUSH_NOTIFICATIONS'] === 'true';
let pushNotificationsInitialized = false;
let dailyReminderScheduled = false;

export type DailyTask = {
  id: string;
  title: string;
  description: string;
  target_score: number;
  task_key: string;
  target_value: number;
  reward_points: number;
  created_at: string;
  completed?: boolean;
};

export type WalletWithdrawalRequest = {
  id: string;
  amount: number;
  status: 'pending';
};

export const ADMIN_USER_ID = '8cda3ba6-c482-43d9-8f9c-f3cd02b5817b';

export type AdminWithdrawalRequest = {
  id: string;
  user_id: string;
  amount: number;
  requested_at: string;
  player_name: string;
  player_phone: string;
};

export type AdminWalletCreditEvent = {
  id: string;
  userId: string;
  playerName: string;
  amount: number;
  reason: string;
  createdAt: string;
};

export type AdminAdViewStat = {
  userId: string;
  playerName: string;
  playerPhone: string;
  viewCount: number;
  lastViewedAt: string;
};

export type AdminScorePlayer = {
  userId: string;
  playerName: string;
  playerPhone: string;
  dailyScore: number;
  allTimeScore: number;
};

export type AdminScoreAdjustment = {
  userId: string;
  playerName: string;
  pointsAdded: number;
  dailyScore: number;
  allTimeScore: number;
};

export type ReferralPlayer = {
  id: string;
  name: string;
  phone: string;
  ad_views: number;
  reward_granted: boolean;
};

export type ReferralAdViewProgress = {
  viewCount: number;
  rewardGranted: boolean;
  rewardClaimed: boolean;
};

/** Records one ad view after the ad SDK confirms that an ad was shown. */
export async function recordReferralAdView(): Promise<ReferralAdViewProgress> {
  const { data, error } = await supabase.rpc('record_referral_ad_view');

  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Invalid referral ad progress response');

  const payload = data as Record<string, unknown>;
  if (typeof payload.view_count !== 'number') throw new Error('Invalid referral ad view count');

  return {
    viewCount: payload.view_count,
    rewardGranted: payload.reward_granted === true,
    rewardClaimed: payload.reward_claimed === true,
  };
}

/** Returns only the players invited by the currently authenticated user. */
export async function getMyReferrals(): Promise<ReferralPlayer[]> {
  const { data, error } = await supabase.rpc('get_my_referrals');

  if (error) throw error;
  if (!Array.isArray(data)) return [];

  return data.map((row) => ({
    id: String(row.id),
    name: typeof row.name === 'string' && row.name.trim() ? row.name : 'Player',
    phone: typeof row.phone === 'string' ? row.phone : '',
    ad_views: typeof row.ad_views === 'number' ? row.ad_views : 0,
    reward_granted: row.reward_granted === true,
  }));
}

/**
 * Инициализация push-уведомлений
 */
export async function initPushNotifications(): Promise<void> {
  if (!pushNotificationsEnabled || pushNotificationsInitialized) return;
  pushNotificationsInitialized = true;

  try {
    // Запрашиваем разрешение
    const result = await PushNotifications.requestPermissions();
    if (result.receive === 'granted') {
      // Регистрируем устройство
      await PushNotifications.register();
      
      // Получаем токен
      PushNotifications.addListener('registration', async (token: Token) => {
        console.log('Push registration success, token: ' + token.value);
        await savePushToken(token.value);
      });

      // Обработка ошибок регистрации
      PushNotifications.addListener('registrationError', (error: any) => {
        console.error('Error on registration: ' + JSON.stringify(error));
      });

      // Обработка входящих уведомлений
      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        console.log('Push notification received: ' + JSON.stringify(notification));
      });

      // Обработка нажатия на уведомление
      PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
        console.log('Push notification action performed: ' + JSON.stringify(notification));
      });
    }
  } catch (error) {
    console.error('Error initializing push notifications:', error);
  }
}

/**
 * Сохранение push токена в Supabase
 */
async function savePushToken(token: string): Promise<void> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    await supabase
      .from('user_devices')
      .upsert({
        user_id: user.id,
        push_token: token,
        platform: 'android',
        updated_at: new Date().toISOString()
      });
  } catch (error) {
    console.error('Error saving push token:', error);
  }
}

/**
 * Настройка локальных уведомлений для ежедневных заданий
 */
export async function scheduleDailyReminder(): Promise<void> {
  if (dailyReminderScheduled) return;
  dailyReminderScheduled = true;

  try {
    // Проверяем разрешение
    const permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') {
      const result = await LocalNotifications.requestPermissions();
      if (result.display !== 'granted') {
        console.log('Local notifications permission not granted');
        return;
      }
    }

    // Отменяем существующие уведомления
    await LocalNotifications.cancelAll();

    // Создаем ежедневное уведомление на 19:00
    const now = new Date();
    const notificationTime = new Date();
    notificationTime.setHours(19, 0, 0, 0); // 19:00

    if (notificationTime <= now) {
      notificationTime.setDate(notificationTime.getDate() + 1);
    }

    await LocalNotifications.schedule({
      notifications: [
        {
          id: 1,
          title: 'Money Blast - Ежедневное задание!',
          body: 'Не забудьте выполнить сегодняшнее задание и получить бонусные очки!',
          schedule: {
            at: notificationTime,
            allowWhileIdle: true,
            repeats: true,
          },
          sound: 'default',
          smallIcon: 'ic_stat_block_blast',
          iconColor: '#3b82f6',
        },
      ],
    });

    console.log('Daily reminder scheduled for:', notificationTime);
  } catch (error) {
    dailyReminderScheduled = false;
    console.error('Error scheduling daily reminder:', error);
  }
}

/**
 * Отправка локального уведомления о достижении
 */
export async function sendAchievementNotification(title: string, body: string): Promise<void> {
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: Date.now(),
          title,
          body,
          sound: 'default',
          smallIcon: 'ic_stat_block_blast',
          iconColor: '#10b981',
        },
      ],
    });
  } catch (error) {
    console.error('Error sending achievement notification:', error);
  }
}

/**
 * Создание ежедневного задания в Supabase
 */
export async function getTodayTask(): Promise<DailyTask | null> {
  try {
    const { data, error } = await supabase
      .rpc('get_daily_task');

    if (error) throw error;
    return Array.isArray(data) ? data[0] ?? null : data;
  } catch (error) {
    console.error('Error getting today task:', error);
    return null;
  }
}

/** Returns the three daily ticket tasks and their current server-side claim state. */
export async function getTodayTasks(): Promise<DailyTask[]> {
  const { data, error } = await supabase.rpc('get_daily_tasks');

  if (error) throw error;
  if (!Array.isArray(data)) return [];

  return data.map((row) => ({
    id: String(row.id),
    title: typeof row.title === 'string' ? row.title : '',
    description: typeof row.description === 'string' ? row.description : '',
    target_score: typeof row.target_score === 'number' ? row.target_score : 0,
    task_key: typeof row.task_key === 'string' ? row.task_key : '',
    target_value: typeof row.target_value === 'number' ? row.target_value : 0,
    reward_points: typeof row.reward_points === 'number' ? row.reward_points : 0,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    completed: row.completed === true,
  }));
}

/**
 * Records one task ticket on the server. A duplicate completion returns 0.
 */
export async function completeTask(taskId: string): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc('claim_daily_task_reward', {
      p_task_id: taskId,
    });

    if (error) throw error;
    return typeof data === 'number' ? data : null;
  } catch (error) {
    console.error('Error completing task:', error);
    return null;
  }
}

/** Claims daily-challenge score milestone rewards once for the challenge date. */
export async function claimDailyChallengeReward(challengeDay: string, score: number): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc('claim_daily_challenge_reward', {
      p_challenge_day: challengeDay,
      p_score: Math.floor(score),
    });

    if (error) throw error;
    return typeof data === 'number' ? data : null;
  } catch (error) {
    console.error('Error claiming daily challenge reward:', error);
    return null;
  }
}

/** Settles yesterday's daily leaderboard and returns this player's payout. */
export async function claimDailyLeaderboardRewards(): Promise<number> {
  try {
    const { data, error } = await supabase.rpc('claim_previous_daily_leaderboard_rewards');

    if (error) throw error;
    return typeof data === 'number' && data > 0 ? data : 0;
  } catch (error) {
    console.error('Error claiming daily leaderboard rewards:', error);
    return 0;
  }
}

/** Settles all completed daily task draws before the current Ashgabat day. */
export async function settleDailyTaskDraws(): Promise<number> {
  try {
    const { data, error } = await supabase.rpc('settle_daily_task_draws');

    if (error) throw error;
    return typeof data === 'number' && data > 0 ? data : 0;
  } catch (error) {
    console.error('Error settling daily task draws:', error);
    return 0;
  }
}

/** Returns and acknowledges new wallet credits for the administrator. */
export async function getPendingAdminWalletCreditEvents(): Promise<AdminWalletCreditEvent[]> {
  const { data, error } = await supabase.rpc('get_pending_wallet_credit_events');

  if (error) throw error;
  if (!Array.isArray(data)) return [];

  return data.map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    playerName: typeof row.player_name === 'string' ? row.player_name : 'Player',
    amount: typeof row.amount === 'number' ? row.amount : 0,
    reason: typeof row.reason === 'string' ? row.reason : 'Wallet credit',
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
  }));
}

/** Returns the administrator's persistent reward history without acknowledging it. */
export async function getAdminRewardHistory(limit = 100): Promise<AdminWalletCreditEvent[]> {
  const { data, error } = await supabase.rpc('get_admin_reward_history', {
    limit_count: Math.max(1, Math.min(limit, 100)),
  });

  if (error) throw error;
  if (!Array.isArray(data)) return [];

  return data.map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    playerName: typeof row.player_name === 'string' ? row.player_name : 'Player',
    amount: typeof row.amount === 'number' ? row.amount : 0,
    reason: typeof row.reason === 'string' ? row.reason : 'Wallet credit',
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
  }));
}

/** Returns aggregate confirmed ad-view counts for the administrator. */
export async function getAdminAdViewStats(limit = 100): Promise<AdminAdViewStat[]> {
  const { data, error } = await supabase.rpc('get_admin_ad_view_stats', {
    limit_count: Math.max(1, Math.min(limit, 100)),
  });

  if (error) throw error;
  if (!Array.isArray(data)) return [];

  return data.map((row) => ({
    userId: String(row.user_id),
    playerName: typeof row.player_name === 'string' && row.player_name.trim() ? row.player_name : 'Player',
    playerPhone: typeof row.player_phone === 'string' ? row.player_phone : '',
    viewCount: typeof row.view_count === 'number' ? row.view_count : Number(row.view_count) || 0,
    lastViewedAt: typeof row.last_viewed_at === 'string' ? row.last_viewed_at : '',
  }));
}

/** Returns players that the administrator can choose for a score adjustment. */
export async function getAdminScorePlayers(limit = 1000): Promise<AdminScorePlayer[]> {
  const { data, error } = await supabase.rpc('get_admin_score_players', {
    limit_count: Math.max(1, Math.min(limit, 1000)),
  });

  if (error) throw error;
  if (!Array.isArray(data)) return [];

  return data.flatMap((row) => {
    if (!row || typeof row !== 'object' || typeof row.user_id !== 'string') return [];
    return [{
      userId: row.user_id,
      playerName: typeof row.player_name === 'string' && row.player_name.trim() ? row.player_name : 'Player',
      playerPhone: typeof row.player_phone === 'string' ? row.player_phone : '',
      dailyScore: Number(row.daily_score) || 0,
      allTimeScore: Number(row.all_time_score) || 0,
    }];
  });
}

/** Adds points to today's rating and the permanent all-time rating. */
export async function adminAddLeaderboardPoints(userId: string, points: number): Promise<AdminScoreAdjustment> {
  const { data, error } = await supabase.rpc('admin_add_leaderboard_points', {
    p_user_id: userId,
    p_points: Math.floor(points),
  });

  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object' || typeof row.user_id !== 'string') {
    throw new Error('Invalid score adjustment response');
  }

  return {
    userId: row.user_id,
    playerName: typeof row.player_name === 'string' ? row.player_name : 'Player',
    pointsAdded: Number(row.points_added) || 0,
    dailyScore: Number(row.daily_score) || 0,
    allTimeScore: Number(row.all_time_score) || 0,
  };
}

export async function getWalletBalance(userId: string): Promise<number> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('wallet_points')
      .eq('id', userId)
      .single();

    if (error) throw error;
    return typeof data.wallet_points === 'number' ? data.wallet_points : 0;
  } catch (error) {
    console.error('Error loading wallet balance:', error);
    return 0;
  }
}

export async function getPendingWalletWithdrawal(userId: string): Promise<WalletWithdrawalRequest | null> {
  const { data, error } = await supabase
    .from('wallet_withdrawal_requests')
    .select('id, amount, status')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .maybeSingle();

  if (error) throw error;
  if (!data || data.status !== 'pending' || typeof data.amount !== 'number') return null;
  return { id: data.id, amount: data.amount, status: 'pending' };
}

/** Reserves wallet funds and creates a request visible to the admin account. */
export async function requestWalletWithdrawal(amount: number): Promise<string> {
  const { data: requestId, error } = await supabase.rpc('request_wallet_withdrawal', {
    p_amount: Math.floor(amount),
  });

  if (error) throw error;
  if (typeof requestId !== 'string') throw new Error('Withdrawal request was not created');
  return requestId;
}

/** Approves or rejects a request as the assigned withdrawal admin. */
export async function processWalletWithdrawal(
  requestId: string,
  action: 'paid' | 'rejected',
): Promise<'pending' | 'paid' | 'rejected'> {
  const { data, error } = await supabase.rpc('process_wallet_withdrawal', {
    p_request_id: requestId,
    p_action: action,
  });

  if (error) throw error;
  if (data !== 'pending' && data !== 'paid' && data !== 'rejected') {
    throw new Error('Invalid withdrawal processing response');
  }
  return data;
}

export async function getAdminWithdrawalRequests(adminId: string): Promise<AdminWithdrawalRequest[]> {
  const { data, error } = await supabase
    .from('wallet_withdrawal_requests')
    .select('id, user_id, amount, requested_at, profiles!wallet_withdrawal_requests_user_id_fkey(name, phone)')
    .eq('admin_id', adminId)
    .eq('status', 'pending')
    .order('requested_at', { ascending: false });

  if (error) throw error;
  return (data ?? []).map((request) => {
    const profile = Array.isArray(request.profiles) ? request.profiles[0] : request.profiles;
    return {
      id: request.id,
      user_id: request.user_id,
      amount: request.amount,
      requested_at: request.requested_at,
      player_name: profile?.name ?? 'Player',
      player_phone: profile?.phone ?? '',
    };
  });
}
