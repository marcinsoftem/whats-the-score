/** Wspólne dla layoutu (komponent serwerowy) i usePwaInstall — bez "use client". */
export const INSTALLED_KEY = "wts_pwa_installed";
export const CHANGE_EVENT = "wts:pwa";

/** Skrypt w <head> — przechwytuje zdarzenia instalacji PWA, zanim załaduje się React. */
export const PWA_EARLY_SCRIPT = `(function(){
  function set(v){try{v?localStorage.setItem('${INSTALLED_KEY}','1'):localStorage.removeItem('${INSTALLED_KEY}')}catch(e){}}
  window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__wtsInstallPrompt=e;window.__wtsPwaInstalled=false;set(false);window.dispatchEvent(new Event('${CHANGE_EVENT}'))});
  window.addEventListener('appinstalled',function(){window.__wtsInstallPrompt=null;window.__wtsPwaInstalled=true;set(true);window.dispatchEvent(new Event('${CHANGE_EVENT}'))});
})();`;
