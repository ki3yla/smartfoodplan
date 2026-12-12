import { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-700 bg-emerald-50 text-emerald-900 font-semibold hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs min-h-[40px]' : 'w-full px-3.5 py-2.5 text-xs min-h-[44px]'
        }`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Install Mobile App</span>
      </button>
    );
  }

  // iOS Safari or browsers without beforeinstallprompt: offer clear Add to Home Screen guide
  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-slate-800 font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs min-h-[40px]' : 'w-full px-3.5 py-2 text-xs min-h-[44px]'
        }`}
      >
        <Smartphone className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
        <span>{isIOS ? 'Install on iPhone' : 'Install on Phone'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-slate-900">
              Install Smart FoodPlan on Your Phone
            </h3>
            {isIOS ? (
              <ol className="space-y-2 text-xs text-slate-600 list-decimal pl-4 leading-relaxed">
                <li>
                  Open this page in <strong>Safari</strong> on your iPhone or iPad.
                </li>
                <li>
                  Tap the <strong>Share</strong> icon in the bottom toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>, then tap{' '}
                  <strong>Add</strong>.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-slate-600 list-decimal pl-4 leading-relaxed">
                <li>
                  Open this URL in <strong>Chrome</strong> or <strong>Edge</strong> on Android.
                </li>
                <li>
                  Tap the browser menu (<strong>⋮</strong>) and choose{' '}
                  <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
                <li>
                  Smart FoodPlan launches full-screen from your home screen with offline shell
                  support.
                </li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full rounded-lg bg-emerald-700 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 lg:bottom-4 left-4 right-4 sm:right-auto z-50 inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 shadow-md"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
      <span>Offline Mode — Reconnect to sync changes with your kitchen database.</span>
    </div>
  );
}
