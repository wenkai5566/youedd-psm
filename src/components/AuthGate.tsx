import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { APP_BRAND } from '../constants/labels';
import { verifyDemoCredentials } from '../domain/demoAuth';
import type { DemoSignInAccount } from '../services/repository';
import type { BackendMode, StaffUser } from '../types/domain';

interface AuthGateProps {
  mode: BackendMode;
  user: StaffUser | null;
  authReady: boolean;
  isAuthorized: boolean;
  allowedEmails: string[];
  onSignInWithGoogle: (demoAccount?: DemoSignInAccount) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function AuthGate({
  mode,
  user,
  authReady,
  isAuthorized,
  allowedEmails,
  onSignInWithGoogle,
  onSignOut,
}: AuthGateProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDemoSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const ok = await verifyDemoCredentials(username, password);
      if (!ok) {
        // Brief delay to discourage rapid brute-force attempts
        await new Promise((resolve) => window.setTimeout(resolve, 250));
        setErrorMsg('帳號或密碼錯誤，請重新確認後再試。');
        return;
      }

      await onSignInWithGoogle({
        email: allowedEmails[0] || 'owner@xinyue.tw',
        displayName: '羅管家（負責人）',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!authReady) {
    return (
      <main className="auth-screen">
        <div className="auth-card" style={{ alignItems: 'center', textAlign: 'center' }}>
          <img
            src="./icons/icon-192.png"
            alt={APP_BRAND.title}
            width={56}
            height={56}
            className="auth-emblem"
          />
          <p className="auth-subtitle">正在驗證登入狀態…</p>
        </div>
      </main>
    );
  }

  /* Authenticated Google account that is NOT in the 5-email whitelist */
  if (user && !isAuthorized) {
    return (
      <main className="auth-screen">
        <section className="auth-card" aria-labelledby="access-denied-title">
          <div className="auth-brand-header">
            <img
              src="./icons/icon-192.png"
              alt={APP_BRAND.title}
              width={56}
              height={56}
              className="auth-emblem"
            />
            <h1 id="access-denied-title" className="auth-title">
              此帳號未獲得存取授權
            </h1>
            <p className="auth-subtitle">
              本系統僅限「{APP_BRAND.title}」已授權白名單之工作人員使用。
            </p>
          </div>

          <div className="alert-box alert-danger">
            <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>已阻擋存取旅客與訂房資料</strong>
              <div style={{ marginTop: 4, fontSize: 13 }}>
                目前登入帳號：<code>{user.email}</code>
              </div>
              <div style={{ marginTop: 4, fontSize: 12.5 }}>
                如需開通權限，請聯繫民宿負責人將您的 Google Email 加入團隊白名單。
              </div>
            </div>
          </div>

          <button
            id="btn-signout-blocked"
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => void onSignOut()}
          >
            <LogOut size={17} />
            登出並切換其他 Google 帳號
          </button>
        </section>
      </main>
    );
  }

  /* Unauthenticated sign-in screen */
  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="login-heading">
        <div className="auth-brand-header">
          <img
            src="./icons/icon-192.png"
            alt={APP_BRAND.title}
            width={56}
            height={56}
            className="auth-emblem"
          />
          <div>
            <h1 id="login-heading" className="auth-title">
              {APP_BRAND.title}
            </h1>
            <p className="auth-subtitle" style={{ marginTop: 4 }}>
              {APP_BRAND.subtitle}
            </p>
          </div>
        </div>

        {mode === 'firebase' ? (
          <>
            <button
              id="btn-google-signin"
              type="button"
              className="google-btn"
              onClick={() => void onSignInWithGoogle()}
            >
              <GoogleColorIcon />
              使用 Google 帳號登入
            </button>

            <div className="alert-box alert-info">
              <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                內部專用系統：請使用已列於白名單之 Google 帳號登入，所有旅客資料皆受權限規則嚴格保護並跨裝置即時同步。
              </div>
            </div>
          </>
        ) : (
          <>
            <form
              id="form-demo-signin"
              className="auth-form"
              onSubmit={(e) => void handleDemoSignIn(e)}
            >
              <div className="field-group">
                <label htmlFor="demo-username" className="field-label">
                  管理員帳號
                </label>
                <input
                  id="demo-username"
                  name="username"
                  type="text"
                  className="input"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  placeholder="請輸入管理員帳號"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="demo-password" className="field-label">
                  登入密碼
                </label>
                <div className="auth-password-wrap">
                  <input
                    id="demo-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    className="input auth-password-input"
                    autoComplete="current-password"
                    enterKeyHint="done"
                    placeholder="請輸入登入密碼"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    required
                  />
                  <button
                    id="btn-toggle-password"
                    type="button"
                    className="auth-password-toggle"
                    aria-label={showPassword ? '隱藏密碼' : '顯示密碼'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div role="alert" className="alert-box alert-danger">
                  <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                id="btn-demo-signin-submit"
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={submitting}
                style={{ width: '100%' }}
              >
                <Lock size={16} />
                {submitting ? '驗證中…' : '登入系統'}
              </button>
            </form>

            <div className="alert-box alert-info auth-footnote">
              <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                內部專用訂房管理系統，僅限授權管理人員登入操作。
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function GoogleColorIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.07.72-2.45 1.16-4.06 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.57.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}
