/**
 * Global Application Configuration.
 * Central place to manage app settings, third-party endpoints, and generation parameters.
 */
export const APP_CONFIG = {
  avatars: {
    // Base endpoint for DiceBear avatars
    endpoint: "https://api.dicebear.com/9.x/personas/svg",
    
    // Helper function to generate avatar URLs consistently
    generateUrl: (seed: string) => {
      // You can add additional query parameters here in the future
      return `${APP_CONFIG.avatars.endpoint}?seed=${encodeURIComponent(seed)}`;
    }
  },
  author: {
    // Domyślny użytkownik aplikacji (src/lib/db/seed.ts) — tworzony w pustej bazie i po resecie danych
    // (npm run db:reset); jego profil jest pokazywany jako autor w Ustawienia → O aplikacji.
    email: "marcin@softem.pl",
    nickname: "Marcin"
  }
};
