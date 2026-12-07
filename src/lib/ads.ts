import { Capacitor } from "@capacitor/core";
import {
  AdMob,
  InterstitialAdPluginEvents,
  RewardAdPluginEvents,
} from "@capacitor-community/admob";

const testInterstitialId = "ca-app-pub-3940256099942544/1033173712";
const testRewardedId = "ca-app-pub-3940256099942544/5224354917";
const configuredRewardedId = import.meta.env["VITE_ADMOB_REWARDED_ID"]?.trim();
const rewardedId = configuredRewardedId || "ca-app-pub-6954160750418216/8926214810";
const rewardedIsTesting = rewardedId === testRewardedId || import.meta.env["VITE_ADMOB_IS_TESTING"] === "true";
const configuredInterstitialId = import.meta.env["VITE_ADMOB_INTERSTITIAL_ID"]?.trim();
const interstitialId = configuredInterstitialId || testInterstitialId;
const isTesting = !configuredInterstitialId || import.meta.env["VITE_ADMOB_IS_TESTING"] === "true";

let initialized = false;
let initializePromise: Promise<boolean> | null = null;
let prepared = false;
let preparePromise: Promise<boolean> | null = null;
let interstitialPreparedAt = 0;
let rewardedPreparedAt = 0;
let rewardedPreparePromise: Promise<boolean> | null = null;
let adDiagnosticsAttached = false;

const adCacheMaxAgeMs = 55 * 60 * 1000;
const adLoadingTimeoutMs = 60_000;

function attachAdDiagnostics() {
  if (adDiagnosticsAttached) return;
  adDiagnosticsAttached = true;

  void AdMob.addListener(InterstitialAdPluginEvents.Loaded, () => {
    console.info("[AdMob] interstitial loaded");
  });
  void AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, (error) => {
    console.warn("[AdMob] interstitial failed to load", error);
  });
  void AdMob.addListener(InterstitialAdPluginEvents.AdImpression, () => {
    console.info("[AdMob] interstitial impression");
  });
  void AdMob.addListener(InterstitialAdPluginEvents.Showed, () => {
    console.info("[AdMob] interstitial shown");
  });
  void AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
    console.info("[AdMob] player returned after interstitial");
  });
  void AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, (error) => {
    console.warn("[AdMob] interstitial failed to show", error);
  });
  void AdMob.addListener(RewardAdPluginEvents.Loaded, () => {
    console.info("[AdMob] rewarded ad loaded");
  });
  void AdMob.addListener(RewardAdPluginEvents.FailedToLoad, (error) => {
    console.warn("[AdMob] rewarded ad failed to load", error);
  });
  void AdMob.addListener(RewardAdPluginEvents.AdImpression, () => {
    console.info("[AdMob] rewarded ad impression");
  });
  void AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
    console.info("[AdMob] rewarded ad completed");
  });
}

export async function initializeAds(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  if (initialized) return true;
  if (!initializePromise) {
    initializePromise = (async () => {
      try {
        await AdMob.initialize({
          ...(isTesting ? { initializeForTesting: true } : {}),
        });
        initialized = true;
        attachAdDiagnostics();
        return true;
      } catch (error) {
        console.warn("AdMob initialization failed", error);
        return false;
      } finally {
        initializePromise = null;
      }
    })();
  }
  return initializePromise;
}
export async function prepareStartAd(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  if (prepared && Date.now() - interstitialPreparedAt < adCacheMaxAgeMs) return true;
  if (prepared) prepared = false;
  if (preparePromise) return preparePromise;
  preparePromise = (async () => {
    try {
      if (!(await initializeAds())) return false;
      await AdMob.prepareInterstitial({ adId: interstitialId, isTesting });
      prepared = true;
      interstitialPreparedAt = Date.now();
      return true;
    } catch (error) {
      console.warn("AdMob interstitial preparation failed", error);
      return false;
    } finally {
      preparePromise = null;
    }
  })();
  return preparePromise;
}

