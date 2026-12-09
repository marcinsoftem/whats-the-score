'use client'

import { useState, useEffect, Suspense } from 'react'
import { signUp } from '@/lib/auth/actions'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { UserPlus, Loader2, FastForward, CheckCircle2, Globe, Eye, EyeOff } from 'lucide-react'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { APP_CONFIG } from '@/lib/config'

function RegisterContent() {
  const { t, language, setLanguage } = useLanguage()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [nickname, setNickname] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [step, setStep] = useState(1)
  const [avatarSeed, setAvatarSeed] = useState(() => crypto.randomUUID())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSuccess, setIsSuccess] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()

  const inviteId = searchParams.get('invite_id')
  const inviteNickname = searchParams.get('nickname')
  const inviteSeed = searchParams.get('seed')

  useEffect(() => {
    if (inviteNickname) setNickname(inviteNickname)
    if (inviteSeed) setAvatarSeed(inviteSeed)
  }, [inviteNickname, inviteSeed])

  // Invited virtual player history is taken over server-side by the signUp action (invite_id)

  const validateStep1 = () => {
    setError(null);
    
    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError(t.auth.errors.invalidEmail);
      return false;
    }

    // Password validation (min 6 characters)
    if (password.length < 6) {
      setError(t.auth.errors.passwordTooShort);
      return false;
    }

    return true;
  };

  const handleRegister = async (e: React.FormEvent) => {
    e?.preventDefault()
    
    if (step === 1) {
      if (validateStep1()) {
        setStep(2)
      }
      return
    }

    setLoading(true)
    setError(null)

    const avatarUrl = APP_CONFIG.avatars.generateUrl(avatarSeed)

    try {
      // Creates the account + profile (taking over the invited virtual player, if any)
      // and e-mails a 6-digit confirmation code.
      const result = await signUp({
        email,
        password,
        nickname,
        avatarUrl,
        language,
        inviteId,
      })

      if (!result.ok) {
        const messages: Record<string, string> = {
          emailTaken: t.auth.errors.emailTaken,
          nicknameTaken: t.auth.errors.nicknameTaken,
          rateLimit: t.auth.errors.rateLimit,
          invalidEmail: t.auth.errors.invalidEmail,
          passwordTooShort: t.auth.errors.passwordTooShort,
          nicknameInvalid: t.players.nicknameCharLimit,
        }
        setError(messages[result.error] || t.auth.errors.generic)
        setLoading(false)
        return
      }

      setIsSuccess(true)
    } catch (err) {
      console.error('Registration error details:', err)
      setError(t.auth.errors.generic)
    }
    setLoading(false)
  }

  if (isSuccess) {
    return (
      <div className="h-[100dvh] w-full flex flex-col items-center justify-center p-6 bg-background text-foreground overflow-hidden overscroll-none fixed inset-0 animate-in fade-in duration-700">
        <div className="w-full max-w-md space-y-8 text-center">
          <div className="space-y-4">
            <h1 className="text-4xl font-black italic tracking-tighter text-primary">
              {t.auth.signUpSuccessTitle}
            </h1>
            <p className="text-muted text-base leading-relaxed px-4">
              {t.auth.signUpSuccessDesc}
            </p>
          </div>
          <div className="pt-4">
            <Link 
              href="/login" 
              className="btn-primary w-full h-[56px] text-lg flex items-center justify-center gap-3 shadow-[0_10px_30px_rgba(198,255,0,0.2)]"
            >
              <CheckCircle2 className="w-6 h-6" />
              {t.auth.signIn.toUpperCase()}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="h-[100dvh] w-full flex flex-col items-center justify-center p-6 bg-background text-foreground overflow-hidden overscroll-none fixed inset-0">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <h1 className="text-4xl font-bold italic tracking-tighter text-primary">{t.home.title}</h1>
          <p className="text-muted mt-2 px-6 text-sm font-bold uppercase tracking-widest opacity-60 italic">{t.auth.signUpSubtitle}</p>
        </div>

        <div className="card shadow-2xl relative overflow-hidden p-6">
          <div className="absolute top-0 left-0 w-full h-1">
            <div 
              className="h-full bg-primary transition-all duration-500" 
              style={{ width: `${step === 1 ? '50%' : '100%'}` }}
            />
          </div>

          <form onSubmit={handleRegister} noValidate className="space-y-4">
            {error && (
              <div className="p-4 bg-red-950/40 border border-red-500/50 rounded-2xl text-red-400 text-sm font-bold flex items-center justify-center text-center shadow-[0_0_20px_rgba(239,68,68,0.1)]">
                {error}
              </div>
            )}

            {step === 1 ? (
              <>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-muted uppercase tracking-wider">{t.auth.email}</label>
                  <input
                    type="email"
                    required
                    className="w-full bg-black/40 border border-white/10 rounded-xl p-3 focus:outline-none focus:border-primary transition-colors text-white"
                    placeholder={t.auth.emailPlaceholder}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-muted uppercase tracking-wider">{t.auth.password}</label>
                  <div className="relative group">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      className="w-full bg-black/40 border border-white/10 rounded-xl p-3 pr-12 focus:outline-none focus:border-primary transition-colors text-white"
                      placeholder={t.auth.passwordPlaceholder}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-primary transition-colors p-1 rounded-lg"
                    >
                      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn-primary w-full h-[56px] text-lg"
                >
                  {t.auth.nextStep}
                  <FastForward className="w-5 h-5" />
                </button>
              </>
            ) : (
              <>
                <div className="flex flex-col items-center gap-2 mb-4">
                  <button 
                    type="button"
                    onClick={() => setAvatarSeed(crypto.randomUUID())}
                    className="group relative"
                  >
                    <div className="w-24 h-24 rounded-full bg-accent/20 border-2 border-white/5 mx-auto flex items-center justify-center relative overflow-hidden ring-4 ring-primary/10 transition-all duration-300 group-hover:ring-primary/30 group-active:scale-95">
                      <img 
                        key={avatarSeed}
                        src={APP_CONFIG.avatars.generateUrl(avatarSeed)} 
                        alt="Avatar preview" 
                        className="w-full h-full object-cover animate-in fade-in zoom-in duration-300" 
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <Loader2 className="w-6 h-6 text-white animate-spin" />
                      </div>
                    </div>
                  </button>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">{t.players.clickToRandomize}</p>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-muted uppercase tracking-wider">{t.auth.nickname}</label>
                  <input
                    type="text"
                    required
                    className="w-full bg-black/40 border border-white/10 rounded-xl p-3 focus:outline-none focus:border-primary transition-colors text-white"
                    placeholder={t.players.nickname}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="flex-1 bg-white/5 text-white font-bold h-[56px] rounded-xl"
                  >
                    {t.auth.back}
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="btn-primary flex-[2] h-[56px] text-lg"
                  >
                    {loading ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <>
                        <UserPlus className="w-5 h-5" />
                        {t.auth.createAccountButton}
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>

        <p className="text-center text-muted">
          {t.auth.haveAccount}{' '}
          <Link href="/login" className="text-secondary font-bold hover:underline">
            {t.auth.signIn.toUpperCase()}
          </Link>
        </p>

        <div className="flex justify-center mt-4 text-center">
          <button 
            onClick={() => setLanguage(language === 'pl' ? 'en' : 'pl')}
            className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-primary bg-primary/10 px-3 py-1.5 rounded-full border border-primary/20 hover:bg-primary/20 transition-all italic mx-auto"
          >
            <Globe className="w-3 h-3" />
            {language === 'pl' ? 'English (EN)' : 'Polski (PL)'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function RegisterPage() {
  return (
    <Suspense fallback={
      <div className="h-[100dvh] w-full flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    }>
      <RegisterContent />
    </Suspense>
  )
}
