'use client';

import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [instanceName, setInstanceName] = useState('');
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [allowPublicSignup, setAllowPublicSignup] = useState<boolean>(true);
  const [tenantName, setTenantName] = useState<string | null>(null);
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [resetToken, setResetToken] = useState('');
  const [forgotIdentifier, setForgotIdentifier] = useState('');

  const { user, isLoading, login, fetchUser } = useAuthStore();
  const router = useRouter();

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tok = (params.get('reset_token') || '').trim();
      if (tok) {
        setResetToken(tok);
        setMode('reset');
      }
    }
  }, []);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace('/');
    }
  }, [isLoading, user, router]);

  useEffect(() => {
    let active = true;
    axios
      .get('/api/auth/setup-status')
      .then((res) => {
        if (active) {
          setNeedsSetup(res.data?.initialized === false);
          if (typeof res.data?.allow_public_signup === 'boolean') {
            setAllowPublicSignup(res.data.allow_public_signup);
          }
        }
      })
      .catch(() => {
        if (active) setNeedsSetup(false);
      });
    axios
      .get('/api/auth/tenant-info')
      .then((res) => {
        if (active && res.data?.found && res.data?.name) {
          setTenantName(String(res.data.name));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const success = await login(username.trim(), password);
    setLoading(false);

    if (success) {
      router.replace('/');
    } else {
      setError('Anmeldung fehlgeschlagen.');
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setLoading(true);
    try {
      const res = await axios.post('/api/auth/forgot-password', {
        identifier: forgotIdentifier.trim(),
      });
      setInfoMessage(
        res.data?.message ||
          'Falls ein Konto existiert, wurde ein Link zum Zurücksetzen gesendet.'
      );
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Anfrage fehlgeschlagen.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    if (password.length < 8) {
      setError('Passwort muss mindestens 8 Zeichen lang sein.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwörter stimmen nicht überein.');
      return;
    }
    setLoading(true);
    try {
      await axios.post('/api/auth/reset-password', {
        token: resetToken,
        new_password: password,
      });
      setInfoMessage('Passwort erfolgreich zurückgesetzt. Du kannst dich jetzt anmelden.');
      setPassword('');
      setConfirmPassword('');
      setMode('login');
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/login');
      }
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Zurücksetzen fehlgeschlagen.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.trim().length < 8) {
      setError('Passwort muss mindestens 8 Zeichen lang sein.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwörter stimmen nicht überein.');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post(
        '/api/auth/setup',
        {
          instance_name: instanceName.trim() || 'MiaMusica',
          username: username.trim(),
          password: password.trim(),
        },
        { withCredentials: true }
      );
      if (res.data?.token && typeof window !== 'undefined') {
        localStorage.setItem('miamusica_token', res.data.token);
      }
      await fetchUser();
      router.replace('/');
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Einrichtung fehlgeschlagen.');
    } finally {
      setLoading(false);
    }
  };

  if (needsSetup) {
    return (
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-950/75 backdrop-blur-xl p-6 shadow-2xl shadow-purple-950/30">
        <h1 className="text-base font-semibold text-white mb-1">Ersteinrichtung</h1>
        <p className="text-xs text-slate-400 mb-5">
          Lege den Namen eurer Instanz und das erste Admin-Konto an.
        </p>

        {error && (
          <div className="mb-4 px-3 py-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-lg">
            {error}
          </div>
        )}

        <form onSubmit={handleSetup} className="space-y-3.5">
          <div>
            <label htmlFor="setup-inst" className="block text-xs text-neutral-600 mb-1">
              Familien- / Servername
            </label>
            <input
              id="setup-inst"
              type="text"
              placeholder="z. B. Familie Muster"
              value={instanceName}
              onChange={(e) => setInstanceName(e.target.value)}
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm text-neutral-900 bg-white focus:outline-none focus:border-neutral-500"
            />
          </div>

          <div>
            <label htmlFor="setup-user" className="block text-xs text-neutral-600 mb-1">
              Admin-Benutzername
            </label>
            <input
              id="setup-user"
              type="text"
              autoComplete="username"
              required
              minLength={2}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm text-neutral-900 bg-white focus:outline-none focus:border-neutral-500"
            />
          </div>

          <div>
            <label htmlFor="setup-pass" className="block text-xs text-neutral-600 mb-1">
              Admin-Passwort (mind. 8 Zeichen)
            </label>
            <input
              id="setup-pass"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm text-neutral-900 bg-white focus:outline-none focus:border-neutral-500"
            />
          </div>

          <div>
            <label htmlFor="setup-pass2" className="block text-xs text-neutral-600 mb-1">
              Passwort wiederholen
            </label>
            <input
              id="setup-pass2"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm text-neutral-900 bg-white focus:outline-none focus:border-neutral-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 text-white text-sm font-medium py-2 rounded transition-colors"
          >
            {loading ? 'Richte ein...' : 'Einrichtung abschliessen'}
          </button>
        </form>
      </div>
    );
  }

  const inputCls =
    'w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60 transition';
  const labelCls = 'block text-xs text-slate-300 mb-1';
  const primaryBtnCls = allowPublicSignup
    ? 'w-full rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 disabled:opacity-50 text-white text-sm font-semibold py-2.5 shadow-lg shadow-pink-950/30 transition'
    : 'w-full rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-sm font-medium py-2 transition-colors';

  return (
    <div className="w-full max-w-sm space-y-5">
      {allowPublicSignup && (
        <div className="flex flex-col items-center text-center gap-2.5">
          <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-slate-950 via-purple-950 to-slate-900 border border-cyan-400/50 shadow-[0_0_24px_rgba(168,85,247,0.35)] flex items-center justify-center">
            <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-pink-500 to-cyan-400" />
          </div>
          <div>
            <p className="text-lg font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300">
              {tenantName || 'MiaMusica'}
            </p>
            <p className="text-xs text-slate-400">
              {tenantName ? 'Private MiaMusica Familien-Mediathek' : 'Dein privates Family Hi-Fi Studio'}
            </p>
          </div>
        </div>
      )}

      <div className="w-full rounded-2xl border border-white/10 bg-slate-950/75 backdrop-blur-xl p-6 shadow-2xl shadow-purple-950/30">
        <h1 className="text-base font-semibold text-white mb-5">
          {mode === 'forgot'
            ? 'Passwort zurücksetzen'
            : mode === 'reset'
            ? 'Neues Passwort setzen'
            : 'Anmeldung'}
        </h1>

        {error && (
          <div className="mb-4 px-3 py-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-lg">
            {error}
          </div>
        )}

        {infoMessage && (
          <div className="mb-4 px-3 py-2 text-xs text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 rounded-lg">
            {infoMessage}
          </div>
        )}

        {mode === 'forgot' ? (
          <form onSubmit={handleForgotPassword} className="space-y-4">
            <div>
              <label htmlFor="forgot-ident" className={labelCls}>
                E-Mail oder Benutzername
              </label>
              <input
                id="forgot-ident"
                type="text"
                required
                value={forgotIdentifier}
                onChange={(e) => setForgotIdentifier(e.target.value)}
                className={inputCls}
              />
            </div>
            <button type="submit" disabled={loading} className={primaryBtnCls}>
              {loading ? 'Bitte warten...' : 'Reset-Link anfordern'}
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                setInfoMessage('');
                setMode('login');
              }}
              className="w-full text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              Zurück zur Anmeldung
            </button>
          </form>
        ) : mode === 'reset' ? (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <label htmlFor="reset-pass" className={labelCls}>
                Neues Passwort (mind. 8 Zeichen)
              </label>
              <input
                id="reset-pass"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="reset-pass2" className={labelCls}>
                Passwort wiederholen
              </label>
              <input
                id="reset-pass2"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputCls}
              />
            </div>
            <button type="submit" disabled={loading} className={primaryBtnCls}>
              {loading ? 'Speichere...' : 'Passwort speichern'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="login-user" className={labelCls}>
                Benutzername
              </label>
              <input
                id="login-user"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="login-pass" className="block text-xs text-slate-300">
                  Passwort
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfoMessage('');
                    setMode('forgot');
                  }}
                  className="text-[11px] text-slate-400 hover:text-cyan-300 underline underline-offset-2 transition"
                >
                  Vergessen?
                </button>
              </div>
              <input
                id="login-pass"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
            </div>

            <button type="submit" disabled={loading} className={primaryBtnCls}>
              {loading ? 'Bitte warten...' : 'Weiter'}
            </button>
          </form>
        )}

        {allowPublicSignup && (
          <div className="mt-5 pt-4 border-t border-white/10 text-center">
            <a
              href="/signup"
              className="text-xs text-cyan-300 hover:text-cyan-200 underline underline-offset-2 transition-colors"
            >
              Neue Familien-Mediathek erstellen
            </a>
          </div>
        )}
      </div>

      {allowPublicSignup && (
        <p className="text-center text-[11px] text-slate-500">
          <a
            href="https://www.miamusica.io"
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-400 hover:text-slate-200 underline underline-offset-2 transition-colors"
          >
            miamusica.io
          </a>
          {' · '}
          <a
            href="https://github.com/gerardcarigiet/miamusica/releases"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              try {
                const ua = navigator.userAgent.toLowerCase();
                const platform = ua.includes('mac') ? 'mac' : ua.includes('win') ? 'windows' : ua.includes('linux') ? 'linux' : 'mobile';
                fetch('/api/extras/download-event', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ platform, source: 'login_page' }),
                  keepalive: true,
                }).catch(() => {});
              } catch {
                // ignore
              }
            }}
            className="text-slate-400 hover:text-slate-200 underline underline-offset-2 transition-colors"
          >
            Desktop-App
          </a>
        </p>
      )}
    </div>
  );
}