export async function showStartAd(onLoaded?: () => void): Promise<boolean> {
  // AdMob is only available in the native app; keep the browser build playable.
  if (!Capacitor.isNativePlatform()) return true;
  let loadedNotified = false;
  const notifyLoaded = () => {
    if (loadedNotified) return;
    loadedNotified = true;
    onLoaded?.();
  };
  if (prepared && Date.now() - interstitialPreparedAt >= adCacheMaxAgeMs) prepared = false;
  if (prepared) notifyLoaded();
  if (!prepared) {
    const preparedInTime = await Promise.race([
      prepareStartAd(),
      new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), adLoadingTimeoutMs)),
    ]);
    if (preparedInTime && prepared) notifyLoaded();
  }
  if (!prepared) return false;
  notifyLoaded();
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let showed = false;
    let timeout: number | undefined;
    const listeners: { remove: () => Promise<void> }[] = [];
    const finish = (wasShown: boolean) => {
      if (settled) return;
      settled = true;
      if (timeout !== undefined) window.clearTimeout(timeout);
      listeners.forEach((listener) => void listener.remove());
      prepared = false;
      interstitialPreparedAt = 0;
      window.setTimeout(() => void prepareStartAd(), 750);
      resolve(wasShown);
    };

    timeout = window.setTimeout(() => finish(false), adLoadingTimeoutMs);
    void Promise.all([
      AdMob.addListener(InterstitialAdPluginEvents.Showed, () => { showed = true; }),
      AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => finish(showed)),
      AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, () => finish(false)),
    ]).then((handles) => {
      listeners.push(...handles);
      if (settled) {
        listeners.forEach((listener) => void listener.remove());
        return;
      }
      void AdMob.showInterstitial({ adId: interstitialId }).catch((error) => {
        console.warn("AdMob interstitial display failed", error);
        finish(false);
      });
    }).catch((error) => {
      console.warn("AdMob interstitial listener setup failed", error);
      finish(false);
    });
  });
}

/** Loads a rewarded ad ahead of the moment the player asks to use it. */
export async function prepareUndoRewardAd(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  if (rewardedPreparedAt > 0 && Date.now() - rewardedPreparedAt < adCacheMaxAgeMs) return true;
  if (rewardedPreparePromise) return rewardedPreparePromise;

  rewardedPreparePromise = (async () => {
    try {
      if (!(await initializeAds())) return false;
      await AdMob.prepareRewardVideoAd({ adId: rewardedId, isTesting: rewardedIsTesting });
      rewardedPreparedAt = Date.now();
      return true;
    } catch (error) {
      rewardedPreparedAt = 0;
      console.warn("AdMob rewarded ad preparation failed", error);
      return false;
    } finally {
      rewardedPreparePromise = null;
    }
  })();
  return rewardedPreparePromise;
}

/** Shows a rewarded video and returns true only after AdMob grants its reward. */
export async function showUndoRewardAd(onLoaded?: () => void): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;

  try {
    const preparedInTime = await Promise.race([
      prepareUndoRewardAd(),
      new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), adLoadingTimeoutMs)),
    ]);
    if (!preparedInTime) return false;
    onLoaded?.();

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      let rewardEarned = false;
      let timeout: number | undefined;
      const listeners: { remove: () => Promise<void> }[] = [];
      const finish = (earned: boolean) => {
        if (settled) return;
        settled = true;
        if (timeout !== undefined) window.clearTimeout(timeout);
        listeners.forEach((listener) => void listener.remove());
        rewardedPreparedAt = 0;
        window.setTimeout(() => void prepareUndoRewardAd(), 750);
        resolve(earned);
      };

      timeout = window.setTimeout(() => finish(false), adLoadingTimeoutMs);
      void Promise.all([
        AdMob.addListener(RewardAdPluginEvents.Rewarded, (reward) => {
          rewardEarned = reward.amount > 0;
        }),
        AdMob.addListener(RewardAdPluginEvents.Dismissed, () => finish(rewardEarned)),
        AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => finish(false)),
      ]).then((handles) => {
        listeners.push(...handles);
        if (settled) listeners.forEach((listener) => void listener.remove());
        else {
          rewardedPreparedAt = 0;
          // The plugin promise resolves with the actual reward. Use it as the
          // source of truth as well as the event: on some Android versions the
          // Rewarded event can arrive after the fullscreen view is dismissed.
          void AdMob.showRewardVideoAd({ adId: rewardedId })
            .then((reward) => finish(Number(reward?.amount ?? 0) > 0))
            .catch((error) => {
              console.warn("AdMob rewarded ad display failed", error);
              finish(false);
            });
        }
      }).catch((error) => {
        console.warn("Rewarded ad listener setup failed", error);
        finish(false);
      });
    });
  } catch (error) {
    console.warn("Rewarded ad failed", error);
    return false;
  }
}
